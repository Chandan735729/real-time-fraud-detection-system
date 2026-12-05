// The scoring pipeline: features -> ML model -> rules -> decision -> persistence.

import { performance } from "node:perf_hooks";
import { getModel } from "@/lib/model/gbdt";
import { computeFeatures, updateProfile } from "@/lib/model/features";
import { linkKeys, otherCards, addCard, LINK_WINDOW_SEC, type LinkDoc } from "./links";
import { withDefaultRules, defaultPolicy, combine, emailDomain, evaluateRules, matchLists } from "./rules";
import { modelReasons, ruleReasons } from "./reasons";
import { localClock } from "@/lib/adapters/generic";
import type { Contribution, Decision, NormTxn, Reason, ScoreResult, TxnRecord } from "@/lib/types";
import type { Store } from "@/lib/store/types";

export interface ScoreOptions {
  idempotencyKey?: string;
  /** compute per-feature SHAP explanations (default true) */
  explain?: boolean;
  /** update the card profile only; do not create a visible record (synthetic backfill) */
  historyOnly?: boolean;
}

export interface ScoreOutcome {
  record: TxnRecord;
  result: ScoreResult;
  replayed: boolean;
}

export async function scoreTransaction(txn: NormTxn, store: Store, opts: ScoreOptions = {}): Promise<ScoreOutcome> {
  const t0 = performance.now();
  // Fail-safe: a slow or unavailable store must never break the merchant's checkout. Reads fall back to
  // "no history" + default policy, writes are best-effort, and the response is flagged `degraded`.
  let degraded = false;
  const safe = async <T,>(p: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      degraded = true;
      console.error("[fraudshield] store unavailable:", (e as Error).message);
      return fallback;
    }
  };
  if (opts.idempotencyKey) {
    const prev = await safe(store.getIdempotent(opts.idempotencyKey), null);
    if (prev) {
      const rec = await safe(store.getRecord(prev), null);
      if (rec) return { record: rec, result: rec.result, replayed: true };
    }
  }

  const model = getModel();
  const lkeys = linkKeys(txn);
  const [profile, storedPolicy, linkDocs] = await Promise.all([
    safe(store.getProfile(txn.cardId), null),
    safe(store.getPolicy(), defaultPolicy()),
    safe(store.getJsonMany<LinkDoc>(lkeys.map((k) => k.key)), lkeys.map(() => null)),
  ]);
  const policy = withDefaultRules(storedPolicy);
  const links: Record<string, number> = {};
  const linkLabels: Record<string, string> = {};
  lkeys.forEach((k, i) => {
    links[k.kind] = otherCards(linkDocs[i], txn.cardId, txn.ts);
    linkLabels[k.kind] = k.label;
  });
  const { hour, dow } = localClock(txn);

  const x = computeFeatures(
    {
      t: txn.ts,
      amt: txn.amountUsd,
      hour,
      dow,
      cardNetwork: txn.cardNetwork,
      cardType: txn.cardType,
      pEmail: emailDomain(txn.email),
      rEmail: emailDomain(txn.recipientEmail),
      deviceType: txn.deviceType,
      os: txn.deviceOs,
      browser: txn.deviceBrowser,
      screen: txn.deviceScreen,
      model: txn.deviceModel,
      accountAgeDays: txn.accountAgeDays,
    },
    profile,
    model.meta,
  );
  const featureMap: Record<string, number | null> = {};
  model.features.forEach((name, i) => (featureMap[name] = Number.isNaN(x[i]) ? null : Math.round(x[i] * 1e4) / 1e4));

  const pred = model.predict(x);
  const modelP = pred.calibrated;

  const hits = evaluateRules({ txn, profile, features: featureMap, hour, policy, links, linkLabels });
  const list = matchLists(txn, policy);
  const combined = combine(modelP, hits);

  let decision: Decision =
    combined >= policy.thresholds.decline ? "DECLINE" : combined >= policy.thresholds.review ? "REVIEW" : "APPROVE";

  // Explanations are always produced for anything an analyst may look at (REVIEW/DECLINE); for clean APPROVEs only on request.
  let contributions: Contribution[] = [];
  let mReasons: Reason[] = [];
  if (opts.explain !== false || decision !== "APPROVE") {
    const phi = model.shap(x);
    contributions = model.features
      .map((f, i) => ({ feature: f, value: featureMap[f], contrib: Math.round(phi[i] * 1e4) / 1e4 }))
      .filter((c) => Math.abs(c.contrib) > 1e-4)
      .sort((a, b) => Math.abs(b.contrib) - Math.abs(a.contrib));
    mReasons = modelReasons(contributions);
  }
  const reasons: Reason[] = [...ruleReasons(hits), ...mReasons];
  let risk = combined;
  if (list?.list === "block") {
    decision = "DECLINE";
    risk = Math.max(risk, 0.99);
    reasons.unshift({ code: "LIST_BLOCK", kind: "list", direction: "increases_risk", text: `Matched your blocklist (${list.field})`, impact: 1 });
  } else if (list?.list === "allow") {
    decision = "APPROVE";
    reasons.unshift({ code: "LIST_ALLOW", kind: "list", direction: "decreases_risk", text: `Matched your allowlist (${list.field}) - decision overridden`, impact: -1 });
  }

  const result: ScoreResult = {
    decision,
    riskScore: Math.round(risk * 100),
    modelProbability: Math.round(modelP * 1e4) / 1e4,
    combinedProbability: Math.round(risk * 1e4) / 1e4,
    reasons,
    rules: hits,
    contributions: contributions.slice(0, 10),
    features: featureMap,
    latencyMs: 0,
    modelVersion: model.meta.version,
    policyVersion: policy.version,
    listMatch: list ?? undefined,
  };

  // persist: profile update (always) + record
  const next = updateProfile(profile, txn.ts, txn.amountUsd, {
    email: emailDomain(txn.email),
    recipientEmail: emailDomain(txn.recipientEmail),
    deviceType: txn.deviceType,
    hour,
    device: txn.deviceId,
    country: txn.geo?.country,
    category: txn.merchantCategory,
  });
  if (txn.geo && (!profile?.lastGeo || txn.ts >= profile.lastGeo.ts)) {
    next.lastGeo = { lat: txn.geo.lat, lon: txn.geo.lon, ts: txn.ts, country: txn.geo.country, city: txn.geo.city };
  } else if (profile?.lastGeo) next.lastGeo = profile.lastGeo;

  result.latencyMs = Math.round((performance.now() - t0) * 100) / 100;

  const record: TxnRecord = {
    id: txn.id,
    // simulator back-fill keeps its event time so the feed/ages are honest; real API traffic uses arrival time
    createdAt: txn.source === "simulator" ? Math.min(Date.now(), Math.round(txn.ts * 1000)) : Date.now(),
    txn,
    result,
    caseStatus: decision === "REVIEW" ? "open" : undefined,
    finalDecision: decision === "REVIEW" ? undefined : decision,
  };
  await Promise.all([safe(store.putProfile(txn.cardId, next), undefined), opts.historyOnly ? Promise.resolve() : safe(store.saveRecord(record), undefined)]);
  if (opts.idempotencyKey) await safe(store.setIdempotent(opts.idempotencyKey, record.id), undefined);
  if (lkeys.length) {
    await safe(store.setJsonMany(lkeys.map((k, i) => [k.key, addCard(linkDocs[i], txn.cardId, txn.ts)] as [string, unknown]), LINK_WINDOW_SEC + 3600), undefined);
  }
  if (degraded) result.degraded = true;
  return { record, result, replayed: false };
}

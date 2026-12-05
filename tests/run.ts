// Run with: npm test
// 1. Python <-> TypeScript parity (features, probabilities, SHAP) on real card histories
// 2. End-to-end engine behaviour (rules, decisions, idempotency, adapters)

import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { join } from "node:path";
import { getModel } from "../lib/model/gbdt";
import { computeFeatures, updateProfile } from "../lib/model/features";
import type { CardProfile } from "../lib/types";

let failures = 0;
let passes = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) passes++;
  else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
}
const close = (a: number | null, b: number | null, tol = 1e-6) => {
  if (a === null || b === null || Number.isNaN(a) || Number.isNaN(b)) return (a === null || Number.isNaN(a as number)) === (b === null || Number.isNaN(b as number));
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
};

async function parity() {
  console.log("• parity: Python xgboost  ==  TypeScript runtime");
  const model = getModel();
  const fx = JSON.parse(readFileSync(join(__dirname, "..", "model", "parity.json"), "utf8"));
  const F = fx.features as string[];
  check("feature order identical", JSON.stringify(F) === JSON.stringify(model.features));
  const profiles = new Map<string, CardProfile | null>();
  let maxMargin = 0;
  let maxShap = 0;
  let maxCal = 0;
  let featBad = 0;
  // label arrival, exactly as training assumes: an earlier payment's fraud label is known 30 days later
  const pending = new Map<string, { t: number; label: number }[]>();
  for (const e of fx.events) {
    let prof = profiles.get(e.uid) ?? null;
    const queue = pending.get(e.uid) ?? [];
    if (prof) {
      const arrived = queue.filter((q) => q.t + 30 * 86400 <= e.t);
      if (arrived.length) {
        prof = { ...prof, fraudLabels: (prof.fraudLabels ?? 0) + arrived.filter((q) => q.label === 1).length };
        pending.set(e.uid, queue.filter((q) => q.t + 30 * 86400 > e.t));
      }
    }
    const x = computeFeatures(
      {
        t: e.t,
        amt: e.amt,
        hour: Math.floor(e.t / 3600) % 24,
        dow: Math.floor(e.t / 86400) % 7,
        cardNetwork: e.card_network,
        cardType: e.card_type,
        pEmail: e.p_email,
        rEmail: e.r_email,
        deviceType: e.device_type,
        os: e.os,
        browser: e.browser,
        screen: e.screen,
        model: e.model,
        accountAgeDays: e.account_age_days,
      },
      prof,
      model.meta,
    );
    for (let i = 0; i < F.length; i++) {
      if (!close(Number.isNaN(x[i]) ? null : x[i], e.features[i], 1e-5)) {
        featBad++;
        if (featBad <= 5) console.error(`  feature mismatch ${F[i]}: ts=${x[i]} py=${e.features[i]} (uid ${e.uid} t=${e.t})`);
      }
    }
    const pr = model.predict(x);
    maxMargin = Math.max(maxMargin, Math.abs(pr.margin - e.margin));
    maxCal = Math.max(maxCal, Math.abs(pr.calibrated - e.calibrated));
    const sh = model.shap(x);
    for (let i = 0; i < sh.length; i++) maxShap = Math.max(maxShap, Math.abs(sh[i] - e.contribs[i]));
    // additivity
    let sum = 0;
    for (const v of sh) sum += v;
    check("shap additivity", Math.abs(sum - pr.margin) < 1e-4, `${sum} vs ${pr.margin}`);
    pending.set(e.uid, [...(pending.get(e.uid) ?? []), { t: e.t, label: e.label }]);
    profiles.set(
      e.uid,
      updateProfile(prof, e.t, e.amt, { email: e.p_email, recipientEmail: e.r_email, deviceType: e.device_type, hour: Math.floor(e.t / 3600) % 24 }),
    );
  }
  console.log(`  events=${fx.events.length}  feature mismatches=${featBad}`);
  console.log(`  max |margin diff|=${maxMargin.toExponential(2)}  max |calibrated diff|=${maxCal.toExponential(2)}  max |SHAP diff|=${maxShap.toExponential(2)}`);
  check("features match python", featBad === 0);
  check("margin parity", maxMargin < 1e-4, String(maxMargin));
  // xgboost accumulates ~1000 leaf values in float32 (~1e-5 error); TS uses float64, so allow float32-level noise
  check("calibrated parity", maxCal < 1e-4, String(maxCal));
  check("shap parity vs xgboost pred_contribs (float32 tolerance)", maxShap < 5e-3, String(maxShap));
}

async function engine() {
  console.log("• engine: rules, decisions, idempotency, adapters");
  const { MemoryStore } = await import("../lib/store/memory");
  const { scoreTransaction } = await import("../lib/engine/score");
  const { normalizeApiInput } = await import("../lib/adapters/generic");
  const { fromRazorpay, verifyRazorpay } = await import("../lib/adapters/razorpay");
  const { fromStripe, verifyStripe } = await import("../lib/adapters/stripe");
  const store = new MemoryStore();
  const now = Date.now() / 1000;

  const mk = (over: Record<string, unknown> = {}) =>
    normalizeApiInput({
      amount: 42.5,
      currency: "USD",
      card: { id: "card_test_A", network: "visa", type: "credit", country: "US" },
      customer: { email: "alice@gmail.com" },
      merchant: { category: "grocery", country: "US" },
      device: { id: "dev_1", type: "desktop", ip: "1.1.1.1" },
      geo: { lat: 40.71, lon: -74.0, country: "US", city: "New York" },
      billing: { country: "US" },
      timestamp: new Date(now * 1000).toISOString(),
      ...over,
    });

  const a = mk();
  check("normalise ok", a.ok === true, JSON.stringify(a));
  if (!a.ok) return;
  const r1 = await scoreTransaction(a.txn, store);
  check("benign txn is approved", r1.result.decision === "APPROVE", JSON.stringify(r1.result.decision));
  check("latency reported", r1.result.latencyMs >= 0);
  check("reasons non-empty", r1.result.reasons.length > 0);

  // impossible travel
  const b = mk({ timestamp: new Date((now + 600) * 1000).toISOString(), geo: { lat: 51.5, lon: -0.12, country: "GB", city: "London" } });
  if (b.ok) {
    const r = await scoreTransaction(b.txn, store);
    check("impossible travel rule fires", r.result.rules.some((x) => x.id === "impossible_travel"), JSON.stringify(r.result.rules.map((x) => x.id)));
    check("impossible travel not approved", r.result.decision !== "APPROVE");
  }

  // card-testing burst
  let lastDecision = "APPROVE";
  for (let i = 0; i < 8; i++) {
    const c = mk({ amount: 1.0 + i * 0.01, card: { id: "card_test_B", network: "visa", type: "debit" }, timestamp: new Date((now + 700 + i * 20) * 1000).toISOString() });
    if (c.ok) lastDecision = (await scoreTransaction(c.txn, store)).result.decision;
  }
  check("card-testing burst escalates", lastDecision !== "APPROVE", lastDecision);

  // blocklist
  const pol = await store.getPolicy();
  pol.blocklist.cards.push("card_bad");
  await store.setPolicy(pol);
  const d = mk({ card: { id: "card_bad", network: "visa", type: "credit" } });
  if (d.ok) {
    const r = await scoreTransaction(d.txn, store);
    check("blocklisted card declined", r.result.decision === "DECLINE" && r.result.listMatch?.list === "block");
  }

  // feedback loop: a confirmed fraud raises the card's prior_fraud_labels for its NEXT payments
  {
    const f1 = mk({ transaction_id: "fb_1", card: { id: "card_fb", network: "visa", type: "credit" } });
    if (f1.ok) {
      await scoreTransaction(f1.txn, store);
      const { resolveCase } = await import("../lib/engine/cases");
      await resolveCase(store, "fb_1", "confirm_fraud", "test");
      check("confirmed fraud recorded on card profile", (await store.getProfile("card_fb"))?.fraudLabels === 1);
      const f2 = mk({ transaction_id: "fb_2", card: { id: "card_fb", network: "visa", type: "credit" }, timestamp: new Date((now + 60) * 1000).toISOString() });
      if (f2.ok) {
        const r2 = await scoreTransaction(f2.txn, store);
        check("next payment sees prior_fraud_labels = 1", r2.result.features.prior_fraud_labels === 1, JSON.stringify(r2.result.features.prior_fraud_labels));
      }
      await resolveCase(store, "fb_1", "mark_legit", "test");
      check("reversing the label decrements it", (await store.getProfile("card_fb"))?.fraudLabels === 0);
    }
  }

  // cross-card linking: one device used by many different cards
  {
    let last: string[] = [];
    for (let i = 0; i < 5; i++) {
      const c = mk({ transaction_id: `link_${i}`, amount: 2.5, card: { id: `card_link_${i}`, network: "visa", type: "credit" }, device: { id: "dev_shared_bot", type: "desktop", ip: "185.1.2.3" }, timestamp: new Date((now + 900 + i * 30) * 1000).toISOString() });
      if (c.ok) last = (await scoreTransaction(c.txn, store)).result.rules.map((x) => x.id);
    }
    check("shared device across 4 other cards fires shared_identity", last.includes("shared_identity"), JSON.stringify(last));
  }

  // degraded mode: a store that throws must still yield a decision, flagged degraded
  {
    const broken = new MemoryStore();
    const boom = async () => { throw new Error("store down"); };
    Object.assign(broken, { getProfile: boom, getPolicy: boom, getJsonMany: boom, putProfile: boom, saveRecord: boom, setJsonMany: boom });
    const g = mk({ transaction_id: "degraded_1" });
    if (g.ok) {
      const r = await scoreTransaction(g.txn, broken);
      check("store outage still returns a decision", ["APPROVE", "REVIEW", "DECLINE"].includes(r.result.decision));
      check("store outage is flagged degraded", r.result.degraded === true);
    }
  }

  // session tokens: valid, tampered, expired
  {
    process.env.CONSOLE_PASSWORD = "test-pass";
    const { createSession, verifySession } = await import("../lib/session");
    const tok = await createSession("alice");
    check("valid session verifies", (await verifySession(tok)) === "alice");
    check("tampered session rejected", (await verifySession(tok.replace(/.$/, tok.endsWith("0") ? "1" : "0"))) === null);
    const [u, , sig] = tok.split(".");
    check("expired session rejected", (await verifySession(`${u}.1000.${sig}`)) === null);
    delete process.env.CONSOLE_PASSWORD;
  }

  // idempotency
  const e1 = mk({ transaction_id: "idem_1" });
  if (e1.ok) {
    const x1 = await scoreTransaction(e1.txn, store, { idempotencyKey: "k-123" });
    const x2 = await scoreTransaction(e1.txn, store, { idempotencyKey: "k-123" });
    check("idempotent replay returns same record", x1.record.id === x2.record.id && x2.replayed === true);
  }

  // user-agent -> device context (same shapes as the training data)
  const { parseUserAgent } = await import("../lib/adapters/useragent");
  const win = parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36");
  check("UA: windows chrome", win.os === "Windows 10" && win.browser === "chrome 120.0" && win.type === "desktop", JSON.stringify(win));
  const iph = parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1");
  check("UA: iphone safari", iph.os === "iOS 17.1" && iph.browser === "mobile safari 17.0" && iph.type === "mobile", JSON.stringify(iph));
  const and = parseUserAgent("Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36");
  check("UA: android chrome + model", and.os === "Android 13" && and.browser === "chrome 120.0 for android" && and.model === "SM-G991B", JSON.stringify(and));
  const withUa = normalizeApiInput({ amount: 10, card: { id: "c_ua" }, device: { user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0 Safari/537.36", screen: "1920x1080" } });
  check("API derives device context from user_agent", withUa.ok && withUa.txn.deviceOs === "Windows 10" && withUa.txn.deviceType === "desktop" && withUa.txn.deviceScreen === "1920x1080");

  // validation
  const bad = normalizeApiInput({ amount: -5, card: {} });
  check("validation rejects bad input", bad.ok === false);

  // adapters
  const rzp = fromRazorpay({
    event: "payment.authorized",
    payload: { payment: { entity: { id: "pay_ABC", amount: 250000, currency: "INR", method: "card", email: "u@gmail.com", contact: "+919999999999", card: { id: "card_rzp1", network: "Visa", type: "credit", international: false }, created_at: Math.floor(now), notes: {} } } },
  });
  check("razorpay maps paise -> rupees", rzp.ok && Math.abs(rzp.txn.amount - 2500) < 1e-9, JSON.stringify(rzp));
  const body = JSON.stringify({ a: 1 });
  const sig = createHmac("sha256", "whsec").update(body).digest("hex");
  check("razorpay signature verifies", verifyRazorpay(body, sig, "whsec"));
  check("razorpay bad signature rejected", !verifyRazorpay(body, sig.replace(/.$/, "0"), "whsec") || sig.endsWith("0"));
  const t = Math.floor(now);
  const ssig = createHmac("sha256", "whsec").update(`${t}.${body}`).digest("hex");
  check("stripe signature verifies", verifyStripe(body, `t=${t},v1=${ssig}`, "whsec"));
  check("stripe stale signature rejected", !verifyStripe(body, `t=${t - 4000},v1=${createHmac("sha256", "whsec").update(`${t - 4000}.${body}`).digest("hex")}`, "whsec"));
  const stp = fromStripe({
    type: "payment_intent.created",
    data: { object: { id: "pi_123", amount: 12999, currency: "usd", created: Math.floor(now), receipt_email: "x@yahoo.com", payment_method_details: { card: { brand: "mastercard", funding: "debit", country: "US", fingerprint: "fp_abc" } }, billing_details: { address: { country: "US" } }, metadata: {} } },
  });
  check("stripe maps cents -> dollars", stp.ok && Math.abs(stp.txn.amount - 129.99) < 1e-9, JSON.stringify(stp));
}

(async () => {
  await parity();
  if (!process.env.PARITY_ONLY) await engine();
  console.log(`\n${passes} checks passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
})();

import { apiError, json, readJson, sameOrigin } from "@/lib/http";
import { defaultPolicy, withDefaultRules } from "@/lib/engine/rules";
import { getStore } from "@/lib/store";
import type { Policy } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return json({ policy: withDefaultRules(await getStore().getPolicy()), defaults: defaultPolicy() });
}

const list = (v: unknown, max = 200): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 120)).filter(Boolean).slice(0, max) : [];

export async function PUT(req: Request) {
  if (!sameOrigin(req)) return apiError(403, "forbidden", "Cross-origin request blocked");
  const body = await readJson(req, 128_000);
  if (!body.ok) return body.res;
  const store = getStore();
  const cur = withDefaultRules(await store.getPolicy());
  const b = body.body as Partial<Policy> & { reset?: boolean };
  if (b.reset) {
    const d = defaultPolicy();
    d.version = cur.version + 1;
    await store.setPolicy(d);
    return json({ policy: d });
  }
  const next: Policy = { ...cur, version: cur.version + 1, updatedAt: Date.now() };
  if (b.thresholds) {
    const review = Number(b.thresholds.review);
    const decline = Number(b.thresholds.decline);
    if (!(review > 0 && decline <= 1 && review < decline)) return apiError(422, "validation_failed", "Need 0 < review < decline <= 1");
    next.thresholds = { review, decline };
  }
  if (Array.isArray(b.rules)) {
    next.rules = cur.rules.map((r) => {
      const inc = (b.rules as Policy["rules"]).find((x) => x.id === r.id);
      if (!inc) return r;
      const params = { ...r.params };
      for (const k of Object.keys(params)) {
        const v = inc.params?.[k];
        if (typeof v === "number" && Number.isFinite(v)) params[k] = v;
      }
      return { ...r, enabled: !!inc.enabled, weight: Math.min(0.95, Math.max(0, Number(inc.weight) || 0)), params };
    });
  }
  if (b.highRiskCountries) next.highRiskCountries = list(b.highRiskCountries).map((c) => c.toUpperCase());
  if (b.highRiskCategories) next.highRiskCategories = list(b.highRiskCategories).map((c) => c.toLowerCase());
  if (b.blocklist) {
    next.blocklist = { cards: list(b.blocklist.cards), emails: list(b.blocklist.emails).map((e) => e.toLowerCase()), ips: list(b.blocklist.ips), devices: list(b.blocklist.devices) };
  }
  if (b.allowlist) next.allowlist = { cards: list(b.allowlist.cards), customers: list(b.allowlist.customers) };
  await store.setPolicy(next);
  return json({ policy: next });
}

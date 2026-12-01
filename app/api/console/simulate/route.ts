import { apiError, json, readJson, sameOrigin } from "@/lib/http";
import { SCENARIOS, type Scenario } from "@/lib/sim/generator";
import { runScenario } from "@/lib/sim/run";
import { getStore } from "@/lib/store";
import { summarize } from "@/lib/summary";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return apiError(403, "forbidden", "Cross-origin request blocked");
  const body = await readJson(req);
  if (!body.ok) return body.res;
  const b = body.body as { scenario?: Scenario; count?: number };
  const scenario = SCENARIOS.find((s) => s.id === b.scenario)?.id ?? "mixed";
  const count = Math.min(25, Math.max(1, Math.floor(Number(b.count) || 1)));

  // Protect the free-tier backing store (and your Upstash command quota) from runaway/abusive streams.
  // Attack scenarios emit several events per generation, so they are charged accordingly.
  const weight = scenario === "card_testing" ? 9 : scenario === "impossible_travel" ? 2 : 1;
  const budget = Number(process.env.SIM_DAILY_EVENT_BUDGET ?? 1500);
  const store = getStore();
  const day = new Date().toISOString().slice(0, 10);
  const used = await store.incr(`sim:${day}`, count * weight, 172800);
  if (used > budget) {
    return apiError(429, "demo_budget_exhausted", `Daily simulator budget of ${budget} events reached (resets at 00:00 UTC). Real API calls are unaffected. Set SIM_DAILY_EVENT_BUDGET to change it.`);
  }
  const recs = await runScenario(store, scenario, count);
  return json({ scenario, produced: recs.length, items: recs.map(summarize) });
}

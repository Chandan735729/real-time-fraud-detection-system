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
  const recs = await runScenario(getStore(), scenario, count);
  return json({ scenario, produced: recs.length, items: recs.map(summarize) });
}

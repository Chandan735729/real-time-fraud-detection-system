import { json } from "@/lib/http";
import { ensureSeeded } from "@/lib/sim/run";
import { getStore } from "@/lib/store";
import { summarize } from "@/lib/summary";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const limit = Math.min(500, Math.max(1, Number(u.searchParams.get("limit") ?? 100)));
  const decision = u.searchParams.get("decision");
  const status = u.searchParams.get("status");
  const q = (u.searchParams.get("q") ?? "").toLowerCase().trim();
  const store = getStore();
  await ensureSeeded(store);
  let recs = await store.listRecords(2500);
  if (decision) recs = recs.filter((r) => r.result.decision === decision.toUpperCase());
  if (status === "open") recs = recs.filter((r) => r.caseStatus === "open");
  if (status === "resolved") recs = recs.filter((r) => r.caseStatus === "resolved" || r.label);
  if (q) recs = recs.filter((r) => `${r.id} ${r.txn.cardId} ${r.txn.email ?? ""} ${r.txn.merchantCategory ?? ""} ${r.txn.geo?.city ?? ""}`.toLowerCase().includes(q));
  return json({ total: recs.length, items: recs.slice(0, limit).map(summarize), store: store.kind });
}

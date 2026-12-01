import { computeStats } from "@/lib/engine/stats";
import { json } from "@/lib/http";
import { ensureSeeded } from "@/lib/sim/run";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const store = getStore();
  await ensureSeeded(store);
  const recs = await store.listRecords(2500);
  return json({ ...computeStats(recs), store: store.kind });
}

import { apiError, authenticate, json, publicResult } from "@/lib/http";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = authenticate(req);
  if (!auth.ok) return auth.res;
  const { id } = await ctx.params;
  const rec = await getStore().getRecord(decodeURIComponent(id));
  if (!rec) return apiError(404, "not_found", "Transaction not found");
  return json({
    ...publicResult(rec),
    amount: rec.txn.amount,
    currency: rec.txn.currency,
    created_at: new Date(rec.createdAt).toISOString(),
    case_status: rec.caseStatus ?? null,
    final_decision: rec.finalDecision ?? null,
    label: rec.label ?? null,
  });
}

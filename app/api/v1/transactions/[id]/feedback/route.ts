import { resolveCase } from "@/lib/engine/cases";
import { apiError, authenticate, json, readJson } from "@/lib/http";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** POST /api/v1/transactions/:id/feedback  { "label": "fraud" | "legit", "note"?: string }
 *  Send chargebacks / confirmed outcomes here - they become training labels. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = authenticate(req);
  if (!auth.ok) return auth.res;
  const body = await readJson(req);
  if (!body.ok) return body.res;
  const b = body.body as { label?: string; note?: string };
  if (b.label !== "fraud" && b.label !== "legit") return apiError(422, "validation_failed", 'label must be "fraud" or "legit"');
  const { id } = await ctx.params;
  const rec = await resolveCase(getStore(), decodeURIComponent(id), b.label === "fraud" ? "confirm_fraud" : "mark_legit", "api", typeof b.note === "string" ? b.note : undefined);
  if (!rec) return apiError(404, "not_found", "Transaction not found");
  return json({ id: rec.id, label: rec.label, case_status: rec.caseStatus ?? null, final_decision: rec.finalDecision ?? null });
}

import type { Store } from "@/lib/store/types";
import type { TxnRecord } from "@/lib/types";

export type Resolution = "confirm_fraud" | "mark_legit" | "note";

/** Analyst feedback / chargeback label. This is the feedback loop that feeds retraining (see /api/console/export). */
export async function resolveCase(store: Store, id: string, action: Resolution, by: string, note?: string): Promise<TxnRecord | null> {
  const rec = await store.getRecord(id);
  if (!rec) return null;
  const at = Date.now();
  if (note) rec.notes = [...(rec.notes ?? []), { by, at, text: note.slice(0, 500) }];
  if (action === "confirm_fraud") {
    rec.label = { value: "fraud", by, at, note };
    if (rec.result.decision === "REVIEW") {
      rec.finalDecision = "DECLINE";
      rec.caseStatus = "resolved";
    }
  } else if (action === "mark_legit") {
    rec.label = { value: "legit", by, at, note };
    if (rec.result.decision === "REVIEW") {
      rec.finalDecision = "APPROVE";
      rec.caseStatus = "resolved";
    }
  }
  await store.saveRecord(rec);
  return rec;
}

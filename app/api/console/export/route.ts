import { truthOf } from "@/lib/engine/stats";
import { getStore } from "@/lib/store";

export const dynamic = "force-dynamic";

/** CSV of every labelled transaction in a training-ready schema (the feedback loop for retraining). */
export async function GET() {
  const recs = (await getStore().listRecords(5000)).filter((r) => r.label);
  const head = ["transaction_id", "timestamp", "amount_usd", "card_id", "card_network", "card_type", "email_domain", "device_type", "merchant_category", "country", "model_probability", "decision", "label"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const rows = recs.map((r) =>
    [
      r.id,
      new Date(r.txn.ts * 1000).toISOString(),
      r.txn.amountUsd,
      r.txn.cardId,
      r.txn.cardNetwork,
      r.txn.cardType,
      r.txn.email?.split("@")[1],
      r.txn.deviceType,
      r.txn.merchantCategory,
      r.txn.geo?.country,
      r.result.modelProbability,
      r.result.decision,
      truthOf(r) ? "fraud" : "legit",
    ]
      .map(esc)
      .join(","),
  );
  return new Response([head.join(","), ...rows].join("\n"), {
    headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="fraudshield_labels.csv"' },
  });
}

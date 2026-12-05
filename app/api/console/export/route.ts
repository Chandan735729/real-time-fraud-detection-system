import { getStore } from "@/lib/store";
import { emailDomain } from "@/lib/engine/rules";

export const dynamic = "force-dynamic";

const SETTLE_DAYS = 30; // == ml/features.py LABEL_DELAY_DAYS

/**
 * Training-ready export of decided payments - the input for `python ml/train.py --format fraudshield`.
 *
 * Label policy (the standard one in fraud teams):
 *   fraud  - confirmed by an analyst or reported as a chargeback (feedback API)
 *   legit  - marked legitimate, OR unlabeled and older than the chargeback window (30 days) = settled
 *   (unlabeled payments younger than 30 days are left out: their outcome is not known yet)
 * Simulated traffic is excluded unless ?include_simulated=1.
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const includeSim = u.searchParams.get("include_simulated") === "1";
  const now = Date.now() / 1000;
  const recs = (await getStore().listRecords(5000)).filter((r) => includeSim || r.txn.source !== "simulator");
  const head = [
    "transaction_id", "timestamp", "amount_usd", "card_id", "card_network", "card_type", "email_domain",
    "recipient_email_domain", "device_type", "os", "browser", "screen", "device_model", "account_age_days",
    "decision", "model_probability", "label",
  ];
  const esc = (v: unknown) => (v === undefined || v === null ? "" : `"${String(v).replace(/"/g, '""')}"`);
  const rows: string[] = [];
  let skipped = 0;
  for (const r of recs.sort((a, b) => a.txn.ts - b.txn.ts)) {
    const label = r.label?.value ?? (now - r.txn.ts > SETTLE_DAYS * 86400 ? "legit" : null);
    if (!label) {
      skipped++;
      continue;
    }
    const t = r.txn;
    rows.push(
      [
        t.id, Math.round(t.ts), t.amountUsd, t.cardId, t.cardNetwork, t.cardType, emailDomain(t.email), emailDomain(t.recipientEmail),
        t.deviceType, t.deviceOs, t.deviceBrowser, t.deviceScreen, t.deviceModel, t.accountAgeDays,
        r.result.decision, r.result.modelProbability, label,
      ].map(esc).join(","),
    );
  }
  return new Response([head.join(","), ...rows].join("\n"), {
    headers: {
      "Content-Type": "text/csv",
      "Content-Disposition": 'attachment; filename="fraudshield_training_export.csv"',
      "X-Rows-Exported": String(rows.length),
      "X-Rows-Pending-Outcome": String(skipped),
    },
  });
}

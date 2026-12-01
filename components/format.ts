export const fmtUsd = (v: number, d = 0) => `$${v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const fmtNum = (v: number) => v.toLocaleString("en-US");
export const fmtPct = (v: number | null | undefined, d = 1) => (v === null || v === undefined ? "–" : `${(v * 100).toFixed(d)}%`);

const SYMBOL: Record<string, string> = { USD: "$", INR: "₹", EUR: "€", GBP: "£", JPY: "¥", AUD: "A$", SGD: "S$", CAD: "C$" };
export function fmtMoney(amount: number, currency: string) {
  const sym = SYMBOL[currency] ?? `${currency} `;
  return `${sym}${amount.toLocaleString("en-US", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export function timeAgo(tsMs: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - tsMs) / 1000));
  if (s < 5) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export const riskColor = (score: number) => (score >= 46 ? "var(--bad)" : score >= 11 ? "var(--warn)" : "var(--ok)");

export const SCENARIO_LABEL: Record<string, string> = {
  legit: "Genuine",
  card_testing: "Card testing",
  account_takeover: "Account takeover",
  impossible_travel: "Impossible travel",
  high_value_new_card: "High-value new card",
};

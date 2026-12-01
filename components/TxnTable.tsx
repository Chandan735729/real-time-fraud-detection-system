"use client";

import type { TxnSummary } from "@/lib/summary";
import { Badge, Empty, Risk } from "./ui";
import { fmtMoney, SCENARIO_LABEL, timeAgo } from "./format";
import { useLive } from "./live";

export function TxnTable({ rows, onOpen, compact = false, maxHeight }: { rows: TxnSummary[]; onOpen: (id: string) => void; compact?: boolean; maxHeight?: number }) {
  const { fresh } = useLive();
  if (!rows.length) return <Empty>No transactions yet.</Empty>;
  return (
    <div className="scroll" style={{ maxHeight }}>
      <table className="tbl">
        <thead>
          <tr>
            <th>Time</th>
            <th>Decision</th>
            <th>Risk</th>
            <th className="num">Amount</th>
            {!compact && <th>Card</th>}
            <th>Where</th>
            {!compact && <th>Category</th>}
            <th>Top signal</th>
            {!compact && <th>Truth</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={`row ${fresh.has(r.id) ? "fresh" : ""}`} onClick={() => onOpen(r.id)}>
              <td className="muted">{timeAgo(r.createdAt)}</td>
              <td>
                <Badge kind={r.decision} />
                {r.caseStatus === "resolved" && <span className="faint" style={{ fontSize: 11 }}> → {r.effective}</span>}
              </td>
              <td><Risk score={r.riskScore} /></td>
              <td className="num">{fmtMoney(r.amount, r.currency)}</td>
              {!compact && <td className="mono faint">{r.cardId.slice(0, 14)}</td>}
              <td>{r.city ?? "–"} <span className="faint">{r.country}</span></td>
              {!compact && <td className="muted">{r.category ?? "–"}</td>}
              <td className="wrap muted" style={{ maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.topReason ?? "—"}</td>
              {!compact && (
                <td>
                  {r.label ? <Badge kind={r.label === "fraud" ? "bad" : "ok"}>{r.label}</Badge> : r.scenario ? <span className="faint" style={{ fontSize: 11.5 }}>{SCENARIO_LABEL[r.scenario] ?? r.scenario}</span> : "–"}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

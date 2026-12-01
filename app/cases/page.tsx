"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TxnSummary } from "@/lib/summary";
import { api, useLive } from "@/components/live";
import { Badge, Card, Empty, Kpi, Risk, useToast } from "@/components/ui";
import { TxnDrawer } from "@/components/TxnDrawer";
import { fmtMoney, SCENARIO_LABEL, timeAgo } from "@/components/format";

export default function Cases() {
  const { stats, refresh } = useLive();
  const [open, setOpen] = useState<string | null>(null);
  const [openList, setOpenList] = useState<TxnSummary[]>([]);
  const [doneList, setDoneList] = useState<TxnSummary[]>([]);
  const { toast, show } = useToast();

  const load = useCallback(async () => {
    const [o, d] = await Promise.all([
      api<{ items: TxnSummary[] }>("/api/console/transactions?status=open&limit=200"),
      api<{ items: TxnSummary[] }>("/api/console/transactions?status=resolved&limit=30"),
    ]);
    setOpenList(o.items);
    setDoneList(d.items);
  }, []);
  useEffect(() => {
    void load().catch(() => {});
    const id = setInterval(() => void load().catch(() => {}), 2500);
    return () => clearInterval(id);
  }, [load]);

  const { openRows, doneRows } = useMemo(
    () => ({ openRows: [...openList].sort((a, b) => b.riskScore - a.riskScore), doneRows: doneList }),
    [openList, doneList],
  );

  async function quick(id: string, action: "confirm_fraud" | "mark_legit") {
    try {
      await api(`/api/console/transactions/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ action, by: "demo.analyst" }) });
      show(action === "confirm_fraud" ? "Confirmed fraud → declined" : "Marked legitimate → approved");
      await Promise.all([load(), refresh()]);
    } catch (e) {
      show((e as Error).message);
    }
  }

  const resolved = doneRows.length;
  const correct = doneRows.filter((r) => (r.label === "fraud" && r.effective === "DECLINE") || (r.label === "legit" && r.effective === "APPROVE")).length;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {toast}
      <div className="grid g3">
        <Kpi label="Open cases" value={stats?.openCases ?? 0} tone={stats && stats.openCases > 0 ? "warn" : undefined} detail="REVIEW decisions waiting for an analyst" />
        <Kpi label="Resolved (recent)" value={resolved} detail="decisions fed back as training labels" />
        <Kpi label="Analyst decisions recorded" value={correct} detail="each click creates a labelled example for retraining" />
      </div>
      <Card title="Review queue" sub="highest risk first · REVIEW means: hold the payment, ask for 3-D Secure / manual check" pad={false}>
        {openRows.length === 0 ? (
          <Empty>Nothing to review. Start the live stream on the Overview page - borderline payments will land here.</Empty>
        ) : (
          <div className="scroll" style={{ maxHeight: 520 }}>
            <table className="tbl">
              <thead>
                <tr><th>Age</th><th>Risk</th><th className="num">Amount</th><th>Where</th><th>Top signal</th><th>Simulated truth</th><th /></tr>
              </thead>
              <tbody>
                {openRows.map((r) => (
                  <tr key={r.id} className="row" onClick={() => setOpen(r.id)}>
                    <td className="muted">{timeAgo(r.createdAt)}</td>
                    <td><Risk score={r.riskScore} /></td>
                    <td className="num">{fmtMoney(r.amount, r.currency)}</td>
                    <td>{r.city ?? "–"} <span className="faint">{r.country}</span></td>
                    <td className="muted" style={{ maxWidth: 380, overflow: "hidden", textOverflow: "ellipsis" }}>{r.topReason ?? "–"}</td>
                    <td className="faint">{r.truth === null ? "–" : r.truth ? SCENARIO_LABEL[r.scenario ?? ""] ?? "fraud" : "genuine"}</td>
                    <td onClick={(e) => e.stopPropagation()} style={{ textAlign: "right" }}>
                      <button className="btn sm danger" onClick={() => quick(r.id, "confirm_fraud")}>Fraud</button>{" "}
                      <button className="btn sm good" onClick={() => quick(r.id, "mark_legit")}>Legit</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <Card title="Recently resolved" pad={false}>
        {doneRows.length === 0 ? (
          <Empty>No resolved cases yet.</Empty>
        ) : (
          <table className="tbl">
            <thead><tr><th>Age</th><th>Original</th><th>Final</th><th className="num">Amount</th><th>Label</th></tr></thead>
            <tbody>
              {doneRows.map((r) => (
                <tr key={r.id} className="row" onClick={() => setOpen(r.id)}>
                  <td className="muted">{timeAgo(r.createdAt)}</td>
                  <td><Badge kind={r.decision} /></td>
                  <td><Badge kind={r.effective} /></td>
                  <td className="num">{fmtMoney(r.amount, r.currency)}</td>
                  <td>{r.label && <Badge kind={r.label === "fraud" ? "bad" : "ok"}>{r.label}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <TxnDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

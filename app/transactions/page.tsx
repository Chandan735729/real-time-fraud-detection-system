"use client";

import { useMemo, useState } from "react";
import { useLive } from "@/components/live";
import { Card } from "@/components/ui";
import { TxnTable } from "@/components/TxnTable";
import { TxnDrawer } from "@/components/TxnDrawer";

export default function Transactions() {
  const { feed, stats } = useLive();
  const [open, setOpen] = useState<string | null>(null);
  const [decision, setDecision] = useState("");
  const [q, setQ] = useState("");
  const [only, setOnly] = useState("");

  const rows = useMemo(() => {
    const needle = q.toLowerCase().trim();
    return feed.filter((r) => {
      if (decision && r.decision !== decision) return false;
      if (only === "fraud" && !(r.truth === true)) return false;
      if (only === "missed" && !(r.truth === true && r.decision === "APPROVE")) return false;
      if (only === "fp" && !(r.truth === false && r.decision !== "APPROVE")) return false;
      if (!needle) return true;
      return `${r.id} ${r.cardId} ${r.category ?? ""} ${r.city ?? ""} ${r.country ?? ""} ${r.topReason ?? ""}`.toLowerCase().includes(needle);
    });
  }, [feed, decision, q, only]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card pad>
        <div className="row-flex">
          <div style={{ minWidth: 240, flex: 1 }}>
            <input type="search" placeholder="Search id, card, city, category, signal…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select style={{ width: 150 }} value={decision} onChange={(e) => setDecision(e.target.value)}>
            <option value="">All decisions</option>
            <option value="APPROVE">Approve</option>
            <option value="REVIEW">Review</option>
            <option value="DECLINE">Decline</option>
          </select>
          <select style={{ width: 210 }} value={only} onChange={(e) => setOnly(e.target.value)}>
            <option value="">All transactions</option>
            <option value="fraud">Known fraud only</option>
            <option value="missed">Missed fraud (approved)</option>
            <option value="fp">False positives (genuine, flagged)</option>
          </select>
          <span className="faint" style={{ fontSize: 12.5 }}>{rows.length} shown · {stats?.totals.count ?? 0} stored</span>
          <a className="btn sm" href="/api/console/export">Export labelled CSV</a>
        </div>
      </Card>
      <Card pad={false}>
        <TxnTable rows={rows.slice(0, 200)} onOpen={setOpen} maxHeight={720} />
      </Card>
      <TxnDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

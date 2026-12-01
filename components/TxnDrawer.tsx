"use client";

import { useEffect, useState } from "react";
import type { TxnRecord } from "@/lib/types";
import { api, useLive } from "./live";
import { Badge, Drawer, useToast } from "./ui";
import { ShapBars } from "./charts";
import { fmtMoney, fmtUsd, SCENARIO_LABEL } from "./format";

type Detail = { record: TxnRecord; cardProfile: { n: number; firstTs: number; lastTs: number; avgUsd: number; maxUsd: number; devices: number; countries: string[] } | null };

export function TxnDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [raw, setRaw] = useState(false);
  const { refresh } = useLive();
  const { toast, show } = useToast();

  useEffect(() => {
    setD(null);
    setErr(null);
    setRaw(false);
    setNote("");
    if (!id) return;
    api<Detail>(`/api/console/transactions/${encodeURIComponent(id)}`).then(setD).catch((e) => setErr(e.message));
  }, [id]);

  async function act(action: "confirm_fraud" | "mark_legit" | "note") {
    if (!id) return;
    try {
      const r = await api<{ record: TxnRecord }>(`/api/console/transactions/${encodeURIComponent(id)}`, { method: "POST", body: JSON.stringify({ action, note: note || undefined, by: "demo.analyst" }) });
      setD((p) => (p ? { ...p, record: r.record } : p));
      setNote("");
      show(action === "confirm_fraud" ? "Marked as fraud - label saved for retraining" : action === "mark_legit" ? "Marked legitimate - label saved" : "Note added");
      void refresh();
    } catch (e) {
      show((e as Error).message);
    }
  }

  const r = d?.record;
  const res = r?.result;
  const t = r?.txn;
  return (
    <Drawer open={!!id} onClose={onClose} title={r ? <span className="mono">{r.id}</span> : "Loading…"}>
      {toast}
      {err && <div className="card card-b" style={{ color: "var(--bad)" }}>{err}</div>}
      {r && res && t && (
        <>
          <div className="card card-b" style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 14, alignItems: "center" }}>
            <div>
              <div className="row-flex">
                <Badge kind={res.decision} />
                {r.caseStatus === "resolved" && <Badge kind={r.finalDecision === "DECLINE" ? "bad" : "ok"}>Resolved → {r.finalDecision}</Badge>}
                {r.caseStatus === "open" && <Badge kind="warn">Awaiting analyst</Badge>}
                {r.label && <Badge kind={r.label.value === "fraud" ? "bad" : "ok"}>Label: {r.label.value}</Badge>}
                {t.sim && <Badge kind="mute">Simulated · {SCENARIO_LABEL[t.sim.scenario] ?? t.sim.scenario}</Badge>}
              </div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 8 }}>{fmtMoney(t.amount, t.currency)}</div>
              <div className="muted" style={{ fontSize: 12.5 }}>
                {t.currency !== "USD" && `≈ ${fmtUsd(t.amountUsd, 2)} · `}
                {new Date(t.ts * 1000).toLocaleString()}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="faint" style={{ fontSize: 11 }}>RISK SCORE</div>
              <div style={{ fontSize: 40, fontWeight: 800, lineHeight: 1, color: res.decision === "DECLINE" ? "var(--bad)" : res.decision === "REVIEW" ? "var(--warn)" : "var(--ok)" }}>{res.riskScore}</div>
              <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>ML {Math.round(res.modelProbability * 100)}% · {res.latencyMs} ms</div>
            </div>
          </div>

          <div>
            <div className="sec-t">Why this decision</div>
            {res.reasons.length === 0 && <div className="muted">No notable signals.</div>}
            {res.reasons.map((x, i) => (
              <div key={i} className={`reason ${x.direction === "increases_risk" ? "up" : "down"}`}>
                <span className="ic">{x.direction === "increases_risk" ? "▲" : "▼"}</span>
                <span>{x.text}</span>
                <span className="tag">{x.kind === "rule" ? `rule +${Math.round(x.impact * 100)}%` : x.kind === "list" ? "list" : `ML ${x.impact > 0 ? "+" : ""}${x.impact.toFixed(2)}`}</span>
              </div>
            ))}
          </div>

          {res.contributions.length > 0 && (
            <div>
              <div className="sec-t">Model explanation (exact TreeSHAP, log-odds)</div>
              <ShapBars rows={res.contributions.slice(0, 8)} />
            </div>
          )}

          <div>
            <div className="sec-t">Transaction</div>
            <dl className="kv">
              <dt>Card</dt><dd className="mono">{t.cardId} · {t.cardNetwork ?? "?"} {t.cardType ?? ""}</dd>
              <dt>Customer</dt><dd>{t.email ?? "–"}</dd>
              <dt>Merchant</dt><dd>{t.merchantCategory ?? "–"} {t.merchantCountry ? `(${t.merchantCountry})` : ""}</dd>
              <dt>Location</dt><dd>{t.geo ? `${t.geo.city ?? ""} ${t.geo.country ?? ""} (${t.geo.lat.toFixed(2)}, ${t.geo.lon.toFixed(2)})` : "–"}</dd>
              <dt>Billing country</dt><dd>{t.billingCountry ?? "–"}</dd>
              <dt>Device</dt><dd>{t.deviceType ?? "–"} <span className="mono faint">{t.deviceId}</span></dd>
              <dt>IP</dt><dd className="mono">{t.ip ?? "–"}</dd>
              <dt>Source</dt><dd>{t.source} · model {res.modelVersion} · policy v{res.policyVersion}</dd>
            </dl>
          </div>

          {d.cardProfile && (
            <div>
              <div className="sec-t">Card history (now)</div>
              <dl className="kv">
                <dt>Transactions</dt><dd>{d.cardProfile.n}</dd>
                <dt>Average / max</dt><dd>{fmtUsd(d.cardProfile.avgUsd, 2)} / {fmtUsd(d.cardProfile.maxUsd, 2)}</dd>
                <dt>Devices seen</dt><dd>{d.cardProfile.devices}</dd>
                <dt>Countries</dt><dd>{d.cardProfile.countries.join(", ") || "–"}</dd>
              </dl>
            </div>
          )}

          <div>
            <div className="sec-t">Analyst action</div>
            <textarea rows={2} placeholder="Optional note (stored with the label)…" value={note} onChange={(e) => setNote(e.target.value)} />
            <div className="row-flex" style={{ marginTop: 8 }}>
              <button className="btn danger" onClick={() => act("confirm_fraud")}>Confirm fraud</button>
              <button className="btn good" onClick={() => act("mark_legit")}>Mark legitimate</button>
              <button className="btn ghost" onClick={() => act("note")} disabled={!note}>Add note</button>
            </div>
            {r.notes?.map((n, i) => (
              <div key={i} className="faint" style={{ fontSize: 12, marginTop: 6 }}>
                {new Date(n.at).toLocaleTimeString()} · {n.by}: {n.text}
              </div>
            ))}
          </div>

          <div>
            <button className="btn sm ghost" onClick={() => setRaw(!raw)}>{raw ? "Hide" : "Show"} raw JSON</button>
            {raw && <pre className="code" style={{ marginTop: 8, maxHeight: 360 }}>{JSON.stringify(r, null, 2)}</pre>}
          </div>
        </>
      )}
    </Drawer>
  );
}

"use client";

import { useState } from "react";
import Link from "next/link";
import { useLive } from "@/components/live";
import { Card, Icons, Kpi } from "@/components/ui";
import { HBars, Histogram, StackedBars } from "@/components/charts";
import { TxnTable } from "@/components/TxnTable";
import { TxnDrawer } from "@/components/TxnDrawer";
import { fmtNum, fmtPct, fmtUsd } from "@/components/format";
import { SCENARIOS, type Scenario } from "@/lib/sim/scenarios";

export default function Overview() {
  const { stats, feed, running, setRunning, scenario, setScenario, rate, setRate, fire, reset, loading, sent } = useLive();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const burst = async (sc: Scenario, n: number) => {
    setBusy(true);
    try {
      await fire(sc, n);
    } finally {
      setBusy(false);
    }
  };

  const s = stats;
  const t = s?.truth;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="hero">
        <h2>Stop fraud before the payment is captured.</h2>
        <p>
          FraudShield scores every payment in a few milliseconds using a GPU-tuned XGBoost model (44 features, trained on IEEE-CIS, SMOTE benchmarked), live per-card behaviour and device signals and a configurable rules engine, then returns <b>approve / review / decline</b> with human-readable reasons. Use the generator below to replay card-testing, account-takeover and impossible-travel attacks and watch them get caught.
        </p>
      </div>

      <Card
        title="Traffic generator"
        sub="Replaces the old Kafka producer - events go through exactly the same API path as real payments"
        right={
          <div className="row-flex">
            <span className="faint" style={{ fontSize: 12 }}>{fmtNum(sent)} sent this session</span>
            <button className="btn sm ghost" onClick={() => void reset()} title="Wipe all demo data and start fresh">Reset demo</button>
          </div>
        }
      >
        <div className="grid g3" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(210px,1fr))", marginBottom: 14 }}>
          {SCENARIOS.map((sc) => (
            <button key={sc.id} className={`scn ${scenario === sc.id ? "on" : ""}`} onClick={() => setScenario(sc.id)}>
              <b>{sc.label}</b>
              <span>{sc.blurb}</span>
            </button>
          ))}
        </div>
        <div className="row-flex">
          <button className={`btn ${running ? "" : "primary"}`} onClick={() => setRunning(!running)}>
            {running ? Icons.pause : Icons.play}
            {running ? "Pause stream" : "Start live stream"}
          </button>
          <button className="btn" disabled={busy} onClick={() => void burst(scenario, 1)}>{Icons.bolt} Fire one</button>
          <button className="btn" disabled={busy} onClick={() => void burst(scenario, 10)}>Fire 10</button>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginLeft: 8, minWidth: 220 }}>
            <span className="muted" style={{ fontSize: 12, whiteSpace: "nowrap" }}>Rate: {rate}/s</span>
            <input type="range" min={1} max={10} value={rate} onChange={(e) => setRate(Number(e.target.value))} />
          </div>
          <span className="sp" />
          <span className="faint" style={{ fontSize: 12 }}>
            Selected: <b style={{ color: "var(--text)" }}>{SCENARIOS.find((x) => x.id === scenario)?.label}</b>
          </span>
        </div>
      </Card>

      <div className="grid g4">
        <Kpi label="Transactions scored" value={s ? fmtNum(s.totals.count) : "–"} detail={s ? `${fmtUsd(s.totals.amountUsd)} total volume` : undefined} icon={Icons.bolt} />
        <Kpi label="Fraud prevented" tone="ok" value={t ? fmtUsd(t.savedUsd) : "–"} detail={t ? `${t.caught} of ${t.fraud} fraud attempts stopped (sim truth)` : undefined} icon={Icons.shield} />
        <Kpi label="Approval rate" value={s ? fmtPct(s.rates.approval) : "–"} detail={s ? `${fmtPct(s.rates.review)} review · ${fmtPct(s.rates.decline)} decline` : undefined} icon={Icons.dollar} />
        <Kpi label="Decision latency (p95)" tone="ok" value={s ? `${s.latency.p95} ms` : "–"} detail={s ? `avg ${s.latency.avg} ms · p99 ${s.latency.p99} ms (incl. store round-trips)` : undefined} icon={Icons.clock} />
      </div>
      <div className="grid g4">
        <Kpi label="Fraud recall" value={fmtPct(t?.recall)} detail="share of fraud flagged (simulated truth)" />
        <Kpi label="Precision of flags" value={fmtPct(t?.precision)} detail="flagged that were really fraud" />
        <Kpi label="False-positive rate" tone={t?.falsePositiveRate && t.falsePositiveRate > 0.05 ? "warn" : undefined} value={fmtPct(t?.falsePositiveRate, 2)} detail={t ? `${t.falsePositives} genuine payments flagged` : undefined} />
        <Link href="/cases">
          <Kpi label="Open review cases" tone={s && s.openCases > 0 ? "warn" : undefined} value={s ? s.openCases : "–"} detail="Click to open the analyst queue →" />
        </Link>
      </div>

      <div className="grid g21">
        <Card title="Decisions over the last 24 h" sub="by event time">
          {s ? <StackedBars data={s.series} /> : <div className="empty">{loading ? "Loading…" : "No data"}</div>}
        </Card>
        <Card title="Why transactions get flagged" sub="top signals on non-approved payments">
          {s && s.topReasons.length ? <HBars rows={s.topReasons.map((r) => ({ label: r.text, value: r.count }))} color="#7c8cff" /> : <div className="empty">No flagged transactions yet</div>}
        </Card>
      </div>

      <div className="grid g21">
        <Card title="Live decision feed" sub="click any row for the full explanation" right={<Link href="/transactions" className="btn sm ghost">All transactions →</Link>} pad={false}>
          <TxnTable rows={feed.slice(0, 14)} onOpen={setOpen} compact maxHeight={520} />
        </Card>
        <Card title="Risk score distribution" sub="simulated ground truth colouring">
          {s ? (
            <Histogram bins={[0, 100]} a={s.histogram.map((h) => h.legit + h.unknown)} b={s.histogram.map((h) => h.fraud)} labels={["Genuine", "Fraud"]} xLabel="risk score 0–100" />
          ) : null}
          <div className="sec-t" style={{ marginTop: 16 }}>Flagged by merchant category</div>
          {s && <HBars rows={s.categories.filter((c) => c.flagged > 0).map((c) => ({ label: c.name, value: c.flagged, sub: `${c.total} total` }))} color="#f87171" />}
        </Card>
      </div>
      <TxnDrawer id={open} onClose={() => setOpen(null)} />
    </div>
  );
}

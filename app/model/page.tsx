"use client";

import { useEffect, useState } from "react";
import { api } from "@/components/live";
import { Badge, Card, Kpi } from "@/components/ui";
import { Curve, HBars, Histogram } from "@/components/charts";
import { fmtNum, fmtPct } from "@/components/format";

type Pr = { threshold: number; precision: number; recall: number; f1: number; tp: number; fp: number; fn: number; tn: number; fpr: number };
type Metrics = {
  version: string; trained_at: string; rows: number; fraud_rate: number; selected_strategy: string;
  split: { train: number; valid: number; test: number };
  strategy_comparison: Record<string, { best_iteration: number; valid_pr_auc: number; valid_roc_auc: number; test_pr_auc: number; test_roc_auc: number }>;
  test: { roc_auc: number; pr_auc: number; base_rate: number; at_review: Pr; at_decline: Pr; sweep: Pr[]; three_way: Record<string, number> };
  curves: { roc: { x: number[]; y: number[] }; pr: { x: number[]; y: number[] } };
  score_histogram: { bins: number[]; legit: number[]; fraud: number[] };
  feature_importance: { feature: string; gain: number }[];
  legacy_benchmark: { note: string; roc_auc: number; precision: number; recall: number; f1: number };
};
type EngineRes = { pr_auc: number; roc_auc: number; fraud_flagged: number; fraud_declined: number; genuine_review: number; genuine_declined: number };
type Engine = { rule_weights: Record<string, number>; thresholds: { review: number; decline: number }; test_before: EngineRes; test_after: EngineRes };
type ModelResp = { engine: Engine; metrics: Metrics; model: { version: string; strategy: string; trees: number; features: string[]; thresholds: { review: number; decline: number } } };

const STRAT: Record<string, string> = { none: "Baseline (no resampling)", weight: "Class weighting (scale_pos_weight)", smote: "SMOTE-NC oversampling (train only)", tuned: "Tuned XGBoost (GPU search + recency weights)" };

export default function ModelPage() {
  const [d, setD] = useState<ModelResp | null>(null);
  useEffect(() => { api<ModelResp>("/api/console/model").then(setD).catch(() => {}); }, []);
  if (!d) return <div className="empty">Loading model card…</div>;
  const m = d.metrics;
  const tw = m.test.three_way;
  const best = Math.max(...Object.values(m.strategy_comparison).map((x) => x.valid_pr_auc));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="hero">
        <h2>Model card · {m.version}</h2>
        <p>
          XGBoost gradient-boosted trees ({d.model.trees} trees, {d.model.features.length} portable features) trained on IEEE-CIS, <b>evaluated on a strictly later time period</b> than it was trained on - the way a deployed fraud model is actually used. Scores are isotonic-calibrated, so "30%" means roughly 30 in 100 such payments are fraud. All numbers below are real held-out results, not simulator output.
        </p>
      </div>

      <div className="grid g4">
        <Kpi label="ROC-AUC (held-out)" value={m.test.roc_auc.toFixed(3)} detail="ranking quality, 0.5 = coin-flip" />
        <Kpi label="PR-AUC (held-out)" value={m.test.pr_auc.toFixed(3)} detail={`base rate ${fmtPct(m.test.base_rate, 2)} → ${(m.test.pr_auc / m.test.base_rate).toFixed(1)}× lift`} />
        <Kpi label="Fraud caught (review+decline)" tone="ok" value={fmtPct((tw.fraud_declined + tw.fraud_reviewed) / tw.fraud_total, 1)} detail={`${fmtNum(tw.fraud_declined + tw.fraud_reviewed)} of ${fmtNum(tw.fraud_total)} fraud in test period`} />
        <Kpi label="Genuine customers flagged" tone="warn" value={fmtPct((tw.legit_declined + tw.legit_reviewed) / tw.legit_total, 1)} detail={`${fmtPct(tw.legit_declined / tw.legit_total, 2)} declined · rest sent to review`} />
      </div>

      <Card title="Imbalance handling study" sub={`fraud is only ${fmtPct(m.fraud_rate, 2)} of ${fmtNum(m.rows)} transactions`}>
        <table className="tbl">
          <thead><tr><th>Strategy</th><th className="num">Valid PR-AUC</th><th className="num">Test PR-AUC</th><th className="num">Test ROC-AUC</th><th>Result</th></tr></thead>
          <tbody>
            {Object.entries(m.strategy_comparison).map(([k, v]) => (
              <tr key={k}>
                <td>{STRAT[k] ?? k}</td>
                <td className="num">{v.valid_pr_auc.toFixed(4)}</td>
                <td className="num">{v.test_pr_auc.toFixed(4)}</td>
                <td className="num">{v.test_roc_auc.toFixed(4)}</td>
                <td>{k === m.selected_strategy ? <Badge kind="ok">deployed</Badge> : v.valid_pr_auc === best ? <Badge kind="info">best valid</Badge> : <span className="faint">benchmarked</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: 13, margin: "12px 0 0", maxWidth: 900 }}>
          <b>Honest finding:</b> on this feature set, SMOTE-NC did <i>not</i> beat plain XGBoost - synthetic interpolation between sparse fraud points adds noise, and gradient-boosted trees already handle skew well when scores are calibrated afterwards. The pipeline keeps SMOTE as a first-class, reproducible experiment (<code>python ml/train.py --strategy smote</code>); the deployed model is whichever strategy wins on validation PR-AUC. Resampling is applied to training rows only - never to validation or test.
        </p>
      </Card>

      <div className="grid g3">
        <Card title="ROC curve" sub="held-out test period"><Curve x={m.curves.roc.x} y={m.curves.roc.y} xLabel="false-positive rate" yLabel="recall" diagonal /></Card>
        <Card title="Precision–recall curve" sub="what matters when fraud is rare"><Curve x={m.curves.pr.x} y={m.curves.pr.y} xLabel="recall" yLabel="precision" /></Card>
        <Card title="Calibrated score distribution" sub="test period"><Histogram bins={m.score_histogram.bins} a={m.score_histogram.legit} b={m.score_histogram.fraud} labels={["Genuine", "Fraud"]} xLabel="calibrated probability" /></Card>
      </div>

      <div className="grid g2">
        <Card title="What the model looks at" sub="share of total gain">
          <HBars rows={m.feature_importance.slice(0, 12).map((f) => ({ label: f.feature, value: f.gain }))} fmt={(v) => `${(v * 100).toFixed(1)}%`} />
        </Card>
        <Card title="Operating points" sub="decision thresholds derived on the validation period">
          <table className="tbl">
            <thead><tr><th>Threshold</th><th className="num">Precision</th><th className="num">Recall</th><th className="num">FPR</th></tr></thead>
            <tbody>
              {[["Review ≥ " + (d.model.thresholds.review * 100).toFixed(0), m.test.at_review], ["Decline ≥ " + (d.model.thresholds.decline * 100).toFixed(0), m.test.at_decline], ...m.test.sweep.filter((_, i) => i % 2 === 1).map((s) => ["p ≥ " + s.threshold, s] as [string, Pr])].map(([l, v]) => {
                const x = v as Pr;
                return (
                  <tr key={String(l)}>
                    <td>{String(l)}</td><td className="num">{fmtPct(x.precision)}</td><td className="num">{fmtPct(x.recall)}</td><td className="num">{fmtPct(x.fpr, 2)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="faint" style={{ fontSize: 12, margin: "10px 0 0" }}>
            The full engine combines this model with rules (velocity, impossible travel, lists…), which is why live decisions can be sharper than the model alone.
          </p>
        </Card>
      </div>

      <Card title="Deployed decision engine on real data" sub="model + rules, untouched test period · fitted by ml/calibrate_engine.py">
        <table className="tbl">
          <thead><tr><th>Engine</th><th className="num">PR-AUC</th><th className="num">ROC-AUC</th><th className="num">Fraud flagged</th><th className="num">Fraud declined</th><th className="num">Genuine → review</th><th className="num">Genuine declined</th></tr></thead>
          <tbody>
            {([["Hand-set rules (before audit)", d.engine.test_before, false], ["Calibrated rules (deployed)", d.engine.test_after, true]] as [string, EngineRes, boolean][]).map(([l, e, dep]) => (
              <tr key={l}>
                <td>{l} {dep && <Badge kind="ok">deployed</Badge>}</td>
                <td className="num">{e.pr_auc.toFixed(3)}</td><td className="num">{e.roc_auc.toFixed(3)}</td>
                <td className="num">{fmtPct(e.fraud_flagged)}</td><td className="num">{fmtPct(e.fraud_declined)}</td>
                <td className="num">{fmtPct(e.genuine_review)}</td><td className="num">{fmtPct(e.genuine_declined, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: 13, margin: "12px 0 0" }}>
          A live audit replayed held-out transactions through the production API: hand-set rules (tuned for the simulator) were penalising genuine customers. Rules real data can test now carry fitted weights; auto-decline requires ≥ 75 % precision on validation (review ≥ {(d.engine.thresholds.review * 100).toFixed(1)}, decline ≥ {(d.engine.thresholds.decline * 100).toFixed(1)} risk).
        </p>
      </Card>

      <Card title="How this compares" sub="IEEE-CIS results reported elsewhere - protocols differ, read the notes">
        <table className="tbl">
          <thead><tr><th>System</th><th className="num">ROC-AUC</th><th>Features</th><th>Evaluation</th></tr></thead>
          <tbody>
            {[
              ["Kaggle 1st place (ensemble, 2019)", "0.946", "all columns incl. anonymised Vesta V/C/D/M + client-ID aggregations", "Kaggle private leaderboard, later period"],
              ["Amazon FDB · AFD / Auto-sklearn", "0.938 – 0.940 / 0.932", "67 dataset features", "FDB standard test split"],
              ["Amazon FDB · CatBoost / LightGBM / RF", "0.921 – 0.923", "67 dataset features", "FDB standard test split"],
              ["Amazon FDB · H2O / AutoGluon", "0.890 / 0.855", "67 dataset features", "FDB standard test split"],
              ["This project · old semester model", "0.908", "all 229 anonymised features", "random split"],
              [`FraudShield ${m.version} (this model)`, m.test.roc_auc.toFixed(3), `${d.model.features.length} fields a real merchant can send`, "strict later-time test, never tuned on"],
            ].map(([a, b, c, e]) => (
              <tr key={a}><td className="wrap">{a}</td><td className="num"><b>{b}</b></td><td className="wrap muted">{c}</td><td className="wrap muted">{e}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: 13, margin: "12px 0 0" }}>
          Higher numbers elsewhere mostly come from the 300+ anonymised Vesta columns, which no merchant can produce, and from easier split protocols. On a random split this model scores ROC-AUC 0.912 (validation) - the same protocol many papers use. Sources: NVIDIA developer blog (1st-place write-up), Amazon Fraud Dataset Benchmark (arXiv 2208.14417).
        </p>
      </Card>

      <Card title="Limits & how to read this" sub="read before quoting numbers">
        <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.7 }}>
          <li>The earlier semester model reached ROC-AUC {m.legacy_benchmark.roc_auc} using all 229 anonymised Vesta features (V*, C*, D*, M*). Those cannot be produced by any real merchant, so this deployable model uses only fields a payment API can actually send. Lower AUC here is the price of being servable - and it is measured on a stricter time-ordered split.</li>
          <li>IEEE-CIS card identity is approximated by (card1, card2, card3, card5, addr1). In production you send a real card fingerprint/token.</li>
          <li>For production accuracy, retrain on <b>your</b> labelled history: the console exports analyst/chargeback labels as training-ready CSV (Integrations → Retraining).</li>
          <li>Live-demo statistics on the Overview page come from the built-in simulator, which injects textbook fraud patterns. They demonstrate the pipeline, not real-world detection rates.</li>
        </ul>
      </Card>
    </div>
  );
}

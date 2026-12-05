import { Card } from "@/components/ui";
import { getModel } from "@/lib/model/gbdt";

const TREES = getModel().meta.trees.length;

const Box = ({ x, y, w = 150, h = 46, title, sub, tone = "n" }: { x: number; y: number; w?: number; h?: number; title: string; sub?: string; tone?: "n" | "a" | "g" | "w" }) => {
  const stroke = tone === "a" ? "#7c8cff" : tone === "g" ? "#34d399" : tone === "w" ? "#fbbf24" : "#2a3650";
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} rx={9} fill="#111827" stroke={stroke} />
      <text x={x + w / 2} y={y + (sub ? 19 : 28)} textAnchor="middle" fontSize="12.5" fontWeight="650" fill="#e6eaf2">{title}</text>
      {sub && <text x={x + w / 2} y={y + 35} textAnchor="middle" fontSize="10.5" fill="#8c97ab">{sub}</text>}
    </g>
  );
};
const Arrow = ({ x1, y1, x2, y2, dash = false }: { x1: number; y1: number; x2: number; y2: number; dash?: boolean }) => (
  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#5b667c" strokeWidth={1.4} markerEnd="url(#ah)" strokeDasharray={dash ? "4 4" : undefined} />
);

export default function Architecture() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <Card title="Runtime path (score in ~0.1 ms, full explanation in ~30 ms)" sub="all on Vercel serverless functions - no server to run">
        <svg viewBox="0 0 1060 330" width="100%" style={{ display: "block" }}>
          <defs>
            <marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#5b667c" /></marker>
          </defs>
          <rect x="6" y="6" width="150" height="318" rx="12" fill="none" stroke="#1e293b" strokeDasharray="5 5" />
          <text x="81" y="26" textAnchor="middle" fontSize="11" fill="#5b667c">YOUR SYSTEMS</text>
          <Box x={16} y={44} w={130} title="Checkout / app" sub="calls /score" />
          <Box x={16} y={110} w={130} title="Razorpay · Stripe" sub="signed webhooks" />
          <Box x={16} y={176} w={130} title="Kafka (optional)" sub="bridge → HTTP" />
          <Box x={16} y={242} w={130} title="Analyst" sub="review queue" tone="w" />

          <rect x="196" y="6" width="650" height="318" rx="12" fill="none" stroke="#2a3650" />
          <text x="521" y="26" textAnchor="middle" fontSize="11" fill="#7c8cff">FRAUDSHIELD · Next.js route handlers (Node runtime)</text>
          <Box x={212} y={110} w={120} title="Auth · rate limit" sub="API key / HMAC" />
          <Box x={352} y={110} w={120} title="Normalise" sub="validate · FX → USD" />
          <Box x={492} y={44} w={150} title="Card profile" sub="velocity · history" tone="a" />
          <Box x={492} y={110} w={150} title="XGBoost (TS)" sub={`${TREES} trees · TreeSHAP`} tone="a" />
          <Box x={492} y={176} w={150} title="Rules + lists" sub="travel · velocity · block" tone="a" />
          <Box x={662} y={110} w={168} title="Decision engine" sub="noisy-OR · thresholds" tone="g" />
          <Box x={662} y={242} w={168} title="Policy (versioned)" sub="live-editable" />
          <Box x={352} y={242} w={290} title="Store: memory  |  Upstash Redis (free)" sub="profiles · decisions · labels" />

          <Arrow x1={146} y1={67} x2={212} y2={125} />
          <Arrow x1={146} y1={133} x2={212} y2={133} />
          <Arrow x1={146} y1={199} x2={212} y2={141} dash />
          <Arrow x1={332} y1={133} x2={352} y2={133} />
          <Arrow x1={472} y1={125} x2={492} y2={72} />
          <Arrow x1={472} y1={133} x2={492} y2={133} />
          <Arrow x1={472} y1={141} x2={492} y2={195} />
          <Arrow x1={642} y1={67} x2={662} y2={125} />
          <Arrow x1={642} y1={133} x2={662} y2={133} />
          <Arrow x1={642} y1={199} x2={662} y2={141} />
          <Arrow x1={746} y1={242} x2={746} y2={156} dash />
          <Arrow x1={567} y1={242} x2={567} y2={222} dash />

          <rect x="876" y="6" width="178" height="318" rx="12" fill="none" stroke="#1e293b" strokeDasharray="5 5" />
          <text x="965" y="26" textAnchor="middle" fontSize="11" fill="#5b667c">RESPONSE</text>
          <Box x={888} y={44} w={154} title="APPROVE" sub="capture payment" tone="g" />
          <Box x={888} y={110} w={154} title="REVIEW" sub="3-DS / hold / analyst" tone="w" />
          <Box x={888} y={176} w={154} title="DECLINE" sub="cancel / refuse" />
          <Box x={888} y={242} w={154} title="+ reasons, SHAP" sub="why, in plain English" />
          <Arrow x1={830} y1={133} x2={888} y2={133} />
          <Arrow x1={830} y1={125} x2={888} y2={72} />
          <Arrow x1={830} y1={141} x2={888} y2={199} />
          <Arrow x1={146} y1={265} x2={352} y2={265} dash />
        </svg>
      </Card>

      <Card title="Offline path (training → deployment)" sub="python ml/train.py">
        <svg viewBox="0 0 1060 120" width="100%" style={{ display: "block" }}>
          <defs>
            <marker id="ah2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#5b667c" /></marker>
          </defs>
          {[
            ["IEEE-CIS", "590k tx · 3.5% fraud"],
            ["44 portable features", "behaviour · device · email"],
            ["Time split", "70 / 15 / 15 by time"],
            ["Imbalance + tuning", "SMOTE study · GPU search"],
            ["Tuned XGBoost", "recency weights · isotonic"],
            ["Export JSON", "trees + covers"],
            ["Parity test", "Python == TypeScript"],
          ].map(([t, s], i) => (
            <g key={t}>
              <Box x={8 + i * 150} y={34} w={136} h={52} title={t} sub={s} tone={i === 6 ? "g" : i === 3 ? "a" : "n"} />
              {i < 6 && <line x1={144 + i * 150} y1={60} x2={158 + i * 150} y2={60} stroke="#5b667c" strokeWidth={1.4} markerEnd="url(#ah2)" />}
            </g>
          ))}
        </svg>
      </Card>

      <div className="grid g2">
        <Card title="Design decisions">
          <ul className="muted" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.75 }}>
            <li><b>Model runs in TypeScript.</b> XGBoost trees are exported to JSON and evaluated in plain code - same float32 split semantics, exact TreeSHAP. No Python runtime, no 250 MB native wheels, cold starts in milliseconds, and a test asserts parity with Python to 1e-5.</li>
            <li><b>Hybrid ML + rules.</b> A static dataset cannot teach "this card was in Mumbai 12 minutes ago". Rules encode that domain knowledge; the model supplies statistical judgement; a noisy-OR blend combines them and every contribution is shown to the analyst.</li>
            <li><b>Stateful features, stateless functions.</b> Per-card history lives in a store behind a tiny interface: in-memory by default, Upstash Redis (free tier, REST) for durability across instances.</li>
            <li><b>Calibrated probabilities.</b> Thresholds are business levers (cost of a review vs a missed fraud), not magic numbers - editable live in the Policy page.</li>
          </ul>
        </Card>
        <Card title="Where Kafka went">
          <p className="muted" style={{ marginTop: 0 }}>The original project streamed through Kafka + Zookeeper, which needs always-on brokers - impossible on Vercel's serverless free tier. The product contract is now plain HTTPS, which every PSP and gateway can speak.</p>
          <p className="muted">Organisations that already run Kafka keep it: <code>streaming/kafka_bridge.py</code> consumes a topic and POSTs each message to <code>/api/v1/score</code> (with idempotency keys and retry), so Kafka becomes an optional <i>ingestion adapter</i> rather than a hard dependency. <code>docker compose -f streaming/docker-compose.yml up</code> starts a local broker for the demo.</p>
        </Card>
      </div>
    </div>
  );
}

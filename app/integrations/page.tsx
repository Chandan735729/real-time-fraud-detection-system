"use client";

import { useEffect, useMemo, useState } from "react";
import { api, useLive } from "@/components/live";
import { Badge, Card, useToast } from "@/components/ui";
import { ShapBars } from "@/components/charts";

type Meta = { baseUrl: string; store: string; model: string; demoApiKey: string | null; demoWebhookSecret: string | null; demoMode: { apiKey: boolean; razorpay: boolean; stripe: boolean } };
type ScoreResp = { id: string; decision: string; risk_score: number; model_probability: number; reasons: { code: string; text: string; direction: string }[]; rules_triggered: { id: string }[]; explanation?: { feature: string; value: number | null; contribution: number }[]; latency_ms: number; model_version: string; error?: { message: string; details?: string[] } };

const preset = (kind: "normal" | "suspicious" | "inr") => {
  const now = new Date().toISOString();
  const id = Math.random().toString(36).slice(2, 10);
  if (kind === "suspicious")
    return { transaction_id: `order_${id}`, timestamp: now, amount: 2499.0, currency: "USD", channel: "ecommerce", card: { id: `card_unknown_${id}`, network: "visa", type: "credit", country: "US" }, customer: { id: `cus_${id}`, email: "quickbuyer77@anonymous.com" }, recipient: { email: "drop.ship@protonmail.com", country: "NG" }, merchant: { id: "m_21", category: "gift_cards", country: "US" }, device: { id: `dev_${id}`, type: "desktop", ip: "41.58.12.9", user_agent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/90.0.4430.93 Safari/537.36", screen: "800x600" }, geo: { lat: 6.52, lon: 3.38, country: "NG", city: "Lagos" }, billing: { country: "US" } };
  if (kind === "inr")
    return { transaction_id: `upi_${id}`, timestamp: now, amount: 1499, currency: "INR", channel: "ecommerce", tz_offset_minutes: 330, card: { id: "card_priya_hdfc", network: "rupay", type: "debit", country: "IN" }, customer: { id: "cus_priya", email: "priya.sharma@gmail.com" }, merchant: { id: "m_swiggy", category: "restaurants", country: "IN" }, device: { id: "dev_priya_phone", type: "mobile", ip: "49.36.10.2", user_agent: "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36", screen: "2400x1080" }, geo: { lat: 19.07, lon: 72.87, country: "IN", city: "Mumbai" }, billing: { country: "IN" } };
  return { transaction_id: `order_${id}`, timestamp: now, amount: 42.5, currency: "USD", channel: "ecommerce", card: { id: "card_demo_alex", network: "mastercard", type: "debit", country: "US" }, customer: { id: "cus_alex", email: "alex.morgan@gmail.com" }, merchant: { id: "m_14", category: "grocery", country: "US" }, device: { id: "dev_alex_laptop", type: "desktop", ip: "73.12.9.20", user_agent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36", screen: "1920x1080" }, geo: { lat: 40.71, lon: -74.0, country: "US", city: "New York" }, billing: { country: "US" } };
};

export default function Integrations() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [tab, setTab] = useState<"console" | "quickstart" | "webhooks" | "retrain" | "reference">("console");
  const [body, setBody] = useState(() => JSON.stringify(preset("normal"), null, 2));
  const [res, setRes] = useState<{ status: number; data: ScoreResp } | null>(null);
  const [sending, setSending] = useState(false);
  const [hook, setHook] = useState<{ provider: string; out: unknown; status: number } | null>(null);
  const { toast, show } = useToast();
  const { refresh } = useLive();

  useEffect(() => { api<Meta>("/api/console/meta").then(setMeta).catch(() => {}); }, []);
  const base = meta?.baseUrl ?? "https://YOUR-APP.vercel.app";
  const key = meta?.demoApiKey ?? "YOUR_API_KEY";

  async function send() {
    setSending(true);
    try {
      const r = await fetch("/api/v1/score", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}`, "Idempotency-Key": crypto.randomUUID() }, body });
      setRes({ status: r.status, data: await r.json() });
      void refresh();
    } catch (e) {
      setRes({ status: 0, data: { error: { message: (e as Error).message } } as ScoreResp });
    } finally {
      setSending(false);
    }
  }
  async function sendHook(provider: "razorpay" | "stripe", profile: "normal" | "suspicious") {
    const r = await api<{ status: number; delivered: unknown; response: unknown }>("/api/console/webhook-test", { method: "POST", body: JSON.stringify({ provider, profile }) });
    setHook({ provider, out: r, status: r.status });
    void refresh();
  }

  const curl = useMemo(
    () => `curl -X POST ${base}/api/v1/score \\
  -H "Authorization: Bearer ${key}" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: order-10042" \\
  -d '${JSON.stringify(preset("normal"))}'`,
    [base, key],
  );

  const node = `// Node / Next.js - call BEFORE capturing the payment
const r = await fetch("${base}/api/v1/score", {
  method: "POST",
  headers: { Authorization: \`Bearer \${process.env.FRAUDSHIELD_KEY}\`, "Content-Type": "application/json", "Idempotency-Key": order.id },
  body: JSON.stringify({ amount: order.total, currency: order.currency, card: { id: card.fingerprint, network: card.brand, type: card.funding },
    customer: { id: user.id, email: user.email }, merchant: { category: "electronics" }, device: { id: deviceId, type: "mobile", ip }, geo: { lat, lon, country, city } }),
});
const { decision, risk_score, reasons } = await r.json();
if (decision === "DECLINE") return cancel(order);
if (decision === "REVIEW")  return requestStepUpAuth(order);   // 3-D Secure / OTP / manual review
return capture(order);`;

  const py = `import requests
r = requests.post("${base}/api/v1/score",
    headers={"Authorization": "Bearer ${key}", "Idempotency-Key": order_id},
    json={"amount": 129.99, "currency": "USD", "card": {"id": fingerprint, "network": "visa", "type": "credit"},
          "customer": {"email": email}, "device": {"id": device_id, "type": "mobile", "ip": ip}}, timeout=2)
d = r.json()   # d["decision"] in APPROVE | REVIEW | DECLINE`;

  const tabs: [typeof tab, string][] = [["console", "Test console"], ["quickstart", "Quickstart"], ["webhooks", "Razorpay & Stripe"], ["retrain", "Retraining"], ["reference", "API reference"]];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {toast}
      <div className="hero">
        <h2>Plug it into any payment flow</h2>
        <p>One HTTPS call before capture, or point your gateway's webhook at us. Works with Razorpay, Stripe, or your own switch - the contract is a single JSON document in, a decision + reasons out.</p>
        <div className="row-flex" style={{ marginTop: 12 }}>
          <span className="pill">Base URL <code>{base}</code></span>
          {!meta ? <span className="pill">Loading settings…</span> : meta.demoMode.apiKey ? <span className="pill sim">Demo API key active - set FRAUDSHIELD_API_KEYS in production</span> : <span className="pill live">Custom API keys configured</span>}
        </div>
      </div>

      <div className="tabs">
        {tabs.map(([k, l]) => (
          <button key={k} className={`tab ${tab === k ? "on" : ""}`} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === "console" && (
        <div className="grid g2">
          <Card title="Request" sub="POST /api/v1/score" right={
            <div className="row-flex">
              <button className="btn sm" onClick={() => setBody(JSON.stringify(preset("normal"), null, 2))}>Everyday</button>
              <button className="btn sm" onClick={() => setBody(JSON.stringify(preset("inr"), null, 2))}>₹ UPI/RuPay</button>
              <button className="btn sm danger" onClick={() => setBody(JSON.stringify(preset("suspicious"), null, 2))}>Suspicious</button>
            </div>
          }>
            <textarea rows={24} value={body} onChange={(e) => setBody(e.target.value)} spellCheck={false} />
            <div className="row-flex" style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={() => void send()} disabled={sending || !meta?.demoApiKey}>{sending ? "Scoring…" : "Send to /api/v1/score"}</button>
              {!meta?.demoApiKey && <span className="faint" style={{ fontSize: 12 }}>Console sending is disabled once you configure your own API keys - use curl.</span>}
            </div>
          </Card>
          <Card title="Response" sub={res ? `HTTP ${res.status}` : "send a request to see the decision"}>
            {!res && <div className="empty">Try the “Suspicious” preset, then check the Transactions page - it appears there instantly.</div>}
            {res?.data.error && (
              <div>
                <Badge kind="bad">{res.data.error.message}</Badge>
                {res.data.error.details?.map((x) => <div key={x} className="muted" style={{ fontSize: 13, marginTop: 4 }}>• {x}</div>)}
              </div>
            )}
            {res && !res.data.error && (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div className="row-flex">
                  <Badge kind={res.data.decision} />
                  <span style={{ fontSize: 28, fontWeight: 800 }}>{res.data.risk_score}</span>
                  <span className="faint">risk · ML {Math.round(res.data.model_probability * 100)}% · {res.data.latency_ms} ms · {res.data.model_version}</span>
                </div>
                <div>
                  {res.data.reasons.map((r, i) => (
                    <div key={i} className={`reason ${r.direction === "increases_risk" ? "up" : "down"}`}>
                      <span className="ic">{r.direction === "increases_risk" ? "▲" : "▼"}</span>
                      <span>{r.text}</span>
                    </div>
                  ))}
                </div>
                {res.data.explanation && <ShapBars rows={res.data.explanation.slice(0, 6).map((e) => ({ feature: e.feature, value: e.value, contrib: e.contribution }))} />}
                <details>
                  <summary className="muted" style={{ cursor: "pointer" }}>Raw JSON</summary>
                  <pre className="code" style={{ marginTop: 8, maxHeight: 300 }}>{JSON.stringify(res.data, null, 2)}</pre>
                </details>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === "quickstart" && (
        <div className="grid">
          <Card title="1 · curl"><pre className="code">{curl}</pre><button className="btn sm" style={{ marginTop: 8 }} onClick={() => { void navigator.clipboard.writeText(curl); show("Copied"); }}>Copy</button></Card>
          <Card title="2 · Node / Next.js checkout"><pre className="code">{node}</pre></Card>
          <Card title="3 · Python"><pre className="code">{py}</pre></Card>
          <Card title="Decision handling guide">
            <table className="tbl">
              <thead><tr><th>Decision</th><th>Meaning</th><th>Typical action in your payment flow</th></tr></thead>
              <tbody>
                <tr><td><Badge kind="APPROVE" /></td><td>Low risk</td><td>Capture the payment normally.</td></tr>
                <tr><td><Badge kind="REVIEW" /></td><td>Uncertain</td><td>Step-up: 3-D Secure / OTP, or hold capture and queue for an analyst (appears in Review queue).</td></tr>
                <tr><td><Badge kind="DECLINE" /></td><td>High risk or blocklisted</td><td>Cancel / refuse the payment; optionally notify the customer.</td></tr>
              </tbody>
            </table>
            <p className="faint" style={{ fontSize: 12.5, marginBottom: 0 }}>Fail-open vs fail-closed is your call: if this API times out (budget ~300 ms), most merchants approve low-value orders and review high-value ones.</p>
          </Card>
        </div>
      )}

      {tab === "webhooks" && (
        <div className="grid">
          <div className="grid g2">
            {(["razorpay", "stripe"] as const).map((p) => (
              <Card key={p} title={p === "razorpay" ? "Razorpay" : "Stripe"} sub={`POST ${base}/api/v1/webhooks/${p}`}>
                <ol className="muted" style={{ paddingLeft: 18, lineHeight: 1.75, marginTop: 0 }}>
                  {p === "razorpay" ? (
                    <>
                      <li>Dashboard → Settings → Webhooks → <b>Add new webhook</b>.</li>
                      <li>URL above · events: <code>payment.authorized</code>, <code>payment.captured</code>.</li>
                      <li>Set the secret you choose as env var <code>RAZORPAY_WEBHOOK_SECRET</code> on Vercel.</li>
                      <li>We verify <code>X-Razorpay-Signature</code> (HMAC-SHA256) and map paise→₹ automatically.</li>
                    </>
                  ) : (
                    <>
                      <li>Developers → Webhooks → <b>Add endpoint</b>.</li>
                      <li>URL above · events: <code>payment_intent.created</code>, <code>charge.succeeded</code>.</li>
                      <li>Copy the signing secret into <code>STRIPE_WEBHOOK_SECRET</code>.</li>
                      <li>We verify <code>Stripe-Signature</code> (5-min replay window) and map cents→dollars.</li>
                    </>
                  )}
                </ol>
                <div className="row-flex">
                  <button className="btn good sm" onClick={() => void sendHook(p, "normal")}>Send signed test · normal</button>
                  <button className="btn danger sm" onClick={() => void sendHook(p, "suspicious")}>Send signed test · suspicious</button>
                </div>
                {meta && (p === "razorpay" ? meta.demoMode.razorpay : meta.demoMode.stripe) && (
                  <p className="faint" style={{ fontSize: 12, marginBottom: 0 }}>Using the public demo secret <code>{meta.demoWebhookSecret}</code> - replace it before real use.</p>
                )}
              </Card>
            ))}
          </div>
          {hook && (
            <Card title={`Delivered ${hook.provider} webhook → HTTP ${hook.status}`} sub="signature verified, event mapped, transaction scored & stored">
              <pre className="code" style={{ maxHeight: 420 }}>{JSON.stringify(hook.out, null, 2)}</pre>
            </Card>
          )}
        </div>
      )}

      {tab === "retrain" && (
        <div className="grid g2">
          <Card title="Close the feedback loop">
            <ol className="muted" style={{ paddingLeft: 18, lineHeight: 1.8, marginTop: 0 }}>
              <li>Analysts click <b>Confirm fraud / Mark legitimate</b> in the Review queue, or your system posts chargebacks to <code>POST /api/v1/transactions/:id/feedback</code>.</li>
              <li>Download the training export: <a className="btn sm" href="/api/console/export">fraudshield_training_export.csv</a> - confirmed frauds, analyst-cleared payments, and payments older than the 30-day chargeback window (settled = genuine). Keep appending these files: the live store only holds recent activity.</li>
              <li>Train a candidate: <code>python ml/train.py --format fraudshield --data export.csv --out-dir candidate/</code> (needs ≥ 2,000 settled payments and ≥ 50 confirmed frauds).</li>
              <li>Check it: <code>npx tsx tests/parity-dir.ts candidate/</code> proves the TypeScript runtime matches the new model; compare its <code>metrics.json</code> with the live Model page.</li>
              <li>If it is better, copy it into <code>model/</code>, run <code>npm test</code>, commit, and Vercel redeploys with your own model.</li>
            </ol>
          </Card>
          <Card title="Why retrain on your own data?">
            <p className="muted" style={{ marginTop: 0 }}>The shipped model learns generic card-not-present fraud from a public dataset. Your customers, countries and products differ; fraud tactics also drift weekly. A model refreshed on your labelled outcomes is the single biggest accuracy lever - bigger than any threshold tweak.</p>
          </Card>
        </div>
      )}

      {tab === "reference" && (
        <div className="grid g2">
          <Card title="Request fields (JSON)">
            <table className="tbl">
              <thead><tr><th>Field</th><th>Req.</th><th>Notes</th></tr></thead>
              <tbody>
                {[
                  ["amount", "✓", "Major units, e.g. 129.99"],
                  ["currency", "", "ISO-4217, default USD (26 supported, converted to USD for the model)"],
                  ["card.id", "✓", "Stable card fingerprint/token. Never send the raw card number"],
                  ["card.network / type / country", "", "visa, mastercard, amex, discover, rupay… · debit/credit · ISO-2"],
                  ["customer.id / email", "", "Email domain risk + distinct-email tracking"],
                  ["recipient.email / country", "", "Shipping or beneficiary details"],
                  ["merchant.id / category / country", "", "e.g. gift_cards, electronics, grocery"],
                  ["device.id / type / ip", "", "type: mobile | desktop"],
                  ["device.user_agent", "", "Browser UA string; OS, browser, version and model are derived from it"],
                  ["device.os / browser / screen / model", "", 'Optional overrides, e.g. "Windows 10", "chrome 120.0", "1920x1080", "SM-G991B"'],
                  ["geo.lat / lon / country / city", "", "IP- or GPS-derived. Enables impossible-travel detection"],
                  ["billing.country", "", "Geo ↔ billing mismatch rule"],
                  ["timestamp / tz_offset_minutes", "", "ISO-8601 or unix; local clock for time-of-day features"],
                  ["transaction_id", "", "Generated if omitted. Use header Idempotency-Key for safe retries"],
                ].map(([f, r, n]) => (
                  <tr key={f}><td className="mono">{f}</td><td>{r}</td><td className="wrap muted">{n}</td></tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card title="Endpoints">
            <table className="tbl">
              <tbody>
                {[
                  ["POST", "/api/v1/score", "Score a payment (Bearer key)"],
                  ["GET", "/api/v1/transactions/:id", "Fetch a decision + case status"],
                  ["POST", "/api/v1/transactions/:id/feedback", '{"label":"fraud"|"legit"} - chargebacks / outcomes'],
                  ["POST", "/api/v1/webhooks/razorpay", "Signed Razorpay events"],
                  ["POST", "/api/v1/webhooks/stripe", "Signed Stripe events"],
                  ["GET", "/api/v1/health", "Liveness + model version"],
                ].map(([m, p, d]) => (
                  <tr key={p}><td><Badge kind="info">{m}</Badge></td><td className="mono">{p}</td><td className="wrap muted">{d}</td></tr>
                ))}
              </tbody>
            </table>
            <p className="faint" style={{ fontSize: 12.5 }}>Errors: 401 bad key · 413 too large · 422 validation (with <code>details[]</code>) · 429 rate-limited (600/min/key). Responses are never cached; scoring is idempotent per <code>Idempotency-Key</code>.</p>
          </Card>
        </div>
      )}
    </div>
  );
}

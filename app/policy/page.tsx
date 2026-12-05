"use client";

import { useEffect, useState } from "react";
import type { Policy } from "@/lib/types";
import { api } from "@/components/live";
import { Card, Switch, useToast } from "@/components/ui";

const lines = (a: string[]) => a.join("\n");
const parse = (s: string) => s.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);

export default function PolicyPage() {
  const [p, setP] = useState<Policy | null>(null);
  const [lists, setLists] = useState({ cards: "", emails: "", ips: "", devices: "", allowCards: "", allowCustomers: "", countries: "", categories: "" });
  const [dirty, setDirty] = useState(false);
  const { toast, show } = useToast();

  const load = async () => {
    const r = await api<{ policy: Policy }>("/api/console/policy");
    setP(r.policy);
    setLists({
      cards: lines(r.policy.blocklist.cards), emails: lines(r.policy.blocklist.emails), ips: lines(r.policy.blocklist.ips), devices: lines(r.policy.blocklist.devices),
      allowCards: lines(r.policy.allowlist.cards), allowCustomers: lines(r.policy.allowlist.customers),
      countries: r.policy.highRiskCountries.join(", "), categories: r.policy.highRiskCategories.join(", "),
    });
    setDirty(false);
  };
  useEffect(() => { void load(); }, []);

  if (!p) return <div className="empty">Loading policy…</div>;
  const upd = (fn: (x: Policy) => void) => {
    const n = structuredClone(p);
    fn(n);
    setP(n);
    setDirty(true);
  };

  async function save() {
    try {
      const body = {
        thresholds: p!.thresholds,
        rules: p!.rules,
        highRiskCountries: parse(lists.countries),
        highRiskCategories: parse(lists.categories),
        blocklist: { cards: parse(lists.cards), emails: parse(lists.emails), ips: parse(lists.ips), devices: parse(lists.devices) },
        allowlist: { cards: parse(lists.allowCards), customers: parse(lists.allowCustomers) },
      };
      await api("/api/console/policy", { method: "PUT", body: JSON.stringify(body) });
      window.dispatchEvent(new Event("policy-updated"));
      await load();
      show("Policy saved - new decisions use it immediately");
    } catch (e) {
      show((e as Error).message);
    }
  }
  async function reset() {
    await api("/api/console/policy", { method: "PUT", body: JSON.stringify({ reset: true }) });
    window.dispatchEvent(new Event("policy-updated"));
    await load();
    show("Restored defaults");
  }

  const T = p.thresholds;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {toast}
      <div className="card card-b row-flex">
        <div>
          <b>Policy v{p.version}</b>
          <div className="faint" style={{ fontSize: 12 }}>Changes apply to the very next transaction - no redeploy. Every decision records the policy version that produced it.</div>
        </div>
        <span className="sp" />
        <button className="btn ghost" onClick={() => void reset()}>Restore defaults</button>
        <button className="btn primary" disabled={!dirty} onClick={() => void save()}>Save policy</button>
      </div>

      <Card title="Decision thresholds" sub="on the combined risk probability (model ⊕ rules)">
        <div className="grid g2">
          <div>
            <label className="f">Review at ≥ <b style={{ color: "var(--warn)" }}>{Math.round(T.review * 100)}</b> risk</label>
            <input type="range" min={1} max={90} value={Math.round(T.review * 100)} onChange={(e) => upd((x) => { x.thresholds.review = Math.min(Number(e.target.value) / 100, x.thresholds.decline - 0.01); })} />
            <div className="faint" style={{ fontSize: 12 }}>Lower = more manual reviews, fewer missed frauds.</div>
          </div>
          <div>
            <label className="f">Decline at ≥ <b style={{ color: "var(--bad)" }}>{Math.round(T.decline * 100)}</b> risk</label>
            <input type="range" min={5} max={99} value={Math.round(T.decline * 100)} onChange={(e) => upd((x) => { x.thresholds.decline = Math.max(Number(e.target.value) / 100, x.thresholds.review + 0.01); })} />
            <div className="faint" style={{ fontSize: 12 }}>Lower = more automatic declines, more genuine customers blocked.</div>
          </div>
        </div>
        <div style={{ marginTop: 14, height: 10, borderRadius: 6, overflow: "hidden", display: "flex" }}>
          <div style={{ width: `${T.review * 100}%`, background: "var(--ok)" }} />
          <div style={{ width: `${(T.decline - T.review) * 100}%`, background: "var(--warn)" }} />
          <div style={{ flex: 1, background: "var(--bad)" }} />
        </div>
      </Card>

      <Card title="Rules" sub="each triggered rule adds independent evidence: risk = 1 − (1 − p_model) × Π(1 − weight). Rules real data could test carry weights fitted by ml/calibrate_engine.py; a weight of 0 means the model already covers that signal better.">
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {p.rules.map((r, i) => (
            <div key={r.id} className="card" style={{ padding: 14, background: "var(--bg2)", opacity: r.enabled ? 1 : 0.55 }}>
              <div className="row-flex" style={{ alignItems: "flex-start" }}>
                <Switch on={r.enabled} onChange={(v) => upd((x) => { x.rules[i].enabled = v; })} />
                <div style={{ flex: 1, minWidth: 240 }}>
                  <b>{r.name}</b> <span className="mono faint" style={{ fontSize: 11 }}>{r.id}</span>{" "}
                  {r.calibrated ? (
                    <span className="badge ok" title="Weight fitted on real labelled transactions by ml/calibrate_engine.py">fitted on real data</span>
                  ) : (
                    <span className="badge mute" title="Real data could not test this rule; weight is a domain-knowledge default - recalibrate with your own labels">domain default</span>
                  )}
                  <div className="muted" style={{ fontSize: 12.5 }}>{r.description}</div>
                </div>
                <div style={{ width: 200 }}>
                  <label className="f">Weight +{Math.round(r.weight * 100)}%</label>
                  <input type="range" min={0} max={95} value={Math.round(r.weight * 100)} onChange={(e) => upd((x) => { x.rules[i].weight = Number(e.target.value) / 100; })} />
                </div>
                {Object.entries(r.params).map(([k, v]) => (
                  <div key={k} style={{ width: 120 }}>
                    <label className="f">{k}</label>
                    <input type="number" value={v} onChange={(e) => upd((x) => { x.rules[i].params[k] = Number(e.target.value); })} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="grid g2">
        <Card title="Watch-lists" sub="comma or new-line separated">
          <label className="f">High-risk countries (ISO-2)</label>
          <input type="text" value={lists.countries} onChange={(e) => { setLists({ ...lists, countries: e.target.value }); setDirty(true); }} />
          <label className="f" style={{ marginTop: 12 }}>High-risk merchant categories</label>
          <input type="text" value={lists.categories} onChange={(e) => { setLists({ ...lists, categories: e.target.value }); setDirty(true); }} />
        </Card>
        <Card title="Allowlist" sub="always approved (still scored & logged)">
          <label className="f">Card IDs</label>
          <textarea rows={2} value={lists.allowCards} onChange={(e) => { setLists({ ...lists, allowCards: e.target.value }); setDirty(true); }} />
          <label className="f" style={{ marginTop: 12 }}>Customer IDs</label>
          <textarea rows={2} value={lists.allowCustomers} onChange={(e) => { setLists({ ...lists, allowCustomers: e.target.value }); setDirty(true); }} />
        </Card>
      </div>
      <Card title="Blocklist" sub="always declined - overrides model and rules">
        <div className="grid g2">
          {(["cards", "emails", "ips", "devices"] as const).map((k) => (
            <div key={k}>
              <label className="f">{k}</label>
              <textarea rows={2} value={lists[k]} onChange={(e) => { setLists({ ...lists, [k]: e.target.value }); setDirty(true); }} />
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

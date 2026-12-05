"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";

function LoginForm() {
  const next = useSearchParams().get("next") || "/";
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ user, password }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return setErr(d?.error?.message ?? `Sign-in failed (${r.status})`);
    // only same-site relative paths, never an absolute URL from the query string
    window.location.href = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 16 }}>
      <form onSubmit={submit} className="card" style={{ width: "min(380px, 100%)", padding: 24, display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="brand" style={{ padding: 0 }}>
          <div className="brand-logo">F</div>
          <div>
            <b>FraudShield</b>
            <small>analyst console</small>
          </div>
        </div>
        <label className="f">Name (shown on case notes)</label>
        <input type="text" value={user} onChange={(e) => setUser(e.target.value)} placeholder="analyst" autoComplete="username" />
        <label className="f">Console password</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required
          style={{ background: "var(--bg2)", border: "1px solid var(--line2)", borderRadius: 9, padding: "8px 11px", color: "var(--text)" }} />
        {err && <div style={{ color: "var(--bad)", fontSize: 13 }}>{err}</div>}
        <button className="btn primary" disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</button>
      </form>
    </div>
  );
}

export default function Login() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}

"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useLive } from "./live";

export function Badge({ kind, children }: { kind: string; children?: ReactNode }) {
  return <span className={`badge ${kind}`}>{children ?? kind}</span>;
}

export function Card({ title, sub, right, children, pad = true, className = "" }: { title?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; pad?: boolean; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || right) && (
        <div className="card-h">
          <h3>{title}</h3>
          {sub && <span className="sub">{sub}</span>}
          <span className="sp" />
          {right}
        </div>
      )}
      <div className={pad ? "card-b" : ""} style={!pad && title ? { paddingTop: 10 } : undefined}>
        {children}
      </div>
    </section>
  );
}

export function Kpi({ label, value, detail, tone, icon }: { label: string; value: ReactNode; detail?: ReactNode; tone?: "ok" | "warn" | "bad"; icon?: ReactNode }) {
  return (
    <div className={`card kpi ${tone ?? ""}`}>
      <div className="l">
        {icon}
        {label}
      </div>
      <div className="v">{value}</div>
      {detail && <div className="d">{detail}</div>}
    </div>
  );
}

export function Risk({ score }: { score: number }) {
  const { thresholds } = useLive();
  const color = score >= thresholds.decline * 100 ? "var(--bad)" : score >= thresholds.review * 100 ? "var(--warn)" : "var(--ok)";
  return (
    <span className="risk" style={{ color }}>
      {String(score).padStart(2, "0")}
      <i>
        <b style={{ width: `${Math.min(100, score)}%`, background: color }} />
      </i>
    </span>
  );
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" className={`switch ${on ? "on" : ""}`} onClick={() => onChange(!on)} aria-pressed={on} />;
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-h">
          <h3 style={{ fontSize: 15 }}>{title}</h3>
          <span className="sp" />
          <button className="btn sm ghost" onClick={onClose}>
            Close ✕
          </button>
        </div>
        <div className="drawer-b">{children}</div>
      </aside>
    </>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2600);
    return () => clearTimeout(t);
  }, [msg]);
  return { toast: msg ? <div className="toast">{msg}</div> : null, show: setMsg };
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

// ---------- icons (stroke, 18px) ----------
const I = ({ d, children }: { d?: string; children?: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    {d ? <path d={d} /> : children}
  </svg>
);
export const Icons = {
  overview: <I><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></I>,
  txns: <I><path d="M4 6h16M4 12h16M4 18h10" /></I>,
  cases: <I><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9" /></I>,
  policy: <I><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></I>,
  model: <I><path d="M12 3v3M12 18v3M3 12h3M18 12h3" /><rect x="7" y="7" width="10" height="10" rx="2" /><path d="M10 11h4M10 14h2" /></I>,
  api: <I><path d="M8 9l-4 3 4 3M16 9l4 3-4 3M13.5 6l-3 12" /></I>,
  arch: <I><rect x="3" y="3" width="6" height="6" rx="1.2" /><rect x="15" y="3" width="6" height="6" rx="1.2" /><rect x="9" y="15" width="6" height="6" rx="1.2" /><path d="M6 9v3h12V9M12 12v3" /></I>,
  play: <I d="M6 4l14 8-14 8z" />,
  pause: <I><path d="M8 5v14M16 5v14" /></I>,
  bolt: <I d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  shield: <I d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  clock: <I><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I>,
  dollar: <I><path d="M12 3v18M16.5 7.5C16 6 14.3 5 12 5c-2.6 0-4.5 1.2-4.5 3s1.7 2.6 4.5 3 4.5 1.2 4.5 3-1.9 3-4.5 3c-2.3 0-4.2-1-4.7-2.7" /></I>,
};

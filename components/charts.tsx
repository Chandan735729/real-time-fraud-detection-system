"use client";

import { useState } from "react";

// Small dependency-free SVG charts. Colours follow the decision palette.
export const C = { approve: "#34d399", review: "#fbbf24", decline: "#f87171", fraud: "#f87171", legit: "#60a5fa", accent: "#7c8cff", grid: "#1e293b", axis: "#5b667c" };

const nice = (v: number) => {
  if (v <= 4) return Math.max(1, Math.ceil(v));
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
};

export function StackedBars({ data, height = 190 }: { data: { t: number; approve: number; review: number; decline: number }[]; height?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 720;
  const H = height;
  const pad = { l: 34, r: 8, t: 8, b: 22 };
  const max = nice(Math.max(1, ...data.map((d) => d.approve + d.review + d.decline)));
  const bw = (W - pad.l - pad.r) / data.length;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }} onMouseLeave={() => setHover(null)}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke={C.grid} />
            <text x={pad.l - 6} y={y(max * f) + 3} textAnchor="end" fontSize="10" fill={C.axis}>
              {Math.round(max * f)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = pad.l + i * bw + 2;
          const w = bw - 4;
          let acc = 0;
          const seg = (v: number, color: string) => {
            const y1 = y(acc + v);
            const h = y(acc) - y1;
            acc += v;
            return h > 0 ? <rect key={color} x={x} y={y1} width={w} height={h} fill={color} rx={1.5} opacity={hover === null || hover === i ? 1 : 0.45} /> : null;
          };
          const hr = new Date(d.t).getHours();
          return (
            <g key={d.t} onMouseEnter={() => setHover(i)}>
              <rect x={x - 2} y={pad.t} width={bw} height={H - pad.t - pad.b} fill="transparent" />
              {seg(d.approve, C.approve)}
              {seg(d.review, C.review)}
              {seg(d.decline, C.decline)}
              {i % 3 === 0 && (
                <text x={x + w / 2} y={H - 6} textAnchor="middle" fontSize="10" fill={C.axis}>
                  {String(hr).padStart(2, "0")}:00
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div style={{ position: "absolute", top: 4, right: 8, background: "var(--panel2)", border: "1px solid var(--line2)", borderRadius: 8, padding: "6px 10px", fontSize: 12 }}>
          <b>{new Date(data[hover].t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</b> · <span style={{ color: C.approve }}>{data[hover].approve} approve</span> · <span style={{ color: C.review }}>{data[hover].review} review</span> · <span style={{ color: C.decline }}>{data[hover].decline} decline</span>
        </div>
      )}
      <Legend items={[["Approve", C.approve], ["Review", C.review], ["Decline", C.decline]]} />
    </div>
  );
}

export function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="row-flex" style={{ gap: 16, marginTop: 6, fontSize: 12, color: "var(--muted)" }}>
      {items.map(([l, c]) => (
        <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <i style={{ width: 9, height: 9, borderRadius: 3, background: c, display: "inline-block" }} />
          {l}
        </span>
      ))}
    </div>
  );
}

/** Two-class histogram over a 0-1 or 0-100 axis. */
export function Histogram({ bins, a, b, labels, xLabel, height = 170, log = true }: { bins: number[]; a: number[]; b: number[]; labels: [string, string]; xLabel: string; height?: number; log?: boolean }) {
  const W = 520;
  const H = height;
  const pad = { l: 8, r: 8, t: 8, b: 26 };
  const f = (v: number) => (log ? Math.log10(v + 1) : v);
  const max = Math.max(1, ...a.map(f), ...b.map(f));
  const n = a.length;
  const bw = (W - pad.l - pad.r) / n;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - f(v) / max);
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
        <line x1={pad.l} x2={W - pad.r} y1={H - pad.b} y2={H - pad.b} stroke={C.grid} />
        {a.map((v, i) => (
          <g key={i}>
            <rect x={pad.l + i * bw + 1} y={y(v)} width={bw - 2} height={Math.max(0, H - pad.b - y(v))} fill={C.legit} opacity={0.75} rx={1.5} />
            <rect x={pad.l + i * bw + 1} y={y(b[i])} width={bw - 2} height={Math.max(0, H - pad.b - y(b[i]))} fill={C.fraud} opacity={0.8} rx={1.5} />
          </g>
        ))}
        {[0, 0.25, 0.5, 0.75, 1].map((p) => (
          <text key={p} x={pad.l + p * (W - pad.l - pad.r)} y={H - 8} textAnchor={p === 0 ? "start" : p === 1 ? "end" : "middle"} fontSize="10" fill={C.axis}>
            {(bins[0] + p * (bins[bins.length - 1] - bins[0])).toFixed(bins[bins.length - 1] <= 1 ? 2 : 0)}
          </text>
        ))}
      </svg>
      <div className="row-flex" style={{ justifyContent: "space-between", marginTop: 2 }}>
        <Legend items={[[labels[0], C.legit], [labels[1], C.fraud]]} />
        <span className="faint" style={{ fontSize: 11 }}>
          {xLabel}
          {log ? " · log scale" : ""}
        </span>
      </div>
    </div>
  );
}

export function HBars({ rows, color = C.accent, fmt = (v: number) => String(v) }: { rows: { label: string; value: number; sub?: string }[]; color?: string; fmt?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
      {rows.map((r) => (
        <div key={r.label}>
          <div className="row-flex" style={{ justifyContent: "space-between", fontSize: 12.5, marginBottom: 3, gap: 8 }}>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "78%" }} title={r.label}>
              {r.label}
            </span>
            <span className="muted mono">{fmt(r.value)}</span>
          </div>
          <div style={{ height: 6, background: "var(--line)", borderRadius: 4, overflow: "hidden" }}>
            <div style={{ width: `${(r.value / max) * 100}%`, height: "100%", background: color, borderRadius: 4 }} />
          </div>
          {r.sub && <div className="faint" style={{ fontSize: 11, marginTop: 2 }}>{r.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export function Curve({ x, y, xLabel, yLabel, diagonal = false, height = 220, area = true }: { x: number[]; y: number[]; xLabel: string; yLabel: string; diagonal?: boolean; height?: number; area?: boolean }) {
  const W = 360;
  const H = height;
  const pad = { l: 34, r: 10, t: 10, b: 30 };
  const px = (v: number) => pad.l + v * (W - pad.l - pad.r);
  const py = (v: number) => pad.t + (1 - v) * (H - pad.t - pad.b);
  const pts = x.map((v, i) => `${px(v)},${py(y[i])}`);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }}>
      {[0, 0.25, 0.5, 0.75, 1].map((f) => (
        <g key={f}>
          <line x1={px(0)} x2={px(1)} y1={py(f)} y2={py(f)} stroke={C.grid} />
          <line y1={py(0)} y2={py(1)} x1={px(f)} x2={px(f)} stroke={C.grid} />
          <text x={px(0) - 5} y={py(f) + 3} textAnchor="end" fontSize="9.5" fill={C.axis}>{f}</text>
          <text x={px(f)} y={H - 16} textAnchor="middle" fontSize="9.5" fill={C.axis}>{f}</text>
        </g>
      ))}
      {diagonal && <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} stroke={C.axis} strokeDasharray="4 4" />}
      {area && <polygon points={`${px(x[0])},${py(0)} ${pts.join(" ")} ${px(x[x.length - 1])},${py(0)}`} fill={C.accent} opacity={0.12} />}
      <polyline points={pts.join(" ")} fill="none" stroke={C.accent} strokeWidth={2} strokeLinejoin="round" />
      <text x={px(0.5)} y={H - 3} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{xLabel}</text>
      <text x={10} y={py(0.5)} transform={`rotate(-90 10 ${py(0.5)})`} textAnchor="middle" fontSize="10.5" fill="var(--muted)">{yLabel}</text>
    </svg>
  );
}

/** SHAP-style signed contribution bars (log-odds). */
export function ShapBars({ rows }: { rows: { feature: string; value: number | null; contrib: number }[] }) {
  const max = Math.max(0.1, ...rows.map((r) => Math.abs(r.contrib)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {rows.map((r) => (
        <div key={r.feature} style={{ display: "grid", gridTemplateColumns: "150px 1fr 54px", gap: 8, alignItems: "center", fontSize: 12.5 }}>
          <span className="mono muted" style={{ overflow: "hidden", textOverflow: "ellipsis" }} title={r.feature}>
            {r.feature}
            {r.value !== null && <span className="faint"> = {Number.isInteger(r.value) ? r.value : r.value.toFixed(2)}</span>}
          </span>
          <div style={{ position: "relative", height: 14 }}>
            <div style={{ position: "absolute", left: "50%", top: 0, bottom: 0, width: 1, background: "var(--line2)" }} />
            <div
              style={{
                position: "absolute",
                top: 2,
                height: 10,
                borderRadius: 3,
                background: r.contrib > 0 ? C.decline : C.approve,
                left: r.contrib > 0 ? "50%" : `${50 - (Math.abs(r.contrib) / max) * 50}%`,
                width: `${(Math.abs(r.contrib) / max) * 50}%`,
              }}
            />
          </div>
          <span className="mono" style={{ textAlign: "right", color: r.contrib > 0 ? C.decline : C.approve }}>
            {r.contrib > 0 ? "+" : ""}
            {r.contrib.toFixed(2)}
          </span>
        </div>
      ))}
    </div>
  );
}

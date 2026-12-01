"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TxnSummary } from "@/lib/summary";
import type { Policy } from "@/lib/types";
import type { Scenario } from "@/lib/sim/scenarios";

export type Stats = {
  generatedAt: number;
  store: "memory" | "upstash";
  totals: { count: number; approve: number; review: number; decline: number; amountUsd: number; declinedUsd: number; reviewUsd: number };
  rates: { approval: number; review: number; decline: number };
  truth: { known: number; fraud: number; caught: number; missed: number; falsePositives: number; legit: number; savedUsd: number; missedUsd: number; flaggedLegitUsd: number; recall: number | null; precision: number | null; falsePositiveRate: number | null };
  latency: { avg: number; p50: number; p95: number; p99: number };
  tps: number;
  openCases: number;
  series: { t: number; approve: number; review: number; decline: number }[];
  histogram: { from: number; to: number; legit: number; fraud: number; unknown: number }[];
  topReasons: { code: string; text: string; count: number }[];
  categories: { name: string; total: number; flagged: number }[];
};

interface Live {
  stats: Stats | null;
  feed: TxnSummary[];
  fresh: Set<string>;
  thresholds: { review: number; decline: number };
  running: boolean;
  setRunning: (v: boolean) => void;
  scenario: Scenario;
  setScenario: (s: Scenario) => void;
  rate: number;
  setRate: (n: number) => void;
  fire: (scenario?: Scenario, count?: number) => Promise<TxnSummary[]>;
  refresh: () => Promise<void>;
  reset: () => Promise<void>;
  loading: boolean;
  error: string | null;
  sent: number;
}

const Ctx = createContext<Live | null>(null);
export const useLive = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error("LiveProvider missing");
  return c;
};

export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`);
  return data as T;
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [feed, setFeed] = useState<TxnSummary[]>([]);
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [thresholds, setThr] = useState({ review: 0.1, decline: 0.46 });
  const [running, setRunning] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("mixed");
  const [rate, setRate] = useState(2);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(0);
  const seen = useRef<Set<string>>(new Set());
  const busy = useRef(false);

  const merge = useCallback((items: TxnSummary[], markFresh: boolean) => {
    setFeed((prev) => {
      const map = new Map(prev.map((x) => [x.id, x]));
      const newIds: string[] = [];
      for (const it of items) {
        if (!map.has(it.id) && !seen.current.has(it.id)) newIds.push(it.id);
        map.set(it.id, it);
        seen.current.add(it.id);
      }
      if (markFresh && newIds.length) {
        setFresh(new Set(newIds));
        setTimeout(() => setFresh(new Set()), 900);
      }
      return [...map.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 400);
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [s, t] = await Promise.all([api<Stats>("/api/console/stats"), api<{ items: TxnSummary[] }>("/api/console/transactions?limit=300")]);
      setStats(s);
      merge(t.items, seen.current.size > 0);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [merge]);

  useEffect(() => {
    const load = () => api<{ policy: Policy }>("/api/console/policy").then((p) => setThr(p.policy.thresholds)).catch(() => {});
    void load();
    window.addEventListener("policy-updated", load);
    return () => window.removeEventListener("policy-updated", load);
  }, []);

  useEffect(() => {
    void refresh();
    const id = setInterval(() => void refresh(), 2500);
    return () => clearInterval(id);
  }, [refresh]);

  const fire = useCallback(
    async (sc?: Scenario, count = 1) => {
      const r = await api<{ items: TxnSummary[] }>("/api/console/simulate", { method: "POST", body: JSON.stringify({ scenario: sc ?? scenario, count }) });
      merge(r.items, true);
      setSent((n) => n + r.items.length);
      return r.items;
    },
    [scenario, merge],
  );

  // auto-stream: `rate` events per second, batched into one request per tick
  useEffect(() => {
    if (!running) return;
    const tick = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        await fire(undefined, Math.max(1, Math.round(rate)));
        void refresh();
      } catch (e) {
        const msg = (e as Error).message;
        setError(msg);
        if (/budget|rate/i.test(msg)) setRunning(false); // stop hammering a quota-limited demo
      } finally {
        busy.current = false;
      }
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [running, rate, fire, refresh]);

  const reset = useCallback(async () => {
    setRunning(false);
    await api("/api/console/reset", { method: "POST", body: "{}" });
    seen.current = new Set();
    setFeed([]);
    setSent(0);
    await refresh();
  }, [refresh]);

  const value = useMemo<Live>(
    () => ({ stats, feed, fresh, thresholds, running, setRunning, scenario, setScenario, rate, setRate, fire, refresh, reset, loading, error, sent }),
    [stats, feed, fresh, thresholds, running, scenario, rate, fire, refresh, reset, loading, error, sent],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

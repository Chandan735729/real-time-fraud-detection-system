import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";

export const DEMO_API_KEY = "fs_test_demo_key_9f3a1c";
export const DEMO_WEBHOOK_SECRET = "whsec_demo_fraudshield";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function apiError(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return json({ error: { code, message, ...extra } }, status);
}

function apiKeys(): string[] {
  const env = (process.env.FRAUDSHIELD_API_KEYS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return env.length ? env : [DEMO_API_KEY];
}
export const usingDemoKey = () => !(process.env.FRAUDSHIELD_API_KEYS ?? "").trim();

const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function authenticate(req: Request): { ok: true; key: string } | { ok: false; res: NextResponse } {
  const h = req.headers.get("authorization");
  const key = (h?.startsWith("Bearer ") ? h.slice(7) : req.headers.get("x-api-key") ?? "").trim();
  if (!key) return { ok: false, res: apiError(401, "missing_api_key", "Provide your key as `Authorization: Bearer <key>`") };
  if (!apiKeys().some((k) => safeEq(k, key))) return { ok: false, res: apiError(401, "invalid_api_key", "API key not recognised") };
  return { ok: true, key };
}

// ---- tiny sliding-window rate limiter (per instance) ----
const buckets = new Map<string, number[]>();
export function rateLimit(id: string, limit = 600, windowMs = 60_000): { ok: boolean; remaining: number; resetMs: number } {
  const now = Date.now();
  const arr = (buckets.get(id) ?? []).filter((t) => now - t < windowMs);
  if (arr.length >= limit) {
    buckets.set(id, arr);
    return { ok: false, remaining: 0, resetMs: windowMs - (now - arr[0]) };
  }
  arr.push(now);
  buckets.set(id, arr);
  if (buckets.size > 5000) buckets.clear();
  return { ok: true, remaining: limit - arr.length, resetMs: windowMs };
}

/** CSRF-style guard for dashboard mutations: only same-origin browser calls. */
export function sameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin" || site === "none";
  const origin = req.headers.get("origin");
  if (!origin) return true; // curl / server-side
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

export async function readJson(req: Request, maxBytes = 64_000): Promise<{ ok: true; body: unknown; raw: string } | { ok: false; res: NextResponse }> {
  const raw = await req.text();
  if (raw.length > maxBytes) return { ok: false, res: apiError(413, "payload_too_large", `Body exceeds ${maxBytes} bytes`) };
  try {
    return { ok: true, body: raw ? JSON.parse(raw) : {}, raw };
  } catch {
    return { ok: false, res: apiError(400, "invalid_json", "Body is not valid JSON") };
  }
}

/** Public shape of a scoring result (what an integrator receives). */
export function publicResult(rec: { id: string; result: import("@/lib/types").ScoreResult }, replayed = false, explain = true) {
  const r = rec.result;
  return {
    id: rec.id,
    decision: r.decision,
    risk_score: r.riskScore,
    model_probability: r.modelProbability,
    reasons: r.reasons.map((x) => ({ code: x.code, kind: x.kind, direction: x.direction, text: x.text, impact: x.impact })),
    rules_triggered: r.rules.map((x) => ({ id: x.id, name: x.name, weight: x.weight, message: x.message })),
    ...(explain ? { explanation: r.contributions.map((c) => ({ feature: c.feature, value: c.value, contribution: c.contrib })) } : {}),
    list_match: r.listMatch ?? null,
    degraded: r.degraded ?? false,
    latency_ms: r.latencyMs,
    model_version: r.modelVersion,
    policy_version: r.policyVersion,
    replayed,
  };
}

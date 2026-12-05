// Durable store on Upstash Redis (free tier) via its REST API - no SDK, just fetch.
// Enable by setting UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN
// (or KV_REST_API_URL / KV_REST_API_TOKEN from the Vercel Marketplace integration).

import type { CardProfile, Policy, TxnRecord } from "@/lib/types";
import { defaultPolicy } from "@/lib/engine/rules";
import type { Store } from "./types";

type Cmd = (string | number)[];

const PROFILE_TTL = 60 * 60 * 24 * 14;
const REC_TTL = 60 * 60 * 24 * 30;
const LIST_KEEP = 3000;

export class UpstashStore implements Store {
  readonly kind = "upstash" as const;
  constructor(private url: string, private token: string, private ns = "fs") {}

  private async pipe(cmds: Cmd[]): Promise<unknown[]> {
    const res = await fetch(`${this.url}/pipeline`, {
      // hard deadline so a slow store cannot stall a payment decision (the engine then degrades gracefully)
      signal: AbortSignal.timeout(Number(process.env.STORE_TIMEOUT_MS ?? 1500)),
      method: "POST",
      headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Upstash ${res.status}`);
    const arr = (await res.json()) as { result?: unknown; error?: string }[];
    return arr.map((x) => {
      if (x.error) throw new Error(`Upstash: ${x.error}`);
      return x.result;
    });
  }
  private k = (s: string) => `${this.ns}:${s}`;

  async getProfile(cardId: string) {
    const [r] = await this.pipe([["GET", this.k(`prof:${cardId}`)]]);
    return r ? (JSON.parse(r as string) as CardProfile) : null;
  }
  async putProfile(cardId: string, p: CardProfile) {
    await this.pipe([["SET", this.k(`prof:${cardId}`), JSON.stringify(p), "EX", PROFILE_TTL]]);
  }
  async saveRecord(rec: TxnRecord) {
    const exists = (await this.pipe([["EXISTS", this.k(`rec:${rec.id}`)]]))[0] === 1;
    const cmds: Cmd[] = [["SET", this.k(`rec:${rec.id}`), JSON.stringify(rec), "EX", REC_TTL]];
    if (!exists) {
      cmds.push(["LPUSH", this.k("recs"), rec.id], ["LTRIM", this.k("recs"), 0, LIST_KEEP - 1]);
    }
    await this.pipe(cmds);
  }
  async getRecord(id: string) {
    const [r] = await this.pipe([["GET", this.k(`rec:${id}`)]]);
    return r ? (JSON.parse(r as string) as TxnRecord) : null;
  }
  async listRecords(limit: number) {
    const [ids] = (await this.pipe([["LRANGE", this.k("recs"), 0, limit - 1]])) as [string[]];
    if (!ids?.length) return [];
    const [vals] = (await this.pipe([["MGET", ...ids.map((i) => this.k(`rec:${i}`))]])) as [(string | null)[]];
    return vals.filter(Boolean).map((v) => JSON.parse(v as string) as TxnRecord);
  }
  private policyCache: { at: number; p: Policy } | null = null;
  async getPolicy() {
    // short in-process cache: saves one network round-trip per scored transaction; edits propagate within 3 s
    if (this.policyCache && Date.now() - this.policyCache.at < 3000) return structuredClone(this.policyCache.p);
    const [r] = await this.pipe([["GET", this.k("policy")]]);
    let p: Policy;
    if (r) p = JSON.parse(r as string) as Policy;
    else {
      p = defaultPolicy();
      await this.setPolicy(p);
    }
    this.policyCache = { at: Date.now(), p };
    return structuredClone(p);
  }
  async setPolicy(p: Policy) {
    await this.pipe([["SET", this.k("policy"), JSON.stringify(p)]]);
    this.policyCache = { at: Date.now(), p };
  }
  async getIdempotent(key: string) {
    const [r] = await this.pipe([["GET", this.k(`idem:${key}`)]]);
    return (r as string) ?? null;
  }
  async setIdempotent(key: string, id: string) {
    await this.pipe([["SET", this.k(`idem:${key}`), id, "EX", 86400]]);
  }
  async getMeta(key: string) {
    const [r] = await this.pipe([["GET", this.k(`meta:${key}`)]]);
    return (r as string) ?? null;
  }
  async setMeta(key: string, v: string) {
    await this.pipe([["SET", this.k(`meta:${key}`), v]]);
  }
  async getJsonMany<T>(keys: string[]) {
    if (!keys.length) return [];
    const [vals] = (await this.pipe([["MGET", ...keys.map((k) => this.k(`doc:${k}`))]])) as [(string | null)[]];
    return vals.map((v) => (v ? (JSON.parse(v) as T) : null));
  }
  async setJsonMany(entries: [string, unknown][], ttlSec: number) {
    if (!entries.length) return;
    await this.pipe(entries.map(([k, v]) => ["SET", this.k(`doc:${k}`), JSON.stringify(v), "EX", ttlSec]));
  }
  async incr(key: string, by: number, ttlSec: number) {
    const [v] = await this.pipe([["INCRBY", this.k(`q:${key}`), by], ["EXPIRE", this.k(`q:${key}`), ttlSec]]);
    return Number(v);
  }
  async reset() {
    this.policyCache = null;
    // namespaced scan-delete (demo only)
    let cursor = "0";
    do {
      const [res] = (await this.pipe([["SCAN", cursor, "MATCH", `${this.ns}:*`, "COUNT", 500]])) as [[string, string[]]];
      cursor = res[0];
      if (res[1].length) await this.pipe([["DEL", ...res[1]]]);
    } while (cursor !== "0");
  }
}

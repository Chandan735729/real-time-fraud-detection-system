import type { CardProfile, Policy, TxnRecord } from "@/lib/types";
import { defaultPolicy } from "@/lib/engine/rules";
import type { Store } from "./types";

const MAX_RECORDS = 4000;

export class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private profiles = new Map<string, CardProfile>();
  private records = new Map<string, TxnRecord>();
  private order: string[] = []; // newest last
  private policy: Policy | null = null;
  private idem = new Map<string, string>();
  private meta = new Map<string, string>();

  async getProfile(cardId: string) {
    return this.profiles.get(cardId) ?? null;
  }
  async putProfile(cardId: string, p: CardProfile) {
    this.profiles.set(cardId, p);
  }
  async saveRecord(rec: TxnRecord) {
    if (!this.records.has(rec.id)) {
      this.order.push(rec.id);
      if (this.order.length > MAX_RECORDS) {
        const drop = this.order.splice(0, this.order.length - MAX_RECORDS);
        for (const id of drop) this.records.delete(id);
      }
    }
    this.records.set(rec.id, rec);
  }
  async getRecord(id: string) {
    return this.records.get(id) ?? null;
  }
  async listRecords(limit: number) {
    const out: TxnRecord[] = [];
    for (let i = this.order.length - 1; i >= 0 && out.length < limit; i--) {
      const r = this.records.get(this.order[i]);
      if (r) out.push(r);
    }
    return out;
  }
  async getPolicy() {
    if (!this.policy) this.policy = defaultPolicy();
    return structuredClone(this.policy);
  }
  async setPolicy(p: Policy) {
    this.policy = p;
  }
  async getIdempotent(key: string) {
    return this.idem.get(key) ?? null;
  }
  async setIdempotent(key: string, id: string) {
    this.idem.set(key, id);
    if (this.idem.size > 5000) this.idem.delete(this.idem.keys().next().value as string);
  }
  async getMeta(key: string) {
    return this.meta.get(key) ?? null;
  }
  async setMeta(key: string, v: string) {
    this.meta.set(key, v);
  }
  private docs = new Map<string, { v: unknown; exp: number }>();
  async getJsonMany<T>(keys: string[]) {
    const now = Date.now();
    return keys.map((k) => {
      const d = this.docs.get(k);
      return d && d.exp > now ? (structuredClone(d.v) as T) : null;
    });
  }
  async setJsonMany(entries: [string, unknown][], ttlSec: number) {
    for (const [k, v] of entries) this.docs.set(k, { v: structuredClone(v), exp: Date.now() + ttlSec * 1000 });
    if (this.docs.size > 50_000) this.docs.delete(this.docs.keys().next().value as string);
  }
  private counters = new Map<string, number>();
  async incr(key: string, by: number) {
    const v = (this.counters.get(key) ?? 0) + by;
    this.counters.set(key, v);
    if (this.counters.size > 500) this.counters.delete(this.counters.keys().next().value as string);
    return v;
  }
  async reset() {
    this.profiles.clear();
    this.records.clear();
    this.order = [];
    this.policy = null;
    this.idem.clear();
    this.meta.clear();
    this.docs.clear();
  }
}

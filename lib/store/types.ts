import type { CardProfile, Policy, TxnRecord } from "@/lib/types";

/** Persistence port. Two adapters ship: in-memory (zero config) and Upstash Redis (free tier, durable). */
export interface Store {
  readonly kind: "memory" | "upstash";
  getProfile(cardId: string): Promise<CardProfile | null>;
  putProfile(cardId: string, p: CardProfile): Promise<void>;
  saveRecord(rec: TxnRecord): Promise<void>;
  getRecord(id: string): Promise<TxnRecord | null>;
  /** newest first */
  listRecords(limit: number): Promise<TxnRecord[]>;
  getPolicy(): Promise<Policy>;
  setPolicy(p: Policy): Promise<void>;
  /** returns the record id previously stored for this key, if any */
  getIdempotent(key: string): Promise<string | null>;
  setIdempotent(key: string, recordId: string): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  /** atomic counter used for quotas; returns the new value. Key should embed its period (e.g. a date). */
  incr(key: string, by: number, ttlSec: number): Promise<number>;
  /** small JSON documents by key (entity link index); missing keys come back as null */
  getJsonMany<T>(keys: string[]): Promise<(T | null)[]>;
  setJsonMany(entries: [string, unknown][], ttlSec: number): Promise<void>;
  /** wipe everything (demo reset) */
  reset(): Promise<void>;
}

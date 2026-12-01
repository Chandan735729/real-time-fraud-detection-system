import { MemoryStore } from "./memory";
import { UpstashStore } from "./upstash";
import type { Store } from "./types";

const g = globalThis as unknown as { __fraudshield_store?: Store };

export function getStore(): Store {
  if (!g.__fraudshield_store) {
    const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
    g.__fraudshield_store = url && token ? new UpstashStore(url.replace(/\/$/, ""), token) : new MemoryStore();
  }
  return g.__fraudshield_store;
}

export type { Store };

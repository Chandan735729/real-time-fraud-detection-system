import { scoreTransaction } from "@/lib/engine/score";
import type { Store } from "@/lib/store/types";
import type { NormTxn, TxnRecord } from "@/lib/types";
import { customerAt, generate, historyFor, rng, type Scenario } from "./generator";

const inflight = new WeakMap<Store, Promise<void>>();

/** Synthetic customers get a few days of past behaviour the first time we see them (profile only, no feed noise). */
export async function ensureHistory(store: Store, txns: NormTxn[]) {
  const seen = new Set<number>();
  for (const t of txns) {
    const idx = t.sim?.cust;
    if (idx === undefined || seen.has(idx)) continue;
    seen.add(idx);
    const c = customerAt(idx);
    if (await store.getProfile(c.cardId)) continue;
    const first = Math.min(...txns.filter((x) => x.sim?.cust === idx).map((x) => x.ts));
    for (const h of historyFor(c, first)) await scoreTransaction(h, store, { explain: false, historyOnly: true });
  }
}

export async function scoreAll(store: Store, events: NormTxn[], explain: boolean): Promise<TxnRecord[]> {
  await ensureHistory(store, events);
  const out: TxnRecord[] = [];
  for (const t of events) out.push((await scoreTransaction(t, store, { explain })).record);
  return out;
}

/** Idempotent: pre-populates a believable last-20h of activity the first time the console is opened. */
export async function ensureSeeded(store: Store): Promise<void> {
  // A durable store should hold real activity only: back-filling ~500 synthetic events over a network
  // round-trip per call would also exceed serverless time limits. Start empty; use the generator to create traffic.
  if (store.kind === "upstash") return;
  if (await store.getMeta("seeded")) return;
  let p = inflight.get(store);
  if (!p) {
    p = (async () => {
      const now = Date.now() / 1000;
      const r = rng(4242);
      const events: NormTxn[] = [];
      const kinds: Scenario[] = ["account_takeover", "card_testing", "high_value_new_card", "impossible_travel", "account_takeover", "high_value_new_card"];
      for (let i = 0; i < 520; i++) {
        const when = now - 20 * 3600 + (i / 520) * 19.5 * 3600;
        const isFraud = i % 87 === 40;
        const gen = generate(isFraud ? kinds[Math.floor(i / 87) % kinds.length] : "legit", when, r);
        for (const t of gen) {
          t.id = `seed_${i}_${t.id.slice(-5)}`;
          events.push(t);
        }
      }
      events.sort((a, b) => a.ts - b.ts);
      await scoreAll(store, events, false);
      await store.setMeta("seeded", "1");
    })();
    inflight.set(store, p);
  }
  await p;
}

export async function runScenario(store: Store, scenario: Scenario, count: number): Promise<TxnRecord[]> {
  await ensureSeeded(store);
  const now = Date.now() / 1000;
  const r = rng((Math.random() * 2 ** 31) | 0);
  const events: NormTxn[] = [];
  for (let i = 0; i < count; i++) events.push(...generate(scenario, now - (count - 1 - i) * 0.4, r));
  events.sort((a, b) => a.ts - b.ts);
  // explanations are still produced for every REVIEW/DECLINE (score.ts); skipping them for clean approvals
  // keeps the simulator cheap with the large tuned model
  return scoreAll(store, events, false);
}

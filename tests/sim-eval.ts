// Evaluates the full hybrid engine on simulated traffic: per-scenario outcome + latency.
import { MemoryStore } from "../lib/store/memory";
import { ensureSeeded, scoreAll } from "../lib/sim/run";
import { generate, rng, SCENARIOS } from "../lib/sim/generator";

(async () => {
  const store = new MemoryStore();
  let t0 = performance.now();
  await ensureSeeded(store);
  console.log(`seeded in ${(performance.now() - t0).toFixed(0)} ms`);
  const r = rng(1234);
  const tally: Record<string, Record<string, number>> = {};
  const lat: number[] = [];
  const now = Date.now() / 1000;
  const N = Number(process.argv[2] ?? 600);
  const add = (key: string, dec: string) => {
    tally[key] ??= { APPROVE: 0, REVIEW: 0, DECLINE: 0 };
    tally[key][dec]++;
  };
  t0 = performance.now();
  for (let i = 0; i < N; i++) {
    const evs = generate("mixed", now - (N - i) * 2, r);
    const recs = await scoreAll(store, evs, true);
    recs.forEach((rec, k) => {
      lat.push(rec.result.latencyMs);
      add("mixed:" + (evs[k].sim?.fraud ? evs[k].sim!.scenario : "legit"), rec.result.decision);
    });
  }
  for (const s of SCENARIOS.filter((s) => !["mixed", "legit"].includes(s.id))) {
    for (let i = 0; i < 25; i++) {
      const evs = generate(s.id, now - 3000 + i * 100, r);
      const recs = await scoreAll(store, evs, true);
      recs.forEach((rec, k) => add("only:" + s.id + (evs[k].sim?.fraud ? "" : " (prelude)"), rec.result.decision));
    }
  }
  console.table(tally);
  lat.sort((a, b) => a - b);
  console.log(`mixed: ${N} gens in ${(performance.now() - t0).toFixed(0)}ms; latency p50=${lat[lat.length >> 1]}ms p95=${lat[Math.floor(lat.length * 0.95)]}ms`);
})();

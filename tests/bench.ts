// Micro-benchmark of the model runtime: prediction vs exact TreeSHAP.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getModel } from "../lib/model/gbdt";

const t0 = performance.now();
const m = getModel();
const load = performance.now() - t0;
const fx = JSON.parse(readFileSync(join(__dirname, "..", "model", "parity.json"), "utf8"));
const xs = fx.events.map((e: { features: (number | null)[] }) => Float64Array.from(e.features.map((v) => (v === null ? NaN : v))));
const time = (fn: (x: Float64Array) => unknown, reps = 3) => {
  for (const x of xs.slice(0, 50)) fn(x); // warm-up
  const s = performance.now();
  for (let r = 0; r < reps; r++) for (const x of xs) fn(x);
  return (performance.now() - s) / (reps * xs.length);
};
console.log(`model load+prepare: ${load.toFixed(0)} ms  (${m.meta.trees.length} trees)`);
console.log(`predict: ${time((x) => m.predict(x)).toFixed(3)} ms / txn`);
console.log(`TreeSHAP: ${time((x) => m.shap(x), 1).toFixed(2)} ms / txn`);

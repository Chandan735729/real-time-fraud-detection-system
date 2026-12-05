// Parity check for a model trained into another folder (e.g. a retrain on your own export):
//   npx tsx tests/parity-dir.ts <dir containing fraud_model.json + parity.json>
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GbdtModel, type ModelFile } from "../lib/model/gbdt";
import { computeFeatures, updateProfile } from "../lib/model/features";
import type { CardProfile } from "../lib/types";

const dir = process.argv[2];
const model = new GbdtModel(JSON.parse(readFileSync(join(dir, "fraud_model.json"), "utf8")) as ModelFile);
const fx = JSON.parse(readFileSync(join(dir, "parity.json"), "utf8"));
const profiles = new Map<string, CardProfile | null>();
const pending = new Map<string, { t: number; label: number }[]>();
let maxM = 0, bad = 0;
for (const e of fx.events) {
  let prof = profiles.get(e.uid) ?? null;
  const q = pending.get(e.uid) ?? [];
  if (prof) {
    const arrived = q.filter((x) => x.t + 30 * 86400 <= e.t);
    prof = { ...prof, fraudLabels: (prof.fraudLabels ?? 0) + arrived.filter((x) => x.label === 1).length };
    pending.set(e.uid, q.filter((x) => x.t + 30 * 86400 > e.t));
  }
  const x = computeFeatures({ t: e.t, amt: e.amt, hour: Math.floor(e.t / 3600) % 24, dow: Math.floor(e.t / 86400) % 7, cardNetwork: e.card_network, cardType: e.card_type, pEmail: e.p_email, rEmail: e.r_email, deviceType: e.device_type, os: e.os, browser: e.browser, screen: e.screen, model: e.model, accountAgeDays: e.account_age_days }, prof, model.meta);
  e.features.forEach((v: number | null, i: number) => { const a = Number.isNaN(x[i]) ? null : x[i]; if ((a === null) !== (v === null) || (a !== null && v !== null && Math.abs(a - v) > 1e-5 * Math.max(1, Math.abs(v)))) bad++; });
  maxM = Math.max(maxM, Math.abs(model.margin(x) - e.margin));
  pending.set(e.uid, [...(pending.get(e.uid) ?? []), { t: e.t, label: e.label }]);
  profiles.set(e.uid, updateProfile(prof, e.t, e.amt, { email: e.p_email, recipientEmail: e.r_email, deviceType: e.device_type, hour: Math.floor(e.t / 3600) % 24 }));
}
console.log(`events ${fx.events.length}  feature mismatches ${bad}  max margin diff ${maxM.toExponential(2)}  -> ${bad === 0 && maxM < 1e-4 ? "PARITY OK" : "PARITY FAILED"}`);
process.exit(bad === 0 && maxM < 1e-4 ? 0 : 1);

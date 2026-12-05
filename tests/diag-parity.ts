// Diagnostic: find which feature differs bit-for-bit between Python and TypeScript on the worst parity event.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getModel } from "../lib/model/gbdt";
import { computeFeatures, updateProfile } from "../lib/model/features";
import type { CardProfile } from "../lib/types";

const model = getModel();
const fx = JSON.parse(readFileSync(join(__dirname, "..", "model", "parity.json"), "utf8"));
const F = fx.features as string[];
const profiles = new Map<string, CardProfile | null>();
const diffs = new Map<string, number>();
let worst = { d: 0, uid: "", t: 0 };
for (const e of fx.events) {
  const prof = profiles.get(e.uid) ?? null;
  const x = computeFeatures(
    { t: e.t, amt: e.amt, hour: Math.floor(e.t / 3600) % 24, dow: Math.floor(e.t / 86400) % 7, cardNetwork: e.card_network, cardType: e.card_type, pEmail: e.p_email, rEmail: e.r_email, deviceType: e.device_type, os: e.os, browser: e.browser, screen: e.screen, model: e.model, accountAgeDays: e.account_age_days },
    prof,
    model.meta,
  );
  const d = Math.abs(model.margin(x) - e.margin);
  if (d > worst.d) worst = { d, uid: e.uid, t: e.t };
  for (let i = 0; i < F.length; i++) {
    const py = e.features[i];
    if (py === null) continue;
    if (Math.fround(x[i]) !== Math.fround(py)) diffs.set(F[i], (diffs.get(F[i]) ?? 0) + 1);
  }
  profiles.set(e.uid, updateProfile(prof, e.t, e.amt, { email: e.p_email, recipientEmail: e.r_email, deviceType: e.device_type, hour: Math.floor(e.t / 3600) % 24 }));
}
console.log("worst margin diff", worst);
console.log("features whose float32 value differs (count of events):", Object.fromEntries(diffs));

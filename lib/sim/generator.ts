// Synthetic payment traffic: a fixed population of customers plus fraud attack scenarios.
// Used for the live demo and for seeding history. Clearly labelled SIMULATED everywhere in the UI.

import type { NormTxn } from "@/lib/types";
import { toUsd } from "@/lib/adapters/generic";

import { SCENARIOS, type Scenario } from "./scenarios";
export { SCENARIOS };
export type { Scenario };

// ---------- deterministic PRNG ----------
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T,>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
    normal: () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next()),
  };
}
type Rng = ReturnType<typeof rng>;

interface City { name: string; lat: number; lon: number; country: string; tz: number; currency: string; fx: number }
const CITIES: City[] = [
  { name: "Mumbai", lat: 19.076, lon: 72.878, country: "IN", tz: 330, currency: "INR", fx: 83 },
  { name: "New Delhi", lat: 28.614, lon: 77.209, country: "IN", tz: 330, currency: "INR", fx: 83 },
  { name: "Bengaluru", lat: 12.972, lon: 77.595, country: "IN", tz: 330, currency: "INR", fx: 83 },
  { name: "Jaipur", lat: 26.912, lon: 75.787, country: "IN", tz: 330, currency: "INR", fx: 83 },
  { name: "New York", lat: 40.713, lon: -74.006, country: "US", tz: -300, currency: "USD", fx: 1 },
  { name: "San Francisco", lat: 37.774, lon: -122.419, country: "US", tz: -480, currency: "USD", fx: 1 },
  { name: "Chicago", lat: 41.878, lon: -87.63, country: "US", tz: -360, currency: "USD", fx: 1 },
  { name: "London", lat: 51.507, lon: -0.128, country: "GB", tz: 0, currency: "GBP", fx: 0.79 },
  { name: "Berlin", lat: 52.52, lon: 13.405, country: "DE", tz: 60, currency: "EUR", fx: 0.92 },
  { name: "Singapore", lat: 1.352, lon: 103.82, country: "SG", tz: 480, currency: "SGD", fx: 1.35 },
  { name: "Sydney", lat: -33.869, lon: 151.209, country: "AU", tz: 600, currency: "AUD", fx: 1.53 },
];
const FOREIGN: City[] = [
  { name: "Lagos", lat: 6.524, lon: 3.379, country: "NG", tz: 60, currency: "USD", fx: 1 },
  { name: "Bucharest", lat: 44.427, lon: 26.103, country: "RO", tz: 120, currency: "USD", fx: 1 },
  { name: "Jakarta", lat: -6.208, lon: 106.846, country: "ID", tz: 420, currency: "USD", fx: 1 },
  { name: "Ho Chi Minh City", lat: 10.823, lon: 106.63, country: "VN", tz: 420, currency: "USD", fx: 1 },
];
const CATEGORIES = ["grocery", "restaurants", "fuel", "fashion", "pharmacy", "travel", "streaming", "utilities", "marketplace", "electronics"];
const FRAUD_CATEGORIES = ["gift_cards", "electronics", "crypto", "money_transfer"];
const GOOD_DOMAINS = ["gmail.com", "gmail.com", "gmail.com", "yahoo.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com", "live.com", "msn.com", "comcast.net", "att.net"];
const BAD_DOMAINS = ["anonymous.com", "protonmail.com", "mail.com", "guerrillamail.com"];

export interface Customer {
  idx: number;
  cardId: string;
  customerId: string;
  email: string;
  network: string;
  type: string;
  home: City;
  devices: SimDevice[];
  avgUsd: number;
  /** days since the customer signed up */
  ageDays: number;
  cats: string[];
  ip: string;
}

export interface SimDevice { id: string; type: "mobile" | "desktop"; os: string; browser: string; screen: string; model: string }
const DESKTOP_KITS = [
  { os: "Windows 10", browser: "chrome 120.0", screen: "1920x1080", model: "Windows" },
  { os: "Windows 10", browser: "edge 120.0", screen: "1366x768", model: "Windows" },
  { os: "Windows 10", browser: "firefox 121.0", screen: "1536x864", model: "Windows" },
  { os: "Mac OS X 10_15_7", browser: "safari 17.0", screen: "2560x1600", model: "MacOS" },
  { os: "Mac OS X 10_15_7", browser: "chrome 120.0", screen: "1440x900", model: "MacOS" },
];
const MOBILE_KITS = [
  { os: "iOS 17.1", browser: "mobile safari 17.0", screen: "2532x1170", model: "iOS Device" },
  { os: "iOS 16.6", browser: "mobile safari 16.0", screen: "2340x1080", model: "iOS Device" },
  { os: "Android 13", browser: "chrome 120.0 for android", screen: "2400x1080", model: "SM-G991B" },
  { os: "Android 12", browser: "samsung browser 23.0", screen: "2220x1080", model: "SM-A525F" },
  { os: "Android 13", browser: "chrome 119.0 for android", screen: "2412x1080", model: "moto g(60)" },
];
export const deviceKit = (r: Rng, id: string, type: "mobile" | "desktop"): SimDevice => ({ id, type, ...r.pick(type === "mobile" ? MOBILE_KITS : DESKTOP_KITS) });
const applyDevice = (t: NormTxn, d: SimDevice) => {
  t.deviceId = d.id;
  t.deviceType = d.type;
  t.deviceOs = d.os;
  t.deviceBrowser = d.browser;
  t.deviceScreen = d.screen;
  t.deviceModel = d.model;
};

const FIRST = ["aarav", "vivaan", "diya", "ananya", "rohan", "meera", "kabir", "isha", "arjun", "saanvi", "liam", "olivia", "noah", "emma", "mason", "ava", "lucas", "mia", "ethan", "zoe", "yuki", "chen", "omar", "fatima", "lars", "ines"];
const LAST = ["sharma", "singh", "patel", "gupta", "khan", "verma", "reddy", "nair", "smith", "johnson", "brown", "miller", "davis", "garcia", "lee", "wang", "mueller", "rossi", "silva", "kim"];

export const POP_SIZE = 6000;
const CUST = new Map<number, Customer>();
export function customerAt(i: number): Customer {
  const hit = CUST.get(i);
  if (hit) return hit;
  const r = rng(i * 7919 + 13);
  const home = r.pick(CITIES);
  const nd = r.chance(0.35) ? 2 : 1;
  const first = r.pick(FIRST);
  const last = r.pick(LAST);
  const c: Customer = {
    idx: i,
    cardId: `card_${(100000 + i * 7919).toString(36)}`,
    customerId: `cus_${(5000 + i).toString(36)}`,
    email: `${first}.${last}${r.int(1, 99)}@${r.pick(GOOD_DOMAINS)}`,
    network: r.pick(["visa", "visa", "visa", "mastercard", "mastercard", "american express", "discover", "rupay"]),
    type: r.pick(["credit", "credit", "debit"]),
    home,
    devices: Array.from({ length: nd }, (_, k) => deviceKit(r, `dev_${i}_${k}`, r.chance(0.6) ? "mobile" : "desktop")),
    avgUsd: Math.exp(3.0 + r.normal() * 0.55), // median ~ $20
    ageDays: r.int(20, 2500),
    cats: Array.from({ length: 4 }, () => r.pick(CATEGORIES)),
    ip: `${r.int(11, 223)}.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(1, 254)}`,
  };
  if (CUST.size > 20000) CUST.clear();
  CUST.set(i, c);
  return c;
}
export const pickCustomer = (r: Rng) => customerAt(r.int(0, POP_SIZE - 1));

const stdAmount = (usd: number, fx: number, r: Rng) => {
  // shoppers pay round-ish local amounts with occasional cents
  const local = usd * fx;
  if (fx > 10) return Math.max(10, Math.round(local / 10) * 10);
  return Math.round(local * 100) / 100 + (r.chance(0.3) ? 0 : 0);
};

let counter = 0;
const tid = (prefix: string, r: Rng) => `${prefix}_${Date.now().toString(36)}${(counter++).toString(36)}${r.int(100, 999).toString(36)}`;

function base(c: Customer, ts: number, r: Rng): NormTxn {
  const dev = r.pick(c.devices);
  const amtUsd = Math.max(1.5, c.avgUsd * Math.exp(r.normal() * 0.6));
  const amount = stdAmount(amtUsd, c.home.fx, r);
  return {
    id: tid("sim", r),
    ts,
    tzOffsetMin: c.home.tz,
    amount,
    currency: c.home.currency,
    amountUsd: toUsd(amount, c.home.currency) ?? amtUsd,
    cardId: c.cardId,
    cardNetwork: c.network,
    cardType: c.type,
    cardCountry: c.home.country,
    customerId: c.customerId,
    accountAgeDays: c.ageDays,
    email: c.email,
    merchantId: `m_${r.int(1, 60)}`,
    merchantCategory: r.pick(c.cats),
    merchantCountry: c.home.country,
    deviceId: dev.id,
    deviceType: dev.type,
    deviceOs: dev.os,
    deviceBrowser: dev.browser,
    deviceScreen: dev.screen,
    deviceModel: dev.model,
    ip: c.ip,
    geo: { lat: c.home.lat + r.normal() * 0.05, lon: c.home.lon + r.normal() * 0.05, country: c.home.country, city: c.home.name },
    billingCountry: c.home.country,
    channel: "ecommerce",
    source: "simulator",
    sim: { fraud: false, scenario: "legit", cust: c.idx },
  };
}

export function legit(now: number, r: Rng): NormTxn[] {
  const c = pickCustomer(r);
  return [base(c, now, r)];
}

function atLocalHour(ts: number, tz: number, hour: number, r: Rng): number {
  const local = ts + tz * 60;
  const dayStart = Math.floor(local / 86400) * 86400;
  return dayStart + hour * 3600 + r.int(0, 3000) - tz * 60;
}

export function cardTesting(now: number, r: Rng): NormTxn[] {
  const c = r.chance(0.5) ? pickCustomer(r) : null;
  const stolen: Customer = c ?? {
    ...pickCustomer(r),
    idx: -1,
    cardId: `card_x${r.int(100000, 999999).toString(36)}`,
    ageDays: 0, // freshly created account for the stolen card
    customerId: `cus_x${r.int(1000, 9999)}`,
    email: `${r.pick(FIRST)}${r.int(100, 999)}@${r.pick(BAD_DOMAINS)}`,
    devices: [deviceKit(r, `dev_bot_${r.int(1, 999)}`, "desktop")],
  };
  const n = r.int(7, 11);
  const gap = r.int(18, 40);
  const city = r.pick(FOREIGN);
  const out: NormTxn[] = [];
  const botDev = `dev_bot_${r.int(1000, 9999)}`;
  const botIp = `185.${r.int(1, 254)}.${r.int(1, 254)}.${r.int(1, 254)}`;
  // half of the attacks run one stolen card; the other half are a bot cycling through a list of
  // different stolen cards from the SAME device / IP (caught by the cross-card linking rule)
  const multiCard = r.chance(0.5);
  for (let i = 0; i < n; i++) {
    const card: Customer = multiCard ? { ...stolen, cardId: `card_x${r.int(100000, 9999999).toString(36)}`, idx: -1 } : stolen;
    const t = base(card, now - (n - 1 - i) * gap, r);
    if (multiCard) t.sim = { fraud: true, scenario: "card_testing" };
    const usd = 0.5 + r.next() * 2.5;
    t.amount = Math.round(usd * 100) / 100;
    t.currency = "USD";
    t.amountUsd = t.amount;
    t.merchantCategory = r.pick(["streaming", "marketplace", "software"]);
    applyDevice(t, { id: botDev, type: "desktop", os: "Linux", browser: "chrome 90.0", screen: "800x600", model: "rv:90.0" });
    t.ip = botIp;
    t.geo = { lat: city.lat, lon: city.lon, country: city.country, city: city.name };
    t.sim = { fraud: true, scenario: "card_testing" };
    out.push(t);
  }
  return out;
}

export function accountTakeover(now: number, r: Rng): NormTxn[] {
  // choose a customer with a decent history
  const c = pickCustomer(r);
  const city = r.pick(FOREIGN);
  const t = base(c, now, r);
  const usd = Math.min(4500, c.avgUsd * (8 + r.next() * 12) + 150);
  t.amount = Math.round(usd * 100) / 100;
  t.currency = "USD";
  t.amountUsd = t.amount;
  t.ts = atLocalHour(now, city.tz, r.int(1, 4), r);
  if (t.ts > now) t.ts -= 86400; // stay in the past
  t.ts = Math.max(t.ts, now - 6 * 3600);
  t.tzOffsetMin = city.tz;
  applyDevice(t, deviceKit(r, `dev_atk_${r.int(1000, 99999)}`, r.chance(0.7) ? "mobile" : "desktop"));
  t.ip = `${r.pick([41, 86, 105, 154, 197])}.${r.int(1, 254)}.${r.int(1, 254)}.${r.int(1, 254)}`;
  t.geo = { lat: city.lat, lon: city.lon, country: city.country, city: city.name };
  t.merchantCategory = r.pick(FRAUD_CATEGORIES);
  t.merchantCountry = "US";
  t.recipientEmail = `${r.pick(FIRST)}${r.int(10, 999)}@${r.pick(BAD_DOMAINS)}`;
  t.shippingCountry = city.country;
  t.sim = { fraud: true, scenario: "account_takeover" };
  return [t];
}

export function impossibleTravel(now: number, r: Rng): NormTxn[] {
  const c = pickCustomer(r);
  const far = r.pick(CITIES.filter((x) => x.country !== c.home.country).concat(FOREIGN));
  const first = base(c, now - r.int(9, 20) * 60, r);
  const second = base(c, now, r);
  second.geo = { lat: far.lat, lon: far.lon, country: far.country, city: far.name };
  second.tzOffsetMin = far.tz;
  applyDevice(second, deviceKit(r, `dev_trv_${r.int(1000, 99999)}`, r.chance(0.5) ? "mobile" : "desktop"));
  second.ip = `${r.int(30, 200)}.${r.int(1, 254)}.${r.int(1, 254)}.${r.int(1, 254)}`;
  second.amountUsd = Math.round(second.amountUsd * 3 * 100) / 100;
  second.amount = second.amountUsd;
  second.currency = "USD";
  second.sim = { fraud: true, scenario: "impossible_travel" };
  first.sim = { fraud: false, scenario: "legit" };
  return [first, second];
}

export function highValueNewCard(now: number, r: Rng): NormTxn[] {
  const city = r.pick(CITIES.concat(FOREIGN));
  const home = pickCustomer(r);
  const nc: Customer = {
    ...home,
    cardId: `card_n${r.int(100000, 9999999).toString(36)}`,
    ageDays: r.int(0, 1),
    customerId: `cus_n${r.int(1000, 99999)}`,
    email: `${r.pick(FIRST)}${r.int(100, 9999)}@${r.pick(BAD_DOMAINS)}`,
    home: city,
    devices: [deviceKit(r, `dev_new_${r.int(1000, 99999)}`, r.chance(0.5) ? "mobile" : "desktop")],
    avgUsd: 900,
  };
  const t = base(nc, now, r);
  const usd = 700 + r.next() * 2300;
  t.amount = Math.round(usd * 100) / 100;
  t.currency = "USD";
  t.amountUsd = t.amount;
  t.merchantCategory = r.pick(FRAUD_CATEGORIES);
  t.recipientEmail = `${r.pick(FIRST)}${r.int(10, 999)}@${r.pick(BAD_DOMAINS)}`;
  t.cardType = "credit";
  t.cardNetwork = r.pick(["visa", "mastercard"]);
  t.sim = { fraud: true, scenario: "high_value_new_card" };
  return [t];
}

export function generate(scenario: Scenario, now: number, r: Rng): NormTxn[] {
  switch (scenario) {
    case "legit": return legit(now, r);
    case "card_testing": return cardTesting(now, r);
    case "account_takeover": return accountTakeover(now, r);
    case "impossible_travel": return impossibleTravel(now, r);
    case "high_value_new_card": return highValueNewCard(now, r);
    case "mixed":
    default: {
      const p = r.next();
      if (p < 0.955) return legit(now, r);
      if (p < 0.968) return cardTesting(now, r);
      if (p < 0.98) return accountTakeover(now, r);
      if (p < 0.99) return impossibleTravel(now, r);
      return highValueNewCard(now, r);
    }
  }
}

/** Deterministic past activity for a customer (ends >=7h before `nowSec` so live events always follow it). */
export function historyFor(c: Customer, nowSec: number, count = 4): NormTxn[] {
  const r = rng(c.idx * 31 + 5);
  const out: NormTxn[] = [];
  let t = nowSec - 5 * 86400 + r.int(0, 7200);
  for (let k = 0; k < count; k++) {
    t += r.int(3600 * 8, 3600 * 30);
    const ts = Math.min(atLocalHour(t, c.home.tz, r.int(8, 21), r), nowSec - 7 * 3600);
    const tx = base(c, ts, r);
    tx.id = `h_${c.idx}_${k}`;
    out.push(tx);
  }
  return out.sort((a, b) => a.ts - b.ts);
}

// Shared domain types for FraudShield.

export type Decision = "APPROVE" | "REVIEW" | "DECLINE";
export type Source = "api" | "stripe" | "razorpay" | "simulator";

/** A transaction after validation + normalisation. All adapters produce this. */
export interface NormTxn {
  id: string;
  /** event time, unix seconds (float) */
  ts: number;
  /** minutes east of UTC for the cardholder/merchant local clock (default 0) */
  tzOffsetMin: number;
  amount: number;
  currency: string;
  amountUsd: number;
  cardId: string;
  cardNetwork?: string;
  cardType?: string;
  cardCountry?: string;
  customerId?: string;
  /** whole days since the customer account started (from customer.created_at or customer.account_age_days) */
  accountAgeDays?: number;
  email?: string;
  recipientEmail?: string;
  merchantId?: string;
  merchantCategory?: string;
  merchantCountry?: string;
  deviceId?: string;
  deviceType?: string;
  /** device context from the checkout (user agent / fingerprint): e.g. "Windows 10", "chrome 120.0", "1920x1080", "SM-G991B" */
  deviceOs?: string;
  deviceBrowser?: string;
  deviceScreen?: string;
  deviceModel?: string;
  ip?: string;
  geo?: { lat: number; lon: number; country?: string; city?: string };
  billingCountry?: string;
  shippingCountry?: string;
  channel?: string;
  source: Source;
  /** ground truth, only ever set by the built-in simulator */
  sim?: { fraud: boolean; scenario: string; cust?: number };
}

export interface CardProfile {
  n: number;
  firstTs: number;
  lastTs: number;
  amtSum: number;
  amtSumSq: number;
  amtMax: number;
  /** [ts, amountUsd] of recent events (<= 7 days, capped) */
  recent: [number, number][];
  emails: string[];
  devices: string[];
  countries: string[];
  categories: string[];
  /** v2 profile fields (optional so older stored profiles still load) */
  remails?: string[];
  dtypes?: string[];
  lastAmt?: number;
  prevTs?: number;
  hsSum?: number;
  hcSum?: number;
  /** v3: confirmed-fraud labels received for this card's earlier payments (analyst / chargeback feedback) */
  fraudLabels?: number;
  lastGeo?: { lat: number; lon: number; ts: number; country?: string; city?: string };
}

export interface RuleHit {
  id: string;
  name: string;
  weight: number;
  message: string;
}

export interface Reason {
  code: string;
  kind: "model" | "rule" | "list";
  direction: "increases_risk" | "decreases_risk";
  text: string;
  /** model: log-odds contribution; rule: weight */
  impact: number;
}

export interface Contribution {
  feature: string;
  value: number | null;
  contrib: number;
}

export interface ScoreResult {
  decision: Decision;
  /** 0-100 final risk score */
  riskScore: number;
  /** calibrated probability from the ML model alone (0-1) */
  modelProbability: number;
  /** combined probability after rules (0-1) */
  combinedProbability: number;
  reasons: Reason[];
  rules: RuleHit[];
  contributions: Contribution[];
  features: Record<string, number | null>;
  latencyMs: number;
  modelVersion: string;
  policyVersion: number;
  listMatch?: { list: "block" | "allow"; field: string };
  /** true when the store was unavailable: scored without card history / custom policy */
  degraded?: boolean;
}

export type LabelValue = "fraud" | "legit";

export interface TxnRecord {
  id: string;
  createdAt: number; // ms
  txn: NormTxn;
  result: ScoreResult;
  /** analyst / chargeback feedback */
  label?: { value: LabelValue; by: string; at: number; note?: string };
  /** open = waiting for analyst (REVIEW). resolved = analyst decided */
  caseStatus?: "open" | "resolved";
  finalDecision?: Decision;
  notes?: { by: string; at: number; text: string }[];
}

export interface RuleConfig {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  weight: number;
  params: Record<string, number>;
  /** weight fitted on real labelled data (ml/calibrate_engine.py) rather than hand-set */
  calibrated?: boolean;
}

export interface Policy {
  version: number;
  updatedAt: number;
  thresholds: { review: number; decline: number };
  rules: RuleConfig[];
  highRiskCountries: string[];
  highRiskCategories: string[];
  blocklist: { cards: string[]; emails: string[]; ips: string[]; devices: string[] };
  allowlist: { cards: string[]; customers: string[] };
}

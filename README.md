<div align="center">

# 🛡️ FraudShield — Real-Time Payment Fraud Detection

**Score every payment in milliseconds, before it is captured. Approve · Review · Decline — with reasons.**

[![Live demo](https://img.shields.io/badge/live%20demo-open-34d399?style=for-the-badge&logo=vercel&logoColor=white)](https://real-time-fraud-detection-sys-sainichandan930941-7547s-projects.vercel.app)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)](https://nextjs.org)
[![XGBoost](https://img.shields.io/badge/XGBoost-782%20trees%20·%2045%20features-ef7b00)](https://xgboost.ai)
[![Tests](https://img.shields.io/badge/tests-581%20passing-34d399)](#1-quick-start-2-minutes)
[![Free tier](https://img.shields.io/badge/cost-%240%20(Vercel%20%2B%20Upstash%20free)-7c8cff)](#5-deploy-to-vercel-free)

**[▶ Live demo](https://real-time-fraud-detection-sys-sainichandan930941-7547s-projects.vercel.app)** ·
[Integrations & API playground](https://real-time-fraud-detection-sys-sainichandan930941-7547s-projects.vercel.app/integrations) ·
[Model card](https://real-time-fraud-detection-sys-sainichandan930941-7547s-projects.vercel.app/model) ·
[Architecture](https://real-time-fraud-detection-sys-sainichandan930941-7547s-projects.vercel.app/architecture)

</div>

> Semester-7 project (role: model development). Upgraded from a notebook + Kafka + Streamlit prototype into a **deployable fraud-scoring product**: a REST API any payment flow can call, Razorpay/Stripe webhook adapters, an explainable ML + rules engine, an analyst review queue, live-editable policy, and an operations console — running on **Vercel's free tier with no paid services**.

## Screenshots

> Captured from the running app. Traffic is **simulated** (clearly labelled in the UI); model metrics on the Model page are real held-out results.

| | |
|---|---|
| ![Overview: live KPIs, decisions over time, why payments get flagged](assets/images/01-overview.jpg) | ![Decision explanation: reason codes plus exact TreeSHAP breakdown](assets/images/02-decision-explanation.jpg) |
| **Overview & live demo** — KPIs, 24 h decisions, top flag reasons, live feed | **Explainable decision** — rule hits + model reasons + exact TreeSHAP for one DECLINE |
| ![Model card: strategy comparison, ROC / PR curves, operating points](assets/images/03-model-card.jpg) | ![API playground: scoring a suspicious payment](assets/images/04-api-playground.jpg) |
| **Model card** — v2 held-out metrics, SMOTE vs class-weight vs tuned XGBoost | **API playground** — one JSON in, decision + reasons out |

![Architecture: runtime path and offline training path](assets/images/05-architecture.jpg)

*(The original Streamlit prototype screenshots are kept in [`legacy/screenshots`](legacy/screenshots).)*


## Why this is more than a notebook

* **A product, not a model.** The XGBoost model is one component of a decision engine with rules, lists, case management, policy versioning, idempotent API, signed webhooks and persistence.
* **Explainable.** Every decision carries reason codes and an exact TreeSHAP breakdown an analyst can read.
* **Honest evaluation.** Time-ordered split, calibrated probabilities, SMOTE benchmarked and reported even though it lost, simulator numbers clearly labelled as simulated.
* **Verified train/serve parity.** The model trained in Python runs in TypeScript; 581 automated checks prove the features, scores and SHAP values match.
* **Costs nothing.** Vercel Hobby + Upstash Redis free tier, with a built-in daily budget so a public demo cannot burn the free quota.

| Original abstract | What it became |
|---|---|
| SMOTE for imbalance | Reproducible imbalance **study** (baseline vs class-weight vs SMOTE-NC) on a time-ordered split — see honest results below |
| XGBoost classification | XGBoost trained in Python, **exported to JSON and run in pure TypeScript** (exact TreeSHAP explanations, parity-tested against Python) |
| Apache Kafka streaming | Plain HTTPS ingestion (works with every PSP); Kafka kept as an **optional adapter** (`streaming/`) |
| Streamlit dashboard | Next.js operations console (live feed, review queue, policy editor, model card, API playground) |

---

## 1. Quick start (2 minutes)

```powershell
npm install
npm run dev          # http://localhost:3000
npm test             # 581 checks: Python<->TypeScript model parity + engine + adapters
```

No database, no API keys, no Docker needed. Open the app → **Start live stream**.

## 2. Five-minute demo script (for the viva)

> Run it on the **[live demo](https://real-time-fraud-detection-sys-sainichandan930941-7547s-projects.vercel.app)** or locally. The public instance is shared and has a daily simulator budget (default 1,500 events/UTC day, see `SIM_DAILY_EVENT_BUDGET`) so it can't exhaust the free Redis quota — if the stream pauses with *Daily demo budget reached*, run it locally (`npm run dev`) or use **Reset demo** and try again tomorrow. Direct API calls are never budget-limited.

1. **Overview** → pick *Realistic mix* → **Start live stream**. KPIs, 24 h chart and the decision feed update every second. The orange `Simulated traffic` pill is always visible — see *Honesty* below.
2. Select **Card-testing attack** → *Fire 10*. A bot hammers one card with $0.50–$3 charges from a foreign IP: every attempt is escalated, and as the burst grows the *velocity* + *card-testing* rules push it from REVIEW to DECLINE (open a row to see which signals fired).
3. Select **Impossible travel** → *Fire one*. Click the DECLINE row: the reason reads like *"New Delhi → London: 6,700 km in 12 min (33,500 km/h)"* (cities vary per run) plus the model's TreeSHAP bars.
4. Open **Review queue** → click **Fraud** / **Legit** on a borderline payment. That label is stored as training data (Integrations → Retraining → CSV).
5. **Rules & policy** → drag the *Decline* threshold down, save, fire again: behaviour changes on the next transaction, no redeploy. Add a card to the **Blocklist** → instant hard decline.
6. **Integrations → Test console** → *Suspicious* preset → *Send*. Then **Razorpay & Stripe** → *Send signed test · suspicious*: a correctly HMAC-signed webhook goes through signature check → adapter → scoring. Show the forged-signature rejection with curl (below).
7. **Model** → real held-out ROC/PR curves, the SMOTE comparison table, feature importance, limits.
8. **Architecture** → the diagram of the whole system.

## 3. How it works

```
  Checkout / Razorpay / Stripe / Kafka bridge
                 │  HTTPS (Bearer key or HMAC-signed webhook)
                 ▼
   validate + normalise (26 currencies → USD)
                 ▼
   card profile (velocity, history, confirmed fraud) + device context + account age  ──►  45 features
                 ▼
   XGBoost (782 trees, TS runtime, 0.1 ms)  → calibrated P(fraud) + exact TreeSHAP (~16 ms)
   rules: velocity · card-testing · impossible travel · amount spike · new-card/high-value ·
          geo≠billing · risky merchant · new device at night · disposable email · watch-list country
   lists: blocklist (hard decline) / allowlist
                 ▼
   risk = 1 − (1 − p_model) × Π(1 − rule_weight)      → thresholds from versioned Policy
                 ▼
   APPROVE / REVIEW / DECLINE  + reasons[] + explanation[]   (stored; REVIEW opens a case)
```

* **Model in TypeScript.** `ml/train.py` exports trees + covers + calibration to `model/fraud_model.json`. `lib/model/gbdt.ts` evaluates them with XGBoost's own float32 split semantics and implements path-dependent TreeSHAP. `npm test` replays 40 real card histories (553 transactions, with fraud labels arriving 30 days late exactly as in training) and asserts all 45 TS features equal the Python features exactly, margins match to ~1e-5 and SHAP values to ~2e-6. Split thresholds are exported as exact float32 values, and the one feature built from a running sum (`hour_dev`) is rounded identically on both sides so float noise can never flip a split.
* **State.** Per-card profile + decisions behind a tiny `Store` interface: in-memory by default; **Upstash Redis free tier** (plain `fetch`, no SDK) for durability across serverless instances.
* **Security.** API keys (constant-time compare), per-key rate limit, Razorpay/Stripe HMAC verification (Stripe 5-min replay window), idempotency keys, input sanitisation + size limits, same-origin guard on console mutations, no raw PAN accepted.

## 4. Model results (real, held-out)

Data: IEEE-CIS Fraud Detection, 590,540 transactions, 3.50 % fraud. **Strict time split**: train 70 % → validation 15 % → test 15 % (later in time). Isotonic calibration and thresholds are fit on validation only; test is touched once.

| Strategy (same 45 features) | Valid PR-AUC | Test PR-AUC | Test ROC-AUC |
|---|---|---|---|
| **Tuned XGBoost + recency weights (deployed)** | **0.470** | **0.403** | **0.898** |
| Class weighting | 0.462 | 0.399 | 0.896 |
| Baseline XGBoost | 0.466 | 0.398 | 0.897 |
| SMOTE-NC (train only) | 0.369 | 0.324 | 0.869 |

**Model history**, every version scored on the same untouched test period (last 15 % of the timeline, never used for any choice):

| | v1 | v2 | v3 | **v4 (live)** |
|---|---|---|---|---|
| What changed | 24 features | +20 behaviour/device, GPU-tuned | + confirmed-fraud feedback | **exact card identity + account age**, no clock-time inputs |
| ROC-AUC | 0.791 | 0.804 | 0.828 | **0.898** |
| PR-AUC | 0.129 | 0.201 | 0.231 | **0.403** |
| Lift over 3.5 % base rate | 3.7× | 5.8× | 6.6× | **11.6×** |
| Fraud flagged¹ | 37.5 % | 45.2 % | 51.8 % | **71.7 %** |
| Genuine payments declined¹ | 0.42 % | 0.12 % | 0.16 % | **0.31 %** |

¹ v1–v3 at the model's own thresholds; v4 for the full deployed engine (model + calibrated rules, auto-decline at ≥ 75 % validation precision).

### Live accuracy audit (production, real held-out transactions)

`ml/prep_live_eval.py` + `tests/live-eval.ts` replay 3,079 held-out IEEE-CIS transactions (320 cards, full histories, fraud reported through the feedback API 30 days after the payment) through the **deployed** `/api/v1/score`, and run the same events through the engine locally:

* **Correctness:** 3,079 / 3,079 live decisions and scores identical to the local engine (model-probability difference 0).
* **Found and fixed:** the original hand-set rules (tuned for the simulator) made real decisions *worse* than the model alone — on the untouched test period PR-AUC fell from 0.40 to 0.30 and **3.1 % of genuine customers were auto-declined**. `ml/calibrate_engine.py` now fits the weights of every rule real data can test, plus the engine thresholds, on the validation window (auto-decline only at ≥ 75 % validation precision). Result: PR-AUC 0.403, genuine declines **0.31 %**. `anonymous.com` was removed from the throw-away e-mail list (2.0 % fraud vs 3.4 % base). Rules real data cannot test (impossible travel, geo mismatch, merchant category, watch-list country, new device at night) keep domain-knowledge weights and are labelled *domain default* on the Policy page.

### How this compares to other IEEE-CIS results

| System | ROC-AUC | Features | Evaluation |
|---|---|---|---|
| Kaggle 1st place (2019 ensemble) | 0.946 | every column incl. anonymised Vesta V/C/D/M + client-ID aggregations | private leaderboard |
| Amazon Fraud Dataset Benchmark — AFD / Auto-sklearn | 0.938–0.940 / 0.932 | 67 dataset features | FDB standard test split |
| Amazon FDB — CatBoost / LightGBM / Random Forest | 0.921–0.923 | 67 dataset features | FDB standard test split |
| Amazon FDB — H2O / AutoGluon | 0.890 / 0.855 | 67 dataset features | FDB standard test split |
| This project's old semester model | 0.908 | 229 anonymised features | random split |
| **FraudShield v4** | **0.898** | **45 fields a real merchant can send** | strict later-time test, never tuned on |
| FraudShield v4, random split (validation) | 0.912 | same 45 | random split, like most papers |

The best published numbers use hundreds of anonymised Vesta columns that no merchant can compute, and easier split protocols. FraudShield is within ~0.02–0.05 ROC-AUC of strong published baselines while using only production-available inputs and the strictest evaluation. Sources: [NVIDIA — 1st-place write-up](https://developer.nvidia.com/blog/leveraging-machine-learning-to-detect-fraud-tips-to-developing-a-winning-kaggle-solution), [Fraud Dataset Benchmark (arXiv 2208.14417)](https://arxiv.org/html/2208.14417v3).

How v2–v4 were built (all on the laptop's RTX 3050 with GPU XGBoost, ~2 min per full training run):

1. **13 new behaviour features**, all computable online from the card profile: activity in the last 10 min / 30 days, same-amount repeats, amount change vs previous purchase, gap irregularity, time-of-day vs the card's usual hours, new e-mail / recipient / device type for this card.
2. **7 device-context features** a checkout gets from the user agent: OS, browser family & version, mobile browser, screen size, device brand. The API accepts `device.user_agent` and derives them.
3. **60-trial hyper-parameter search** on two earlier rolling time windows (55→70 % and 70→85 % of the timeline); the final test window (85→100 %) was never used for any choice.
4. **Recency weighting** (half-life 120 days) to cope with fraud-pattern drift.
5. **Isotonic calibration** with a 0.1 % raw-score blend so calibration never creates ties (ranking preserved).
6. **v3: feedback features.** `prior_fraud_labels` = confirmed-fraud outcomes already known for this card's earlier payments; `prior_labels_known` = how many earlier payments are settled. Offline a label is assumed known **30 days** after the payment (a conservative chargeback delay; with 60 days the gain halves, PR-AUC 0.280 vs 0.289 on validation). Live, the same feature is fed by analyst *Confirm fraud* clicks and `POST /api/v1/transactions/:id/feedback` — the feedback loop now improves decisions immediately, not only at the next retrain.
7. **v4: exact card identity + account age.** IEEE-CIS has no card token, and the old proxy (issuer + billing fields) merged different cards, blurring every per-card feature. Adding the card's start day (`day − D1`, the identity the Kaggle winners recovered) gives the precise card fingerprint a real API already sends as `card.id`: +0.14 validation PR-AUC. `D1` itself becomes `account_age_days` (API: `customer.account_age_days` or `customer.created_at`). The absolute clock features `hour`/`dow` were dropped: the dataset's time zone is unknown, so they would not transfer to live traffic (cost −0.002 PR-AUC). Caveat: IEEE-CIS labels every later payment of a defrauded account as fraud, which makes the confirmed-fraud feature especially strong here; in production a charged-back card is typically blocked, which has the same effect.
8. Rejected on purpose: raw IEEE `card1`/`addr1` ids (+0.03 PR-AUC in experiments, but meaningless for any real merchant), a 5-model ensemble (+0.004 PR-AUC for 5× the size and latency), an amount-percentile feature and cross-card e-mail-domain velocity (both tested, no gain on validation).

**Read this honestly:**

* **SMOTE did not help.** On a time-ordered split, SMOTE-NC was again the *worst* arm. The project keeps SMOTE as a first-class experiment (`python ml/train.py --strategy smote`) and reports the result rather than assuming it wins.
* **Most of the gain is features + class weighting.** With exact card identity all non-SMOTE strategies land within 0.005 PR-AUC of each other on the test period; tuning won on validation (0.470), which is how it was selected. The honest summary: better features did most of the work.
* **Why lower than the old 0.908 ROC-AUC?** The original model used all 229 anonymised Vesta features (`V*`, `C*`, `D*`, `M*`) which **no merchant can produce**, and a random split. A model that can be served from a real payment API may only use fields the API can receive (amount, time, card network/type, e-mail domains, device, per-card velocity/history). 0.90 on a time-ordered split with portable features is the honest deployable number.
* **The hybrid engine is stronger than the model alone** because rules encode what a static dataset can't (e.g. "same card in two cities 12 minutes apart"). The Overview page's recall/precision come from the **built-in simulator**, which injects textbook attacks — it demonstrates the pipeline end-to-end, it is **not** a detection-rate benchmark.
* To reach production accuracy, **retrain on the organisation's own labelled data** (the console exports analyst/chargeback labels as CSV).

## 5. Deploy to Vercel (free)

```powershell
npm i -g vercel
vercel            # first deploy (preview)
vercel --prod
```

Or push to GitHub → *Import Project* on vercel.com (framework: Next.js, root directory: repo root). `.vercelignore` keeps the 2.8 GB `data/` folder and Python code out of the upload.

The live demo runs on Vercel with **Upstash Redis (free plan) connected through the Vercel Marketplace**, so state persists across cold starts and serverless instances.

### Environment variables (all optional — the demo works with none)

| Variable | Purpose |
|---|---|
| `FRAUDSHIELD_API_KEYS` | Comma-separated keys for `/api/v1/*`. **Unset = public demo key** (shown in the console). Set this for any real use. |
| `RAZORPAY_WEBHOOK_SECRET` | Secret configured on the Razorpay webhook. Unset = public demo secret. |
| `STRIPE_WEBHOOK_SECRET` | Stripe endpoint signing secret. Unset = public demo secret. |
| `CONSOLE_PASSWORD` | Turns on the analyst console login (signed 12 h HttpOnly session). **Unset = open demo mode**: anyone with the link can change policy and label cases. |
| `SESSION_SECRET` | Optional dedicated key for signing console sessions (otherwise derived from the password). |
| `STORE_TIMEOUT_MS` | Deadline for each Redis call (default 1500). On timeout/outage the engine still answers, flagged `degraded: true`. |
| `SIM_DAILY_EVENT_BUDGET` | Max simulator events per UTC day (default 1500) — protects the free Redis quota on a public demo. Real `/api/v1/*` calls are not affected. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Durable state. Create a free Redis at upstash.com (or the Vercel Marketplace integration, which sets `KV_REST_API_URL` / `KV_REST_API_TOKEN` — also supported). |

> **Upstash behaviour.** With Upstash configured the console starts empty (no synthetic back-fill) and everything you generate or send persists across cold starts and instances; the policy read is cached for 3 s. Adapter protocol tested with `npx tsx tests/upstash-mock.ts`.
>
> **Serverless note.** Without Upstash, state lives in each function instance's memory. Vercel reuses warm instances so the demo behaves, but a cold start resets history and parallel instances don't share it. Add Upstash (free) for a durable, consistent deployment.

## 6. Use it from a real payment flow

```bash
curl -X POST https://YOUR-APP.vercel.app/api/v1/score \
  -H "Authorization: Bearer $FRAUDSHIELD_KEY" -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-10042" \
  -d '{"amount":129.99,"currency":"USD",
       "card":{"id":"card_fp_8f2a","network":"visa","type":"credit","country":"US"},
       "customer":{"id":"cus_1","email":"alex@gmail.com"},
       "merchant":{"category":"electronics"},
       "device":{"id":"dev_9","type":"mobile","ip":"73.12.9.20"},
       "geo":{"lat":40.71,"lon":-74.0,"country":"US","city":"New York"},
       "billing":{"country":"US"}}'
```

Response: `decision`, `risk_score` (0-100), `model_probability`, `reasons[]`, `rules_triggered[]`, `explanation[]` (SHAP), `latency_ms`, `model_version`, `policy_version`.

| Endpoint | Purpose |
|---|---|
| `POST /api/v1/score` | Score a payment |
| `GET /api/v1/transactions/:id` | Decision + case status |
| `POST /api/v1/transactions/:id/feedback` | `{"label":"fraud"\|"legit"}` (chargebacks) |
| `POST /api/v1/webhooks/razorpay` | Razorpay `payment.authorized/captured` (paise→₹, HMAC verified) |
| `POST /api/v1/webhooks/stripe` | Stripe `payment_intent.created`, `charge.succeeded` (cents→$, HMAC + replay window) |
| `GET /api/v1/health` | Liveness + model version |

Integration pattern: call `/score` before capture → `APPROVE` capture · `REVIEW` step-up (3-D Secure/OTP) or hold + analyst queue · `DECLINE` cancel. Decide fail-open vs fail-closed for API timeouts (≈300 ms budget).

Verify the webhook security yourself:

```powershell
curl.exe -X POST http://localhost:3000/api/v1/webhooks/razorpay -H "x-razorpay-signature: forged" -d "{}"   # -> 401 bad_signature
```

## 7. Retrain on your own data

The shipped model learned from a public dataset. For a real business, the biggest accuracy gain is retraining on **its own** outcomes:

```powershell
python -m venv venv; .\venv\Scripts\Activate.ps1
pip install -r ml/requirements.txt
# 1. download the training export from the console (Integrations -> Retraining) or GET /api/console/export
# 2. train a candidate into its own folder (needs >= 2,000 settled payments and >= 50 confirmed frauds)
python ml/train.py --format fraudshield --data fraudshield_training_export.csv --out-dir candidate
# 3. prove the TypeScript runtime matches the new model; compare candidate/metrics.json with the live Model page
npx tsx tests/parity-dir.ts candidate
# 4. if better: copy candidate/* into model/, run npm test, commit -> Vercel redeploys
```

Export label policy: **fraud** = analyst-confirmed or chargeback (feedback API); **legit** = cleared by an analyst, or unlabeled and older than the 30-day chargeback window; younger unlabeled payments are left out (outcome not known yet). The live store keeps recent activity only, so download the export regularly and keep the files. Retraining on the public dataset: `python ml/train.py` then `python ml/calibrate_engine.py`. Details in [ml/README.md](ml/README.md).

## 8. Optional Kafka adapter

Kafka needs always-on brokers, which serverless can't host — so it's an *adapter*, not a dependency:

```powershell
docker compose -f streaming/docker-compose.yml up -d
python streaming/producer.py --rate 3
python streaming/kafka_bridge.py --api http://localhost:3000 --key fs_test_demo_key_9f3a1c
```

(The bridge/producer are syntax-checked but were not run against a live broker in this environment.)

## 9. Project layout

```
app/                Next.js pages (console) + API route handlers
  api/v1/           public API: score, transactions, feedback, webhooks, health
  api/console/      console-only endpoints (stats, simulate, policy, model, export…)
lib/model/          gbdt.ts (XGBoost + TreeSHAP in TS), features.ts (online features)
lib/engine/         score pipeline, rules/policy, reasons, stats, case workflow
lib/adapters/       generic validator, razorpay.ts, stripe.ts
lib/store/          memory + Upstash adapters
lib/sim/            traffic simulator (fraud scenarios)
ml/                 train.py, features.py (offline twin of lib/model/features.ts)
model/              fraud_model.json, metrics.json, parity.json (generated)
tests/              run.ts (parity + engine), sim-eval.ts (simulator scoreboard)
streaming/          optional Kafka producer / bridge / docker-compose
legacy/             original semester-project scripts (Streamlit dashboard, Kafka consumer, old training, config)
```

## 10. Going live: production checklist

Everything below is already built; these are the switches an organisation flips.

| Step | How | Why |
|---|---|---|
| 1. Lock the console | set `CONSOLE_PASSWORD` (+ `SESSION_SECRET`) on Vercel | otherwise anyone with the link can change policy or label cards (labels affect scoring) |
| 2. Private API keys | set `FRAUDSHIELD_API_KEYS=key1,key2` | the demo key is public |
| 3. Webhook secrets | set `RAZORPAY_WEBHOOK_SECRET` / `STRIPE_WEBHOOK_SECRET` | the demo secret is public |
| 4. Durable store | Upstash Redis (connected on the live demo) | profiles, decisions and labels survive restarts and are shared across instances |
| 5. Send rich inputs | `card.id` = your card token, `customer.created_at`, `device.user_agent`, `device.id`, `device.ip`, `geo` | every missing field removes a signal (exact card identity alone is worth +0.14 PR-AUC) |
| 6. Close the loop | chargebacks → `POST /api/v1/transactions/:id/feedback`; analysts work the Review queue | confirmed fraud immediately raises risk on that card and becomes training data |
| 7. Retrain on your data | export → `train.py --format fraudshield` → `parity-dir.ts` (section 7) | public-data model → your-data model is the largest real-world gain |
| 8. Tune thresholds | Rules & policy page | trade fraud caught vs customer friction for your margins |
| 9. Monitor | `GET /api/v1/health` (`store_ok`, 503 when degraded), `degraded` flag on responses, Overview KPIs | detect outages and drift |

Reliability built in: per-call store deadline + degraded-mode scoring (no 500s to the checkout), idempotency keys, per-key rate limiting, signed webhooks with a replay window, cross-card device/IP/e-mail linking, same-origin guard and optional login on the console.

Known limits:
* The shipped model is trained on a public dataset; its absolute accuracy on a particular business is unknown until retrained on that business's outcomes (step 7).
* Rules the public data cannot test (impossible travel, geo mismatch, merchant category, watch-list country, new device at night, shared device/IP/e-mail) use domain-knowledge weights, labelled *domain default* in the console.
* FX rates are a static table (use a live feed in production); one shared console password (no per-user accounts or roles yet).
* Roadmap: outbound decision webhooks, scheduled export/retraining job, PSI drift monitoring, SSO + roles.

## Dataset & references

* IEEE-CIS Fraud Detection (Vesta / Kaggle).
* Chawla, N.V. et al. (2002). *SMOTE: Synthetic Minority Over-sampling Technique.* JAIR 16.
* Lundberg, S. et al. (2018). *Consistent Individualized Feature Attribution for Tree Ensembles* (TreeSHAP).
* Apache Kafka, Razorpay and Stripe webhook documentation.

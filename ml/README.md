# ML pipeline

```
python ml/train.py --data data                 # everything below, ~2 min on a laptop
python ml/train.py --sample 150000             # smoke run
python ml/train.py --strategy smote|weight|none|tuned
python ml/train.py --device cpu                # GPU (cuda) is auto-detected and used when available
python ml/train.py --depth 4 --min-child-weight 20 --colsample 0.7 --lr 0.05
```

## What it does

1. **Load** `train_transaction.csv` + `train_identity.csv` (IEEE-CIS) keeping only *portable* columns.
2. **Features** (`features.py`, 45 columns): amount (+log, cents), local hour / weekday, card network & type, target-encoded purchaser / recipient e-mail-domain risk (out-of-fold on train), e-mail match, device type, and **causal per-card behaviour**: transactions in the last 1 h / 24 h / 7 d, spend in 24 h, seconds since previous, card age, running mean / std / max of amount and ratios, distinct e-mail domains seen; v2 adds 10-min / 30-day activity, same-amount repeats, amount change and gap irregularity, time-of-day vs the card's usual hours, new e-mail / recipient / device type for the card, and device context from the user agent (OS, browser + version, mobile, screen, device brand); v3 adds feedback: confirmed fraud on the card's earlier payments, known after a 30-day label delay (`LABEL_DELAY_DAYS`). "Causal" = a row only sees rows strictly before it, and labels only once they would really be known.
3. **Split by time** 70 / 15 / 15. Never shuffled.
4. **Imbalance study** on the same learner: no resampling · class weight · SMOTE-NC (train rows only).
5. **Select** by validation PR-AUC among arms that handle missing values natively; **isotonic-calibrate** on validation; derive review / decline thresholds (precision targets) on validation.
6. **Export** trees (+ node covers for TreeSHAP), calibration table, encodings, thresholds → `model/fraud_model.json`; held-out curves/tables → `model/metrics.json`; replayable card histories with Python's predictions → `model/parity.json`.

## Engine calibration and live audit

```
python ml/calibrate_engine.py                  # fit rule weights + engine thresholds on VALID, report TEST
python ml/prep_live_eval.py ml/_logs/eval_events.json
npx tsx tests/live-eval.ts ml/_logs/eval_events.json https://YOUR-APP.vercel.app YOUR_API_KEY
```

`calibrate_engine.py` writes `model/engine_calibration.json` (loaded by `lib/engine/rules.ts`). `live-eval.ts` replays held-out
transactions through a deployed instance and checks live == local and accuracy on the untouched test window.

## Train/serve parity contract

`features.py` (offline, vectorised) and `lib/model/features.ts` (online, per transaction) must stay numerically identical. `npm test` enforces it:

* all 45 features equal for 553 transactions of 40 real cards (12 with device context, 8 with fraud history; labels replayed with the same 30-day arrival delay) event by event,
* raw margin matches `xgboost.predict(output_margin=True)` (≈ 1e-5 observed — xgboost sums leaves in float32; checked ≤ 1e-4),
* TreeSHAP matches `xgboost.predict(pred_contribs=True)` (≈ 2e-6 observed; checked ≤ 5e-3),
* SHAP values sum to the margin.

If you add a feature: implement it in both files, retrain, run `npm test`.

## Bring your own data

Map your history to the columns used in `load()` (`t` seconds, `amt` USD, `card_network`, `card_type`, `p_email`, `r_email`, `device_type`, a `uid` = your card fingerprint, label `isFraud`). The console's *Export labelled CSV* gives analyst / chargeback labels in a compatible shape (`/api/console/export`).

## Why the numbers are what they are

See the README section "Model results": time-ordered evaluation, portable features only, SMOTE benchmarked and reported even though it lost.

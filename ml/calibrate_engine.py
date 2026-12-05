"""Fit the rules engine to real data (run after ml/train.py).

The decision engine combines the model with rules: risk = 1 - (1 - p_model) * PROD(1 - w_rule).
Hand-set rule weights were tuned for the simulator's textbook attacks; on real traffic some of them
penalise genuine payments. This script:

  1. re-creates every rule that IEEE-CIS can exercise, exactly as lib/engine/rules.ts defines it
     (velocity_burst, card_testing, amount_spike, new_card_high_value, risky_email),
  2. fits their weights by coordinate search on the VALIDATION window (maximise PR-AUC of the
     combined engine score),
  3. derives the engine's review / decline thresholds on the same validation window,
  4. reports before/after on the untouched TEST window, and
  5. writes model/engine_calibration.json, which lib/engine/rules.ts loads as its defaults.

Rules the dataset cannot exercise (impossible travel, geo/billing mismatch, merchant category,
watch-list country, new device at night) keep their domain-knowledge weights.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score, precision_recall_curve, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "ml"))
import train as T  # noqa: E402

DISPOSABLE = {"anonymous.com", "mailinator.com", "guerrillamail.com", "10minutemail.com", "tempmail.com", "yopmail.com",
              "trashmail.com", "sharklasers.com", "throwawaymail.com", "dispostable.com", "getnada.com", "maildrop.cc"}
# hand-set weights before calibration. risky_email is evaluated for evidence only: its sole trigger in IEEE-CIS is
# anonymous.com, which the data shows is NOT risky; after removing it the rule never fires here, so it keeps its
# domain weight for genuine throw-away providers (mailinator, guerrillamail, ...).
CURRENT = {"velocity_burst": 0.45, "card_testing": 0.6, "amount_spike": 0.3, "new_card_high_value": 0.22, "risky_email": 0.2}
FIT = ["velocity_burst", "card_testing", "amount_spike", "new_card_high_value"]
DECLINE_PRECISION = 0.75
GRID = [0.0, 0.02, 0.05, 0.1, 0.15, 0.2, 0.3, 0.45, 0.6, 0.8]


def rule_frame(df: pd.DataFrame) -> pd.DataFrame:
    """Rule firings, computed the way lib/engine/rules.ts does (prior state of the card only)."""
    d = df.sort_values(["uid", "t", "TransactionID"]).reset_index(drop=True)
    n = len(d)
    t = d["t"].to_numpy(float)
    amt = d["amt"].to_numpy(float)
    code = pd.factorize(d["uid"])[0].astype("int64")
    big = float(2 ** 33)
    key = code * big + t
    pos = np.arange(n)
    left1h = np.searchsorted(key, code * big + (t - 3600), side="right")
    n1 = pos - left1h
    small = (amt <= 10).astype(float)
    cs = np.concatenate([[0.0], np.cumsum(small)])
    small1h = cs[pos] - cs[left1h]
    g = pd.Series(amt).groupby(code, sort=False)
    n_prior = g.cumcount().to_numpy()
    mean = np.where(n_prior > 0, (g.cumsum().to_numpy() - amt) / np.maximum(n_prior, 1), np.nan)
    mx = np.where(n_prior > 0, g.cummax().shift(1).to_numpy(), np.nan)
    with np.errstate(divide="ignore", invalid="ignore"):
        ratio, over = amt / mean, amt / mx
    dom = d["p_email"].astype("object").where(d["p_email"].notna(), "")
    return pd.DataFrame({
        "TransactionID": d["TransactionID"].to_numpy(),
        "velocity_burst": n1 >= 6,
        "card_testing": (n1 + 1 >= 3) & (amt <= 10) & (small1h + 1 >= 3),
        "amount_spike": (n_prior >= 3) & (np.nan_to_num(ratio) >= 6) & (np.nan_to_num(over) >= 1.5),
        "new_card_high_value": (n_prior == 0) & (amt >= 400),
        "risky_email": dom.isin(DISPOSABLE).to_numpy(),
    })


def combine(p: np.ndarray, R: pd.DataFrame, w: dict) -> np.ndarray:
    keep = 1 - p
    for r, wt in w.items():
        keep = keep * np.where(R[r].to_numpy(), 1 - wt, 1.0)
    return np.minimum(0.999, 1 - keep)


def thresholds(y: np.ndarray, s: np.ndarray) -> tuple[float, float]:
    """Same recipe as ml/train.py, applied to the COMBINED engine score."""
    prec, rec, thr = precision_recall_curve(y, s)
    f1 = 2 * prec[:-1] * rec[:-1] / np.maximum(prec[:-1] + rec[:-1], 1e-9)
    t_f1 = float(thr[int(np.argmax(f1))])

    def at(pmin):
        ok = np.where(prec[:-1] >= pmin)[0]
        return float(thr[ok[0]]) if len(ok) else t_f1

    # Auto-decline only when confident (>= 75% of declined payments are fraud on validation): a wrongly
    # declined customer is lost revenue and trust; borderline cases go to REVIEW (step-up / analyst) instead.
    t_decline = max(at(DECLINE_PRECISION), t_f1)
    return min(at(0.20), t_decline * 0.6), t_decline


def report(name, y, s, review, decline):
    fr, ge = y == 1, y == 0
    flag, dec = s >= review, s >= decline
    out = {"pr_auc": average_precision_score(y, s), "roc_auc": roc_auc_score(y, s),
           "fraud_flagged": flag[fr].mean(), "fraud_declined": dec[fr].mean(),
           "genuine_review": (flag & ~dec)[ge].mean(), "genuine_declined": dec[ge].mean()}
    print(f"  {name:34s} PR-AUC {out['pr_auc']:.4f}  ROC {out['roc_auc']:.4f}  fraud flagged {out['fraud_flagged']:.1%} "
          f"(declined {out['fraud_declined']:.1%})  genuine review {out['genuine_review']:.1%} declined {out['genuine_declined']:.2%}")
    return out


def main():
    hold = pd.read_pickle(ROOT / "ml" / "_logs" / "holdout_predictions.pkl")
    df = T.load(ROOT / "data", None)
    R = rule_frame(df)
    data = hold.merge(R, on="TransactionID").merge(df[["TransactionID", "isFraud", "p_email"]], on="TransactionID")
    va, te = data[data.split == "valid"].reset_index(drop=True), data[data.split == "test"].reset_index(drop=True)
    yv, yt = va["isFraud"].to_numpy(), te["isFraud"].to_numpy()
    base = yv.mean()

    print("rule evidence on the validation window (fraud rate when the rule fires vs base rate):")
    for r in CURRENT:
        f = va[r].to_numpy()
        print(f"  {r:22s} fires {f.sum():6d}x  fraud rate {yv[f].mean() if f.any() else float('nan'):.1%}  (base {base:.1%})")
    anon = va["p_email"].eq("anonymous.com").to_numpy()
    print(f"  anonymous.com           seen {anon.sum():6d}x  fraud rate {yv[anon].mean():.1%}  -> NOT a throw-away domain in real data")

    # fit weights: coordinate search, 3 passes, maximise validation PR-AUC of the combined score
    w = {r: CURRENT[r] for r in FIT}
    best = average_precision_score(yv, combine(va["p"].to_numpy(), va, w))
    for _ in range(3):
        for r in FIT:
            for g in GRID:
                trial = {**w, r: g}
                s = average_precision_score(yv, combine(va["p"].to_numpy(), va, trial))
                if s > best + 1e-6:
                    best, w = s, trial
    print("fitted weights:", w)

    pol = json.loads((ROOT / "model" / "fraud_model.json").read_text())["thresholds"]
    old_review, old_decline = pol["review"], min(pol["decline"], 0.55)
    sv = combine(va["p"].to_numpy(), va, w)
    new_review, new_decline = thresholds(yv, sv)
    print(f"engine thresholds (fitted on validation): review >= {new_review:.3f}  decline >= {new_decline:.3f}")

    print("UNTOUCHED TEST WINDOW:")
    report("model only", yt, te["p"].to_numpy(), old_review, old_decline)
    before = report("engine, hand-set rules (before)", yt, combine(te["p"].to_numpy(), te, CURRENT), old_review, old_decline)
    after = report("engine, calibrated rules", yt, combine(te["p"].to_numpy(), te, w), new_review, new_decline)

    out = {
        "fitted_on": "validation window (70-85% of the timeline)",
        "rule_weights": w,
        "not_testable_on_ieee": ["impossible_travel", "country_mismatch", "high_risk_merchant", "new_device_night",
                                 "high_risk_country", "risky_email (genuine throw-away domains)"],
        "thresholds": {"review": round(new_review, 4), "decline": round(new_decline, 4)},
        "disposable_email_excluded": ["anonymous.com"],
        "test_before": before, "test_after": after,
    }
    (ROOT / "model" / "engine_calibration.json").write_text(json.dumps(out, indent=1, default=float))
    print("wrote model/engine_calibration.json")


if __name__ == "__main__":
    main()

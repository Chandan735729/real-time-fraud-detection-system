"""Train the production fraud model and export it for the Vercel runtime.

    python ml/train.py --data data            # full run (a few minutes)
    python ml/train.py --data data --sample 150000   # quick smoke run

What it does
  1. Loads IEEE-CIS (transaction + identity) and keeps only PORTABLE fields.
  2. Builds causal per-card velocity / behaviour features (ml/features.py).
  3. Splits strictly BY TIME: 70% train / 15% validation / 15% test.
  4. Compares three imbalance strategies on the same XGBoost learner:
        none (baseline) | class weight | SMOTE-NC (train only)
  5. Picks the winner on validation PR-AUC, isotonic-calibrates its scores so
     "probability" means probability, derives decision thresholds.
  6. Exports   model/fraud_model.json   (trees + calibration + encodings)
               model/metrics.json       (held-out metrics & curves for the UI)
               model/parity.json        (fixtures proving Python == TypeScript)
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.metrics import (
    average_precision_score,
    precision_recall_curve,
    roc_auc_score,
    roc_curve,
)
from xgboost import XGBClassifier

sys.path.insert(0, str(Path(__file__).parent))
from features import FEATURES, build_features, oof_target_encode, smoothed_rate  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "model"
SEED = 42


def log(msg: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def load(data_dir: Path, sample: int | None) -> pd.DataFrame:
    log("loading raw transactions")
    cols = ["TransactionID", "isFraud", "TransactionDT", "TransactionAmt", "card1", "card2", "card3",
            "card4", "card5", "card6", "addr1", "P_emaildomain", "R_emaildomain"]
    tx = pd.read_csv(data_dir / "train_transaction.csv", usecols=cols)
    idn = pd.read_csv(data_dir / "train_identity.csv", usecols=["TransactionID", "DeviceType"])
    df = tx.merge(idn, on="TransactionID", how="left")
    df = df.rename(columns={
        "TransactionDT": "t", "TransactionAmt": "amt", "card4": "card_network", "card6": "card_type",
        "P_emaildomain": "p_email", "R_emaildomain": "r_email", "DeviceType": "device_type",
    })
    for c in ("card_network", "card_type", "p_email", "r_email", "device_type"):
        df[c] = df[c].astype("object").where(df[c].notna(), np.nan)
        df[c] = df[c].map(lambda v: v.lower() if isinstance(v, str) else v)
    # a card identity proxy; in production this is simply the card fingerprint / token you send
    uid = (df["card1"].astype(str) + "|" + df["card2"].astype(str) + "|" + df["card3"].astype(str)
           + "|" + df["card5"].astype(str) + "|" + df["addr1"].astype(str))
    df["uid"] = uid
    df = df.sort_values(["t", "TransactionID"]).reset_index(drop=True)
    if sample:
        df = df.iloc[:sample].copy()
    log(f"rows={len(df):,} fraud_rate={df['isFraud'].mean():.4%}")
    return df


def pr_at(y, p, thr):
    pred = p >= thr
    tp = int((pred & (y == 1)).sum())
    fp = int((pred & (y == 0)).sum())
    fn = int((~pred & (y == 1)).sum())
    tn = int((~pred & (y == 0)).sum())
    prec = tp / max(tp + fp, 1)
    rec = tp / max(tp + fn, 1)
    f1 = 2 * prec * rec / max(prec + rec, 1e-9)
    return dict(threshold=float(thr), precision=prec, recall=rec, f1=f1, tp=tp, fp=fp, fn=fn, tn=tn,
                fpr=fp / max(fp + tn, 1))


def downsample(x, y, k=200):
    if len(x) <= k:
        return list(map(float, x)), list(map(float, y))
    idx = np.unique(np.linspace(0, len(x) - 1, k).astype(int))
    return [float(x[i]) for i in idx], [float(y[i]) for i in idx]


def fit_arm(name, Xtr, ytr, Xva, yva, params):
    log(f"training arm: {name} (train rows {len(Xtr):,}, fraud {ytr.mean():.2%})")
    m = XGBClassifier(objective="binary:logistic", eval_metric="aucpr", tree_method="hist", n_jobs=-1,
                      random_state=SEED, early_stopping_rounds=40, **params)
    m.fit(Xtr, ytr, eval_set=[(Xva, yva)], verbose=False)
    return m


def tree_to_compact(tree: dict) -> dict:
    return {
        "f": tree["split_indices"],
        "t": [round(float(x), 7) for x in tree["split_conditions"]],
        "l": tree["left_children"],
        "r": tree["right_children"],
        "d": [int(x) for x in tree["default_left"]],
        "v": [round(float(x), 7) for x in tree["base_weights"]],
        "c": [round(float(x), 4) for x in tree["sum_hessian"]],
    }


def export_booster(model: XGBClassifier, best_iter: int) -> tuple[list, float]:
    booster = model.get_booster()
    cfg = json.loads(booster.save_config())
    base_score = float(str(cfg["learner"]["learner_model_param"]["base_score"]).strip("[]"))
    raw = json.loads(booster.save_raw(raw_format="json"))
    trees = raw["learner"]["gradient_booster"]["model"]["trees"][: best_iter]
    base_margin = float(np.log(base_score / (1 - base_score)))
    return [tree_to_compact(t) for t in trees], base_margin


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(ROOT / "data"))
    ap.add_argument("--sample", type=int, default=None)
    ap.add_argument("--depth", type=int, default=5)
    ap.add_argument("--min-child-weight", type=float, default=5)
    ap.add_argument("--colsample", type=float, default=0.85)
    ap.add_argument("--lr", type=float, default=0.06)
    ap.add_argument("--strategy", default="auto", choices=["auto", "none", "weight", "smote"],
                    help="force a strategy instead of picking the best on validation PR-AUC")
    args = ap.parse_args()

    df = load(Path(args.data), args.sample)

    n = len(df)
    i_tr, i_va = int(n * 0.70), int(n * 0.85)
    split = np.array(["train"] * i_tr + ["valid"] * (i_va - i_tr) + ["test"] * (n - i_va))
    df["split"] = split
    log(f"time split  train<{df['t'].iloc[i_tr]:,}  valid<{df['t'].iloc[i_va]:,}  test>=")

    # ---- target-encoded e-mail risk (fit on TRAIN only; train rows use out-of-fold values) ----
    tr = df[df.split == "train"]
    prior = float(tr["isFraud"].mean())
    email_maps = {"p": smoothed_rate(tr, "p_email", prior), "r": smoothed_rate(tr, "r_email", prior)}

    # ---- features: sort by (uid, t, id) so velocity windows are contiguous ----
    df["_ord"] = np.arange(len(df))
    d2 = df.sort_values(["uid", "t", "TransactionID"]).reset_index(drop=True)
    feats = build_features(d2, email_maps, prior)
    # out-of-fold encodings for training rows (avoid label leakage)
    mtr = (d2["split"] == "train").to_numpy()
    for col, key in (("p_email", "p_email_risk"), ("r_email", "r_email_risk")):
        sub = d2[mtr]
        feats.loc[mtr, key] = oof_target_encode(sub.reset_index(drop=True), col, prior)
    keep = d2[["_ord", "split", "isFraud"]]
    d2 = pd.concat([keep, feats], axis=1).sort_values("_ord").reset_index(drop=True)

    tr_df, va_df, te_df = (d2[d2.split == s] for s in ("train", "valid", "test"))
    Xtr, ytr = tr_df[FEATURES], tr_df["isFraud"].to_numpy()
    Xva, yva = va_df[FEATURES], va_df["isFraud"].to_numpy()
    Xte, yte = te_df[FEATURES], te_df["isFraud"].to_numpy()

    base = dict(n_estimators=900, learning_rate=args.lr, max_depth=args.depth, min_child_weight=args.min_child_weight,
                subsample=0.85, colsample_bytree=args.colsample, reg_lambda=2.0, gamma=0.0)
    arms = {}

    # --- arm 1: baseline
    arms["none"] = fit_arm("baseline (no resampling)", Xtr, ytr, Xva, yva, base)
    # --- arm 2: class weights
    spw = float((ytr == 0).sum() / max((ytr == 1).sum(), 1))
    arms["weight"] = fit_arm("class weight", Xtr, ytr, Xva, yva, {**base, "scale_pos_weight": min(spw, 10.0)})
    # --- arm 3: SMOTE-NC (training data only!)
    from imblearn.over_sampling import SMOTENC
    cat_idx = [FEATURES.index(c) for c in ("card_network", "card_type", "device_type", "email_match")]
    Xtr_f = Xtr.fillna(-1)
    log("SMOTE-NC resampling (train only)")
    sm = SMOTENC(categorical_features=cat_idx, sampling_strategy=0.5, k_neighbors=5, random_state=SEED)
    Xs, ys = sm.fit_resample(Xtr_f, ytr)
    Xs = pd.DataFrame(Xs, columns=FEATURES)
    arms["smote"] = fit_arm("SMOTE-NC", Xs, ys, Xva.fillna(-1), yva, base)

    def prep(name, X):
        return X.fillna(-1) if name == "smote" else X

    comparison = {}
    for name, m in arms.items():
        pv = m.predict_proba(prep(name, Xva))[:, 1]
        pt = m.predict_proba(prep(name, Xte))[:, 1]
        comparison[name] = {
            "best_iteration": int(m.best_iteration + 1),
            "valid_pr_auc": float(average_precision_score(yva, pv)),
            "valid_roc_auc": float(roc_auc_score(yva, pv)),
            "test_pr_auc": float(average_precision_score(yte, pt)),
            "test_roc_auc": float(roc_auc_score(yte, pt)),
        }
        log(f"  {name:7s} valid PR-AUC {comparison[name]['valid_pr_auc']:.4f}  test PR-AUC "
            f"{comparison[name]['test_pr_auc']:.4f}  test ROC-AUC {comparison[name]['test_roc_auc']:.4f}")

    if args.strategy != "auto":
        winner = args.strategy
    else:
        # SMOTE-NC needs -1 imputation which the runtime does not do; the runtime keeps NaN semantics.
        # So the deployable candidates are arms that natively handle missing values.
        deployable = {k: v for k, v in comparison.items() if k != "smote"}
        winner = max(deployable, key=lambda k: deployable[k]["valid_pr_auc"])
    log(f"selected strategy: {winner}")
    if winner == "smote":
        log("NOTE: smote winner is trained with -1 imputation; exported model will treat missing as -1 as well")
    model = arms[winner]
    impute = -1.0 if winner == "smote" else None

    # ---- calibration on validation, evaluation on untouched test ----
    raw_va = model.predict_proba(prep(winner, Xva))[:, 1]
    raw_te = model.predict_proba(prep(winner, Xte))[:, 1]
    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0005, y_max=0.999).fit(raw_va, yva)
    cal_va, cal_te = iso.predict(raw_va), iso.predict(raw_te)

    # threshold derivation on validation (calibrated)
    prec, rec, thr = precision_recall_curve(yva, cal_va)
    f1 = 2 * prec[:-1] * rec[:-1] / np.maximum(prec[:-1] + rec[:-1], 1e-9)
    t_f1 = float(thr[int(np.argmax(f1))])

    def thr_for_precision(p):
        ok = np.where(prec[:-1] >= p)[0]
        return float(thr[ok[0]]) if len(ok) else t_f1

    t_decline = max(thr_for_precision(0.60), t_f1)
    t_review = min(thr_for_precision(0.20), t_decline * 0.6)
    log(f"thresholds  review>={t_review:.3f}  decline>={t_decline:.3f}  (f1-opt {t_f1:.3f})")

    # three-way decision report on test set
    def three_way(p, y):
        approve = p < t_review
        decline = p >= t_decline
        review = ~approve & ~decline
        fraud, legit = (y == 1), (y == 0)
        return {
            "approve": int(approve.sum()), "review": int(review.sum()), "decline": int(decline.sum()),
            "fraud_total": int(fraud.sum()),
            "fraud_declined": int((decline & fraud).sum()), "fraud_reviewed": int((review & fraud).sum()),
            "fraud_missed": int((approve & fraud).sum()),
            "legit_declined": int((decline & legit).sum()), "legit_reviewed": int((review & legit).sum()),
            "legit_total": int(legit.sum()),
        }

    fpr, tpr, _ = roc_curve(yte, cal_te)
    pp, rr, _ = precision_recall_curve(yte, cal_te)
    roc_x, roc_y = downsample(fpr, tpr)
    pr_x, pr_y = downsample(rr[::-1], pp[::-1])
    bins = np.linspace(0, 1, 26)
    hist_legit = np.histogram(cal_te[yte == 0], bins=bins)[0].tolist()
    hist_fraud = np.histogram(cal_te[yte == 1], bins=bins)[0].tolist()
    sweep = [pr_at(yte, cal_te, t) for t in (0.05, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9)]

    imp = model.get_booster().get_score(importance_type="total_gain")
    tot = sum(imp.values()) or 1.0
    importance = sorted(
        [{"feature": f, "gain": float(imp.get(f, 0.0) / tot)} for f in FEATURES], key=lambda x: -x["gain"])

    metrics = {
        "dataset": "IEEE-CIS Fraud Detection (Vesta / Kaggle), train_transaction + train_identity",
        "rows": int(n), "fraud_rate": float(df["isFraud"].mean()),
        "split": {"method": "time-ordered", "train": int(len(tr_df)), "valid": int(len(va_df)),
                  "test": int(len(te_df))},
        "selected_strategy": winner,
        "strategy_comparison": comparison,
        "test": {
            "roc_auc": float(roc_auc_score(yte, cal_te)),
            "pr_auc": float(average_precision_score(yte, cal_te)),
            "base_rate": float(yte.mean()),
            "at_review": pr_at(yte, cal_te, t_review),
            "at_decline": pr_at(yte, cal_te, t_decline),
            "three_way": three_way(cal_te, yte),
            "sweep": sweep,
        },
        "curves": {"roc": {"x": roc_x, "y": roc_y}, "pr": {"x": pr_x, "y": pr_y}},
        "score_histogram": {"bins": bins.tolist(), "legit": hist_legit, "fraud": hist_fraud},
        "feature_importance": importance,
        "legacy_benchmark": {"note": "Original semester model used all 229 proprietary Vesta features "
                                     "(not producible by a real merchant).",
                             "roc_auc": 0.9081, "precision": 0.6467, "recall": 0.4772, "f1": 0.5492},
        "trained_at": datetime.now(timezone.utc).isoformat(),
    }

    # ---- export model ----
    trees, base_margin = export_booster(model, model.best_iteration + 1)
    cx, cy = downsample(iso.X_thresholds_, iso.y_thresholds_, 150)
    version = "fraudnet-" + datetime.now(timezone.utc).strftime("%Y.%m.%d")
    ref = {c: [float(x) for x in Xtr[c].quantile([0.01, 0.5, 0.99]).fillna(0)] for c in FEATURES}
    model_json = {
        "version": version, "strategy": winner, "features": FEATURES, "impute": impute,
        "base_margin": base_margin, "trees": trees,
        "calibration": {"x": cx, "y": cy},
        "email_risk": {"p": email_maps["p"], "r": email_maps["r"], "prior": prior},
        "thresholds": {"review": t_review, "decline": t_decline, "f1_optimal": t_f1},
        "reference": ref,
    }
    OUT.mkdir(exist_ok=True)
    (OUT / "fraud_model.json").write_text(json.dumps(model_json, separators=(",", ":")))
    (OUT / "metrics.json").write_text(json.dumps({**metrics, "version": version}, indent=1))
    size = (OUT / "fraud_model.json").stat().st_size / 1e6
    log(f"wrote model/fraud_model.json ({size:.2f} MB, {len(trees)} trees)")

    # ---- parity fixtures: replay complete histories of some cards ----
    rng = np.random.default_rng(SEED)
    cnt = df.groupby("uid").size()
    elig = cnt[(cnt >= 8) & (cnt <= 45)].index.to_numpy()
    pick = set(rng.choice(elig, size=min(24, len(elig)), replace=False).tolist())
    sub = df[df["uid"].isin(pick)].sort_values(["uid", "t", "TransactionID"]).reset_index(drop=True)
    sub_feats = build_features(sub, email_maps, prior)  # final (non-OOF) encodings == what runtime uses
    raw_cols = sub[["card_network", "card_type", "device_type"]].copy()
    sub = pd.concat([sub.drop(columns=[c for c in FEATURES if c in sub.columns]), sub_feats], axis=1)
    Xp = prep(winner, sub[FEATURES])
    booster = model.get_booster()
    import xgboost as xgb
    dm = xgb.DMatrix(Xp.to_numpy(dtype="float32"), feature_names=FEATURES)
    margin = booster.predict(dm, output_margin=True, iteration_range=(0, model.best_iteration + 1))
    contribs = booster.predict(dm, pred_contribs=True, iteration_range=(0, model.best_iteration + 1))
    raw_p = 1 / (1 + np.exp(-margin))
    events = []
    for i, (_, r) in enumerate(sub.iterrows()):
        def nz(v):
            return None if (isinstance(v, float) and np.isnan(v)) else v
        events.append({
            "uid": r["uid"], "t": float(r["t"]), "amt": float(r["amt"]),
            "card_network": nz(raw_cols["card_network"].iloc[i]), "card_type": nz(raw_cols["card_type"].iloc[i]),
            "p_email": nz(r["p_email"]), "r_email": nz(r["r_email"]), "device_type": nz(raw_cols["device_type"].iloc[i]),
            "features": [None if np.isnan(v) else float(v) for v in sub[FEATURES].iloc[i].to_numpy()],
            "margin": float(margin[i]), "raw_prob": float(raw_p[i]), "calibrated": float(iso.predict([raw_p[i]])[0]),
            "contribs": [float(x) for x in contribs[i]],
        })
    events.sort(key=lambda e: (e["uid"], e["t"]))
    (OUT / "parity.json").write_text(json.dumps({"features": FEATURES, "events": events}, separators=(",", ":")))
    log(f"wrote model/parity.json ({len(events)} events, {len(pick)} cards)")

    log("---- HELD-OUT TEST RESULTS ----")
    log(f"ROC-AUC {metrics['test']['roc_auc']:.4f}   PR-AUC {metrics['test']['pr_auc']:.4f}  "
        f"(base rate {metrics['test']['base_rate']:.3%})")
    tw = metrics["test"]["three_way"]
    log(f"fraud caught: declined {tw['fraud_declined']} + review {tw['fraud_reviewed']} of {tw['fraud_total']}; "
        f"legit friction: declined {tw['legit_declined']} / reviewed {tw['legit_reviewed']} of {tw['legit_total']}")


if __name__ == "__main__":
    main()

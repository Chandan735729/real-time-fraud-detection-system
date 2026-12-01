"""Portable feature engineering for the fraud model.

Design rule: every feature here can be computed ONLINE (per transaction, from a
small per-card profile) with exactly the same result as OFFLINE (vectorised over
history). The TypeScript runtime in lib/model/features.ts mirrors this file, and
ml/train.py exports parity fixtures that prove the two agree.

Only fields that any payment organisation can send are used. The anonymised
Vesta columns (V*, C*, D*, M*) of IEEE-CIS are intentionally NOT used: nobody
outside Vesta can produce them, so a model built on them could not be served
from a real payment API.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

HOUR = 3600
DAY = 86400
WEEK = 7 * DAY

FEATURES = [
    "amt",
    "log_amt",
    "amt_frac",
    "hour",
    "dow",
    "card_network",
    "card_type",
    "p_email_risk",
    "r_email_risk",
    "email_match",
    "device_type",
    "n_1h",
    "n_24h",
    "n_7d",
    "sum_24h",
    "sec_since_last",
    "n_prior",
    "card_age_sec",
    "amt_mean_prior",
    "amt_ratio",
    "amt_z",
    "amt_max_prior",
    "amt_over_max",
    "n_dist_email_prior",
]

CARD_NETWORK = {"visa": 0, "mastercard": 1, "american express": 2, "discover": 3}
CARD_NETWORK_OTHER = 4
CARD_TYPE = {"debit": 0, "credit": 1}
CARD_TYPE_OTHER = 2
DEVICE_TYPE = {"desktop": 0, "mobile": 1}


def _map(series: pd.Series, mapping: dict, other: float) -> np.ndarray:
    s = series.astype("object").where(series.notna(), None)
    out = np.full(len(s), np.nan, dtype="float64")
    for i, v in enumerate(s.to_numpy()):
        if v is None:
            continue
        out[i] = mapping.get(str(v).lower(), other)
    return out


def smoothed_rate(df: pd.DataFrame, col: str, prior: float, m: float = 50.0) -> dict:
    g = df.groupby(col)["isFraud"].agg(["sum", "count"])
    rate = (g["sum"] + prior * m) / (g["count"] + m)
    # only keep domains with enough support, others fall back to the prior
    rate = rate[g["count"] >= 100]
    return {str(k): float(v) for k, v in rate.items()}


def oof_target_encode(df: pd.DataFrame, col: str, prior: float, folds: int = 5, m: float = 50.0):
    """Out-of-fold smoothed fraud rate so training rows never see their own label."""
    enc = np.full(len(df), np.nan)
    idx = np.arange(len(df))
    fold = idx % folds
    for f in range(folds):
        tr = df[fold != f]
        mp = smoothed_rate(tr, col, prior, m)
        va = df[fold == f]
        enc[fold == f] = va[col].map(lambda v: mp.get(str(v), prior) if pd.notna(v) else np.nan).to_numpy()
    return enc


def apply_encoding(series: pd.Series, mapping: dict, prior: float) -> np.ndarray:
    return series.map(lambda v: mapping.get(str(v), prior) if pd.notna(v) else np.nan).to_numpy(dtype="float64")


def build_features(df: pd.DataFrame, email_maps: dict, email_prior: float, oof_train_mask=None) -> pd.DataFrame:
    """df must contain: uid, t (seconds), amt, card_network, card_type, p_email,
    r_email, device_type (raw strings, may be NaN). Rows MUST already be sorted by
    (uid, t, tie) – the caller guarantees the stable order used online."""
    n = len(df)
    t = df["t"].to_numpy(dtype="float64")
    amt = df["amt"].to_numpy(dtype="float64")
    uid_code = pd.factorize(df["uid"])[0].astype("int64")

    out = pd.DataFrame(index=df.index)
    out["amt"] = amt
    out["log_amt"] = np.log1p(amt)
    out["amt_frac"] = np.round(amt - np.floor(amt), 4)
    out["hour"] = ((t // HOUR) % 24).astype("float64")
    out["dow"] = ((t // DAY) % 7).astype("float64")
    out["card_network"] = _map(df["card_network"], CARD_NETWORK, CARD_NETWORK_OTHER)
    out["card_type"] = _map(df["card_type"], CARD_TYPE, CARD_TYPE_OTHER)
    out["p_email_risk"] = apply_encoding(df["p_email"], email_maps["p"], email_prior)
    out["r_email_risk"] = apply_encoding(df["r_email"], email_maps["r"], email_prior)
    same = (df["p_email"].astype(str).to_numpy() == df["r_email"].astype(str).to_numpy()).astype("float64")
    both = (df["p_email"].notna() & df["r_email"].notna()).to_numpy()
    out["email_match"] = np.where(both, same, np.nan)
    out["device_type"] = _map(df["device_type"], DEVICE_TYPE, np.nan)

    # ---- velocity windows (prior rows of the same card within the window) ----
    big = float(2 ** 33)
    key = uid_code.astype("float64") * big + t
    pos = np.arange(n)
    csum_excl = np.concatenate([[0.0], np.cumsum(amt)])
    for name, w in (("n_1h", HOUR), ("n_24h", DAY), ("n_7d", WEEK)):
        left = np.searchsorted(key, uid_code * big + (t - w), side="right")
        left = np.maximum(left, 0)
        out[name] = (pos - left).astype("float64")
        if name == "n_24h":
            out["sum_24h"] = csum_excl[pos] - csum_excl[left]

    g = df.groupby(uid_code, sort=False)
    n_prior = g.cumcount().to_numpy(dtype="float64")
    out["n_prior"] = n_prior
    first_t = pd.Series(t).groupby(uid_code, sort=False).transform("first").to_numpy()
    prev_t = pd.Series(t).groupby(uid_code, sort=False).shift(1).to_numpy()
    out["sec_since_last"] = t - prev_t
    out["card_age_sec"] = np.where(n_prior > 0, t - first_t, np.nan)

    s = pd.Series(amt)
    cs = s.groupby(uid_code, sort=False).cumsum().to_numpy() - amt
    cs2 = (s ** 2).groupby(uid_code, sort=False).cumsum().to_numpy() - amt ** 2
    with np.errstate(divide="ignore", invalid="ignore"):
        mean = np.where(n_prior > 0, cs / n_prior, np.nan)
        var = np.where(n_prior >= 2, np.maximum(cs2 / n_prior - mean ** 2, 0.0), np.nan)
        std = np.sqrt(var)
        mx = s.groupby(uid_code, sort=False).cummax().shift(1).to_numpy()
        mx = np.where(n_prior > 0, mx, np.nan)
        out["amt_mean_prior"] = mean
        out["amt_ratio"] = np.where(n_prior > 0, amt / np.where(mean > 0, mean, np.nan), np.nan)
        out["amt_z"] = np.where((n_prior >= 2) & (std > 1e-6), (amt - mean) / std, np.nan)
        out["amt_max_prior"] = mx
        out["amt_over_max"] = np.where(n_prior > 0, amt / np.where(mx > 0, mx, np.nan), np.nan)

    # distinct purchaser e-mail domains seen BEFORE this transaction
    em = df["p_email"].astype("object").where(df["p_email"].notna(), "__missing__")
    new_flag = (pd.DataFrame({"u": uid_code, "e": em.to_numpy()}).groupby(["u", "e"]).cumcount() == 0).to_numpy()
    new_flag = new_flag & (em.to_numpy() != "__missing__")
    dist_incl = pd.Series(new_flag.astype("float64")).groupby(uid_code, sort=False).cumsum().to_numpy()
    out["n_dist_email_prior"] = dist_incl - new_flag.astype("float64")

    return out[FEATURES]

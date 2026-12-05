"""Build a live-evaluation replay set (used by tests/live-eval.ts):
    python ml/prep_live_eval.py ml/_logs/eval_events.json

Build a live-evaluation replay set from the UNTOUCHED test window (last 15% of the timeline).

Picks cards that are active in the test window and writes each card's FULL history (so the live card
profile is built exactly as it would be in production) as API-shaped events, in global time order.
Only events inside the test window are scored for accuracy; earlier ones just build history.
"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path(r"C:\Users\CHANDAN\PROJECTS_CHANDAN\real-time-fraud-detection-system")
sys.path.insert(0, str(ROOT / "ml"))
import train as T

out = Path(sys.argv[1])
df = T.load(ROOT / "data", None)
n = len(df)
q85 = np.sort(df.t.to_numpy())[int(n * 0.85)]
df["in_test"] = df.t >= q85
cnt = df.groupby("uid").size()
test_cards = df.loc[df.in_test, "uid"].unique()
elig = np.intersect1d(test_cards, cnt[(cnt >= 2) & (cnt <= 30)].index.to_numpy())
fraud_test_cards = df.loc[df.in_test & (df.isFraud == 1), "uid"].unique()
elig_f = np.intersect1d(elig, fraud_test_cards)
rng = np.random.default_rng(2026)
random_cards = set(rng.choice(elig, size=260, replace=False).tolist())
fraud_cards = set(rng.choice(np.setdiff1d(elig_f, list(random_cards)), size=60, replace=False).tolist())
sub = df[df.uid.isin(random_cards | fraud_cards)].sort_values(["t", "TransactionID"])

BASE = 1512000000  # 2017-11-30T00:00:00Z: IEEE day 0 (a Thursday, like unix day 0) -> same hour/weekday features
def nz(v):
    return None if (v is None or (isinstance(v, float) and np.isnan(v))) else v
ids = {u: f"eval_{i:04d}" for i, u in enumerate(sorted(random_cards | fraud_cards))}
events = []
for r in sub.itertuples(index=False):
    dev = {k: v for k, v in {"type": nz(r.device_type), "os": nz(r.os_raw), "browser": nz(r.browser_raw),
                              "screen": nz(r.screen_raw), "model": nz(r.model_raw)}.items() if v is not None}
    body = {
        "transaction_id": f"eval_{int(r.TransactionID)}",
        "timestamp": int(BASE + r.t),
        "amount": round(float(r.amt), 3),
        "currency": "USD",
        "card": {k: v for k, v in {"id": ids[r.uid], "network": nz(r.card_network), "type": nz(r.card_type)}.items() if v is not None},
        "customer": {k: v for k, v in {"email": f"buyer@{r.p_email}" if nz(r.p_email) else None,
                                         "account_age_days": nz(r.account_age_raw)}.items() if v is not None},
        "recipient": {"email": f"recipient@{r.r_email}"} if nz(r.r_email) else {},
        "device": dev,
    }
    events.append({"body": body, "label": int(r.isFraud), "in_test": bool(r.in_test), "t": float(r.t),
                   "group": "fraud_enriched" if r.uid in fraud_cards else "random"})
out.write_text(json.dumps(events))
ev = pd.DataFrame(events)
print(f"cards: {len(random_cards)} random + {len(fraud_cards)} fraud-enriched; events {len(ev)}; "
      f"scored (test window) {ev.in_test.sum()}; frauds in test window: random {int(ev[ev.in_test & (ev.group=='random')].label.sum())} "
      f"/ enriched {int(ev[ev.in_test & (ev.group=='fraud_enriched')].label.sum())}")

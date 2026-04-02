# dashboard.py
# Phase 6: Streamlit dashboard for live fraud monitoring

import sys
import time
from pathlib import Path

import pandas as pd
import streamlit as st

sys.path.insert(0, str(Path(__file__).parent.parent))
from config import ALERT_FILENAME, PREDICTIONS_FILENAME


st.set_page_config(
    page_title="Fraud Detection Live Dashboard",
    page_icon="🛡",
    layout="wide",
)


def load_csv_safe(file_path: Path) -> pd.DataFrame:
    """Load CSV safely and return empty dataframe if missing."""
    if not file_path.exists() or file_path.stat().st_size == 0:
        return pd.DataFrame()
    try:
        return pd.read_csv(file_path)
    except Exception:
        return pd.DataFrame()


def prepare_predictions(predictions: pd.DataFrame) -> pd.DataFrame:
    """Prepare prediction data for UI display."""
    if predictions.empty:
        return predictions

    predictions = predictions.copy()
    predictions["timestamp"] = pd.to_datetime(predictions["timestamp"], errors="coerce")
    predictions["prediction_label"] = predictions["prediction"].map({1: "FRAUD", 0: "NORMAL"})
    predictions = predictions.sort_values("timestamp", ascending=False)
    return predictions


def metric_card(label: str, value: str):
    st.metric(label=label, value=value)


st.title("Real-Time Fraud Detection Dashboard")
st.caption("Live monitoring for transaction scoring and fraud alerts")

with st.sidebar:
    st.header("Dashboard Controls")
    auto_refresh = st.checkbox("Auto refresh", value=True)
    refresh_interval = st.slider("Refresh every (seconds)", min_value=2, max_value=20, value=5)
    rows_to_show = st.slider("Rows to show", min_value=10, max_value=200, value=50)
    st.info("Keep producer.py and predict_stream.py running for live updates.")

predictions_df = prepare_predictions(load_csv_safe(PREDICTIONS_FILENAME))
alerts_df = load_csv_safe(ALERT_FILENAME)

if not predictions_df.empty:
    total_count = len(predictions_df)
    fraud_count = int((predictions_df["prediction"] == 1).sum())
    normal_count = int((predictions_df["prediction"] == 0).sum())
    fraud_rate = (fraud_count / total_count) * 100
    latest_probability = float(predictions_df.iloc[0]["predicted_probability"])
else:
    total_count = 0
    fraud_count = 0
    normal_count = 0
    fraud_rate = 0.0
    latest_probability = 0.0

col1, col2, col3, col4, col5 = st.columns(5)
with col1:
    metric_card("Total Scored", f"{total_count}")
with col2:
    metric_card("Fraud Count", f"{fraud_count}")
with col3:
    metric_card("Normal Count", f"{normal_count}")
with col4:
    metric_card("Fraud Rate", f"{fraud_rate:.2f}%")
with col5:
    metric_card("Latest Probability", f"{latest_probability:.4f}")

left, right = st.columns([1.2, 1])

with left:
    st.subheader("Live Transactions")
    if predictions_df.empty:
        st.warning("No prediction data yet. Start predict_stream.py first.")
    else:
        live_view = predictions_df.head(rows_to_show).copy()
        live_view["timestamp"] = live_view["timestamp"].astype(str)
        st.dataframe(
            live_view[["timestamp", "transaction_id", "predicted_probability", "threshold", "prediction_label"]],
            use_container_width=True,
            hide_index=True,
        )

with right:
    st.subheader("Fraud vs Normal")
    chart_data = pd.DataFrame(
        {
            "label": ["NORMAL", "FRAUD"],
            "count": [normal_count, fraud_count],
        }
    ).set_index("label")
    st.bar_chart(chart_data)

st.subheader("Probability Trend (Most Recent 200 Predictions)")
if predictions_df.empty:
    st.info("Trend chart will appear once predictions are logged.")
else:
    trend_df = predictions_df.head(200).copy()
    trend_df = trend_df.sort_values("timestamp")
    trend_df = trend_df.set_index("timestamp")
    st.line_chart(trend_df[["predicted_probability"]])

st.subheader("Recent Fraud Alerts")
if alerts_df.empty:
    st.info("No fraud alerts logged yet.")
else:
    alert_view = alerts_df.copy().tail(rows_to_show)
    st.dataframe(alert_view, use_container_width=True, hide_index=True)

if auto_refresh:
    time.sleep(refresh_interval)
    st.rerun()

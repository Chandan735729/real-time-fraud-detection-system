# predict_stream.py
# Phase 5: Real-time fraud prediction and alerts from Kafka stream

import csv
import json
import pickle
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
from kafka import KafkaConsumer

sys.path.insert(0, str(Path(__file__).parent.parent))
from config import (
    ALERT_FILENAME,
    DECISION_THRESHOLD_FILE,
    KAFKA_BROKER,
    KAFKA_CONSUMER_GROUP,
    KAFKA_TOPIC,
    MISSING_VALUE_FILL,
    PREDICTIONS_FILENAME,
    PROCESSED_FEATURES_FILE,
    XGBOOST_MODEL_FILE,
    create_directories,
)


def load_model_and_threshold():
    """Load the trained model and the tuned fraud threshold."""
    if not XGBOOST_MODEL_FILE.exists():
        raise FileNotFoundError(f"Missing model file: {XGBOOST_MODEL_FILE}")
    if not DECISION_THRESHOLD_FILE.exists():
        raise FileNotFoundError(f"Missing threshold file: {DECISION_THRESHOLD_FILE}")

    with open(XGBOOST_MODEL_FILE, "rb") as file:
        model = pickle.load(file)

    with open(DECISION_THRESHOLD_FILE, "r", encoding="utf-8") as file:
        threshold_data = json.load(file)

    threshold = float(threshold_data["best_threshold"])
    return model, threshold


def load_feature_columns():
    """Load the feature order used during training."""
    if not PROCESSED_FEATURES_FILE.exists():
        raise FileNotFoundError(f"Missing feature names file: {PROCESSED_FEATURES_FILE}")

    with open(PROCESSED_FEATURES_FILE, "r", encoding="utf-8") as file:
        feature_columns = [line.strip() for line in file if line.strip()]

    return feature_columns


def build_feature_frame(message_data: dict, feature_columns: list[str]) -> pd.DataFrame:
    """Convert a Kafka message into a single-row feature dataframe.

    The producer sends model-ready feature rows, so we mainly need to:
    - preserve column order
    - fill any missing values with the same value used in training
    - coerce values to numeric where possible
    """
    row = {column: message_data.get(column, MISSING_VALUE_FILL) for column in feature_columns}
    frame = pd.DataFrame([row], columns=feature_columns)
    frame = frame.apply(pd.to_numeric, errors="coerce").fillna(MISSING_VALUE_FILL)
    return frame


def ensure_output_files():
    """Create CSV outputs if they do not already exist."""
    create_directories()
    if not ALERT_FILENAME.exists():
        with open(ALERT_FILENAME, "w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow([
                "timestamp",
                "transaction_id",
                "predicted_probability",
                "threshold",
                "prediction",
            ])

    if not PREDICTIONS_FILENAME.exists():
        with open(PREDICTIONS_FILENAME, "w", newline="", encoding="utf-8") as file:
            writer = csv.writer(file)
            writer.writerow([
                "timestamp",
                "transaction_id",
                "predicted_probability",
                "threshold",
                "prediction",
            ])


def save_alert(transaction_id, probability, threshold, prediction):
    """Append a fraud alert to disk."""
    with open(ALERT_FILENAME, "a", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow([
            datetime.now(timezone.utc).isoformat(),
            transaction_id,
            round(float(probability), 6),
            round(float(threshold), 6),
            int(prediction),
        ])


def save_prediction(transaction_id, probability, threshold, prediction):
    """Append every scored transaction for dashboard monitoring."""
    with open(PREDICTIONS_FILENAME, "a", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow([
            datetime.now(timezone.utc).isoformat(),
            transaction_id,
            round(float(probability), 6),
            round(float(threshold), 6),
            int(prediction),
        ])


def main():
    print("=" * 70)
    print("PHASE 5: REAL-TIME PREDICTION + ALERTS")
    print("=" * 70)
    print(f"Kafka broker: {KAFKA_BROKER}")
    print(f"Topic: {KAFKA_TOPIC}")

    model, threshold = load_model_and_threshold()
    feature_columns = load_feature_columns()
    ensure_output_files()

    print(f"✓ Loaded model: {XGBOOST_MODEL_FILE.name}")
    print(f"✓ Tuned fraud threshold: {threshold:.4f}")
    print(f"✓ Loaded {len(feature_columns)} feature columns")

    consumer = KafkaConsumer(
        KAFKA_TOPIC,
        bootstrap_servers=KAFKA_BROKER,
        group_id=f"{KAFKA_CONSUMER_GROUP}_predictor_{uuid.uuid4().hex[:8]}",
        value_deserializer=lambda value: json.loads(value.decode("utf-8")),
        auto_offset_reset="latest",
        enable_auto_commit=True,
    )

    print("\nWaiting for transactions... Press Ctrl+C to stop")

    try:
        for message in consumer:
            transaction = message.value
            transaction_id = transaction.get("TransactionID", transaction.get("stream_id", "unknown"))
            features = build_feature_frame(transaction, feature_columns)
            probability = float(model.predict_proba(features)[:, 1][0])
            prediction = 1 if probability >= threshold else 0

            print("-" * 70)
            print(f"Transaction ID: {transaction_id}")
            print(f"Fraud probability: {probability:.4f}")
            print(f"Threshold:         {threshold:.4f}")
            print(f"Prediction:        {'FRAUD' if prediction == 1 else 'NORMAL'}")

            save_prediction(transaction_id, probability, threshold, prediction)

            if prediction == 1:
                print("ALERT: Fraud detected. Saving alert to log.")
                save_alert(transaction_id, probability, threshold, prediction)

    except KeyboardInterrupt:
        print("\nStopping predictor...")
    finally:
        consumer.close()
        print("✓ Predictor closed")


if __name__ == "__main__":
    main()

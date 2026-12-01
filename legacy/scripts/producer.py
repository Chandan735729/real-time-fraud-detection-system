# producer.py
# Phase 5 support: Kafka producer that sends model-ready feature rows

import json
import random
import sys
import time
from pathlib import Path

import pandas as pd
from kafka import KafkaProducer

sys.path.insert(0, str(Path(__file__).parent.parent))
from config import KAFKA_BROKER, KAFKA_TOPIC, PROCESSED_FEATURES_FILE, PROCESSED_TEST_FILE, RANDOM_STATE

random.seed(RANDOM_STATE)


def load_feature_columns() -> list[str]:
    """Load the feature columns used by the trained model."""
    with open(PROCESSED_FEATURES_FILE, "r", encoding="utf-8") as file:
        return [line.strip() for line in file if line.strip()]


def load_source_data(feature_columns: list[str]) -> pd.DataFrame:
    """Load processed test rows and keep only the model features."""
    data = pd.read_csv(PROCESSED_TEST_FILE)

    # Keep only the columns used by the trained model.
    available_columns = [column for column in feature_columns if column in data.columns]
    missing_columns = [column for column in feature_columns if column not in data.columns]

    if missing_columns:
        print(f"⚠ Missing {len(missing_columns)} training columns in processed test data.")

    data = data[available_columns].copy()
    data = data.fillna(-999)
    return data


def main():
    print("=" * 70)
    print("PHASE 5 SUPPORT: MODEL-READY KAFKA PRODUCER")
    print("=" * 70)
    print(f"Connecting to Kafka broker: {KAFKA_BROKER}")
    print(f"Topic: {KAFKA_TOPIC}")

    feature_columns = load_feature_columns()
    source_data = load_source_data(feature_columns)

    producer = KafkaProducer(
        bootstrap_servers=KAFKA_BROKER,
        value_serializer=lambda value: json.dumps(value).encode("utf-8"),
    )

    print(f"✓ Producer connected successfully")
    print(f"✓ Loaded {len(source_data):,} model-ready rows")
    print("Sending feature rows... Press Ctrl+C to stop")

    try:
        while True:
            row_index = random.randint(0, len(source_data) - 1)
            row = source_data.iloc[row_index].to_dict()

            message = {
                "stream_id": f"stream-{int(time.time() * 1000)}-{row_index}",
                "source_row": row_index,
                **row,
            }

            producer.send(KAFKA_TOPIC, message)
            producer.flush()

            amount = message.get("TransactionAmt", "n/a")
            print(f"Sent row {row_index} | TransactionAmt: {amount} | stream_id: {message['stream_id']}")
            time.sleep(1)

    except KeyboardInterrupt:
        print("\nStopping producer...")
    finally:
        producer.close()
        print("✓ Producer closed")


if __name__ == "__main__":
    main()

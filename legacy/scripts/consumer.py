# consumer.py
# Phase 4: Kafka consumer for receiving transactions

import json
import sys
from pathlib import Path

from kafka import KafkaConsumer

sys.path.insert(0, str(Path(__file__).parent.parent))
from config import KAFKA_BROKER, KAFKA_CONSUMER_GROUP, KAFKA_TOPIC


def main():
    print("=" * 70)
    print("PHASE 4: KAFKA CONSUMER")
    print("=" * 70)
    print(f"Connecting to Kafka broker: {KAFKA_BROKER}")
    print(f"Topic: {KAFKA_TOPIC}")
    print(f"Consumer group: {KAFKA_CONSUMER_GROUP}")

    consumer = KafkaConsumer(
        KAFKA_TOPIC,
        bootstrap_servers=KAFKA_BROKER,
        group_id=KAFKA_CONSUMER_GROUP,
        value_deserializer=lambda value: json.loads(value.decode("utf-8")),
        auto_offset_reset="latest",
        enable_auto_commit=True,
    )

    print("✓ Consumer connected successfully")
    print("Waiting for transactions... Press Ctrl+C to stop")

    try:
        for message in consumer:
            transaction = message.value
            transaction_id = transaction.get('TransactionID', transaction.get('stream_id', 'unknown'))
            print("-" * 70)
            print(f"Received Transaction ID: {transaction_id}")
            if 'TransactionAmt' in transaction:
                print(f"Amount: ${float(transaction['TransactionAmt']):.2f}")
            if 'DT_hour' in transaction:
                print(f"Hour: {transaction['DT_hour']}")
            if 'is_night' in transaction:
                print(f"Night transaction: {transaction['is_night']}")
            if 'simulated_isFraud' in transaction:
                print(f"Simulated Fraud Label: {transaction['simulated_isFraud']}")
            if 'timestamp' in transaction:
                print(f"Received at: {transaction['timestamp']}")

    except KeyboardInterrupt:
        print("\nStopping consumer...")
    finally:
        consumer.close()
        print("✓ Consumer closed")


if __name__ == "__main__":
    main()

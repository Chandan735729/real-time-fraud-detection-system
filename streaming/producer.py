"""Demo payment producer: publishes realistic JSON payment events to a Kafka topic.

    docker compose -f streaming/docker-compose.yml up -d
    python streaming/producer.py --rate 3
    python streaming/kafka_bridge.py --api http://localhost:3000 --key fs_test_demo_key_9f3a1c
"""
from __future__ import annotations

import argparse
import json
import random
import time
import uuid
from datetime import datetime, timezone

try:
    from kafka import KafkaProducer
except ImportError:  # pragma: no cover
    raise SystemExit("pip install kafka-python")

CITIES = [("Mumbai", 19.07, 72.88, "IN", "INR", 330), ("New York", 40.71, -74.0, "US", "USD", -300), ("London", 51.5, -0.12, "GB", "GBP", 0)]
CATS = ["grocery", "restaurants", "fuel", "fashion", "streaming", "electronics"]


def event(cards: int) -> dict:
    i = random.randrange(cards)
    city, lat, lon, cc, cur, tz = CITIES[i % len(CITIES)]
    amount = round(random.lognormvariate(3.2, 0.7) * (83 if cur == "INR" else 1), 2)
    return {
        "transaction_id": f"kfk_{uuid.uuid4().hex[:12]}",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "amount": amount,
        "currency": cur,
        "tz_offset_minutes": tz,
        "card": {"id": f"card_kafka_{i}", "network": random.choice(["visa", "mastercard"]), "type": "credit", "country": cc},
        "customer": {"id": f"cus_{i}", "email": f"user{i}@gmail.com"},
        "merchant": {"category": random.choice(CATS), "country": cc},
        "device": {"id": f"dev_{i}", "type": random.choice(["mobile", "desktop"]), "ip": f"49.36.{i % 255}.{random.randint(1, 254)}"},
        "geo": {"lat": lat, "lon": lon, "country": cc, "city": city},
        "billing": {"country": cc},
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--broker", default="localhost:9092")
    ap.add_argument("--topic", default="payments")
    ap.add_argument("--rate", type=float, default=2.0, help="events per second")
    ap.add_argument("--cards", type=int, default=500)
    a = ap.parse_args()
    p = KafkaProducer(bootstrap_servers=a.broker, value_serializer=lambda v: json.dumps(v).encode(), key_serializer=str.encode)
    print(f"producing to {a.topic} at ~{a.rate}/s (Ctrl+C to stop)")
    try:
        while True:
            e = event(a.cards)
            p.send(a.topic, key=e["transaction_id"], value=e)
            time.sleep(1 / a.rate)
    except KeyboardInterrupt:
        p.flush()


if __name__ == "__main__":
    main()

"""Kafka -> FraudShield bridge (optional ingestion adapter).

Organisations that already move payments through Kafka keep their topology: this
process consumes payment events from a topic and POSTs each one to the scoring API
(`/api/v1/score`), then publishes the decision to a second topic so downstream
consumers (order service, notification service...) can react.

    python streaming/kafka_bridge.py --api https://YOUR-APP.vercel.app --key YOUR_KEY

Message format on the input topic = the same JSON the REST API accepts
(see Integrations -> API reference in the console). Uses the message key (or
`transaction_id`) as the idempotency key, so replays after a crash are safe.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request

try:
    from kafka import KafkaConsumer, KafkaProducer
except ImportError:  # pragma: no cover
    sys.exit("pip install kafka-python")


def score(api: str, key: str, payload: dict, idem: str, retries: int = 4) -> dict:
    body = json.dumps(payload).encode()
    req = urllib.request.Request(
        f"{api.rstrip('/')}/api/v1/score",
        data=body,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "Idempotency-Key": idem},
    )
    for attempt in range(retries):
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return json.loads(r.read())
        except urllib.error.HTTPError as e:
            if e.code in (400, 401, 413, 422):  # not retryable
                return {"error": json.loads(e.read() or b"{}"), "http_status": e.code}
            time.sleep(0.4 * 2**attempt)
        except (urllib.error.URLError, TimeoutError):
            time.sleep(0.4 * 2**attempt)
    return {"error": {"code": "unavailable", "message": "scoring API unreachable"}}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--api", required=True, help="base URL of your FraudShield deployment")
    ap.add_argument("--key", required=True, help="API key")
    ap.add_argument("--broker", default="localhost:9092")
    ap.add_argument("--in-topic", default="payments")
    ap.add_argument("--out-topic", default="payment-decisions")
    ap.add_argument("--group", default="fraudshield-bridge")
    a = ap.parse_args()

    consumer = KafkaConsumer(
        a.in_topic,
        bootstrap_servers=a.broker,
        group_id=a.group,
        enable_auto_commit=False,  # commit only after the decision is published (at-least-once)
        auto_offset_reset="earliest",
        value_deserializer=lambda b: json.loads(b.decode()),
    )
    producer = KafkaProducer(bootstrap_servers=a.broker, value_serializer=lambda v: json.dumps(v).encode())
    print(f"bridge up: {a.in_topic} -> {a.api} -> {a.out_topic}")
    for msg in consumer:
        payload = msg.value
        idem = (msg.key.decode() if msg.key else None) or str(payload.get("transaction_id") or f"{msg.partition}-{msg.offset}")
        res = score(a.api, a.key, payload, idem)
        producer.send(a.out_topic, {"transaction_id": payload.get("transaction_id"), "decision": res})
        producer.flush()
        consumer.commit()
        d = res.get("decision", "ERROR")
        print(f"{idem:<28} {d:<8} risk={res.get('risk_score', '-')}")


if __name__ == "__main__":
    main()

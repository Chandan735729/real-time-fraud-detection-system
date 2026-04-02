# train.py
# Phase 3: Model training and evaluation for fraud detection

import json
import pickle
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)
from xgboost import XGBClassifier

import warnings

warnings.filterwarnings("ignore")

# Make sure we can import config.py from the project root
sys.path.insert(0, str(Path(__file__).parent.parent))
from config import *


def load_processed_data():
    """Load the train and validation data created in Phase 2."""
    if not PROCESSED_TRAIN_FILE.exists():
        raise FileNotFoundError(f"Missing processed training file: {PROCESSED_TRAIN_FILE}")
    if not PROCESSED_VAL_FILE.exists():
        raise FileNotFoundError(f"Missing processed validation file: {PROCESSED_VAL_FILE}")

    train_df = pd.read_csv(PROCESSED_TRAIN_FILE)
    val_df = pd.read_csv(PROCESSED_VAL_FILE)

    X_train = train_df.drop(columns=["isFraud"])
    y_train = train_df["isFraud"]

    X_val = val_df.drop(columns=["isFraud"])
    y_val = val_df["isFraud"]

    return X_train, y_train, X_val, y_val


def train_xgboost(X_train, y_train, X_val, y_val):
    """Train the main fraud detection model."""
    print("\n[1] Training XGBoost model...")

    model = XGBClassifier(
        objective="binary:logistic",
        eval_metric="auc",
        tree_method="hist",
        n_jobs=-1,
        **XGBOOST_PARAMS,
    )

    # Early stopping helps the model stop before overfitting.
    model.fit(
        X_train,
        y_train,
        eval_set=[(X_val, y_val)],
        verbose=50,
    )

    val_proba = model.predict_proba(X_val)[:, 1]
    default_pred = (val_proba >= 0.5).astype(int)

    precision, recall, thresholds = precision_recall_curve(y_val, val_proba)
    f1_values = (2 * precision[:-1] * recall[:-1]) / (precision[:-1] + recall[:-1] + 1e-9)
    best_index = int(np.argmax(f1_values))
    best_threshold = float(thresholds[best_index])
    tuned_pred = (val_proba >= best_threshold).astype(int)

    metrics = {
        "model": "XGBoost",
        "default_threshold": 0.5,
        "best_threshold": best_threshold,
        "default": {
            "precision": float(precision_score(y_val, default_pred, zero_division=0)),
            "recall": float(recall_score(y_val, default_pred, zero_division=0)),
            "f1_score": float(f1_score(y_val, default_pred, zero_division=0)),
            "confusion_matrix": confusion_matrix(y_val, default_pred).tolist(),
            "classification_report": classification_report(
                y_val, default_pred, zero_division=0, output_dict=True
            ),
        },
        "tuned": {
            "precision": float(precision_score(y_val, tuned_pred, zero_division=0)),
            "recall": float(recall_score(y_val, tuned_pred, zero_division=0)),
            "f1_score": float(f1_score(y_val, tuned_pred, zero_division=0)),
            "confusion_matrix": confusion_matrix(y_val, tuned_pred).tolist(),
            "classification_report": classification_report(
                y_val, tuned_pred, zero_division=0, output_dict=True
            ),
        },
        "roc_auc": float(roc_auc_score(y_val, val_proba)),
    }

    return model, metrics


def train_isolation_forest(X_train, y_train, X_val, y_val):
    """Optional anomaly detection baseline.

    Isolation Forest is trained mostly on legitimate transactions because fraud is rare.
    This keeps the model focused on normal behavior.
    """
    print("\n[2] Training optional Isolation Forest baseline...")

    # Use only legitimate transactions for anomaly detection.
    normal_data = X_train[y_train == 0]

    # Sampling keeps runtime practical for a large dataset.
    if len(normal_data) > 50000:
        normal_data = normal_data.sample(n=50000, random_state=RANDOM_STATE)

    model = IsolationForest(
        n_estimators=200,
        contamination=0.05,
        random_state=RANDOM_STATE,
        n_jobs=-1,
    )

    model.fit(normal_data)

    # IsolationForest returns -1 for anomaly, 1 for normal.
    val_scores = model.decision_function(X_val)
    val_pred = (model.predict(X_val) == -1).astype(int)

    metrics = {
        "model": "IsolationForest",
        "precision": float(precision_score(y_val, val_pred, zero_division=0)),
        "recall": float(recall_score(y_val, val_pred, zero_division=0)),
        "f1_score": float(f1_score(y_val, val_pred, zero_division=0)),
        "roc_auc": float(roc_auc_score(y_val, -val_scores)),
        "confusion_matrix": confusion_matrix(y_val, val_pred).tolist(),
        "classification_report": classification_report(
            y_val, val_pred, zero_division=0, output_dict=True
        ),
    }

    return model, metrics


def print_metrics(metrics):
    """Print metrics in a beginner-friendly way."""
    print(f"\nModel: {metrics['model']}")
    print(f"ROC-AUC:    {metrics['roc_auc']:.4f}")
    if "best_threshold" in metrics:
        print(f"Default threshold: 0.5000")
        print(f"Best threshold:    {metrics['best_threshold']:.4f}")
        print("\nDefault 0.5 threshold:")
        print(f"  Precision: {metrics['default']['precision']:.4f}")
        print(f"  Recall:    {metrics['default']['recall']:.4f}")
        print(f"  F1 Score:  {metrics['default']['f1_score']:.4f}")
        print("  Confusion Matrix:")
        print(np.array(metrics["default"]["confusion_matrix"]))
        print("\nTuned threshold:")
        print(f"  Precision: {metrics['tuned']['precision']:.4f}")
        print(f"  Recall:    {metrics['tuned']['recall']:.4f}")
        print(f"  F1 Score:  {metrics['tuned']['f1_score']:.4f}")
        print("  Confusion Matrix:")
        print(np.array(metrics["tuned"]["confusion_matrix"]))
    else:
        print(f"Precision: {metrics['precision']:.4f}")
        print(f"Recall:    {metrics['recall']:.4f}")
        print(f"F1 Score:  {metrics['f1_score']:.4f}")
        print("Confusion Matrix:")
        print(np.array(metrics["confusion_matrix"]))


def save_outputs(best_model, all_metrics):
    """Save the model and metrics to disk."""
    create_directories()

    with open(XGBOOST_MODEL_FILE, "wb") as file:
        pickle.dump(best_model, file)

    with open(METRICS_FILE, "w", encoding="utf-8") as file:
        json.dump(all_metrics, file, indent=2)

    if "xgboost" in all_metrics and "best_threshold" in all_metrics["xgboost"]:
        threshold_payload = {
            "model": "XGBoost",
            "default_threshold": all_metrics["xgboost"]["default_threshold"],
            "best_threshold": all_metrics["xgboost"]["best_threshold"],
        }
        with open(DECISION_THRESHOLD_FILE, "w", encoding="utf-8") as file:
            json.dump(threshold_payload, file, indent=2)

    print(f"\n✓ Saved model to: {XGBOOST_MODEL_FILE}")
    print(f"✓ Saved metrics to: {METRICS_FILE}")
    if DECISION_THRESHOLD_FILE.exists():
        print(f"✓ Saved threshold to: {DECISION_THRESHOLD_FILE}")


def main():
    print("=" * 70)
    print("PHASE 3: MODEL TRAINING + EVALUATION")
    print("=" * 70)

    X_train, y_train, X_val, y_val = load_processed_data()

    print(f"\nLoaded training data: {X_train.shape[0]:,} rows × {X_train.shape[1]} columns")
    print(f"Loaded validation data: {X_val.shape[0]:,} rows × {X_val.shape[1]} columns")
    print(f"Training fraud rate: {y_train.mean() * 100:.2f}%")
    print(f"Validation fraud rate: {y_val.mean() * 100:.2f}%")

    xgb_model, xgb_metrics = train_xgboost(X_train, y_train, X_val, y_val)
    print_metrics(xgb_metrics)

    all_metrics = {"xgboost": xgb_metrics}
    best_model = xgb_model

    # Optional baseline. This is helpful for comparison, but not required.
    if True:
        iso_model, iso_metrics = train_isolation_forest(X_train, y_train, X_val, y_val)
        print_metrics(iso_metrics)
        all_metrics["isolation_forest"] = iso_metrics

        # Keep XGBoost as the primary saved model because it is usually stronger for fraud detection.
        if iso_metrics["f1_score"] > xgb_metrics["tuned"]["f1_score"]:
            best_model = iso_model

    save_outputs(best_model, all_metrics)

    print("\n" + "=" * 70)
    print("PHASE 3 SUMMARY")
    print("=" * 70)
    print("✓ Trained fraud detection models")
    print("✓ Evaluated using precision, recall, F1 score, and ROC-AUC")
    print("✓ Saved the best model for Phase 5 real-time predictions")


if __name__ == "__main__":
    main()
# config.py
# Configuration and constants for fraud detection project

import os
from pathlib import Path

# ============================================================
# PROJECT PATHS
# ============================================================

# Get project root directory
PROJECT_ROOT = Path(__file__).parent
DATA_DIR = PROJECT_ROOT / "data"
MODELS_DIR = PROJECT_ROOT / "models"
LOGS_DIR = PROJECT_ROOT / "logs"
SCRIPTS_DIR = PROJECT_ROOT / "scripts"
NOTEBOOKS_DIR = PROJECT_ROOT / "notebooks"

# Raw data files
TRAIN_TRANSACTION_FILE = DATA_DIR / "train_transaction.csv"
TRAIN_IDENTITY_FILE = DATA_DIR / "train_identity.csv"
TEST_TRANSACTION_FILE = DATA_DIR / "test_transaction.csv"
TEST_IDENTITY_FILE = DATA_DIR / "test_identity.csv"

# Processed data output files
PROCESSED_TRAIN_FILE = DATA_DIR / "processed_train.csv"
PROCESSED_VAL_FILE = DATA_DIR / "processed_val.csv"
PROCESSED_TEST_FILE = DATA_DIR / "processed_test.csv"
PROCESSED_FEATURES_FILE = DATA_DIR / "feature_names.txt"

# ============================================================
# DATA PROCESSING PARAMETERS
# ============================================================

# Missing values handling
MISSING_VALUE_THRESHOLD = 0.70  # Drop columns with >70% missing
MISSING_VALUE_FILL = -999  # Fill remaining missing with this value

# Train-test split
TRAIN_TEST_SPLIT = 0.70  # 70% train, 30% test
RANDOM_STATE = 42  # For reproducibility

# SMOTE parameters (handling imbalance)
SMOTE_RATIO = 0.5  # Target 50% fraud in training data after SMOTE
SMOTE_K_NEIGHBORS = 5  # Number of nearest neighbors for SMOTE

# ============================================================
# MODEL PARAMETERS
# ============================================================

# Model output files
XGBOOST_MODEL_FILE = MODELS_DIR / "xgboost_fraud_model.pkl"
ISOLATION_FOREST_MODEL_FILE = MODELS_DIR / "isolation_forest_model.pkl"
METRICS_FILE = MODELS_DIR / "model_metrics.json"
DECISION_THRESHOLD_FILE = MODELS_DIR / "decision_threshold.json"

# XGBoost parameters
XGBOOST_PARAMS = {
    'max_depth': 6,
    'learning_rate': 0.1,
    'n_estimators': 100,
    'subsample': 0.8,
    'colsample_bytree': 0.8,
    'scale_pos_weight': 10,  # Handle class imbalance
    'random_state': RANDOM_STATE,
}

# ============================================================
# FEATURE ENGINEERING PARAMETERS
# ============================================================

# Features to keep (example - adjust based on EDA)
# These will be determined during feature engineering
NUMERICAL_FEATURES = [
    'TransactionAmt',
    'TransactionDT',
    'C1', 'C2', 'C3', 'C4', 'C5',  # Anonymous numerical features
    'V1', 'V2', 'V3', 'V4', 'V5',  # Anonymous numerical features
]

CATEGORICAL_FEATURES = [
    'ProductCD',
    'card1', 'card2', 'card3', 'card4', 'card5', 'card6',
    'addr1', 'addr2',
]

# ============================================================
# LOGGING PARAMETERS
# ============================================================

LOG_FILENAME = LOGS_DIR / "fraud_detection.log"
ALERT_FILENAME = LOGS_DIR / "fraud_alerts.csv"
PREDICTIONS_FILENAME = LOGS_DIR / "realtime_predictions.csv"

# ============================================================
# STREAMING PARAMETERS (for Kafka - Phase 4)
# ============================================================

KAFKA_BROKER = "localhost:9092"
KAFKA_TOPIC = "transactions"
KAFKA_CONSUMER_GROUP = "fraud_detection"
KAFKA_BATCH_SIZE = 32  # Process transactions in batches

# ============================================================
# DISPLAY SETTINGS
# ============================================================

import pandas as pd

# Display pandas options
pd.set_option('display.max_columns', None)
pd.set_option('display.max_rows', 100)
pd.set_option('display.width', None)
pd.set_option('display.max_colwidth', None)

# ============================================================
# HELPER FUNCTIONS
# ============================================================

def create_directories():
    """Create necessary directories if they don't exist."""
    for directory in [DATA_DIR, MODELS_DIR, LOGS_DIR]:
        directory.mkdir(parents=True, exist_ok=True)
    print(f"✓ Directories created/verified at {PROJECT_ROOT}")

if __name__ == "__main__":
    # Test configuration
    create_directories()
    print("\n✓ Configuration loaded successfully!")
    print(f"Project root: {PROJECT_ROOT}")
    print(f"Data directory: {DATA_DIR}")
    print(f"Models directory: {MODELS_DIR}")

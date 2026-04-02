# features.py
# Feature engineering and data preprocessing script
# This script cleans raw data and prepares it for machine learning

import pandas as pd
import numpy as np
from pathlib import Path
from sklearn.preprocessing import LabelEncoder
from sklearn.model_selection import train_test_split
from imblearn.over_sampling import SMOTE
import warnings
warnings.filterwarnings('ignore')

# Import configuration
import sys
sys.path.insert(0, str(Path(__file__).parent.parent))  # Go up to project root
from config import *

print("=" * 70)
print("PHASE 2: FEATURE ENGINEERING & DATA PREPROCESSING")
print("=" * 70)

# ============================================================
# STEP 1: LOAD AND MERGE DATA
# ============================================================
print("\n[STEP 1] Loading raw data...")

try:
    # Load training data
    train_transaction = pd.read_csv(TRAIN_TRANSACTION_FILE)
    train_identity = pd.read_csv(TRAIN_IDENTITY_FILE)
    
    # Load test data
    test_transaction = pd.read_csv(TEST_TRANSACTION_FILE)
    test_identity = pd.read_csv(TEST_IDENTITY_FILE)
    
    print(f"✓ Train transactions loaded: {train_transaction.shape}")
    print(f"✓ Train identity loaded: {train_identity.shape}")
    print(f"✓ Test transactions loaded: {test_transaction.shape}")
    print(f"✓ Test identity loaded: {test_identity.shape}")
except FileNotFoundError as e:
    print(f"✗ Error loading data: {e}")
    exit(1)

# Merge transaction and identity data
print("\n[STEP 1a] Merging transaction and identity data...")
train_data = train_transaction.merge(train_identity, on='TransactionID', how='left')
test_data = test_transaction.merge(test_identity, on='TransactionID', how='left')

print(f"✓ Training data merged: {train_data.shape}")
print(f"✓ Test data merged: {test_data.shape}")

# Store target variable
y_train = train_data['isFraud'].copy()
X_train = train_data.drop(['isFraud', 'TransactionID'], axis=1)
X_test = test_data.drop(['TransactionID'], axis=1)

print(f"\nTarget variable distribution (Train):")
print(f"  - Legitimate: {(y_train == 0).sum():,} ({(y_train == 0).sum() / len(y_train) * 100:.2f}%)")
print(f"  - Fraud: {(y_train == 1).sum():,} ({(y_train == 1).sum() / len(y_train) * 100:.4f}%)")

# ============================================================
# STEP 2: DROP COLUMNS WITH TOO MANY MISSING VALUES
# ============================================================
print(f"\n[STEP 2] Handling missing values (threshold: {MISSING_VALUE_THRESHOLD*100}%)...")

# Calculate missing percentage for each column
missing_percentage = (X_train.isnull().sum() / len(X_train) * 100)

# Identify columns to drop
cols_to_drop = missing_percentage[missing_percentage > MISSING_VALUE_THRESHOLD * 100].index.tolist()
print(f"✓ Columns to drop (>70% missing): {len(cols_to_drop)} columns")

if cols_to_drop:
    print(f"  Examples: {cols_to_drop[:5]}")
    # Only drop columns that exist in both train and test
    cols_to_drop_train = [col for col in cols_to_drop if col in X_train.columns]
    cols_to_drop_test = [col for col in cols_to_drop if col in X_test.columns]
    
    X_train = X_train.drop(cols_to_drop_train, axis=1)
    X_test = X_test.drop(cols_to_drop_test, axis=1)
    print(f"✓ Dropped {len(cols_to_drop_train)} columns from training data")
    print(f"✓ Dropped {len(cols_to_drop_test)} columns from test data")
    print(f"  Remaining features (train): {X_train.shape[1]}")
    print(f"  Remaining features (test): {X_test.shape[1]}")

# Fill remaining missing values with -999
print(f"\n[STEP 2a] Filling remaining missing values with {MISSING_VALUE_FILL}...")
missing_cols_before = X_train.isnull().sum().sum()
X_train = X_train.fillna(MISSING_VALUE_FILL)
X_test = X_test.fillna(MISSING_VALUE_FILL)
print(f"✓ Filled {missing_cols_before} missing values")
print(f"✓ Remaining missing values: {X_train.isnull().sum().sum()}")

# ============================================================
# STEP 3: CREATE NEW FEATURES
# ============================================================
print(f"\n[STEP 3] Creating new features...")

# WHY: New features help the model learn better patterns
# SIMPLE EXAMPLES:

# 3.1 Time-based features (fraud happens at specific times)
if 'TransactionDT' in X_train.columns:
    # TransactionDT is seconds since first transaction
    # Extract hour of day (fraud is more common at night/early morning)
    X_train['DT_hour'] = (X_train['TransactionDT'] // 3600) % 24
    X_test['DT_hour'] = (X_test['TransactionDT'] // 3600) % 24
    
    # Create "is_night" feature (fraud happens more at night)
    X_train['is_night'] = ((X_train['DT_hour'] >= 20) | (X_train['DT_hour'] <= 6)).astype(int)
    X_test['is_night'] = ((X_test['DT_hour'] >= 20) | (X_test['DT_hour'] <= 6)).astype(int)
    print("  ✓ Created: DT_hour, is_night")

# 3.2 Amount-based features (fraud amounts are often very high or suspiciously low)
if 'TransactionAmt' in X_train.columns:
    # Log transformation (helps ML learn better)
    X_train['TransactionAmt_log'] = np.log1p(X_train['TransactionAmt'])
    X_test['TransactionAmt_log'] = np.log1p(X_test['TransactionAmt'])
    
    # Amount brackets (is it very high?)
    X_train['high_amount'] = (X_train['TransactionAmt'] > X_train['TransactionAmt'].quantile(0.95)).astype(int)
    X_test['high_amount'] = (X_test['TransactionAmt'] > X_train['TransactionAmt'].quantile(0.95)).astype(int)
    print("  ✓ Created: TransactionAmt_log, high_amount")

# 3.3 Missing value count feature (more missing values = more suspicious?)
X_train['missing_count'] = (X_train == MISSING_VALUE_FILL).sum(axis=1)
X_test['missing_count'] = (X_test == MISSING_VALUE_FILL).sum(axis=1)
print("  ✓ Created: missing_count")

print(f"✓ Total features after engineering: {X_train.shape[1]}")

# ============================================================
# STEP 4: ENCODE CATEGORICAL VARIABLES
# ============================================================
print(f"\n[STEP 4] Encoding categorical variables...")

# WHY: ML models work with numbers, not text
# We convert text columns to numbers using Label Encoding

categorical_cols = X_train.select_dtypes(include=['object']).columns.tolist()

if categorical_cols:
    print(f"  Found {len(categorical_cols)} categorical columns")
    print(f"  Examples: {categorical_cols[:5]}")
    
    label_encoders = {}
    
    for col in categorical_cols:
        # Create encoder for this column
        le = LabelEncoder()
        
        # Fit on training data
        X_train[col] = X_train[col].astype(str)
        le.fit(X_train[col])
        
        # Transform training and test data
        X_train[col] = le.transform(X_train[col])
        
        # For test data, handle unknown categories
        X_test[col] = X_test[col].astype(str)
        X_test[col] = X_test[col].map(lambda x: le.transform([x])[0] if x in le.classes_ else -1)
        
        label_encoders[col] = le
    
    print(f"✓ Encoded {len(categorical_cols)} categorical columns to numbers")
else:
    print("✓ No categorical columns to encode")

# ============================================================
# STEP 5: TRAIN-TEST SPLIT
# ============================================================
print(f"\n[STEP 5] Train-test split (70-30)...")

X_train_split, X_val, y_train_split, y_val = train_test_split(
    X_train,
    y_train,
    test_size=0.30,
    random_state=RANDOM_STATE,
    stratify=y_train  # Keep fraud ratio same in train and validation
)

print(f"✓ Training set: {X_train_split.shape[0]:,} samples")
print(f"✓ Validation set: {X_val.shape[0]:,} samples")
print(f"\nFraud distribution after split:")
print(f"  Training:   {(y_train_split == 1).sum():,} frauds ({(y_train_split == 1).sum() / len(y_train_split) * 100:.4f}%)")
print(f"  Validation: {(y_val == 1).sum():,} frauds ({(y_val == 1).sum() / len(y_val) * 100:.4f}%)")

# ============================================================
# STEP 6: HANDLE CLASS IMBALANCE WITH SMOTE
# ============================================================
print(f"\n[STEP 6] Applying SMOTE to balance training data...")

# WHY SMOTE?
# - SMOTE creates synthetic fraud examples from existing ones
# - This helps the model learn fraud patterns better
# - Only applied to TRAINING data (never test/validation!)

try:
    smote = SMOTE(sampling_strategy=SMOTE_RATIO, random_state=RANDOM_STATE, k_neighbors=SMOTE_K_NEIGHBORS)
    X_train_smote, y_train_smote = smote.fit_resample(X_train_split, y_train_split)
    
    print(f"✓ SMOTE applied successfully!")
    print(f"  Before SMOTE: {X_train_split.shape[0]:,} samples")
    print(f"  After SMOTE:  {X_train_smote.shape[0]:,} samples")
    print(f"\nFraud distribution after SMOTE:")
    print(f"  Before: {(y_train_split == 1).sum():,} frauds ({(y_train_split == 1).sum() / len(y_train_split) * 100:.4f}%)")
    print(f"  After:  {(y_train_smote == 1).sum():,} frauds ({(y_train_smote == 1).sum() / len(y_train_smote) * 100:.2f}%)")
    print(f"\n💡 Now model sees 50% fraud in training = learns patterns better!")
    
except Exception as e:
    print(f"⚠️  SMOTE failed: {e}")
    print(f"Using original training data instead")
    X_train_smote, y_train_smote = X_train_split, y_train_split

# ============================================================
# STEP 7: SAVE PROCESSED DATA
# ============================================================
print(f"\n[STEP 7] Saving processed data...")

# Create DataFrames with target variable for training
train_processed = X_train_smote.copy()
train_processed['isFraud'] = y_train_smote

val_processed = X_val.copy()
val_processed['isFraud'] = y_val

test_processed = X_test.copy()

# Save to CSV files
create_directories()  # Ensure directories exist

train_processed.to_csv(DATA_DIR / "processed_train.csv", index=False)
val_processed.to_csv(DATA_DIR / "processed_val.csv", index=False)
test_processed.to_csv(DATA_DIR / "processed_test.csv", index=False)

print(f"✓ Processed training data saved: {DATA_DIR / 'processed_train.csv'}")
print(f"  Shape: {train_processed.shape}")
print(f"✓ Processed validation data saved: {DATA_DIR / 'processed_val.csv'}")
print(f"  Shape: {val_processed.shape}")
print(f"✓ Processed test data saved: {DATA_DIR / 'processed_test.csv'}")
print(f"  Shape: {test_processed.shape}")

# Save feature names
feature_names = list(X_train_smote.columns)
with open(DATA_DIR / "feature_names.txt", 'w') as f:
    for feat in feature_names:
        f.write(f"{feat}\n")

print(f"✓ Feature names saved: {DATA_DIR / 'feature_names.txt'}")
print(f"  Total features: {len(feature_names)}")

# ============================================================
# STEP 8: SUMMARY REPORT
# ============================================================
print(f"\n" + "=" * 70)
print("PHASE 2 SUMMARY")
print("=" * 70)

print(f"""
📊 DATA PROCESSING COMPLETE!

INPUT:
├─ Training Transaction: {train_transaction.shape[0]:,} rows × {train_transaction.shape[1]} columns
├─ Training Identity: {train_identity.shape[0]:,} rows × {train_identity.shape[1]} columns
├─ Test Transaction: {test_transaction.shape[0]:,} rows × {test_transaction.shape[1]} columns
└─ Test Identity: {test_identity.shape[0]:,} rows × {test_identity.shape[1]} columns

PROCESSING STEPS:
✓ Step 1: Merged transaction + identity data
✓ Step 2: Dropped {len(cols_to_drop)} columns with >70% missing
✓ Step 3: Created 5+ new features (time, amount, missing_count)
✓ Step 4: Encoded categorical variables
✓ Step 5: Split into train (70%) and validation (30%)
✓ Step 6: Applied SMOTE to balance fraud class
✓ Step 7: Saved processed data to files

OUTPUT:
├─ processed_train.csv: {train_processed.shape[0]:,} rows × {train_processed.shape[1]} columns
├─ processed_val.csv: {val_processed.shape[0]:,} rows × {val_processed.shape[1]} columns
├─ processed_test.csv: {test_processed.shape[0]:,} rows × {test_processed.shape[1]} columns
└─ feature_names.txt: {len(feature_names)} feature names

📈 KEY METRICS:
• Original fraud rate: {(y_train == 1).sum() / len(y_train) * 100:.4f}%
• Training fraud rate (after SMOTE): {(y_train_smote == 1).sum() / len(y_train_smote) * 100:.2f}%
• Total features engineered: {len(feature_names)}

✅ NEXT STEP: Phase 3 - Train ML models!
""")

print("=" * 70)

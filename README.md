# Real-Time Fraud Detection System

A complete end-to-end machine learning project that detects fraudulent transactions and simulates real-time scoring with Kafka, then visualizes results in a live Streamlit dashboard.

This project was built as a portfolio project to demonstrate:
- data analysis and feature engineering
- handling imbalanced fraud data
- model training and threshold tuning
- real-time streaming + prediction pipeline
- dashboard monitoring for live fraud alerts

## Project Architecture

1. Batch data preparation: clean and transform transaction data
2. Model training: train XGBoost and evaluate on validation data
3. Streaming simulation: producer sends model-ready transactions to Kafka
4. Real-time inference: consumer predicts fraud and writes logs
5. Dashboard: Streamlit shows live transaction outcomes and alerts

## Tech Stack

- Python (Pandas, NumPy, scikit-learn)
- XGBoost (main fraud model)
- Kafka + Zookeeper (real-time stream simulation)
- Streamlit (live dashboard)
- Docker Compose (infrastructure setup)

## Project Structure

```text
real-time-fraud-detection-system/
├── config.py
├── docker-compose.yml
├── requirements.txt
├── data/
│   ├── train_transaction.csv
│   ├── train_identity.csv
│   ├── test_transaction.csv
│   ├── test_identity.csv
│   ├── processed_train.csv
│   ├── processed_val.csv
│   └── processed_test.csv
├── models/
│   ├── xgboost_fraud_model.pkl
│   ├── model_metrics.json
│   └── decision_threshold.json
├── logs/
│   ├── realtime_predictions.csv
│   └── fraud_alerts.csv
├── notebooks/
│   └── 01_EDA.ipynb
└── scripts/
    ├── features.py
    ├── train.py
    ├── producer.py
    ├── consumer.py
    ├── predict_stream.py
    └── dashboard.py
```

## Model Performance (Validation)

Using the tuned threshold from `models/decision_threshold.json`:

- Precision: 0.6467
- Recall: 0.4772
- F1 Score: 0.5492
- ROC-AUC: 0.9081

Why this is good:
- ROC-AUC above 0.90 means the model separates fraud vs normal very well.
- Threshold tuning improved fraud precision strongly compared to default 0.5.

## How To Run (Step-by-Step)

### 1. Create and activate virtual environment

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

### 2. Install dependencies

```powershell
pip install -r requirements.txt
```

### 3. Run feature engineering (Phase 2)

```powershell
python scripts\features.py
```

### 4. Train model (Phase 3)

```powershell
python scripts\train.py
```

### 5. Start Kafka services (Phase 4)

```powershell
docker compose up -d
```

### 6. Start real-time flow (Phase 5)

Open two terminals:

Terminal A:
```powershell
python scripts\producer.py
```

Terminal B:
```powershell
python scripts\predict_stream.py
```

### 7. Start dashboard (Phase 6)

Terminal C:
```powershell
streamlit run scripts\dashboard.py
```

Open browser: `http://localhost:8501`

## Dashboard Features

- live scored transaction table
- fraud vs normal count chart
- fraud probability trend
- recent fraud alerts table
- auto-refresh controls

## Dashboard Screenshots

Add your captured images in `assets/images/` with these names:

- `dashboard-overview.png`
- `dashboard-probability-trend.png`

Then README will render them below:

![Dashboard Overview](assets/images/dashboard-overview.png)
![Dashboard Probability Trend](assets/images/dashboard-probability-trend.png)

## Key Learning Outcomes

- handling severe class imbalance in fraud datasets
- safely applying SMOTE only on training split
- threshold tuning for practical precision/recall tradeoff
- integrating batch-trained ML model into streaming workflow
- building an interview-ready full pipeline from raw data to live UI

## Resume Bullet Points

- Built an end-to-end real-time fraud detection pipeline using XGBoost, Kafka, and Streamlit, with live scoring and alerting.
- Improved fraud classification quality by threshold tuning, achieving 0.908 ROC-AUC and 0.549 F1 on validation data.
- Engineered and processed 500K+ transactions with missing-value handling, feature creation, and imbalance treatment (SMOTE).
- Implemented monitoring dashboard to visualize live predictions, fraud alerts, and model behavior in real time.

## Interview Explanation (Simple Version)

Problem:
- Fraud is rare, so models can become biased toward predicting normal transactions.

Approach:
- Cleaned data, engineered useful features, handled imbalance with SMOTE, trained XGBoost, then tuned decision threshold.

Real-time part:
- Kafka simulates incoming transactions, predictor scores them instantly, and Streamlit shows the live outcomes.

Why this project is strong:
- It covers data preparation, ML modeling, streaming, and monitoring in one complete system.

## Future Improvements

- add model monitoring metrics (drift, alert frequency)
- add API service layer for production deployment
- add automated tests for streaming and prediction scripts
- compare additional models (LightGBM, CatBoost)

## Author

Chandan - Portfolio project for internships and placements.

# Real-Time Fraud Detection System

An end-to-end machine learning project that detects fraudulent transactions and simulates real-time fraud prediction using Kafka and Streamlit.

This project is built for portfolio, internship, and placement preparation, with a focus on practical learning and real-world workflow.

It covers the complete lifecycle of a real ML product: data understanding, feature engineering, imbalance handling, model training, streaming inference, and live monitoring.

## Live Dashboard Preview

These screenshots show the final output of the project (real-time scoring + visual monitoring):

### Dashboard Overview (Live Metrics + Transactions)

![Dashboard Overview](assets/images/dashboard-overview.png)

### Probability Trend (Most Recent Predictions)

![Dashboard Probability Trend](assets/images/dashboard-probability-trend.png)



## 1. Project Title and Short Description

Real-Time Fraud Detection System is a complete pipeline that starts from raw fraud data and ends with live fraud prediction on a dashboard.

It combines data preprocessing, imbalance handling, model training, streaming simulation, and real-time monitoring.

## 2. Problem Statement

Fraud detection means identifying suspicious financial transactions before they cause loss.

This is difficult because fraud data is highly imbalanced:
- most transactions are normal
- very few transactions are fraud

Because of this imbalance, many models learn to predict only normal transactions. This project solves that challenge by using feature engineering and SMOTE, then applies the model in a real-time simulation setup.

## 3. Project Overview

What I built in simple steps:
1. Loaded and analyzed IEEE-CIS fraud data.
2. Cleaned missing values and engineered useful features.
3. Balanced training data using SMOTE.
4. Trained XGBoost and evaluated with fraud-focused metrics.
5. Tuned prediction threshold for better precision-recall tradeoff.
6. Simulated real-time transactions with Kafka.
7. Predicted fraud in real time.
8. Visualized results on a Streamlit dashboard.

## 4. Tech Stack

- Python
- Pandas, NumPy
- Scikit-learn
- XGBoost
- Imbalanced-learn (SMOTE)
- Kafka + Zookeeper
- Streamlit
- Docker Compose

## 5. Project Architecture (Flow)

System flow:

Raw Dataset -> Feature Engineering + SMOTE -> XGBoost Model -> Kafka Producer -> Real-Time Predictor -> Streamlit Dashboard

Step-by-step working:
1. Data is cleaned and converted into model-ready features.
2. Model is trained on balanced training data.
3. Producer sends transactions to Kafka topic.
4. Predictor consumes messages, scores fraud probability, and flags fraud.
5. Dashboard reads logs and shows live fraud analytics.

## 6. Dataset Information

Dataset: IEEE-CIS Fraud Detection

Training transaction dataset stats:
- Rows: 590,540
- Columns: 394
- Fraud percentage: 3.499%

This confirms that fraud is a minority class, which makes the problem challenging and realistic.

## 7. Key Features

- Strong feature engineering pipeline
    - missing value handling
    - time and amount based features
- Class imbalance handling using SMOTE
- XGBoost-based fraud model
- Real-time simulation with Kafka producer-consumer setup
- Live fraud monitoring dashboard in Streamlit

## 8. Model Performance

Validation metrics (tuned threshold):

- Precision: 0.6467
- Recall: 0.4772
- F1 Score: 0.5492
- ROC-AUC: 0.9081

Why ROC-AUC is important:
- ROC-AUC shows how well the model separates fraud and non-fraud across many thresholds.
- A value near 1.0 means strong separation power.
- Here, 0.9081 indicates very good ranking ability for fraud risk.

## 9. How to Run the Project

### Step 1: Create and activate virtual environment

```powershell
python -m venv venv
.\venv\Scripts\Activate.ps1
```

### Step 2: Install dependencies

```powershell
pip install -r requirements.txt
```

### Step 3: Run data processing

```powershell
python scripts\features.py
```

### Step 4: Train model

```powershell
python scripts\train.py
```

### Step 5: Start Kafka (Docker)

```powershell
docker compose up -d
```

### Step 6: Run real-time pipeline

Terminal A:

```powershell
python scripts\producer.py
```

Terminal B:

```powershell
python scripts\predict_stream.py
```

### Step 7: Run dashboard

Terminal C:

```powershell
streamlit run scripts\dashboard.py
```

Open in browser:

`http://localhost:8501`

## 10. Project Structure

```text
real-time-fraud-detection-system/
├── assets/
│   └── images/
│       ├── dashboard-overview.png
│       └──dashboard-probability-trend.png
├── config.py
├── docker-compose.yml
├── README.md
├── requirements.txt
├── data/
│   ├── train_transaction.csv
│   ├── train_identity.csv
│   ├── test_transaction.csv
│   ├── test_identity.csv
│   ├── processed_train.csv
│   ├── processed_val.csv
│   ├── processed_test.csv
│   └── feature_names.txt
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

## 11. Future Improvements

1. Add model monitoring (data drift and alert trend monitoring).
2. Build an API layer for production deployment.
3. Add automated tests for streaming and prediction modules.
4. Compare with additional models like LightGBM and CatBoost.

## 12. Resume Line

- Built a real-time fraud detection system using XGBoost, SMOTE, Kafka, and Streamlit, achieving 0.908 ROC-AUC on IEEE-CIS fraud data.
- Designed an end-to-end pipeline from raw data preprocessing to live fraud prediction dashboard for practical production-style simulation.

## Author

Chandan Saini

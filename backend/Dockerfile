FROM python:3.12-slim

# libgomp is required by XGBoost's OpenMP runtime. Without it the wheel
# imports and then fails at load time, which ALTAIR would report as an
# unavailable library rather than crashing - but we would lose XGBoost.
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt requirements-optional.txt ./
RUN pip install --no-cache-dir -r requirements.txt \
    && pip install --no-cache-dir xgboost

COPY app ./app
COPY alembic.ini ./
COPY migrations ./migrations

ENV PYTHONUNBUFFERED=1 \
    ALTAIR_STORAGE_DIR=/data/datasets

RUN mkdir -p /data/datasets

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

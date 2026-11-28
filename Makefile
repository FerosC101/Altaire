# ALTAIR - common development tasks.
.PHONY: help install backend frontend dev test lint clean docker migrate migration create-user

PY := backend/.venv/bin/python
PIP := backend/.venv/bin/pip

help:
	@echo "ALTAIR"
	@echo "  make install    Create the backend venv and install both stacks"
	@echo "  make backend    Run the FastAPI API on :8000"
	@echo "  make frontend   Run the Next.js app on :3000"
	@echo "  make create-user email=you@example.com  Create an account (prompts for a password)"
	@echo "  make test       Run the backend test suite"
	@echo "  make migrate    Apply database migrations (the API also does this on start)"
	@echo "  make migration m=\"msg\"  Autogenerate a migration from model changes"
	@echo "  make typecheck  Type-check the frontend"
	@echo "  make docker     Bring up Postgres + backend + frontend"
	@echo "  make clean      Remove build artefacts and local data"

install:
	python3 -m venv backend/.venv
	$(PIP) install --upgrade pip
	$(PIP) install -r backend/requirements-dev.txt
	-$(PIP) install xgboost   # optional; ALTAIR degrades gracefully without it
	@$(PY) -c "import xgboost" >/dev/null 2>&1 || echo "WARNING: XGBoost cannot load, so its algorithms will be unavailable. On macOS run: brew install libomp"
	cd frontend && npm install --no-audit --no-fund

backend:
	cd backend && ../$(PY) -m uvicorn app.main:app --reload --port 8000

frontend:
	cd frontend && npm run dev

migrate:
	cd backend && ../$(PY) -m alembic upgrade head

migration:
	@test -n "$(m)" || (echo 'usage: make migration m="describe the change"' && exit 1)
	cd backend && ../$(PY) -m alembic revision --autogenerate -m "$(m)"

create-user:
	@test -n "$(email)" || (echo 'usage: make create-user email=you@example.com [name="Your Name"]' && exit 1)
	cd backend && ../$(PY) -m app.cli create-user --email "$(email)" --name "$(name)"

test:
	cd backend && ../$(PY) -m pytest -q

typecheck:
	cd frontend && npx tsc --noEmit

docker:
	docker compose up --build

clean:
	rm -rf backend/var frontend/.next frontend/out
	find . -name __pycache__ -type d -prune -exec rm -rf {} +

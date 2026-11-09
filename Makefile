# ALTAIR - common development tasks.
.PHONY: help install backend frontend dev test lint clean docker

PY := backend/.venv/bin/python
PIP := backend/.venv/bin/pip

help:
	@echo "ALTAIR"
	@echo "  make install    Create the backend venv and install both stacks"
	@echo "  make backend    Run the FastAPI API on :8000"
	@echo "  make frontend   Run the Next.js app on :3000"
	@echo "  make test       Run the backend test suite"
	@echo "  make typecheck  Type-check the frontend"
	@echo "  make docker     Bring up Postgres + backend + frontend"
	@echo "  make clean      Remove build artefacts and local data"

install:
	python3 -m venv backend/.venv
	$(PIP) install --upgrade pip
	$(PIP) install -r backend/requirements-dev.txt
	-$(PIP) install xgboost   # optional; ALTAIR degrades gracefully without it
	cd frontend && npm install --no-audit --no-fund

backend:
	cd backend && ../$(PY) -m uvicorn app.main:app --reload --port 8000

frontend:
	cd frontend && npm run dev

test:
	cd backend && ../$(PY) -m pytest -q

typecheck:
	cd frontend && npx tsc --noEmit

docker:
	docker compose up --build

clean:
	rm -rf backend/var frontend/.next frontend/out
	find . -name __pycache__ -type d -prune -exec rm -rf {} +

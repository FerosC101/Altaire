"""ALTAIR API application."""
from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .agents.orchestrator import seed_agents
from .api import analysis, auth as auth_api, datasets, demo, experiments, projects, recommendations, system
from .auth import current_user
from .config import settings
from .db import ACTIVE_DATABASE_URL, SessionLocal, init_db
from .errors import AltairError

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
)
log = logging.getLogger("altair")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Startup: apply migrations and seed the agent registry."""
    init_db()
    db = SessionLocal()
    try:
        seed_agents(db)
    finally:
        db.close()
    # The database actually in use, which differs from the configured one
    # after a fallback to SQLite. Credentials are stripped.
    log.info("ALTAIR ready. LLM provider: %s. Database: %s.",
             settings.llm_provider or "none", ACTIVE_DATABASE_URL.split("@")[-1])
    yield


app = FastAPI(
    lifespan=lifespan,
    title="ALTAIR API",
    version="1.0.0",
    description=(
        "ALTAIR - Autonomous Learning, Testing, and Adaptive Intelligence with Reflection. "
        "A self-reflective multi-agent framework for autonomous ML algorithm selection and "
        "adversarial model validation."
    ),
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(AltairError)
async def altair_error_handler(request: Request, exc: AltairError) -> JSONResponse:
    """Domain errors always carry a message and a remedy - never a bare 500."""
    return JSONResponse(status_code=exc.status_code, content=exc.to_payload()["error"])


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    problems = [
        {"field": ".".join(str(p) for p in err.get("loc", []) if p != "body"),
         "problem": err.get("msg", "")}
        for err in exc.errors()
    ]
    return JSONResponse(status_code=422, content={
        "code": "invalid_request",
        "message": "The request did not match the expected shape.",
        "remedy": "Correct the fields listed in details and retry.",
        "details": {"problems": problems},
    })


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception) -> JSONResponse:
    log.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={
        "code": "internal_error",
        "message": f"An unexpected error occurred while handling this request: {exc.__class__.__name__}.",
        "remedy": "Check the API server logs for the full traceback.",
        "details": {},
    })




# Default-deny: every API router requires a signed-in user. Only sign-in itself
# and the liveness probe are reachable without a session.
for router in (projects.router, datasets.router, analysis.router, experiments.router,
               recommendations.router, system.router, demo.router):
    app.include_router(router, prefix=settings.api_prefix, dependencies=[Depends(current_user)])
app.include_router(auth_api.router, prefix=settings.api_prefix)
app.include_router(system.public_router, prefix=settings.api_prefix)


@app.get("/")
def root() -> dict:
    return {
        "name": "ALTAIR",
        "tagline": "Autonomous intelligence for better machine-learning decisions.",
        "docs": "/api/docs",
        "api_prefix": settings.api_prefix,
    }

"""
CANTO Health Tech — Zoho Catalyst AppSail FastAPI Application Entry Point
100% backed by Zoho Catalyst Data Store and Zoho Catalyst Stratus.
Zero SQLite, zero local database files, zero local upload directories, zero silent local fallback.
"""

import os
import time
import sys
import threading
from pathlib import Path

# Ensure vendored dependencies (for AppSail Linux runtime) are loaded before third-party packages
_curr_dir = Path(__file__).resolve().parent
_vendor_dir = _curr_dir / "vendor"
if _vendor_dir.is_dir():
    if sys.platform.startswith("linux") or (os.environ.get("CANTO_USE_VENDOR_FIRST") or os.environ.get("USE_VENDOR_FIRST", "")).lower() == "true":
        if str(_vendor_dir) not in sys.path:
            sys.path.insert(0, str(_vendor_dir))
    else:
        if str(_vendor_dir) not in sys.path:
            sys.path.append(str(_vendor_dir))

# Ensure backend directory is in sys.path for clean top-level module resolution
for _p in (str(_curr_dir), str(_curr_dir.parent)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from contextlib import asynccontextmanager
from typing import Optional

import uvicorn
from fastapi import FastAPI, Header, HTTPException, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from config import (
    PORT,
    HOST,
    ENVIRONMENT,
    IS_PRODUCTION,
    IS_TEST_MODE,
    STRATUS_MEDIA_BUCKET,
    CORS_ORIGINS,
    CORS_ORIGIN_REGEX,
    CATALYST_CRON_SECRET,
    collect_startup_problems,
)
from catalyst_store import (
    CatalystDuplicateError,
    CatalystUnavailableError,
    catalyst_store,
    reset_appsail_request_context,
    set_appsail_request_context,
)
from routers import (
    auth,
    hospitals,
    branches,
    specialities,
    doctors,
    schedules,
    appointments,
    notifications,
    assignments,
    catalyst_api,
    patient_flow,
    crm,
    uploads,
)


STARTUP_PROBLEMS: list = []


def _startup_log(message: str) -> None:
    print(f"[CANTO STARTUP] {message}", file=sys.stderr, flush=True)


def _background_catalyst_ping() -> None:
    """Non-blocking connectivity probe; never delays the HTTP port from opening."""
    try:
        info = catalyst_store.health_ping()
        _startup_log(
            f"Connected to {info['provider']} ({info['environment']}), "
            f"public bucket='{STRATUS_MEDIA_BUCKET}', roles={info['roles_count']}."
        )
    except Exception as exc:  # noqa: BLE001 - startup probe must never crash the server
        _startup_log(
            f"Catalyst connectivity probe skipped/failed (normal inside AppSail before the first request, "
            f"which carries runtime credentials): {exc}"
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not IS_TEST_MODE:
        problems = collect_startup_problems()
        STARTUP_PROBLEMS[:] = problems
        _startup_log(f"environment={ENVIRONMENT} production={IS_PRODUCTION} port={PORT}")
        for problem in problems:
            _startup_log(f"CONFIG ERROR: {problem}")
        if problems and IS_PRODUCTION:
            # Production never runs with a missing/weak/test master key.
            raise RuntimeError("Production startup refused: " + " | ".join(problems))
        if problems:
            _startup_log("Running in DEGRADED mode (non-production): login and session issuing will fail until fixed.")
        threading.Thread(target=_background_catalyst_ping, daemon=True).start()
    yield


app = FastAPI(
    title="CANTO Health Tech — Zoho Catalyst Backend",
    description=(
        "Multi-hospital healthcare platform operating 100% on Zoho Catalyst AppSail, "
        "Catalyst Data Store, Catalyst Stratus, and Catalyst Job Scheduling."
    ),
    version="2.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def appsail_request_context_middleware(request: Request, call_next):
    ctx_token = set_appsail_request_context(dict(request.headers))
    if not IS_TEST_MODE:
        try:
            from zcatalyst_sdk._util import parse_headers_from_request
            parse_headers_from_request(request)
        except Exception:
            pass
    try:
        return await call_next(request)
    finally:
        reset_appsail_request_context(ctx_token)


@app.exception_handler(CatalystUnavailableError)
async def catalyst_unavailable_handler(request: Request, exc: CatalystUnavailableError):
    """Fail loudly with HTTP 503 whenever Zoho Catalyst Data Store or Stratus is unreachable."""
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "detail": str(exc) or "Zoho Catalyst storage service is currently unavailable.",
            "code": "CATALYST_UNAVAILABLE",
            "storage_provider": "zoho_catalyst",
        },
    )


@app.exception_handler(CatalystDuplicateError)
async def catalyst_duplicate_handler(request: Request, exc: CatalystDuplicateError):
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={
            "detail": str(exc) or "A conflicting record already exists.",
            "code": "CATALYST_DUPLICATE",
        },
    )


# Enable Hardened CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_origin_regex=CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API Routers (all 100% Catalyst Data Store + Stratus)
app.include_router(catalyst_api.router)
app.include_router(auth.router)
app.include_router(hospitals.router)
app.include_router(branches.router)
app.include_router(specialities.router)
app.include_router(doctors.router)
app.include_router(schedules.router)
app.include_router(assignments.router)
app.include_router(appointments.router)
app.include_router(notifications.router)
app.include_router(patient_flow.router)
app.include_router(crm.router)
app.include_router(uploads.router)


_PROCESS_START_MONOTONIC = time.monotonic()


def _get_rss_mb() -> Optional[float]:
    try:
        with open("/proc/self/status", "r", encoding="utf-8") as fh:
            for line in fh:
                if line.startswith("VmRSS:"):
                    kb = float(line.split()[1])
                    return round(kb / 1024.0, 2)
    except OSError:
        pass
    try:
        import resource
        rss_kb = float(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
        return round(rss_kb / 1024.0, 2)
    except Exception:
        return None


@app.get("/api/health")
def public_health_check():
    """Minimal public health check endpoint for AppSail container health checks."""
    payload = {
        "status": "degraded" if STARTUP_PROBLEMS else "healthy",
        "service": "canto-backend",
        "storage": "zoho_catalyst",
        "version": "2.0.0",
        "config_ok": not STARTUP_PROBLEMS,
        "uptime_seconds": round(time.monotonic() - _PROCESS_START_MONOTONIC, 1),
        "rss_mb": _get_rss_mb(),
    }
    if STARTUP_PROBLEMS and not IS_PRODUCTION:
        payload["config_problems"] = STARTUP_PROBLEMS  # names/messages only, never values
    return payload


@app.get("/api/health/ready")
def restricted_readiness_check(
    x_catalyst_health_secret: Optional[str] = Header(None),
):
    """
    Restricted diagnostic readiness probe verifying live Zoho Catalyst Data Store connectivity.
    Requires header X-Catalyst-Health-Secret matching CATALYST_CRON_SECRET.
    """
    if not CATALYST_CRON_SECRET or not x_catalyst_health_secret or x_catalyst_health_secret != CATALYST_CRON_SECRET:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unauthorized health diagnostic request.",
        )

    ping = catalyst_store.health_ping()
    return {
        "status": "ready",
        "service": "canto-backend",
        "environment": ENVIRONMENT,
        "runtime": "Python 3.11",
        "port": PORT,
        "storage_provider": ping["provider"],
        "stratus_bucket": STRATUS_MEDIA_BUCKET,
        "catalyst_appsail_ready": True,
        "tables_defined": ping["tables_defined"],
    }


if __name__ == "__main__":
    listen_port = int(
        os.environ.get("X_ZOHO_CATALYST_LISTEN_PORT")
        or os.environ.get("CANTO_PORT")
        or os.environ.get("PORT")
        or PORT
    )
    print(f"[SERVER] Starting CANTO Health Flow on {HOST}:{listen_port} (Zoho Catalyst Backend)...")
    uvicorn.run(app, host=HOST, port=listen_port, reload=False)

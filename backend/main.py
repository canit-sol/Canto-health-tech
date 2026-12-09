"""
CANTO Health Tech — Zoho Catalyst AppSail FastAPI Application Entry Point
100% backed by Zoho Catalyst Data Store and Zoho Catalyst Stratus.
Zero SQLite, zero local database files, zero local upload directories, zero silent local fallback.
"""

import os
import sys
from pathlib import Path

# Ensure vendored dependencies (for AppSail Linux runtime) are loaded before third-party packages
_curr_dir = Path(__file__).resolve().parent
_vendor_dir = _curr_dir / "vendor"
if _vendor_dir.is_dir():
    if sys.platform.startswith("linux") or os.environ.get("USE_VENDOR_FIRST", "").lower() == "true":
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
)
from catalyst_store import CatalystDuplicateError, CatalystUnavailableError, catalyst_store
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


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Verify Catalyst connectivity on startup (fail clearly if misconfigured; never fall back to local DB)
    if not IS_TEST_MODE:
        try:
            info = catalyst_store.health_ping()
            print(
                f"[CATALYST] Connected to {info['provider']} ({info['environment']}), "
                f"Stratus bucket='{STRATUS_MEDIA_BUCKET}', roles={info['roles_count']}."
            )
        except CatalystUnavailableError as exc:
            print(f"[CATALYST WARNING] Startup connectivity check failed: {exc}")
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


@app.get("/api/health")
def public_health_check():
    """Minimal public health check endpoint for AppSail container health checks."""
    return {
        "status": "healthy",
        "service": "canto-backend",
        "storage": "zoho_catalyst",
        "version": "2.0.0",
    }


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
    listen_port = int(os.environ.get("X_ZOHO_CATALYST_LISTEN_PORT", os.environ.get("PORT", PORT)))
    print(f"[SERVER] Starting CANTO Health Flow on {HOST}:{listen_port} (Zoho Catalyst Backend)...")
    uvicorn.run(app, host=HOST, port=listen_port, reload=False)

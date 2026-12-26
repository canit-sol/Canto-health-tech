"""
CANTO Health Tech — Zoho Catalyst AppSail FastAPI Application Entry Point
100% backed by Zoho Catalyst Data Store and Zoho Catalyst Stratus.
Zero SQLite, zero local database files, zero local upload directories, zero silent local fallback.
"""

import os
import secrets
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
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from auth import get_client_ip, reset_current_client_ip, set_current_client_ip
from config import (
    PORT,
    HOST,
    ENVIRONMENT,
    IS_PRODUCTION,
    IS_TEST_MODE,
    STRATUS_MEDIA_BUCKET,
    CORS_ORIGINS,
    CANTO_CRON_SECRET,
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
    admin_accounts,
    requirements,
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
        from field_crypto import validate_encrypted_column_capacities
        problems = collect_startup_problems()
        STARTUP_PROBLEMS[:] = problems
        _startup_log(f"environment={ENVIRONMENT} production={IS_PRODUCTION} port={PORT}")
        encrypted_fields = validate_encrypted_column_capacities()
        _startup_log(f"Field encryption (AES-256-GCM) active for {len(encrypted_fields)} fields: {', '.join(encrypted_fields)}")
        for problem in problems:
            _startup_log(f"CONFIG ERROR: {problem}")
        if problems and IS_PRODUCTION:
            # Production never runs with a missing/weak/test master key.
            raise RuntimeError("Production startup refused: " + " | ".join(problems))
        if problems:
            _startup_log("Running in DEGRADED mode (non-production): login and session issuing will fail until fixed.")
        threading.Thread(target=_background_catalyst_ping, daemon=True).start()
    yield


ENABLE_API_DOCS = (
    os.environ.get("CANTO_ENABLE_API_DOCS", "").strip().lower() in ("1", "true", "yes")
)

app = FastAPI(
    title="CANTO Health Tech — Zoho Catalyst Backend",
    description=(
        "Multi-hospital healthcare platform operating 100% on Zoho Catalyst AppSail, "
        "Catalyst Data Store, Catalyst Stratus, and Catalyst Job Scheduling."
    ),
    version="2.0.0",
    docs_url=None if (IS_PRODUCTION and not ENABLE_API_DOCS) else "/docs",
    redoc_url=None if (IS_PRODUCTION and not ENABLE_API_DOCS) else "/redoc",
    openapi_url=None if (IS_PRODUCTION and not ENABLE_API_DOCS) else "/openapi.json",
    lifespan=lifespan,
)


@app.middleware("http")
async def appsail_request_context_middleware(request: Request, call_next):
    ctx_token = set_appsail_request_context(dict(request.headers))
    ip_token = set_current_client_ip(get_client_ip(request))
    if not IS_TEST_MODE:
        try:
            from zcatalyst_sdk._util import parse_headers_from_request
            parse_headers_from_request(request)
        except Exception:
            pass
    try:
        response = await call_next(request)
    finally:
        reset_current_client_ip(ip_token)
        reset_appsail_request_context(ctx_token)
    return response


_SECURITY_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com data:; "
    "img-src 'self' https: data: blob:; "
    "connect-src 'self' https://*.catalystappsail.in https://*.onslate.in https://app.cantohealthtech.com; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)


_NOINDEX_PREFIXES = (
    "/admin",
    "/login",
    "/set-password",
    "/reset-password",
    "/forgot-password",
    "/developer",
    "/hospital-admin",
    "/doctor",
    "/api/",
)


_MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024  # 8 MB cap


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    cl = request.headers.get("content-length")
    if cl and cl.isdigit() and int(cl) > _MAX_REQUEST_BODY_BYTES:
        return JSONResponse(status_code=413, content={"detail": "Request payload too large."})
    response = await call_next(request)
    response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    response.headers.setdefault("Content-Security-Policy", _SECURITY_CSP)
    path_lower = request.url.path.lower()
    if any(path_lower.startswith(p) for p in _NOINDEX_PREFIXES):
        response.headers.setdefault("X-Robots-Tag", "noindex, nofollow")
    # Harden any Set-Cookie header if ever emitted
    set_cookies = response.headers.getlist("set-cookie") if hasattr(response.headers, "getlist") else []
    if set_cookies:
        hardened = []
        for raw_cookie in set_cookies:
            lower = raw_cookie.lower()
            c = raw_cookie
            if "httponly" not in lower:
                c += "; HttpOnly"
            if "samesite" not in lower:
                c += "; SameSite=Lax"
            if (IS_PRODUCTION or request.url.scheme == "https") and "secure" not in lower:
                c += "; Secure"
            hardened.append(c)
        del response.headers["set-cookie"]
        for c in hardened:
            response.headers.append("set-cookie", c)
    return response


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


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    """Ensure unhandled 500 errors stay inside CORSMiddleware and return CORS headers."""
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "Internal server error."},
    )


# Outermost middleware: registered last so it wraps all other middleware,
# handles OPTIONS preflight before auth/rate-limits, and adds CORS headers to 4xx/5xx responses.
# Note: When the frontend is served from FastAPI's dist/ on AppSail, requests are same-origin
# and do not require CORS; CORS_ORIGINS only permits explicitly configured external origins.
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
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
app.include_router(admin_accounts.router)
app.include_router(requirements.router)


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


@app.get("/health", include_in_schema=False)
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
    Requires header X-Catalyst-Health-Secret matching CANTO_CRON_SECRET.
    """
    if not CANTO_CRON_SECRET or not x_catalyst_health_secret or not secrets.compare_digest(x_catalyst_health_secret, CANTO_CRON_SECRET):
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


def _resolve_dist_dir() -> Optional[Path]:
    for candidate in (_curr_dir / "dist", _curr_dir.parent / "dist"):
        if candidate.is_dir() and (candidate / "index.html").is_file():
            return candidate.resolve()
    return None


_DIST_DIR = _resolve_dist_dir()
_NO_CACHE_HEADERS = {
    "Cache-Control": "no-cache, no-store, must-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
}


class ImmutableAssetsStaticFiles(StaticFiles):
    """Serves Vite hashed /assets/* files with long immutable cache headers and blocks .map files."""

    async def get_response(self, path: str, scope):
        if path.lower().endswith(".map"):
            raise HTTPException(status_code=404, detail="Not found.")
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response


if _DIST_DIR and (_DIST_DIR / "assets").is_dir():
    app.mount(
        "/assets",
        ImmutableAssetsStaticFiles(directory=str(_DIST_DIR / "assets")),
        name="frontend-assets",
    )


def _serve_index_html() -> FileResponse:
    if not _DIST_DIR:
        raise HTTPException(status_code=404, detail="Frontend bundle not found.")
    return FileResponse(
        _DIST_DIR / "index.html",
        media_type="text/html",
        headers=_NO_CACHE_HEADERS,
    )


@app.get("/", include_in_schema=False)
def serve_spa_root():
    return _serve_index_html()


@app.get("/{full_path:path}", include_in_schema=False)
def serve_spa_fallback(full_path: str):
    clean = full_path.lstrip("/")
    if clean == "api" or clean.startswith("api/"):
        raise HTTPException(status_code=404, detail="API endpoint not found.")
    if clean.lower().endswith(".map"):
        raise HTTPException(status_code=404, detail="Not found.")
    if _DIST_DIR and clean:
        candidate = (_DIST_DIR / clean).resolve()
        if candidate.is_file() and candidate.is_relative_to(_DIST_DIR):
            cache_hdr = _NO_CACHE_HEADERS if candidate.name == "index.html" else {"Cache-Control": "public, max-age=3600"}
            return FileResponse(candidate, headers=cache_hdr)
    return _serve_index_html()


if __name__ == "__main__":
    listen_port = int(
        os.environ.get("X_ZOHO_CATALYST_LISTEN_PORT")
        or os.environ.get("CANTO_PORT")
        or os.environ.get("PORT")
        or PORT
    )
    print(f"[SERVER] Starting CANTO Health Flow on {HOST}:{listen_port} (Zoho Catalyst Backend)...")
    uvicorn.run(app, host=HOST, port=listen_port, reload=False)

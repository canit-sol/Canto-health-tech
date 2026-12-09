import json
import os
from pathlib import Path
from dotenv import load_dotenv

# Load local .env if present (excluded from git/deployment)
_BACKEND_DIR = Path(__file__).resolve().parent
_PROJECT_ROOT = _BACKEND_DIR.parent
load_dotenv(_PROJECT_ROOT / ".env", override=False)
load_dotenv(_BACKEND_DIR / ".env", override=False)


def _read_local_catalystrc() -> tuple[str, str, str]:
    """Reads project_id, org_id, env_name from local .catalystrc in local dev when env vars are omitted."""
    rc_path = _PROJECT_ROOT / ".catalystrc"
    if not rc_path.is_file():
        return "", "", ""
    try:
        data = json.loads(rc_path.read_text(encoding="utf-8"))
        projects = data.get("projects") or []
        if not projects:
            return "", "", ""
        proj = projects[0]
        pid = str(proj.get("id") or "")
        envs = proj.get("env") or []
        oid = str(envs[0].get("id") or "") if envs else ""
        ename = str(envs[0].get("name") or "") if envs else ""
        return pid, oid, ename
    except Exception:
        return "", "", ""


# Isolated test mode — ONLY enabled by pytest; NEVER allowed in development or production
IS_TEST_MODE = os.environ.get("CANTO_TEST_MODE", "").strip().lower() in ("1", "true", "yes")

# Server port: AppSail injects X_ZOHO_CATALYST_LISTEN_PORT; defaults to 8000 locally
PORT = int(os.environ.get("X_ZOHO_CATALYST_LISTEN_PORT", os.environ.get("PORT", "8000")))
HOST = os.environ.get("HOST", "0.0.0.0")

_RC_PROJECT_ID, _RC_ORG_ID, _RC_ENV_NAME = ("", "", "") if IS_TEST_MODE else _read_local_catalystrc()

ENVIRONMENT = (
    os.environ.get("CATALYST_ENVIRONMENT")
    or os.environ.get("CATALYST_ENV")
    or _RC_ENV_NAME
    or "Development"
)
IS_PRODUCTION = ENVIRONMENT.strip().lower() in ("production", "prod")

# Zoho Catalyst Identifiers (injected in AppSail or local .env / .catalystrc)
CATALYST_PROJECT_ID = (
    os.environ.get("CATALYST_PROJECT_ID", "").strip()
    or ("" if IS_PRODUCTION else _RC_PROJECT_ID)
)
CATALYST_ORG_ID = (
    os.environ.get("CATALYST_ORG_ID", "").strip()
    or os.environ.get("X_ZOHO_CATALYST_ORG_ID", "").strip()
    or ("" if IS_PRODUCTION else _RC_ORG_ID)
)
CATALYST_CONSOLE_URL = os.environ.get("X_ZOHO_CATALYST_CONSOLE_URL", "https://api.catalyst.zoho.in").strip()
CATALYST_ACCOUNTS_URL = os.environ.get("X_ZOHO_CATALYST_ACCOUNTS_URL", "https://accounts.zoho.in").strip()
CATALYST_PROJECT_DOMAIN = os.environ.get("CATALYST_PROJECT_DOMAIN", "api.catalyst.zoho.in").strip()
CATALYST_CLIENT_ID = os.environ.get("CATALYST_CLIENT_ID", "").strip()
CATALYST_CLIENT_SECRET = os.environ.get("CATALYST_CLIENT_SECRET", "").strip()
CATALYST_REFRESH_TOKEN = os.environ.get("CATALYST_REFRESH_TOKEN", "").strip()

# Job Scheduling & Diagnostic Authorization Secret (no hardcoded fallback)
CATALYST_CRON_SECRET = os.environ.get("CATALYST_CRON_SECRET", "").strip()

# Zoho Catalyst is the ONLY application data source in Development and Production.
# Never falls back to SQLite or local disk.
USE_LIVE_CATALYST_DATASTORE = (not IS_TEST_MODE) and (
    os.environ.get("USE_LIVE_CATALYST_DATASTORE", "true").strip().lower() != "false"
)

# Zoho Catalyst Stratus Object Storage Bucket(s)
STRATUS_MEDIA_BUCKET = (
    os.environ.get("STRATUS_MEDIA_BUCKET", "").strip()
    or os.environ.get("STRATUS_PUBLIC_BUCKET", "").strip()
    or "canto-health-media-dev"
)
STRATUS_PUBLIC_BUCKET = os.environ.get("STRATUS_PUBLIC_BUCKET", "").strip() or STRATUS_MEDIA_BUCKET
STRATUS_HOSPITAL_BUCKET = os.environ.get("STRATUS_HOSPITAL_BUCKET", "").strip() or STRATUS_MEDIA_BUCKET
STRATUS_DOCTOR_BUCKET = os.environ.get("STRATUS_DOCTOR_BUCKET", "").strip() or STRATUS_MEDIA_BUCKET
STRATUS_PATIENT_BUCKET = os.environ.get("STRATUS_PATIENT_BUCKET", "").strip() or STRATUS_MEDIA_BUCKET

# Encryption & HMAC Signing Master Key (no hardcoded fallback; fail securely)
CANTO_MASTER_KEY = os.environ.get("CANTO_MASTER_KEY", "")


def get_master_key() -> str:
    """Returns CANTO_MASTER_KEY or fails securely."""
    key = os.environ.get("CANTO_MASTER_KEY", "") or CANTO_MASTER_KEY
    if not key or len(key.strip()) < 16:
        raise RuntimeError(
            "CRITICAL SECURITY ERROR: CANTO_MASTER_KEY environment variable is not configured. "
            "Server cannot issue or verify session tokens."
        )
    return key.strip()


# ---------------------------------------------------------------------------
# CORS Configuration
# ---------------------------------------------------------------------------
APPROVED_PRODUCTION_ORIGINS = [
    "https://cantohealth.io",
    "https://app.cantohealth.io",
    "https://admin.cantohealth.io",
]

LOCAL_DEV_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://localhost:4173",
]

_env_origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]

if IS_PRODUCTION:
    CORS_ORIGINS = list(dict.fromkeys(APPROVED_PRODUCTION_ORIGINS + _env_origins))
else:
    CORS_ORIGINS = list(dict.fromkeys(LOCAL_DEV_ORIGINS + APPROVED_PRODUCTION_ORIGINS + _env_origins))

# Strictly restricted origin regex for authorized Zoho Catalyst Slate and AppSail deployments
CORS_ORIGIN_REGEX = (
    r"^https:\/\/([a-zA-Z0-9-]+\.)*"
    r"(catalystslate\.com|catalystslate\.in|catalystserverless\.com|catalystserverless\.in|"
    r"zohocatalyst\.com|zohocatalyst\.in)$"
)

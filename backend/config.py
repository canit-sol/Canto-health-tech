import json
import os
from pathlib import Path
from dotenv import load_dotenv

# Load local .env if present (excluded from git/deployment)
_BACKEND_DIR = Path(__file__).resolve().parent
_PROJECT_ROOT = _BACKEND_DIR.parent
load_dotenv(_PROJECT_ROOT / ".env", override=False)
load_dotenv(_BACKEND_DIR / ".env", override=False)


def _env(*names: str, default: str = "") -> str:
    """Return the first non-empty environment variable value among `names`."""
    for name in names:
        val = os.environ.get(name, "").strip()
        if val:
            return val
    return default


def _read_catalyst_options_from_env() -> tuple[str, str, str]:
    """Reads project_id, project_domain, environment from AppSail's injected CATALYST_OPTIONS JSON."""
    raw = os.environ.get("CATALYST_OPTIONS", "").strip()
    if not raw:
        return "", "", ""
    try:
        opts = json.loads(raw)
        if not isinstance(opts, dict):
            return "", "", ""
        return (
            str(opts.get("project_id") or "").strip(),
            str(opts.get("project_domain") or "").strip(),
            str(opts.get("environment") or "").strip(),
        )
    except Exception:
        return "", "", ""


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
PORT = int(_env("X_ZOHO_CATALYST_LISTEN_PORT", "CANTO_PORT", "PORT", default="8000"))
HOST = _env("CANTO_HOST", "HOST", default="0.0.0.0")

_OPT_PROJECT_ID, _OPT_PROJECT_DOMAIN, _OPT_ENV_NAME = ("", "", "") if IS_TEST_MODE else _read_catalyst_options_from_env()
_RC_PROJECT_ID, _RC_ORG_ID, _RC_ENV_NAME = ("", "", "") if IS_TEST_MODE else _read_local_catalystrc()

ENVIRONMENT = _env(
    "CANTO_ENV",
    "CATALYST_ENVIRONMENT",
    "CATALYST_ENV",
    default=_OPT_ENV_NAME or _RC_ENV_NAME or "Development",
)
IS_PRODUCTION = ENVIRONMENT.strip().lower() in ("production", "prod")

# Zoho Catalyst Identifiers (auto-injected in AppSail via CATALYST_OPTIONS & X_ZOHO_CATALYST_ORG_ID, or set via CANTO_* / local .env)
CATALYST_PROJECT_ID = _env(
    "CANTO_PROJECT_ID",
    "CATALYST_PROJECT_ID",
    default=_OPT_PROJECT_ID or ("" if IS_PRODUCTION else _RC_PROJECT_ID),
)
CATALYST_ORG_ID = _env(
    "CANTO_ORG_ID",
    "CATALYST_ORG_ID",
    "X_ZOHO_CATALYST_ORG_ID",
    default="" if IS_PRODUCTION else _RC_ORG_ID,
)
CATALYST_CONSOLE_URL = _env("CANTO_ZOHO_CONSOLE_URL", "X_ZOHO_CATALYST_CONSOLE_URL", default="https://api.catalyst.zoho.in")
CATALYST_ACCOUNTS_URL = _env("CANTO_ZOHO_ACCOUNTS_URL", "X_ZOHO_CATALYST_ACCOUNTS_URL", default="https://accounts.zoho.in")
CATALYST_PROJECT_DOMAIN = _env("CANTO_PROJECT_DOMAIN", "CATALYST_PROJECT_DOMAIN", default=_OPT_PROJECT_DOMAIN or "api.catalyst.zoho.in")
CATALYST_CLIENT_ID = _env("CANTO_ZOHO_CLIENT_ID", "CATALYST_CLIENT_ID")
CATALYST_CLIENT_SECRET = _env("CANTO_ZOHO_CLIENT_SECRET", "CATALYST_CLIENT_SECRET")
CATALYST_REFRESH_TOKEN = _env("CANTO_ZOHO_REFRESH_TOKEN", "CATALYST_REFRESH_TOKEN")
CANTO_ZOHO_MAIL_FROM = _env("CANTO_ZOHO_MAIL_FROM", "ZOHO_MAIL_FROM")

# Job Scheduling & Diagnostic Authorization Secret (single env var, no fallback)
CANTO_CRON_SECRET = _env("CANTO_CRON_SECRET")
TRUSTED_PROXY_COUNT = max(0, int(_env("TRUSTED_PROXY_COUNT", default="1") or "1"))

# Zoho Catalyst is the ONLY application data source in Development and Production.
# Never falls back to SQLite or local disk.
USE_LIVE_CATALYST_DATASTORE = (not IS_TEST_MODE) and (
    _env("CANTO_USE_LIVE_DATASTORE", "USE_LIVE_CATALYST_DATASTORE", default="true").lower() != "false"
)

# Zoho Catalyst Stratus Object Storage Bucket(s)
STRATUS_PUBLIC_BUCKET = _env(
    "CANTO_STRATUS_PUBLIC_BUCKET",
    "STRATUS_PUBLIC_BUCKET",
    "STRATUS_MEDIA_BUCKET",
    default="canto-public-dev",
)
STRATUS_MEDIA_BUCKET = _env("STRATUS_MEDIA_BUCKET", default=STRATUS_PUBLIC_BUCKET)
STRATUS_HOSPITAL_BUCKET = _env("STRATUS_HOSPITAL_BUCKET", default=STRATUS_PUBLIC_BUCKET)
STRATUS_DOCTOR_BUCKET = _env("STRATUS_DOCTOR_BUCKET", default=STRATUS_PUBLIC_BUCKET)
STRATUS_PATIENT_BUCKET = _env(
    "CANTO_STRATUS_PATIENT_BUCKET",
    "STRATUS_PATIENT_BUCKET",
    default="canto-patient-dev",
)

# Encryption & HMAC Signing Master Key (no hardcoded fallback; fail securely)
CANTO_MASTER_KEY = os.environ.get("CANTO_MASTER_KEY", "")

FORBIDDEN_TEST_MASTER_KEYS = frozenset(
    {
        "replace_with_32_byte_random_hex",
        "canto-isolated-test-master-key-min-32-chars!",
        "branch-name-test-master-key-min-32chars!",
        "booked-status-test-master-key-32chars!",
        "schedule-flow-test-master-key-min-32chars!",
        "single-hosp-test-master-key-min-32chars!",
        "default-deny-test-master-key-min-32chars!",
        "hosp-landing-test-master-key-min-32chars!",
        "image-upload-test-master-key-min-32chars!",
        "slug-mgmt-test-master-key-min-32-chars!",
        "canto_sec_master_key_9f84a1e7b23c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e",
    }
)


def validate_master_key_for_startup(is_production: bool = None) -> str:
    """Validate CANTO_MASTER_KEY at startup; production rejects missing, short, or test keys."""
    prod = IS_PRODUCTION if is_production is None else bool(is_production)
    key = (os.environ.get("CANTO_MASTER_KEY", "") or CANTO_MASTER_KEY).strip()
    min_len = 32 if prod else 16
    if not key or len(key) < min_len:
        raise RuntimeError(
            f"CRITICAL SECURITY ERROR: CANTO_MASTER_KEY must be at least {min_len} characters "
            f"(prod={prod}). Refusing to start."
        )
    if prod:
        lowered = key.lower()
        if (
            lowered in FORBIDDEN_TEST_MASTER_KEYS
            or "test-master-key" in lowered
            or "replace_with" in lowered
            or "changeme" in lowered
        ):
            raise RuntimeError(
                "CRITICAL SECURITY ERROR: CANTO_MASTER_KEY matches a forbidden test or placeholder value. "
                "Production refuses to start."
            )
    return key


def collect_startup_problems() -> list:
    """Return human-readable startup configuration problems (variable NAMES only, never values)."""
    problems = []
    try:
        validate_master_key_for_startup()
    except RuntimeError as exc:
        problems.append(
            "CANTO_MASTER_KEY is missing, too short, or a forbidden test value "
            f"(set it in AppSail > Configuration > Environment Variables): {exc}"
        )
    if not CANTO_CRON_SECRET or len(CANTO_CRON_SECRET) < 16:
        problems.append("CANTO_CRON_SECRET is missing or shorter than 16 characters.")
    return problems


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
# CORS Configuration (single env var: CANTO_ALLOWED_ORIGINS)
# ---------------------------------------------------------------------------
LOCAL_DEV_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://localhost:4173",
]


def parse_allowed_origins(raw: str, include_local_defaults: bool = True) -> list[str]:
    """
    Parse comma-separated exact origins from CANTO_ALLOWED_ORIGINS.
    - Strips whitespace and trailing slashes.
    - Rejects wildcard '*' (invalid with allow_credentials=True).
    - Includes localhost dev origins by default outside Production.
    """
    origins: list[str] = list(LOCAL_DEV_ORIGINS) if include_local_defaults else []
    for item in (raw or "").split(","):
        cleaned = item.strip().rstrip("/")
        if not cleaned or cleaned == "*" or "*" in cleaned:
            continue
        if cleaned.startswith(("http://", "https://")) and cleaned not in origins:
            origins.append(cleaned)
    return origins


CORS_ORIGINS = parse_allowed_origins(
    _env("CANTO_ALLOWED_ORIGINS"),
    include_local_defaults=not IS_PRODUCTION,
)

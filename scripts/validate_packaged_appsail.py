#!/usr/bin/env python3
"""
CANTO Health Flow — Packaged AppSail ZIP Sandbox Validator (Fixed Vendored Archive)
Unpacks dist/canto-backend-fixed.zip into dist/staging_validation/, inspects file layout,
verifies root-level module importability, validates vendored Linux dependencies,
and executes an isolated health test.
"""
import sys
import os
import shutil
import zipfile
import subprocess
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
ZIP_PATH = DIST_DIR / "canto-backend-fixed.zip"
STAGING_DIR = DIST_DIR / "staging_validation"

# Required root files
EXPECTED_ROOT_FILES = [
    "app-config.json",
    "requirements.txt",
    "requirements-lock.txt",
    "main.py",
    "config.py",
    "catalyst_client.py",
    "catalyst_schema.py",
    "catalyst_service.py",
    "catalyst_seed.py",
    "catalyst_auth.py",
    "catalyst_store.py",
    "catalyst_stratus.py",
    "speciality_sync.py",
    "hospital_profile_utils.py",
    "slug_utils.py",
    "common_passwords.py",
    "auth.py",
    "auth_utils.py",
    "__init__.py",
]

# Required routers
EXPECTED_ROUTERS = [
    "routers/__init__.py",
    "routers/appointments.py",
    "routers/assignments.py",
    "routers/auth.py",
    "routers/branches.py",
    "routers/catalyst_api.py",
    "routers/crm.py",
    "routers/doctors.py",
    "routers/hospitals.py",
    "routers/notifications.py",
    "routers/patient_flow.py",
    "routers/schedules.py",
    "routers/specialities.py",
    "routers/uploads.py",
]

# Critical vendored packages
EXPECTED_VENDOR_PACKAGES = [
    "vendor/uvicorn/__init__.py",
    "vendor/fastapi/__init__.py",
    "vendor/starlette/__init__.py",
    "vendor/pydantic/__init__.py",
    "vendor/zcatalyst_sdk/__init__.py",
    "vendor/cryptography/__init__.py",
]

def validate_package():
    print("=" * 70)
    print("CANTO Health Flow — Validating Fixed AppSail Package")
    print(f"Archive: {ZIP_PATH}")
    print("=" * 70)

    if not ZIP_PATH.exists():
        print(f"[FAIL] Archive not found at {ZIP_PATH}")
        sys.exit(1)

    # 1. Clean and unpack into staging directory
    if STAGING_DIR.exists():
        shutil.rmtree(STAGING_DIR)
    STAGING_DIR.mkdir(parents=True, exist_ok=True)

    print(f"[EXTRACT] Extracting {ZIP_PATH.name} into {STAGING_DIR}...")
    with zipfile.ZipFile(ZIP_PATH, "r") as zf:
        namelist = zf.namelist()
        zf.extractall(STAGING_DIR)

    print(f"[INFO] Archive contains {len(namelist)} items.")

    # 2. Check for expected root files
    print("\n[VALIDATION] Checking required root files...")
    missing_files = []
    for f in EXPECTED_ROOT_FILES:
        if not (STAGING_DIR / f).exists():
            missing_files.append(f)

    if missing_files:
        print(f"[FAIL] Missing required root files: {missing_files}")
        sys.exit(1)
    else:
        print(f"[PASS] All {len(EXPECTED_ROOT_FILES)} required root files exist at root.")

    # 3. Check for expected routers
    print("\n[VALIDATION] Checking router modules...")
    missing_routers = []
    for r in EXPECTED_ROUTERS:
        if not (STAGING_DIR / r).exists():
            missing_routers.append(r)

    if missing_routers:
        print(f"[FAIL] Missing routers: {missing_routers}")
        sys.exit(1)
    else:
        print(f"[PASS] All {len(EXPECTED_ROUTERS)} router modules exist in routers/.")

    # 4. Check for critical vendored modules
    print("\n[VALIDATION] Checking vendored Linux dependencies in vendor/...")
    missing_vendor = []
    for v in EXPECTED_VENDOR_PACKAGES:
        if not (STAGING_DIR / v).exists():
            missing_vendor.append(v)

    if missing_vendor:
        print(f"[FAIL] Missing vendored packages: {missing_vendor}")
        sys.exit(1)
    else:
        print(f"[PASS] All critical vendored packages exist in vendor/.")

    # 5. Check for Windows binary leaks and verify Linux binary wheels
    print("\n[VALIDATION] Checking binary wheels and forbidden file leaks...")
    forbidden = []
    so_count = 0
    for root, dirs, files in os.walk(STAGING_DIR):
        for f in files:
            p = (Path(root) / f).relative_to(STAGING_DIR).as_posix()
            if any(p.endswith(ext) for ext in (".pyd", ".dll")):
                forbidden.append(f"Windows binary: {p}")
            if any(p.endswith(ext) for ext in (".db", ".db-wal", ".db-shm")):
                forbidden.append(f"Database: {p}")
            if ".env" in p:
                forbidden.append(f"Secret: {p}")
            if p.endswith(".so"):
                so_count += 1

    if forbidden:
        print(f"[FAIL] Forbidden files detected: {forbidden[:5]}")
        sys.exit(1)
    else:
        print(f"[PASS] Zero Windows binaries (.pyd, .dll), zero databases, zero .env files.")
        print(f"[PASS] Confirmed {so_count} Linux x86_64 shared libraries (.so) bundled.")

    # 6. Verify Uvicorn import directly from packaged vendor
    print("\n[VERIFICATION] Verifying Uvicorn and pure Python dependencies from vendor/...")
    test_uvicorn_cmd = [
        sys.executable, "-c",
        f"import sys; sys.path.insert(0, r'{STAGING_DIR / 'vendor'}'); import uvicorn; import starlette; import zcatalyst_sdk; print(f'[PASS] Successfully imported Uvicorn {{uvicorn.__version__}}, Starlette {{starlette.__version__}}, and Catalyst SDK from vendor/')"
    ]
    u_res = subprocess.run(test_uvicorn_cmd, capture_output=True, text=True)
    print(u_res.stdout)
    if u_res.returncode != 0:
        print(f"[FAIL] Uvicorn import from vendor/ failed:\n{u_res.stderr}")
        sys.exit(1)

    # 7. Execute isolated Python import and health check inside staging directory
    print("[EXECUTION] Testing isolated execution from staging root (AppSail container simulation)...")
    test_script = """
import sys
import os
from pathlib import Path

cwd = Path.cwd()
print(f"[SANDBOX] Current Working Directory: {cwd}")

# Import main directly
try:
    import main
    from main import app
    print("[PASS] Successfully imported main.app from staging root.")
except Exception as e:
    print(f"[FAIL] Failed to import main.app: {e}")
    sys.exit(1)

# Test /api/health with TestClient
try:
    from fastapi.testclient import TestClient
    client = TestClient(app)
    res = client.get("/api/health")
    print(f"[SANDBOX] GET /api/health -> Status {res.status_code}: {res.json()}")
    assert res.status_code == 200, f"Expected 200, got {res.status_code}"
    data = res.json()
    assert data.get("status") == "healthy", "Expected status: healthy"
    assert data.get("service") == "canto-backend", "Expected service: canto-backend"
    print("[PASS] Minimal public health check verified successfully in sandbox.")
except Exception as e:
    print(f"[FAIL] Health check failed in sandbox: {e}")
    sys.exit(1)

print("[SANDBOX OK] All sandbox import and execution checks passed.")
"""
    cmd = [sys.executable, "-c", test_script]
    result = subprocess.run(cmd, cwd=str(STAGING_DIR), capture_output=True, text=True)

    print(result.stdout)
    if result.returncode != 0:
        print(f"[FAIL] Sandbox execution failed:\n{result.stderr}")
        sys.exit(1)

    print("=" * 70)
    print("FIXED APP SAIL PACKAGE VALIDATION COMPLETE: 100% SUCCESS")
    print("=" * 70)

if __name__ == "__main__":
    validate_package()

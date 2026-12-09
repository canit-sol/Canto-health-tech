#!/usr/bin/env python3
"""
CANTO Health Flow — Zoho Catalyst AppSail Deployment Packager (Vendored Linux Dependencies)
Packages the Python FastAPI backend with Linux x86_64 Python 3.11 vendored dependencies into:
dist/canto-backend-fixed.zip

Ensures:
1. Root-level layout (main.py, requirements.txt, app-config.json, routers/).
2. All Python dependencies vendored in vendor/ targeting manylinux2014_x86_64 and Python 3.11.
3. Zero Windows binaries (.pyd, .dll) included; only pure Python and Linux .so shared objects.
4. Exclusions of local databases (canto.db*, canto_dev.db*), secrets (.env*), caches, and tests.
"""
import os
import sys
import shutil
import zipfile
import json
import subprocess
from pathlib import Path

# Paths
ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
DIST_DIR = ROOT_DIR / "dist"
TARGET_ZIP = DIST_DIR / "canto-backend-fixed.zip"
VENDOR_CACHE_DIR = DIST_DIR / "vendor_linux_cp311"
REQUIREMENTS_LOCK = BACKEND_DIR / "requirements-lock.txt"
REQUIREMENTS_FILE = BACKEND_DIR / "requirements.txt"

# Strict exclusion list
EXCLUDED_PATTERNS = {
    "__pycache__",
    ".pyc",
    ".pyo",
    "canto.db",
    "canto.db-wal",
    "canto.db-shm",
    "canto_dev.db",
    "canto_dev.db-wal",
    "canto_dev.db-shm",
    ".env",
    ".env.local",
    ".env.production",
    "verify_phase1.py",
    "verify_phase2.py",
    ".pytest_cache",
    ".DS_Store",
    # Never package local data, uploads, backups, dev scripts, migrations or tests
    "backups",
    "uploads",
    "tests",
    "scripts",
    "migrations",
    "vendor"  # Don't walk local backend/vendor if present; we package VENDOR_CACHE_DIR
}

# Required files at the root of the ZIP
REQUIRED_ROOT_FILES = {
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
}

def should_exclude(rel_path: str) -> bool:
    parts = Path(rel_path).parts
    for part in parts:
        if part in EXCLUDED_PATTERNS:
            return True
        if any(part.endswith(ext) for ext in (".pyc", ".pyo", ".db", ".db-wal", ".db-shm")):
            return True
        if part.startswith(".env"):
            return True
        if part.startswith("verify_") or part.startswith("test_"):
            return True
    return False

def ensure_linux_vendor_cache():
    """Download Linux x86_64 Python 3.11 binary wheels into VENDOR_CACHE_DIR."""
    # Check if existing test_vendor can be migrated
    test_vendor = DIST_DIR / "test_vendor"
    if not VENDOR_CACHE_DIR.exists() and test_vendor.exists() and (test_vendor / "uvicorn").exists():
        print(f"[CACHE] Migrating pre-built Linux vendor cache from {test_vendor}...")
        shutil.copytree(test_vendor, VENDOR_CACHE_DIR)

    uvicorn_init = VENDOR_CACHE_DIR / "uvicorn" / "__init__.py"
    fastapi_init = VENDOR_CACHE_DIR / "fastapi" / "__init__.py"

    if VENDOR_CACHE_DIR.exists() and uvicorn_init.exists() and fastapi_init.exists():
        print(f"[CACHE] Using existing Linux vendor cache at: {VENDOR_CACHE_DIR}")
        return

    print(f"\n[PIP] Downloading Linux x86_64 (Python 3.11) wheels into {VENDOR_CACHE_DIR}...")
    VENDOR_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    cmd = [
        sys.executable, "-m", "pip", "install",
        "--target", str(VENDOR_CACHE_DIR),
        "--platform", "manylinux2014_x86_64",
        "--python-version", "3.11",
        "--implementation", "cp",
        "--only-binary=:all:",
        "--upgrade",
        "-r", str(REQUIREMENTS_LOCK)
    ]
    print(f"Executing: {' '.join(cmd)}")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"[ERROR] Failed to install Linux vendor packages:\n{res.stderr}")
        sys.exit(1)
    print("[PIP] Linux vendor packages installed successfully.")

def package_backend():
    print("=" * 70)
    print("CANTO Health Flow — Building Fixed Zoho Catalyst AppSail Package")
    print(f"Source Directory: {BACKEND_DIR}")
    print(f"Target Archive:   {TARGET_ZIP}")
    print("=" * 70)

    if not BACKEND_DIR.exists():
        print(f"[ERROR] Backend directory not found at: {BACKEND_DIR}")
        sys.exit(1)

    # 1. Ensure Linux x86_64 dependencies are vendored
    ensure_linux_vendor_cache()

    # 2. Validate app-config.json
    app_config_path = BACKEND_DIR / "app-config.json"
    if not app_config_path.exists():
        print(f"[ERROR] app-config.json not found at: {app_config_path}")
        sys.exit(1)

    with open(app_config_path, "r", encoding="utf-8") as f:
        config = json.load(f)
        print(f"[CONFIG] Runtime Stack:  {config.get('stack')}")
        print(f"[CONFIG] Startup Command: {config.get('command')}")
        print(f"[CONFIG] Health Check:   {config.get('health_check', {}).get('path')}")

    # Ensure dist folder exists
    DIST_DIR.mkdir(parents=True, exist_ok=True)
    if TARGET_ZIP.exists():
        TARGET_ZIP.unlink()

    total_uncompressed = 0
    packaged_files = []
    vendor_files_count = 0

    with zipfile.ZipFile(TARGET_ZIP, "w", zipfile.ZIP_DEFLATED) as zf:
        # 1. Package backend source code
        for root, dirs, files in os.walk(BACKEND_DIR):
            dirs[:] = [d for d in dirs if d not in EXCLUDED_PATTERNS]

            for file in files:
                file_path = Path(root) / file
                rel_path = file_path.relative_to(BACKEND_DIR).as_posix()

                if should_exclude(rel_path):
                    continue

                zf.write(file_path, arcname=rel_path)
                size = file_path.stat().st_size
                total_uncompressed += size
                packaged_files.append((rel_path, size))

        # 2. Package vendored Linux dependencies into 'vendor/'
        print(f"\n[VENDOR] Packaging Linux x86_64 dependencies from {VENDOR_CACHE_DIR}...")
        for root, dirs, files in os.walk(VENDOR_CACHE_DIR):
            # Exclude pycache and bin inside vendor to save space
            dirs[:] = [d for d in dirs if d not in ("__pycache__", "bin", "tests")]

            for file in files:
                if file.endswith((".pyc", ".pyo", ".whl")):
                    continue
                file_path = Path(root) / file
                rel_sub = file_path.relative_to(VENDOR_CACHE_DIR).as_posix()
                arc_name = f"vendor/{rel_sub}"

                zf.write(file_path, arcname=arc_name)
                size = file_path.stat().st_size
                total_uncompressed += size
                vendor_files_count += 1

    compressed_size = TARGET_ZIP.stat().st_size

    # Validate archive contents
    print("\n[VALIDATION] Inspecting generated ZIP structure...")
    with zipfile.ZipFile(TARGET_ZIP, "r") as zf:
        namelist = set(zf.namelist())

        # Check root files
        missing_required = REQUIRED_ROOT_FILES - namelist
        if missing_required:
            print(f"[ERROR] Missing required files in ZIP root: {missing_required}")
            sys.exit(1)

        # Check vendor critical packages
        critical_vendor_modules = [
            "vendor/uvicorn/__init__.py",
            "vendor/fastapi/__init__.py",
            "vendor/starlette/__init__.py",
            "vendor/pydantic/__init__.py",
            "vendor/zcatalyst_sdk/__init__.py",
        ]
        missing_vendor = [m for m in critical_vendor_modules if m not in namelist]
        if missing_vendor:
            print(f"[ERROR] Missing critical vendored modules: {missing_vendor}")
            sys.exit(1)

        # Check for forbidden leaks (.env, .db, .pyd, .dll)
        forbidden_leaks = []
        so_files_count = 0
        for name in namelist:
            if any(name.endswith(ext) for ext in (".pyd", ".dll")):
                forbidden_leaks.append(f"Windows binary: {name}")
            if any(name.endswith(ext) for ext in (".db", ".db-wal", ".db-shm")):
                forbidden_leaks.append(f"Database file: {name}")
            if ".env" in name:
                forbidden_leaks.append(f"Secret file: {name}")
            if name.endswith(".so"):
                so_files_count += 1

        if forbidden_leaks:
            print(f"[ERROR] Forbidden files detected in archive: {forbidden_leaks[:5]}")
            sys.exit(1)

    print(f"[PASS] All {len(REQUIRED_ROOT_FILES)} required root files verified at root.")
    print(f"[PASS] All critical vendor packages (uvicorn, fastapi, starlette, pydantic, zcatalyst_sdk) verified.")
    print(f"[PASS] Zero Windows binaries (.pyd, .dll), zero local databases, zero .env files.")
    print(f"[PASS] Verified {so_files_count} Linux x86_64 shared libraries (.so) included in vendor/.")
    print("-" * 70)
    print(f"Total Source Code Files: {len(packaged_files)}")
    print(f"Total Vendored Files:    {vendor_files_count}")
    print(f"Uncompressed Total Size: {total_uncompressed / (1024 * 1024):.2f} MB")
    print(f"Compressed Archive Size: {compressed_size / (1024 * 1024):.2f} MB")
    print(f"Output Location:         {TARGET_ZIP}")
    print("=" * 70)
    return TARGET_ZIP

if __name__ == "__main__":
    package_backend()

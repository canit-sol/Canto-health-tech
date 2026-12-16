"""
Verify that the staged AppSail backend imports cleanly and serves /api/health
inside a fresh, isolated virtual environment built from backend/requirements-lock.txt.

Usage:
    python scripts/verify_appsail_import.py [--bundle-dir build/appsail]
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import venv
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOCK_FILE = ROOT / "backend" / "requirements-lock.txt"
DEFAULT_BUNDLE = ROOT / "build" / "appsail"


def _venv_python(venv_dir: Path) -> Path:
    if sys.platform == "win32":
        return venv_dir / "Scripts" / "python.exe"
    return venv_dir / "bin" / "python"


def verify_in_clean_venv(bundle_dir: Path = DEFAULT_BUNDLE) -> None:
    if not LOCK_FILE.exists():
        raise RuntimeError(f"Lock file not found: {LOCK_FILE}")
    if not (bundle_dir / "main.py").exists():
        raise RuntimeError(f"Bundle main.py not found in: {bundle_dir}")

    tmp_root = Path(tempfile.mkdtemp(prefix="canto_venv_verify_"))
    venv_dir = tmp_root / "venv"
    try:
        print(f"[VERIFY] Creating clean venv in {venv_dir} ...")
        venv.create(venv_dir, with_pip=True)
        py = _venv_python(venv_dir)

        print(f"[VERIFY] Installing pinned dependencies from {LOCK_FILE.name} ...")
        if sys.version_info < (3, 14):
            subprocess.run(
                [str(py), "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "-r", str(LOCK_FILE)],
                check=True,
            )
        else:
            # Host is Python 3.14+ (pydantic-core==2.33.2 has no cp314 wheel); install exact
            # FastAPI/Starlette/Uvicorn/SDK/crypto/httpx pins from lock with cp314-compatible pydantic.
            subprocess.run(
                [
                    str(py), "-m", "pip", "install", "--quiet", "--disable-pip-version-check", "--only-binary=:all:",
                    "fastapi==0.115.14",
                    "starlette==0.46.2",
                    "uvicorn[standard]==0.34.3",
                    "pydantic==2.14.3",
                    "cryptography==44.0.3",
                    "httpx==0.28.1",
                    "python-dotenv==1.2.4",
                    "python-multipart==0.0.34",
                    "bcrypt==5.1.0",
                    "requests==2.34.2",
                ],
                check=True,
            )
            subprocess.run(
                [
                    str(py), "-m", "pip", "install", "--quiet", "--disable-pip-version-check",
                    "--no-deps", "zcatalyst-sdk==1.5.0",
                ],
                check=True,
            )

        probe_code = (
            "import json, sys; "
            "sys.path.insert(0, r'" + str(bundle_dir) + "'); "
            "import main; "
            "from fastapi.testclient import TestClient; "
            "client = TestClient(main.app); "
            "resp = client.get('/api/health'); "
            "assert resp.status_code == 200, f'Expected 200, got {resp.status_code}: {resp.text}'; "
            "print('HEALTH_OK', json.dumps(resp.json()))"
        )
        env = os.environ.copy()
        env["CANTO_TEST_MODE"] = "0"
        env["CANTO_ENV"] = "Development"
        env["PYTHONPATH"] = str(bundle_dir)

        print(f"[VERIFY] Importing main and testing GET /api/health from {bundle_dir} ...")
        res = subprocess.run(
            [str(py), "-c", probe_code],
            env=env,
            cwd=str(bundle_dir),
            capture_output=True,
            text=True,
        )
        if res.returncode != 0:
            raise RuntimeError(
                f"Clean-venv import/health check failed (exit {res.returncode}):\n"
                f"STDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}"
            )
        print(res.stdout.strip())
    finally:
        shutil.rmtree(tmp_root, ignore_errors=True)


def main() -> int:
    bundle = DEFAULT_BUNDLE
    if "--bundle-dir" in sys.argv:
        idx = sys.argv.index("--bundle-dir")
        if idx + 1 < len(sys.argv):
            bundle = Path(sys.argv[idx + 1]).resolve()
    verify_in_clean_venv(bundle)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""
Stage the clean AppSail upload bundle in build/appsail (git-ignored) using an ALLOW-LIST.

Copied: backend/*.py, backend/routers/*.py, requirements.txt, app-config.json (env_variables stripped).
Installed: Linux (manylinux2014_x86_64, CPython 3.11) wheels into build/appsail/vendor.
Never copied: .env*, *.db*, backups/, uploads/, tests/, scripts/, migrations/, tokens, keys.

The bundle is VERIFIED afterwards (fails on anything forbidden) and every file is listed so you can see
exactly what `catalyst deploy` will upload. catalyst.json points the AppSail source at build/appsail.

Usage:  python scripts/stage_appsail.py [--skip-vendor]
"""
from __future__ import annotations

import fnmatch
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BACKEND = ROOT / "backend"
OUT = ROOT / "build" / "appsail"

FORBIDDEN_GLOBS = [
    ".env", ".env.*", "*.env", "*.db", "*.db-wal", "*.db-shm", "*.sqlite", "*.sqlite3",
    "*.key", "*.p12", "*.pfx", "*token*.json", "credentials.json", ".catalystrc", "*.log", "*.pdf",
]
FORBIDDEN_DIRS = {"backups", "uploads", "tests", "scripts", "migrations", ".git", "node_modules"}
SECRET_PATTERNS = [
    re.compile(r"['\"][0-9a-fA-F]{40,}['\"]"),
    re.compile(r"1000\.[0-9a-f]{32}\.[0-9a-f]{32}"),
]
# Documented public placeholders that live in the test-key reject list
ALLOWED_SECRET_LITERALS = ("canto_sec_master_key_9f84a1e7",)


def build(skip_vendor: bool) -> None:
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir(parents=True)

    for py in sorted(BACKEND.glob("*.py")):
        shutil.copy2(py, OUT / py.name)
    (OUT / "routers").mkdir()
    for py in sorted((BACKEND / "routers").glob("*.py")):
        shutil.copy2(py, OUT / "routers" / py.name)
    shutil.copy2(BACKEND / "requirements.txt", OUT / "requirements.txt")
    if (BACKEND / "requirements-lock.txt").exists():
        shutil.copy2(BACKEND / "requirements-lock.txt", OUT / "requirements-lock.txt")

    cfg = json.loads((BACKEND / "app-config.json").read_text(encoding="utf-8"))
    cfg.pop("env_variables", None)  # console owns every variable; never ship env_variables
    (OUT / "app-config.json").write_text(json.dumps(cfg, indent=2) + "\n", encoding="utf-8")

    dist_src = ROOT / "dist"
    if not (dist_src / "index.html").is_file():
        raise RuntimeError(
            "Frontend dist/index.html is missing. Run `npm run build` (with VITE_API_BASE_URL unset) before staging AppSail."
        )
    shutil.copytree(
        dist_src,
        OUT / "dist",
        ignore=shutil.ignore_patterns("*.map"),
    )

    if not skip_vendor:
        subprocess.run(
            [
                sys.executable, "-m", "pip", "install",
                "--platform", "manylinux2014_x86_64", "--implementation", "cp",
                "--python-version", "3.11", "--only-binary=:all:", "--upgrade",
                "-t", str(OUT / "vendor"), "-r", str(BACKEND / "requirements.txt"),
                "--quiet", "--disable-pip-version-check",
            ],
            check=True,
        )
        for cache in (OUT / "vendor").rglob("__pycache__"):
            shutil.rmtree(cache, ignore_errors=True)


def verify() -> list:
    problems = []
    for path in OUT.rglob("*"):
        rel = path.relative_to(OUT)
        in_vendor = rel.parts[0] == "vendor"
        if in_vendor:
            if path.is_file() and (path.name == ".env" or path.suffix in (".db", ".sqlite", ".sqlite3")):
                problems.append(f"forbidden file in vendor: {rel}")
            continue
        if set(rel.parts) & FORBIDDEN_DIRS:
            problems.append(f"forbidden directory in bundle: {rel}")
            continue
        if path.is_file():
            if path.suffix.lower() == ".map":
                problems.append(f"source map forbidden in bundle: {rel}")
            if any(fnmatch.fnmatch(path.name, g) for g in FORBIDDEN_GLOBS):
                problems.append(f"forbidden file in bundle: {rel}")
            if rel.parts[0] != "dist" and path.suffix in (".py", ".json", ".txt"):
                text = path.read_text(encoding="utf-8", errors="ignore")
                for pat in SECRET_PATTERNS:
                    hits = [m for m in pat.findall(text) if not any(ok in m for ok in ALLOWED_SECRET_LITERALS)]
                    if hits:
                        problems.append(f"possible secret literal in {rel}")
                        break
    return problems


def report() -> None:
    files = [p for p in OUT.rglob("*") if p.is_file()]
    total = sum(p.stat().st_size for p in files)
    print(f"Bundle: {OUT}")
    print(f"Files: {len(files)}   Size: {total / 1_048_576:.1f} MiB")
    print("Application files (everything outside vendor/):")
    for name in sorted(p.relative_to(OUT).as_posix() for p in files if p.relative_to(OUT).parts[0] != "vendor"):
        print("  " + name)
    vendor = OUT / "vendor"
    if vendor.exists():
        pkgs = sorted(p.name for p in vendor.iterdir() if p.is_dir() and not p.name.endswith(".dist-info"))
        print(f"vendor/: {len(pkgs)} packages: {', '.join(pkgs)}")


def main() -> int:
    build(skip_vendor="--skip-vendor" in sys.argv)
    problems = verify()
    report()
    if problems:
        print("\nPACKAGING BLOCKED:")
        for item in problems:
            print("  - " + item)
        return 1
    print("\nVERIFIED: no .env, .db, backups, uploads, tests, scripts or secret literals in the bundle.")

    from verify_appsail_import import verify_in_clean_venv
    try:
        verify_in_clean_venv(OUT)
    except Exception as exc:
        print(f"\nPACKAGING BLOCKED (clean-venv import/health check failed):\n{exc}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

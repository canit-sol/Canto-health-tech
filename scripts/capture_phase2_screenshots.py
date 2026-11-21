import subprocess
import time
from pathlib import Path

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
BASE_URL = "http://localhost:5173"
OUT_DIR = Path(r"C:\Users\BIS\Downloads\Canto\public\screenshots")
ARTIFACT_DIR = Path(r"C:\Users\BIS\.gemini\antigravity\brain\7e6902b5-1e28-491b-8f34-33ec4bcb4912")

OUT_DIR.mkdir(parents=True, exist_ok=True)

PAGES = [
    # 1. Main Page (Transformed Homepage with 3 entry tiles, featured hospitals, doctors available today, specialities)
    ("home_main", "/"),

    # 2. Upgraded Doctor Profile - Real Doctor (Dr. Ananya Sharma)
    ("doctor_profile_real", "/doctors/dr-ananya-sharma"),

    # 3. Upgraded Doctor Profile - Demo Doctor (Doc 1)
    ("doctor_profile_demo", "/doctors/doc-1"),
]

VIEWPORTS = [
    ("1366x768", 1366, 768),
    ("1920x1080", 1920, 1080),
    ("390px_mobile", 390, 844),
]

def capture():
    print("[PHASE 2 SCREENSHOTS] Starting capture...")
    captured = []
    total = len(PAGES) * len(VIEWPORTS)
    count = 0

    for page_key, path in PAGES:
        for vp_name, w, h in VIEWPORTS:
            count += 1
            filename = f"{page_key}_{vp_name}.png"
            out_path = OUT_DIR / filename
            url = f"{BASE_URL}{path}"

            args = [
                CHROME_PATH,
                "--headless",
                f"--screenshot={str(out_path)}",
                f"--window-size={w},{h}",
                "--hide-scrollbars",
                url,
            ]
            subprocess.run(args, capture_output=True, check=True)

            if out_path.exists():
                print(f"[{count}/{total}] {filename} ({w}x{h})")
                captured.append(out_path)
                # Copy to artifact directory
                art_target = ARTIFACT_DIR / filename
                art_target.write_bytes(out_path.read_bytes())
            else:
                print(f"[FAIL] {filename}")

    print(f"\n[DONE] Captured {len(captured)} of {total} screenshots successfully.")

if __name__ == "__main__":
    capture()

import subprocess
import time
from pathlib import Path

CHROME_PATH = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
BASE_URL = "http://localhost:5173"
OUT_DIR = Path(r"C:\Users\BIS\Downloads\Canto\public\screenshots\partA")
ARTIFACT_DIR = Path(r"C:\Users\BIS\.gemini\antigravity\brain\7e6902b5-1e28-491b-8f34-33ec4bcb4912")

OUT_DIR.mkdir(parents=True, exist_ok=True)

DOCTORS = [
    # 1. Full data (Dr. Ananya Sharma: verified registration, bio > 5 lines, social cards, single branch)
    ("partA_1_full_data", "/doctors/dr-ananya-sharma"),

    # 2. Doctor at two branches (Dr. Rohit Menon: two branch fees in header, two availability blocks)
    ("partA_2_two_branches", "/doctors/dr-rohit-menon"),

    # 3. Missing registration (Dr. Vikram Patil: 'Registration details not provided')
    ("partA_3_missing_reg", "/doctors/dr-vikram-patil"),

    # 4. Currently on time off (Dr. Zara Khan: 'On leave until 26 Nov 2026', hidden social media)
    ("partA_4_on_leave", "/doctors/dr-zara-khan"),

    # 5. Demo doctor (Doc 1: 'Booking opens soon' disabled button, unverified registration)
    ("partA_5_demo_doc1", "/doctors/doc-1"),
]

VIEWPORTS = [
    ("1366x768", 1366, 768),
    ("1920x1080", 1920, 1080),
    ("390px_mobile", 390, 844),
]

def capture():
    print("[PART A SCREENSHOTS] Starting capture for 5 doctors across 3 viewports...")
    captured = []
    total = len(DOCTORS) * len(VIEWPORTS)
    count = 0

    for doc_key, path in DOCTORS:
        for vp_name, w, h in VIEWPORTS:
            count += 1
            filename = f"{doc_key}_{vp_name}.png"
            out_path = OUT_DIR / filename
            url = f"{BASE_URL}{path}"

            args = [
                CHROME_PATH,
                "--headless=new",
                f"--screenshot={str(out_path)}",
                f"--window-size={w},{h}",
                "--hide-scrollbars",
                "--virtual-time-budget=4000",
                url,
            ]
            res = subprocess.run(args, capture_output=True)

            if out_path.exists() and out_path.stat().st_size > 1000:
                print(f"[{count}/{total}] OK: {filename} ({w}x{h}) ({out_path.stat().st_size} bytes)")
                captured.append(out_path)
                # Copy to artifact directory
                art_target = ARTIFACT_DIR / filename
                art_target.write_bytes(out_path.read_bytes())
            else:
                print(f"[{count}/{total}] FAILED: {filename} -> stderr: {res.stderr.decode('utf-8', errors='ignore')}")

    print(f"\n[DONE] Captured {len(captured)} of {total} screenshots successfully.")

if __name__ == "__main__":
    capture()

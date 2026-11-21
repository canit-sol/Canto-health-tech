"""
Migration script: Add doctor registration, qualifications, awards, and social media fields to doctors table.
Idempotent and safe for SQLite.
"""
import sqlite3
from pathlib import Path

DB_PATH = Path(__file__).parent / "canto.db"
conn = sqlite3.connect(str(DB_PATH))

existing_cols = [col[1] for col in conn.execute("PRAGMA table_info(doctors)").fetchall()]
print(f"[MIGRATION] Existing columns in 'doctors': {existing_cols}")

new_columns = [
    ("registration_number", "TEXT"),
    ("registration_council", "TEXT"),
    ("registration_year", "INTEGER"),
    ("registration_verified", "INTEGER NOT NULL DEFAULT 0"),
    ("awards", "TEXT"),
    ("memberships", "TEXT"),
    ("qualifications_detail", "TEXT"),
    ("social_links", "TEXT"),
    ("show_social_public", "INTEGER NOT NULL DEFAULT 0"),
]

for col_name, col_def in new_columns:
    if col_name not in existing_cols:
        sql = f"ALTER TABLE doctors ADD COLUMN {col_name} {col_def};"
        conn.execute(sql)
        print(f"  + Added column '{col_name}' ({col_def})")
    else:
        print(f"  . Column '{col_name}' already exists, skipping.")

conn.commit()
conn.close()
print("[SUCCESS] Doctors table migration completed.")

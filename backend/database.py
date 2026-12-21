import os
import sqlite3
from datetime import date

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, "backend", "goyo.db")
SCHEMA_PATH = os.path.join(BASE_DIR, "db", "schema_sqlite.sql")

INTRO_COLUMNS = ("intro_tagline", "intro_studio", "intro_instructor", "link_instagram", "link_kakao", "link_map")


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db():
    conn = get_conn()
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        conn.executescript(f.read())
    studio_cols = {r["name"] for r in conn.execute("PRAGMA table_info(studios)")}
    if "password_hash" not in studio_cols:
        backup_path = f"{DB_PATH}.bak-v4-{date.today():%Y%m%d}"
        if not os.path.exists(backup_path):
            backup = sqlite3.connect(backup_path)
            conn.backup(backup)
            backup.close()
        conn.execute("ALTER TABLE studios ADD COLUMN password_hash TEXT NOT NULL DEFAULT ''")
    if "is_demo" not in studio_cols:
        conn.execute("ALTER TABLE studios ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0")
    for column in INTRO_COLUMNS:
        if column not in studio_cols:
            conn.execute(f"ALTER TABLE studios ADD COLUMN {column} TEXT NOT NULL DEFAULT ''")
    if "closed_dates" not in studio_cols:
        conn.execute("ALTER TABLE studios ADD COLUMN closed_dates TEXT NOT NULL DEFAULT ''")
    class_cols = {r["name"] for r in conn.execute("PRAGMA table_info(classes)")}
    if "one_off_date" not in class_cols:
        conn.execute("ALTER TABLE classes ADD COLUMN one_off_date TEXT")
    if "overdue_mode" in studio_cols:
        conn.execute("ALTER TABLE studios DROP COLUMN overdue_mode")
    conn.execute("UPDATE studios SET is_demo = 1 WHERE code = 'goyo-jeju'")
    conn.commit()
    conn.close()

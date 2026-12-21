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


def add_column(conn, table, column, definition):
    existing = {r["name"] for r in conn.execute(f"PRAGMA table_info({table})")}
    if column not in existing:
        conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def migrate_1_legacy_columns(conn):
    add_column(conn, "studios", "password_hash", "TEXT NOT NULL DEFAULT ''")
    add_column(conn, "studios", "is_demo", "INTEGER NOT NULL DEFAULT 0")
    for column in INTRO_COLUMNS:
        add_column(conn, "studios", column, "TEXT NOT NULL DEFAULT ''")
    add_column(conn, "studios", "closed_dates", "TEXT NOT NULL DEFAULT ''")
    add_column(conn, "classes", "one_off_date", "TEXT")
    studio_cols = {r["name"] for r in conn.execute("PRAGMA table_info(studios)")}
    if "overdue_mode" in studio_cols:
        if sqlite3.sqlite_version_info < (3, 35):
            raise RuntimeError(f"studios.overdue_mode 컬럼을 지우려면 SQLite 3.35 이상이 필요합니다(현재 {sqlite3.sqlite_version}). SQLite를 업그레이드한 뒤 다시 실행하세요.")
        conn.execute("ALTER TABLE studios DROP COLUMN overdue_mode")


# schema_sqlite.sql은 항상 최신 모양이고 매 시작 시 실행되므로, 같은 시작에서 방금 그 테이블이 최신 모양으로
# 만들어졌을 수 있다. 마이그레이션은 기존 DB를 그 모양으로 끌어올리되 컬럼 추가는 add_column으로 건너뛰게 쓴다.
MIGRATIONS = [migrate_1_legacy_columns]


def backup_before_migration(conn, version):
    backup_path = f"{DB_PATH}.bak-v{version}-{date.today():%Y%m%d}"
    if not os.path.exists(backup_path):
        backup = sqlite3.connect(backup_path)
        conn.backup(backup)
        backup.close()


def init_db():
    conn = get_conn()
    # 파이썬 sqlite3의 암묵적 트랜잭션은 DDL 앞에서 BEGIN을 열지 않아 롤백이 안 된다. 직접 BEGIN/COMMIT 한다.
    conn.isolation_level = None
    is_new = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'studios'").fetchone() is None
    version = conn.execute("PRAGMA user_version").fetchone()[0]
    if not is_new and version < len(MIGRATIONS):
        backup_before_migration(conn, version)
    with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
        conn.executescript(f.read())
    if is_new:
        conn.execute(f"PRAGMA user_version = {len(MIGRATIONS)}")
    else:
        for number in range(version + 1, len(MIGRATIONS) + 1):
            conn.execute("BEGIN")
            try:
                MIGRATIONS[number - 1](conn)
                conn.execute(f"PRAGMA user_version = {number}")
                conn.execute("COMMIT")
            except BaseException:
                conn.execute("ROLLBACK")
                raise
    conn.execute("UPDATE studios SET is_demo = 1 WHERE code = 'goyo-jeju'")
    conn.close()

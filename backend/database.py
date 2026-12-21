import os
import sqlite3
from datetime import date

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.path.join(BASE_DIR, "backend", "goyo.db")
SCHEMA_PATH = os.path.join(BASE_DIR, "db", "schema_sqlite.sql")
BASELINE_PATH = os.path.join(BASE_DIR, "db", "baseline_v1.sql")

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


DEFAULT_PASS_PRODUCTS = [
    ("10회권", "BOTH", 10, None, 30, 220000),
    ("20회권", "BOTH", 20, None, 60, 400000),
    ("주 2회 정기권", "WEEKLY", None, 2, 30, 140000),
    ("주 3회 정기권", "WEEKLY", None, 3, 30, 180000),
    ("매일 자유 1개월", "PERIOD", None, None, 30, 200000),
]


def seed_default_products(conn, studio_id):
    conn.executemany(
        "INSERT INTO pass_products (studio_id, title, pass_type, total_count, weekly_limit, days, price, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [(studio_id, *product, order) for order, product in enumerate(DEFAULT_PASS_PRODUCTS, 1)],
    )


def migrate_2_pass_products(conn):
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS pass_products (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            studio_id   INTEGER NOT NULL,
            title       TEXT NOT NULL,
            pass_type   TEXT NOT NULL,
            total_count INTEGER,
            weekly_limit INTEGER,
            days        INTEGER NOT NULL,
            price       INTEGER NOT NULL DEFAULT 0,
            is_active   INTEGER NOT NULL DEFAULT 1,
            sort_order  INTEGER NOT NULL DEFAULT 0,
            created_at  TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_pass_products_studio ON pass_products(studio_id, is_active, sort_order)")
    rows = conn.execute("SELECT id FROM studios WHERE id NOT IN (SELECT studio_id FROM pass_products)").fetchall()
    for row in rows:
        seed_default_products(conn, row["id"])


# schema_sqlite.sql은 새 DB를 만들 때만 실행하는 최신 모양이다. 기존 DB는 마이그레이션만 실행하므로
# 새 테이블·인덱스·컬럼은 스키마 파일과 마이그레이션 함수 양쪽에 적는다.
# add_column은 1번이 다루는 버전 0 DB의 상태를 알 수 없어서 있다.
MIGRATIONS = [migrate_1_legacy_columns, migrate_2_pass_products]


def backup_before_migration(conn, version):
    backup_path = f"{DB_PATH}.bak-v{version}-{date.today():%Y%m%d}"
    if os.path.exists(backup_path):
        return backup_path
    # 도중에 죽어도 불완전한 파일이 최종 이름으로 남지 않게 임시 이름으로 만든 뒤 바꾼다.
    temp_path = f"{backup_path}.tmp"
    if os.path.exists(temp_path):
        os.remove(temp_path)
    backup = sqlite3.connect(temp_path)
    try:
        conn.backup(backup)
    finally:
        backup.close()
    os.replace(temp_path, backup_path)
    return backup_path


def init_db():
    conn = get_conn()
    try:
        # 파이썬 sqlite3의 암묵적 트랜잭션은 DDL 앞에서 BEGIN을 열지 않아 롤백이 안 된다. 직접 BEGIN/COMMIT 한다.
        conn.isolation_level = None
        is_new = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'studios'").fetchone() is None
        version = conn.execute("PRAGMA user_version").fetchone()[0]
        if version > len(MIGRATIONS):
            raise RuntimeError(f"DB 버전({version})이 이 코드가 아는 최신 번호({len(MIGRATIONS)})보다 높습니다. 더 새 코드로 만든 DB이니 코드를 최신으로 올리세요.")
        if is_new:
            with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
                schema = f.read()
            # 스키마 중간이나 버전 설정 전에 죽으면 다음 시작이 이를 버전 0의 기존 DB로 오해하므로 한 트랜잭션으로 만든다.
            try:
                conn.executescript(f"BEGIN;\n{schema}\nPRAGMA user_version = {len(MIGRATIONS)};\nCOMMIT;")
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
        else:
            backup_path = backup_before_migration(conn, version) if version < len(MIGRATIONS) else None
            if version == 0:
                with open(BASELINE_PATH, "r", encoding="utf-8") as f:
                    conn.executescript(f.read())
            for number in range(version + 1, len(MIGRATIONS) + 1):
                conn.execute("BEGIN IMMEDIATE")
                try:
                    # 다른 프로세스가 먼저 같은 번호를 적용했을 수 있어 잠근 뒤 다시 읽는다.
                    if conn.execute("PRAGMA user_version").fetchone()[0] >= number:
                        conn.execute("ROLLBACK")
                        continue
                    MIGRATIONS[number - 1](conn)
                    conn.execute(f"PRAGMA user_version = {number}")
                    conn.execute("COMMIT")
                except Exception as e:
                    if conn.in_transaction:
                        conn.execute("ROLLBACK")
                    raise RuntimeError(f"마이그레이션 {number}번이 실패했습니다. 그 번호의 변경은 되돌려졌고 DB는 버전 {number - 1} 그대로입니다. 백업: {backup_path}") from e
                except BaseException:
                    if conn.in_transaction:
                        conn.execute("ROLLBACK")
                    raise
        conn.execute("UPDATE studios SET is_demo = 1 WHERE code = 'goyo-jeju'")
    finally:
        conn.close()

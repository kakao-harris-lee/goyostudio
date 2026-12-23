import os
import re
import sqlite3
import zlib
from datetime import datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("GOYO_DB_PATH") or os.path.join(BASE_DIR, "backend", "goyo.db")
SCHEMA_PATH = os.path.join(BASE_DIR, "db", "schema_sqlite.sql")


KST = timezone(timedelta(hours=9))


def now_kst():
    return datetime.now(KST).replace(tzinfo=None)


def today_kst():
    return now_kst().date()


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    # 파기한 개인정보가 DB 파일의 빈 페이지에 남지 않게 한다
    conn.execute("PRAGMA secure_delete = ON;")
    return conn


def purge_expired_reports(conn):
    now = now_kst()
    reported_cutoff = (now - timedelta(days=365)).isoformat(timespec="seconds")
    handled_cutoff = (now - timedelta(days=90)).isoformat(timespec="seconds")
    cur = conn.execute("DELETE FROM studio_reports WHERE reported_at < ? OR handled_at < ?", (reported_cutoff, handled_cutoff))
    conn.commit()
    return cur.rowcount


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


def schema_version(schema):
    # 번호를 사람이 올리는 방식은 스키마만 고치고 잊기 쉬워서, 파일 내용에서 계산해 어긋남을 항상 잡는다.
    return zlib.crc32(schema.encode("utf-8")) & 0x7FFFFFFF


def normalize_email(value):
    if not isinstance(value, str):
        return None
    email = value.strip().lower()
    valid = len(email) <= 254 and re.fullmatch(r"[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+", email)
    return email if valid else None


def init_db():
    conn = get_conn()
    try:
        conn.isolation_level = None
        with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
            schema = f.read()
        version = schema_version(schema)
        is_new = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'studios'").fetchone() is None
        if is_new:
            # 스키마 중간이나 버전 기록 전에 죽으면 다음 시작이 이를 기존 DB로 오해하므로 한 트랜잭션으로 만든다.
            try:
                conn.executescript(f"BEGIN;\n{schema}\nPRAGMA user_version = {version};\nCOMMIT;")
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
        elif conn.execute("PRAGMA user_version").fetchone()[0] != version:
            raise RuntimeError(
                f"DB({DB_PATH})가 현재 코드의 스키마와 다른 스키마로 만들어졌습니다. 출시 전에는 기존 DB를 마이그레이션하지 않습니다. "
                "DB 파일을 지우고 다시 시작하면 새로 만들어집니다."
            )
        conn.execute("UPDATE studios SET is_demo = 1 WHERE code = 'goyo-jeju'")
    finally:
        conn.close()

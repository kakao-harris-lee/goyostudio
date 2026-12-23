import os
import re
import sqlite3
from datetime import datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB_PATH = os.environ.get("GOYO_DB_PATH") or os.path.join(BASE_DIR, "backend", "goyo.db")
SCHEMA_PATH = os.path.join(BASE_DIR, "db", "schema_sqlite.sql")
MIGRATIONS_DIR = os.path.join(BASE_DIR, "db", "migrations")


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
    conn.execute("PRAGMA busy_timeout = 5000;")
    return conn


def purge_expired_reports(conn):
    now = now_kst()
    reported_cutoff = (now - timedelta(days=365)).isoformat(timespec="seconds")
    handled_cutoff = (now - timedelta(days=90)).isoformat(timespec="seconds")
    return conn.execute("DELETE FROM studio_reports WHERE reported_at < ? OR handled_at < ?", (reported_cutoff, handled_cutoff)).rowcount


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


def normalize_email(value):
    if not isinstance(value, str):
        return None
    email = value.strip().lower()
    valid = len(email) <= 254 and re.fullmatch(r"[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+", email)
    return email if valid else None


def load_migrations():
    names = sorted(n for n in os.listdir(MIGRATIONS_DIR) if n.endswith(".sql"))
    matches = [re.fullmatch(r"(\d{4})_.+\.sql", n) for n in names]
    if not names or [m and int(m[1]) for m in matches] != list(range(1, len(names) + 1)):
        raise RuntimeError(f"마이그레이션 파일({MIGRATIONS_DIR})은 0001부터 빠짐없이 이어지는 NNNN_이름.sql이어야 합니다. 지금 파일: {names}")
    return [os.path.join(MIGRATIONS_DIR, n) for n in names]


def copy_db(source, path):
    temp = f"{path}.tmp"
    if os.path.exists(temp):
        os.remove(temp)
    # 개인정보가 든 사본이라 처음부터 소유자만 읽게 만든다
    os.close(os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
    target = sqlite3.connect(temp)
    try:
        source.backup(target)
        # WAL 표시를 그대로 두면 사본을 열 때마다 옆에 -wal·-shm 파일이 생긴다
        target.execute("PRAGMA journal_mode = DELETE")
    finally:
        target.close()
    # macOS의 SQLite는 저널 방식을 바꾼 뒤에도 -shm 파일을 남긴다
    if os.path.exists(f"{temp}-shm"):
        os.remove(f"{temp}-shm")
    os.replace(temp, path)


def apply_migration(conn, number, path, backup_path):
    with open(path, "r", encoding="utf-8") as f:
        sql = f.read()
    # 테이블을 다시 만들 때 DROP이 참조 행을 CASCADE로 지우지 않게 끈다. 트랜잭션 안에서는 바뀌지 않는다
    conn.execute("PRAGMA foreign_keys = OFF")
    try:
        conn.executescript(f"BEGIN IMMEDIATE;\n{sql}")
        broken = [tuple(r) for r in conn.execute("PRAGMA foreign_key_check")]
        if broken:
            raise sqlite3.IntegrityError(f"foreign_key_check: {broken[:5]}")
        conn.execute(f"PRAGMA user_version = {number}")
        conn.execute("COMMIT")
    except Exception as e:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise RuntimeError(
            f"마이그레이션 {number}번이 실패해 그 변경을 되돌렸습니다. DB는 버전 {number - 1} 그대로입니다. 마이그레이션 전 백업: {backup_path}"
        ) from e
    finally:
        conn.execute("PRAGMA foreign_keys = ON")


def init_db():
    migrations = load_migrations()
    latest = len(migrations)
    conn = get_conn()
    try:
        conn.isolation_level = None
        is_new = conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'studios'").fetchone() is None
        if is_new:
            with open(SCHEMA_PATH, "r", encoding="utf-8") as f:
                schema = f.read()
            # 스키마 중간이나 버전 기록 전에 죽으면 다음 시작이 이를 기존 DB로 오해하므로 한 트랜잭션으로 만든다.
            try:
                conn.executescript(f"BEGIN;\n{schema}\nPRAGMA user_version = {latest};\nCOMMIT;")
            except BaseException:
                if conn.in_transaction:
                    conn.execute("ROLLBACK")
                raise
        else:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if not 1 <= version <= latest:
                raise RuntimeError(
                    f"DB({DB_PATH}) 버전({version})은 이 코드(버전 {latest})로 열 수 없습니다. "
                    "더 새 코드로 만든 DB라면 코드를 최신으로 올리세요. 번호 붙은 마이그레이션을 넣기 전에 만든 DB라면 "
                    "필요한 내용을 따로 보관한 뒤 DB 파일을 지우고 다시 시작하면 새로 만들어집니다."
                )
            if version < latest:
                backup_path = f"{DB_PATH}.pre-migration-v{version}"
                copy_db(conn, backup_path)
                for number in range(version + 1, latest + 1):
                    apply_migration(conn, number, migrations[number - 1], backup_path)
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("UPDATE studios SET is_demo = 1 WHERE code = 'goyo-jeju'")
    finally:
        conn.close()

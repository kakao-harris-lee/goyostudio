import filecmp
import glob
import os
import re
import sqlite3
import tempfile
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


def has_studios(conn):
    return conn.execute("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'studios'").fetchone() is not None


def user_version(conn):
    return conn.execute("PRAGMA user_version").fetchone()[0]


def copy_db(source, path):
    # 개인정보가 든 사본이다. mkstemp은 소유자만 읽을 수 있게(0600) 만든다
    handle, temp = tempfile.mkstemp(dir=os.path.dirname(os.path.abspath(path)), prefix=f"{os.path.basename(path)}.", suffix=".tmp")
    os.close(handle)
    try:
        target = sqlite3.connect(temp)
        try:
            source.backup(target)
            # WAL 표시를 그대로 두면 사본을 열 때마다 옆에 -wal·-shm 파일이 생긴다
            target.execute("PRAGMA journal_mode = DELETE")
        finally:
            target.close()
        os.replace(temp, path)
    finally:
        # macOS의 SQLite는 저널 방식을 바꾼 뒤에도 -shm 파일을 남긴다
        for leftover in (temp, f"{temp}-wal", f"{temp}-shm", f"{temp}-journal"):
            if os.path.exists(leftover):
                os.remove(leftover)


def backup_before_migration(conn, version):
    base = f"{DB_PATH}.pre-migration-v{version}"
    handle, temp = tempfile.mkstemp(dir=os.path.dirname(os.path.abspath(base)), prefix=f"{os.path.basename(base)}.", suffix=".tmp")
    os.close(handle)
    try:
        copy_db(conn, temp)
        copy = sqlite3.connect(temp)
        copied = user_version(copy)
        copy.close()
        # 다른 프로세스가 먼저 올렸으면 이 사본도, 전부터 있던 사본도 이번 적용 직전 상태라고 말할 수 없다
        if copied != version:
            return None
        # 동시에 시작한 프로세스가 만든 사본도 보이도록 복사 뒤에 찾는다. 같은 내용을 또 남기면 사본이 쌓인다
        made = sorted(glob.glob(f"{glob.escape(base)}.????????-??????"))
        if made and filecmp.cmp(made[-1], temp, shallow=False):
            return made[-1]
        stamp = now_kst()
        while os.path.exists(path := f"{base}.{stamp:%Y%m%d-%H%M%S}"):
            stamp += timedelta(seconds=1)
        os.replace(temp, path)
        return path
    finally:
        if os.path.exists(temp):
            os.remove(temp)


def apply_migration(conn, number, path, backup_path):
    with open(path, "r", encoding="utf-8") as f:
        sql = f.read()
    # 닫히지 않은 /* 는 뒤의 SQL을 오류 없이 버린 채 버전만 올린다
    if not sqlite3.complete_statement(sql):
        raise RuntimeError(
            f"마이그레이션 {number}번 파일이 끝까지 닫히지 않았습니다(마지막 ';'와 주석 닫기를 확인하세요): {path}. "
            f"DB는 버전 {user_version(conn)} 그대로입니다."
        )
    # 우리가 붙이는 BEGIN 하나만 통과시킨다. 파일 안의 COMMIT·ROLLBACK은 '실패하면 전부 되돌림'을 깨고,
    # user_version을 바꾸면 다른 프로세스가 올린 것으로 오해해 조용히 건너뛴다
    begins = iter([sqlite3.SQLITE_OK])

    def authorize(action, arg1, arg2, *_):
        if action == sqlite3.SQLITE_SAVEPOINT:
            return sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_TRANSACTION:
            return next(begins, sqlite3.SQLITE_DENY)
        if action == sqlite3.SQLITE_PRAGMA and arg1.lower() == "user_version" and arg2 is not None:
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK

    # 테이블을 다시 만들 때 DROP이 참조 행을 CASCADE로 지우지 않게 끈다. 트랜잭션 안에서는 바뀌지 않는다
    conn.execute("PRAGMA foreign_keys = OFF")
    try:
        conn.set_authorizer(authorize)
        conn.executescript(f"BEGIN IMMEDIATE;\n{sql}")
        conn.set_authorizer(None)
        if not conn.in_transaction:
            raise sqlite3.OperationalError("마이그레이션이 트랜잭션을 끝냈습니다")
        # 쓰기 잠금을 잡은 지금 확인해야 다른 프로세스가 먼저 올린 변경을 두 번 적용하지 않는다
        if user_version(conn) != number - 1:
            conn.execute("ROLLBACK")
            return
        broken = [tuple(r) for r in conn.execute("PRAGMA foreign_key_check")]
        if broken:
            raise sqlite3.IntegrityError(f"foreign_key_check: {broken[:5]}")
        conn.execute(f"PRAGMA user_version = {number}")
        conn.execute("COMMIT")
    except Exception as e:
        conn.set_authorizer(None)
        # COMMIT에서 난 잠금 실패는 트랜잭션이 남아 있다
        locked = not conn.in_transaction and getattr(e, "sqlite_errorcode", None) == sqlite3.SQLITE_BUSY
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        version = user_version(conn)
        # 다른 프로세스가 올린 뒤 같은 DDL을 다시 실행해 난 오류
        if version >= number:
            return
        if locked:
            raise RuntimeError(
                f"다른 프로세스가 DB를 쓰고 있어 마이그레이션 {number}번을 시작하지 못했습니다. 잠시 뒤 다시 시작해 주세요. DB는 버전 {version} 그대로입니다."
            ) from e
        saved = f" 마이그레이션 전 백업: {backup_path}" if backup_path else ""
        raise RuntimeError(f"마이그레이션 {number}번이 실패해 그 변경을 되돌렸습니다. DB는 버전 {version} 그대로입니다.{saved}") from e
    finally:
        conn.set_authorizer(None)
        conn.execute("PRAGMA foreign_keys = ON")


def init_db():
    migrations = load_migrations()
    latest = len(migrations)
    conn = get_conn()
    try:
        conn.isolation_level = None
        if not has_studios(conn):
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
            version = user_version(conn)
            if not 1 <= version <= latest:
                raise RuntimeError(
                    f"DB({DB_PATH}) 버전({version})은 이 코드(버전 {latest})로 열 수 없습니다. "
                    "더 새 코드로 만든 DB라면 코드를 최신으로 올리세요. 번호 붙은 마이그레이션을 넣기 전에 만든 DB라면 "
                    "필요한 내용을 따로 보관한 뒤 DB 파일을 지우고 다시 시작하면 새로 만들어집니다."
                )
            if version < latest:
                backup_path = backup_before_migration(conn, version)
                for number in range(version + 1, latest + 1):
                    apply_migration(conn, number, migrations[number - 1], backup_path)
        conn.execute("PRAGMA journal_mode = WAL")
        conn.execute("UPDATE studios SET is_demo = 1 WHERE code = 'goyo-jeju'")
    finally:
        conn.close()

import os
import re
from datetime import datetime, timedelta, timezone

import psycopg
from psycopg.rows import dict_row

# 기본값은 `supabase start`가 띄우는 로컬 DB다. 배포에서는 Supabase의 Session pooler 주소를 넣는다
DATABASE_URL = os.environ.get("GOYO_DATABASE_URL") or "postgresql://postgres:postgres@127.0.0.1:54322/postgres"


KST = timezone(timedelta(hours=9))


def now_kst():
    return datetime.now(KST).replace(tzinfo=None)


def today_kst():
    return now_kst().date()


def get_conn():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)


def lock_for_write(conn, studio_id=0):
    # 상태를 읽고 판단한 뒤 쓰는 사이에 같은 요청이 끼어들면 결제 줄이 두 번 생기므로, 읽기 전에 쓰기 잠금을 잡는다.
    # 잠금은 스튜디오마다 하나라 같은 스튜디오의 요청끼리만 차례로 지나가고, 다른 스튜디오의 출석은 기다리지 않는다.
    # 스튜디오에 매이지 않는 일(개설, 데모 다시 만들기, 소셜 계정 연결)은 0번을 잡는다. 커밋하거나 되돌리면 풀린다
    if conn.autocommit:
        conn.autocommit = False
    conn.execute("SELECT pg_advisory_xact_lock(%s)", (studio_id,))


def purge_expired_reports(conn):
    now = now_kst()
    reported_cutoff = (now - timedelta(days=365)).isoformat(timespec="seconds")
    handled_cutoff = (now - timedelta(days=90)).isoformat(timespec="seconds")
    return conn.execute("DELETE FROM studio_reports WHERE reported_at < %s OR handled_at < %s", (reported_cutoff, handled_cutoff)).rowcount


DEFAULT_PASS_PRODUCTS = [
    ("10회권", "BOTH", 10, None, 30, 220000),
    ("20회권", "BOTH", 20, None, 60, 400000),
    ("주 2회 정기권", "WEEKLY", None, 2, 30, 140000),
    ("주 3회 정기권", "WEEKLY", None, 3, 30, 180000),
    ("매일 자유 1개월", "PERIOD", None, None, 30, 200000),
]


def seed_default_products(conn, studio_id):
    conn.cursor().executemany(
        "INSERT INTO pass_products (studio_id, title, pass_type, total_count, weekly_limit, days, price, sort_order) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
        [(studio_id, *product, order) for order, product in enumerate(DEFAULT_PASS_PRODUCTS, 1)],
    )


def normalize_email(value):
    if not isinstance(value, str):
        return None
    email = value.strip().lower()
    valid = len(email) <= 254 and re.fullmatch(r"[a-z0-9_%+-]+(\.[a-z0-9_%+-]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+", email)
    return email if valid else None

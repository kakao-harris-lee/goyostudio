import argparse
import glob
import os
import re
import secrets
import sqlite3
import sys
from datetime import timedelta

from werkzeug.security import generate_password_hash

import database
from database import copy_db, get_conn, has_studios, init_db, load_migrations, normalize_email, now_kst, purge_expired_reports, user_version

STATUSES = ("PENDING", "VERIFIED", "SUSPENDED")
STUDIO_ROW_COUNTS = {
    **{
        table: f"SELECT COUNT(*) FROM {table} WHERE studio_id=?"
        for table in (
            "members", "classes", "trial_bookings", "renewal_requests", "attendance_logs", "attendance_cancellations",
            "message_templates", "studio_photos", "pass_products", "payments", "studio_reports", "studio_social_links",
        )
    },
    **{table: f"SELECT COUNT(*) FROM {table} t JOIN members m ON m.id=t.member_id WHERE m.studio_id=?" for table in ("passes", "contact_logs")},
}


def find_studio(conn, code):
    studio = conn.execute("SELECT * FROM studios WHERE code=?", (code,)).fetchone()
    if not studio:
        print(f"스튜디오 코드 '{code}'를 찾을 수 없어요.", file=sys.stderr)
    return studio


def truncate_wal(conn):
    # 지운 개인정보가 WAL 파일에 남지 않게 한다
    if conn.execute("PRAGMA wal_checkpoint(TRUNCATE)").fetchone()[0]:
        print("지웠지만 WAL 파일을 비우지 못했어요. 서버가 한가할 때 다시 실행해 주세요.", file=sys.stderr)
        return 1
    return 0


def list_studios(status=None):
    conn = get_conn()
    rows = conn.execute(
        "SELECT code, name, status, owner_email, owner_phone, verify_channel, created_at FROM studios WHERE is_demo=0 AND (? IS NULL OR status=?) ORDER BY id",
        (status, status),
    ).fetchall()
    conn.close()
    for r in rows:
        print("\t".join((r["code"], r["name"], r["status"], r["owner_email"] or "-", r["owner_phone"], " ".join(r["verify_channel"].split()) or "-", str(r["created_at"])[:10])))
    return 0


def list_reports(code=None):
    conn = get_conn()
    purge_expired_reports(conn)
    rows = conn.execute(
        "SELECT r.reported_at, r.handled_at, s.code, r.reason FROM studio_reports r JOIN studios s ON s.id=r.studio_id WHERE (? IS NULL OR s.code=?) ORDER BY r.id DESC",
        (code, code),
    ).fetchall()
    conn.commit()
    conn.close()
    for r in rows:
        handled = f"처리 {r['handled_at'][:10]}" if r["handled_at"] else "미처리"
        print("\t".join((r["reported_at"], r["code"], handled, " ".join(r["reason"].split()))))
    return 0


def resolve_reports(code):
    conn = get_conn()
    studio = find_studio(conn, code)
    if not studio:
        conn.close()
        return 1
    count = conn.execute(
        "UPDATE studio_reports SET handled_at=? WHERE studio_id=? AND handled_at IS NULL",
        (now_kst().isoformat(timespec="seconds"), studio["id"]),
    ).rowcount
    conn.commit()
    conn.close()
    print(f"{code}: 신고 {count}건 처리")
    return 0


def purge_reports():
    conn = get_conn()
    count = purge_expired_reports(conn)
    conn.commit()
    conn.close()
    print(f"기한 지난 신고 {count}건 삭제")
    return 0


def purge():
    conn = get_conn()
    now = now_kst()
    year_ago = (now - timedelta(days=365)).isoformat(timespec="seconds")
    stale = (now - timedelta(days=90)).isoformat(timespec="seconds")
    counts = {
        "1년 지난 결제 이력 삭제": conn.execute("DELETE FROM payments WHERE paid_at < ?", (year_ago,)).rowcount,
        "1년 지난 출석 취소 이력 삭제": conn.execute("DELETE FROM attendance_cancellations WHERE cancelled_at < ?", (year_ago,)).rowcount,
        # payments.trial_booking_id에는 외래 키가 없고 번호가 재사용되지 않아, 결제 줄은 자기 보유 기간까지 그대로 남는다
        "체험일 1년 지난 체험 신청 삭제": conn.execute("DELETE FROM trial_bookings WHERE target_date < ?", (year_ago[:10],)).rowcount,
        "방치된 등록 카드 입금자명 비움": conn.execute(
            "UPDATE members SET register_depositor='' WHERE register_depositor <> '' AND register_paid_at < ?", (stale,)
        ).rowcount,
        "방치된 재등록 요청 입금자명 비움": conn.execute(
            "UPDATE renewal_requests SET depositor_name='' WHERE depositor_name <> '' AND COALESCE(confirmed_at, requested_at) < ?", (stale,)
        ).rowcount,
        # 입금 보고 시각은 따로 없고 updated_at에 남는다. requested_at만 보면 늦게 보고한 입금자명이 바로 지워진다
        "방치된 체험 신청 입금자명 비움": conn.execute(
            "UPDATE trial_bookings SET depositor_name='' WHERE depositor_name <> '' AND COALESCE(updated_at, requested_at) < ?", (stale,)
        ).rowcount,
        "기한 지난 신고 삭제": purge_expired_reports(conn),
    }
    conn.commit()
    for label, count in counts.items():
        print(f"{label} {count}건")
    result = truncate_wal(conn)
    conn.close()
    return result


def delete_studio(code, confirmed):
    conn = get_conn()
    studio = find_studio(conn, code)
    if not studio:
        conn.close()
        return 1
    if studio["is_demo"]:
        conn.close()
        print("데모 스튜디오는 삭제할 수 없어요.", file=sys.stderr)
        return 1
    counts = ", ".join(f"{table} {conn.execute(sql, (studio['id'],)).fetchone()[0]}" for table, sql in STUDIO_ROW_COUNTS.items())
    result = 0
    if confirmed:
        conn.execute("DELETE FROM studios WHERE id=?", (studio["id"],))
        conn.commit()
        print(f"{code}: 삭제함 ({counts})")
        result = truncate_wal(conn)
    else:
        print(f"{code}: 삭제 대상 ({counts})\n지우려면 --yes를 붙여 다시 실행해 주세요. 되돌릴 수 없어요.")
    conn.close()
    return result


def set_status(code, status):
    conn = get_conn()
    studio = find_studio(conn, code)
    if not studio:
        conn.close()
        return 1
    if studio["is_demo"] and status != "VERIFIED":
        conn.close()
        print("데모 스튜디오는 정지할 수 없어요.", file=sys.stderr)
        return 1
    conn.execute("UPDATE studios SET status=? WHERE id=?", (status, studio["id"]))
    conn.commit()
    conn.close()
    print(f"{code}: {status}")
    return 0


def reset_password(code):
    conn = get_conn()
    studio = find_studio(conn, code)
    if not studio:
        conn.close()
        return 1
    if studio["is_demo"]:
        conn.close()
        print("데모 스튜디오는 비밀번호가 없어요.", file=sys.stderr)
        return 1
    temp = secrets.token_urlsafe(9)
    conn.execute("UPDATE studios SET password_hash=? WHERE id=?", (generate_password_hash(temp), studio["id"]))
    conn.execute("DELETE FROM studio_social_links WHERE studio_id=?", (studio["id"],))
    conn.commit()
    conn.close()
    print(f"{code} 임시 비밀번호(한 번만 표시): {temp}")
    return 0


def set_email(code, email):
    normalized = normalize_email(email)
    if not normalized:
        print("이메일은 name@example.com 형식의 영문 주소여야 해요.", file=sys.stderr)
        return 1
    conn = get_conn()
    studio = find_studio(conn, code)
    if not studio:
        conn.close()
        return 1
    if studio["is_demo"]:
        conn.close()
        print("데모 스튜디오는 로그인이 없어요.", file=sys.stderr)
        return 1
    try:
        conn.execute("UPDATE studios SET owner_email=? WHERE id=?", (normalized, studio["id"]))
    except sqlite3.IntegrityError:
        conn.close()
        print("다른 스튜디오가 이미 쓰는 이메일이에요.", file=sys.stderr)
        return 1
    conn.commit()
    conn.close()
    print(f"{code} 로그인 이메일: {normalized}")
    return 0


def is_intact(conn):
    try:
        return [tuple(r) for r in conn.execute("PRAGMA integrity_check")] == [("ok",)]
    except sqlite3.DatabaseError:
        return False


def backup(folder, keep):
    if keep < 1:
        print("--keep은 1 이상이어야 해요.", file=sys.stderr)
        return 1
    # 빈 DB를 새로 만들어 백업하면 --keep 정리가 정상 백업을 밀어낸다
    conn = get_conn() if os.path.isfile(database.DB_PATH) else None
    if conn is None or not has_studios(conn):
        if conn:
            conn.close()
        print(f"백업할 DB가 없어요: {database.DB_PATH}", file=sys.stderr)
        return 1
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"goyo-{now_kst():%Y%m%d-%H%M%S}.db")
    copy_db(conn, path)
    conn.close()
    copy = sqlite3.connect(path)
    intact = is_intact(copy)
    copy.close()
    if not intact:
        os.remove(path)
        print("백업 사본이 손상돼 지웠어요. 원본 DB를 확인해 주세요.", file=sys.stderr)
        return 1
    backups = sorted(n for n in os.listdir(folder) if re.fullmatch(r"goyo-\d{8}-\d{6}\.db", n))
    for old in backups[:-keep]:
        os.remove(os.path.join(folder, old))
    print(f"백업함: {path}")
    return 0


def restore(path, confirmed):
    if not os.path.isfile(path):
        print(f"파일을 찾을 수 없어요: {path}", file=sys.stderr)
        return 1
    latest = len(load_migrations())
    # .before-restore를 되돌려 넣을 때 새 백업이 그 이름을 덮어쓰므로, 원본을 먼저 열어 옛 내용을 붙잡는다
    source = sqlite3.connect(path)
    try:
        if not is_intact(source):
            print("손상됐거나 SQLite 파일이 아니라서 복원할 수 없어요.", file=sys.stderr)
            return 1
        version = user_version(source)
        if not 1 <= version <= latest:
            print(f"파일 버전({version})은 이 코드(버전 {latest})로 복원할 수 없어요.", file=sys.stderr)
            return 1
        if not has_studios(source):
            print("고요 스튜디오 DB가 아니라서 복원할 수 없어요.", file=sys.stderr)
            return 1
        before = f"{database.DB_PATH}.before-restore"
        if not confirmed:
            print(f"{database.DB_PATH}의 모든 데이터를 {path} 내용으로 덮어써요. 지금 DB는 {before}에 남겨요.\n"
                  "서버를 멈춘 뒤 --yes를 붙여 다시 실행해 주세요.")
            return 0
        exists = os.path.exists(database.DB_PATH)
        conn = get_conn()
        try:
            # Connection.backup은 잠금이 풀릴 때까지 말없이 재시도하므로 먼저 쓰기 잠금이 잡히는지 본다
            try:
                conn.execute("BEGIN IMMEDIATE")
            except sqlite3.OperationalError:
                print("서버가 DB를 쓰는 중이에요. 서버를 멈춘 뒤 다시 실행해 주세요.", file=sys.stderr)
                return 1
            conn.rollback()
            if exists:
                copy_db(conn, before)
            source.backup(conn)
        finally:
            conn.close()
    finally:
        source.close()
    migration_copies = lambda: set(glob.glob(f"{glob.escape(database.DB_PATH)}.pre-migration-v*"))
    earlier_copies = migration_copies()
    try:
        init_db()
    except Exception as e:
        # 덮어쓴 채로 두면 다시 실행할 때 .before-restore가 복원 파일 내용으로 바뀌어 복원 전 DB가 사라진다
        if exists:
            old, conn = sqlite3.connect(before), get_conn()
            old.backup(conn)
            old.close()
            conn.close()
        else:
            for suffix in ("", "-wal", "-shm", "-journal"):
                if os.path.exists(database.DB_PATH + suffix):
                    os.remove(database.DB_PATH + suffix)
        # 이번에 생긴 사본은 복원하려던 파일의 내용이라, 파기한 기록이 든 채 적용 전 백업으로 남는다
        reason = str(e)
        for copy in migration_copies() - earlier_copies:
            os.remove(copy)
            reason = reason.replace(f" 마이그레이션 전 백업: {copy}", " 이번 시도에서 만든 사전 백업은 지웠어요.")
        print(f"복원한 파일을 지금 버전으로 올리지 못해 DB를 복원 전으로 되돌렸어요. 원인: {reason} ({e.__cause__ or type(e).__name__})", file=sys.stderr)
        return 1
    kept = f" 복원 전 DB: {before}" if exists else ""
    print(f"{path} 내용으로 복원했어요.{kept}")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description="고요 스튜디오 운영자 명령")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_list = sub.add_parser("list", help="스튜디오 목록")
    p_list.add_argument("--status", choices=STATUSES)
    for name, help_text in (("approve", "승인(정지 복구 포함)"), ("suspend", "공개 중지"), ("reset-password", "임시 비밀번호 발급")):
        sub.add_parser(name, help=help_text).add_argument("code")
    p_email = sub.add_parser("set-email", help="로그인 이메일 바꾸기(전화로 본인 확인 후)")
    p_email.add_argument("code")
    p_email.add_argument("email")
    sub.add_parser("reports", help="신고 목록(최근 순)").add_argument("code", nargs="?")
    sub.add_parser("resolve-reports", help="실행 시점의 미처리 신고를 모두 처리됨으로 표시(reports로 읽은 직후에 실행)").add_argument("code")
    sub.add_parser("purge-reports", help="기한 지난 신고 삭제(처리 90일·접수 1년)")
    sub.add_parser("purge", help="매일 정리: 1년 지난 결제·출석 취소 이력, 방치 90일 입금자명, 기한 지난 신고, 체험일부터 1년 지난 체험 신청(되돌릴 수 없음)")
    p_delete = sub.add_parser("delete-studio", help="스튜디오와 모든 데이터 삭제(--yes 없으면 건수만 표시)")
    p_delete.add_argument("code")
    p_delete.add_argument("--yes", action="store_true")
    p_backup = sub.add_parser("backup", help="DB를 폴더에 백업(서버를 켠 채 실행 가능)")
    p_backup.add_argument("folder")
    p_backup.add_argument("--keep", type=int, default=14, help="남길 백업 수(기본 14)")
    p_restore = sub.add_parser("restore", help="백업 파일로 DB 덮어쓰기(서버를 멈춘 뒤 실행)")
    p_restore.add_argument("file")
    p_restore.add_argument("--yes", action="store_true")
    args = parser.parse_args(argv)
    if args.cmd == "backup":
        return backup(args.folder, args.keep)
    if args.cmd == "restore":
        return restore(args.file, args.yes)
    if args.cmd == "purge":
        return purge()
    if args.cmd == "delete-studio":
        return delete_studio(args.code, args.yes)
    if args.cmd == "list":
        return list_studios(args.status)
    if args.cmd == "reports":
        return list_reports(args.code)
    if args.cmd == "resolve-reports":
        return resolve_reports(args.code)
    if args.cmd == "purge-reports":
        return purge_reports()
    if args.cmd == "approve":
        return set_status(args.code, "VERIFIED")
    if args.cmd == "suspend":
        return set_status(args.code, "SUSPENDED")
    if args.cmd == "set-email":
        return set_email(args.code, args.email)
    return reset_password(args.code)


if __name__ == "__main__":
    sys.exit(main())

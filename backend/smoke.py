import contextlib
import glob
import hashlib
import importlib.util
import io
import json
import logging
import os
import re
import shutil
import sqlite3
import sys
import tempfile
import threading
import time
from datetime import date, datetime, timedelta
from urllib.parse import parse_qs, urlsplit

import database
import manage
from database import now_kst, today_kst

TMP_DIR = tempfile.mkdtemp(prefix="goyo-smoke-")
database.DB_PATH = os.path.join(TMP_DIR, "smoke.db")

SHELL_BASE_URL = os.environ.pop("GOYO_BASE_URL", None)
os.environ.pop("GOYO_PROXY_HOPS", None)
os.environ.pop("GOYO_DOMAIN", None)
for name in [n for n in os.environ if n.startswith("GOYO_") and n.endswith(("_CLIENT_ID", "_CLIENT_SECRET"))]:
    del os.environ[name]
import app as goyo  # noqa: E402  (DB_PATH 교체 뒤에 import해야 원본 goyo.db를 건드리지 않는다)
if SHELL_BASE_URL is not None:
    os.environ["GOYO_BASE_URL"] = SHELL_BASE_URL

RESULTS = []
DEMO = "goyo-jeju"
BANNED_KEYS = ("password_hash",)
# 배포된 DB는 이미 지난 번호를 다시 실행하지 않으므로 옛 파일을 고치면 그 변경을 영영 받지 못한다
MIGRATION_HASHES = {
    "0001_baseline.sql": "3166a281921ac4c05898d3d17a07b359160e470a9a890911f406804da0db754d",
    "0002_social_links.sql": "169bd4ebea6c2d48e23a7c7341dde96a7008764b9bb916520c5c3518e79d1c3f",
    "0003_consent.sql": "15b6f8b12b60a9eb6b1e03a097490411fbb15d27deb83f256daabc221d2292dc",
    "0004_cash_receipt_enabled.sql": "5bd4dda31f5525e6d550284ecabf0c63935df1d3874bf584d76ac36b837a3b92",
    "0005_closure_extensions.sql": "45601973d50987ffb7748f18c4a943272f3a58c9bdca6ebeaf78a453ede7410d",
    "0006_studio_address.sql": "86a19883927aeb50002a2b26ac1a06f0371d4f747dcc669b40d3d773ded38f29",
}
OWNER = {"owner_phone": "010-1234-5678", "verify_channels": ["https://www.instagram.com/goyo_studio"], "terms_agreed": True}


def check(name, ok, detail=""):
    RESULTS.append(bool(ok))
    print(f"{'PASS' if ok else 'FAIL'}  {name}" + (f"  -> {detail}" if not ok and detail else ""))
    for log in (goyo.VERIFY_FAILS, goyo.WRITE_LOG, goyo.SEARCH_LOG, goyo.LOGIN_IP_LOG, goyo.SOCIAL_LOG):
        log.clear()


def call(client, method, path, code=None, body=None):
    headers = {"X-Studio-Code": code} if code else {}
    res = client.open(path, method=method, headers=headers, json=body)
    return res.status_code, res.get_json(silent=True)


def upload(client, code, kind, data):
    res = client.post("/api/studio/photos", headers={"X-Studio-Code": code}, data={"kind": kind, "file": (io.BytesIO(data), "p.jpg")}, content_type="multipart/form-data")
    return res.status_code, res.get_json(silent=True)


def new_client():
    return goyo.app.test_client()


def email_of(code):
    return f"{code}@example.com"


def create_studio(code, name):
    client = new_client()
    status, data = call(client, "POST", "/api/studios", body={"name": name, "code": code, "password": "pass-1234-ok", "owner_email": email_of(code), **OWNER})
    return client, status, data


def make_classes(c, code):
    _, rows = call(c, "GET", "/api/classes", code)
    conn = database.get_conn(); conn.execute("DELETE FROM trial_bookings WHERE studio_id=(SELECT id FROM studios WHERE code=?)", (code,)); conn.commit(); conn.close()
    for r in rows:
        call(c, "DELETE", f"/api/classes/{r['id']}", code)
    ids = []
    for title, start in (("A 새벽", "07:00"), ("B 저녁", "19:00"), ("C 오전", "09:00"), ("D 오전2", "10:00")):
        _, cls = call(c, "POST", "/api/classes", code, {
            "title": title, "weekdays": "1,2,3,4,5,6,7", "start_time": start,
            "duration_min": 50, "capacity": 2, "trial_price": 20000,
        })
        ids.append(cls["id"])
    return ids


def checkin(c, code, pick=None, **body):
    if "member_id" not in body:
        status, found = call(c, "POST", "/api/pass/lookup", code, {"phone_last4": body["phone_last4"]})
        if status != 200:
            return found
        body["member_id"] = (pick(found["candidates"]) if pick else found["candidates"][-1])["id"]
    return call(c, "POST", "/api/checkin", code, body)[1]


def latest_renewal(c, code, member_id):
    return [r for r in call(c, "GET", "/api/backup", code)[1]["renewal_requests"] if r["member_id"] == member_id][-1]


def remain(res):
    return res["member"]["status"]["remain"]


def scenario(label, c, code, demo):
    a, b, cc, dd = make_classes(c, code)
    _, m = call(c, "POST", "/api/members", code, {"name": f"{label} 김회원", "phone": "010-1111-1234", "pass_type": "BOTH", "total_count": 10})
    mid = m["id"]

    r1 = checkin(c, code, member_id=mid, phone_last4="1234", class_id=a, class_id_explicit=True)
    r2 = checkin(c, code, member_id=mid, phone_last4="1234", class_id=b, class_id_explicit=True)
    r3 = checkin(c, code, member_id=mid, phone_last4="1234", class_id=a, class_id_explicit=True)
    check(f"[{label}] 다른 슬롯 2회 차감", r1["count_deducted"] == 1 and r2["count_deducted"] == 1 and remain(r2) == 8, (r1, r2))
    check(f"[{label}] 같은 슬롯 재스캔은 중복 처리·차감 없음", r3["check_status"] == "DUPLICATE_SLOT" and remain(r3) == 8, r3)

    if demo:
        _, m2 = call(c, "POST", "/api/members", code, {"name": f"{label} 박시각", "phone": "010-2222-5678", "pass_type": "BOTH", "total_count": 10})
        early = checkin(c, code, phone_last4="5678", debug_time="06:50")
        again = checkin(c, code, phone_last4="5678", debug_time="07:55")
        evening = checkin(c, code, phone_last4="5678", debug_time="19:10")
        check(f"[{label}] 새벽+저녁 각각 차감", early["count_deducted"] == 1 and evening["count_deducted"] == 1 and remain(evening) == 8, (early, evening))
        check(f"[{label}] 수업 전후 재스캔 방지", again["check_status"] == "DUPLICATE_SLOT", again)
        overlap = checkin(c, code, phone_last4="5678", debug_time="09:50")
        check(f"[{label}] 연강 시간대는 수업 선택 요청", overlap.get("status") == "NEED_CLASS_SELECTION" and overlap["reason"] == "OVERLAP" and len(overlap["candidates"]) == 2, overlap)
        picked = checkin(c, code, member_id=m2["id"], phone_last4="5678", class_id=cc, class_id_explicit=True)
        check(f"[{label}] 선택한 수업으로 출석", picked["status"] == "CHECKED" and picked["matched_class"]["id"] == cc, picked)
    else:
        _, m2 = call(c, "POST", "/api/members", code, {"name": f"{label} 박시각", "phone": "010-2222-5678", "pass_type": "BOTH", "total_count": 10})
        res = checkin(c, code, member_id=m2["id"], phone_last4="5678", debug_time="09:50")
        shown = res.get("check_time") or res["checked_at"][11:16]
        check(f"[{label}] 데모가 아니면 debug_time 무시", shown != "09:50" or now_kst().strftime("%H:%M") == "09:50", res)

    _, w = call(c, "POST", "/api/members", code, {"name": f"{label} 주간", "phone": "010-5555-2468", "pass_type": "WEEKLY", "weekly_limit": 2})
    w1 = checkin(c, code, member_id=w["id"], phone_last4="2468", class_id=a, class_id_explicit=True)
    w2 = checkin(c, code, member_id=w["id"], phone_last4="2468", class_id=b, class_id_explicit=True)
    w3 = checkin(c, code, member_id=w["id"], phone_last4="2468", class_id=cc, class_id_explicit=True)
    check(f"[{label}] 주간 한도 초과는 OVERDUE_VISIT", (w1["check_status"], w2["check_status"], w3["check_status"]) == ("NORMAL", "NORMAL", "OVERDUE_VISIT"), (w1, w2, w3))
    log_id = w3["log_id"]
    st, _ = call(c, "POST", f"/api/attendance/{log_id}/makeup", code)
    check(f"[{label}] 보강 인정", st == 200)
    call(c, "PUT", f"/api/members/{w['id']}", code, {"pass_status": "PAUSED"})
    paused_before = [m["id"] for m in call(c, "GET", "/api/dashboard", code)[1]["paused_visits"]]
    held = checkin(c, code, member_id=w["id"], phone_last4="2468", class_id=dd, class_id_explicit=True)
    paused_after = [m["id"] for m in call(c, "GET", "/api/dashboard", code)[1]["paused_visits"]]
    check(f"[{label}] 홀딩 중 출석은 홀딩 안내·차감 없음, 홀딩 전 출석은 해제 카드에 안 뜸",
          "홀딩" in held["message"] and held["count_deducted"] == 0 and held["check_status"] == "OVERDUE_VISIT"
          and w["id"] not in paused_before and w["id"] in paused_after, (held, paused_before, paused_after))
    call(c, "PUT", f"/api/members/{w['id']}", code, {"pass_status": "ACTIVE"})

    _, reg = call(c, "POST", "/api/register", code, {"name": f"{label} 신규", "phone": "010-1111-7777", "privacy_agreed": True, "liability_agreed": True})
    pending = checkin(c, code, member_id=reg["member"]["id"], phone_last4="7777", class_id=a, class_id_explicit=True)
    _, products = call(c, "GET", "/api/public/products", code)
    pid = {p["title"]: p["id"] for p in products}
    other_code = "studio-b" if code != "studio-b" else "studio-a"
    other_pid = call(c, "GET", "/api/public/products", other_code)[1][0]["id"]
    payments = lambda: call(c, "GET", "/api/backup", code)[1]["payments"]
    bad_pay = [call(c, "POST", f"/api/members/{reg['member']['id']}/activate", code, {"product_id": pid["매일 자유 1개월"], **extra})[0] for extra in ({}, {"payment_method": "BITCOIN"})]
    no_pass = call(c, "GET", "/api/dashboard", code)[1]["members"]
    no_pass = next(m for m in no_pass if m["id"] == reg["member"]["id"])["pass"]
    _, act = call(c, "POST", f"/api/members/{reg['member']['id']}/activate", code, {"product_id": pid["매일 자유 1개월"], "payment_method": "CARD"})
    act_cross = call(c, "POST", f"/api/members/{reg['member']['id']}/activate", code, {"product_id": other_pid})[0]
    act_again = call(c, "POST", f"/api/members/{reg['member']['id']}/activate", code, {"product_id": pid["20회권"], "payment_method": "CARD"})[0]
    activated = checkin(c, code, member_id=reg["member"]["id"], phone_last4="7777", class_id=a, class_id_explicit=True)
    reg_lines = [(x["kind"], x["amount"], x["payment_method"], x["cash_receipt_status"]) for x in payments() if x["member_id"] == reg["member"]["id"]]
    check(f"[{label}] 등록 승인: 결제 수단이 없거나 틀리면 400이고 수강권·결제 줄이 생기지 않음, 카드 승인은 REGISTER 한 줄(영수증 NONE)",
          bad_pay == [400, 400] and call(c, "POST", f"/api/members/{reg['member']['id']}/activate", code, [1])[0] == 400 and no_pass["status"] == "PENDING" and act_again == 409 and reg_lines == [("REGISTER", 200000, "CARD", "NONE")], (bad_pay, no_pass, reg_lines))
    check(f"[{label}] 등록 카드 → 승인 전 출석 차단 → 승인 후 출석", "error" in pending and activated["status"] == "CHECKED"
          and (act["member"]["pass"]["title"], act["member"]["pass"]["pass_type"]) == ("매일 자유 1개월", "PERIOD") and act_cross == 404, (pending, activated, act, act_cross))

    _, slots = call(c, "GET", "/api/trials/slots", code)
    slot = next(s for s in slots["slots"] if s["class_id"] == a)
    _, regular = call(c, "POST", "/api/classes", code, {"title": "정규 전용", "weekdays": "1,2,3,4,5,6,7", "start_time": "13:00", "allow_trial": False})
    _, slots2 = call(c, "GET", "/api/trials/slots", code)
    st_reg, _ = call(c, "POST", "/api/trials", code, {"name": "체험불가", "phone": "010-9999-3030", "class_id": regular["id"], "target_date": slot["target_date"], "privacy_agreed": True, "liability_agreed": True})
    check(f"[{label}] 체험을 받지 않는 수업은 체험 슬롯에 없고 신청도 거절", len(slots2["slots"]) == len(slots["slots"]) and all(s["class_id"] != regular["id"] for s in slots2["slots"]) and st_reg == 404, (regular, st_reg))
    trial_body = {"name": "체험러", "phone": "010-9999-1020", "class_id": a, "target_date": slot["target_date"], "privacy_agreed": True, "liability_agreed": True}
    st1, t1 = call(c, "POST", "/api/trials", code, trial_body)
    st2, t2 = call(c, "POST", "/api/trials", code, {**trial_body, "name": "체험거절"})
    t1id, t2id = t1["booking"]["id"], t2["booking"]["id"]
    bad_paid, _ = call(c, "POST", f"/api/trials/{t1id}/paid", code, {"phone": "010-0000-0000"})
    _, paid = call(c, "POST", f"/api/trials/{t1id}/paid", code, {"phone": "01099991020", "depositor_name": "체험러"})
    call(c, "POST", f"/api/trials/{t2id}/paid", code, {"phone": "010-9999-1020"})
    waiting_depositor = next(t for t in call(c, "GET", "/api/dashboard", code)[1]["trial_bookings"] if t["id"] == t1id)["depositor_name"]
    _, confirmed = call(c, "POST", f"/api/trials/{t1id}/decision", code, {"decision": "CONFIRMED"})
    _, rej = call(c, "POST", f"/api/trials/{t2id}/decision", code, {"decision": "REJECTED"})
    _, refunded_trial = call(c, "POST", f"/api/trials/{t2id}/refunded", code)
    _, stat = call(c, "POST", f"/api/trials/{t2id}/status", code, {"phone": "010-9999-1020"})
    call(c, "POST", f"/api/trials/{t1id}/decision", code, {"decision": "ATTENDED"})
    _, conv = call(c, "POST", f"/api/trials/{t1id}/convert", code, {"product_id": pid["주 2회 정기권"], "payment_method": "TRANSFER"})
    check(f"[{label}] 체험 신청 → 입금 보고(타인 연락처는 404) → 수락 → 본등록 전환",
          st1 == 201 and st2 == 201 and bad_paid == 404 and paid["booking"]["payment_status"] == "PAID_REPORTED" and waiting_depositor == "체험러" and confirmed["booking"]["depositor_name"] == "" and conv["ok"] and [x["cash_receipt_status"] for x in payments() if x["trial_booking_id"] == t1id and x["kind"] == "REGISTER"] == ["NEEDED"]
          and (conv["member"]["pass"]["pass_type"], conv["member"]["pass"]["weekly_limit"]) == ("WEEKLY", 2), (bad_paid, paid, conv))
    check(f"[{label}] 체험 거절 → 환불 필요 → 환불 완료", rej["booking"]["payment_status"] == "REFUND_NEEDED" and stat["booking"]["payment_status"] == "REFUNDED"
          and rej["booking"]["depositor_name"] == "체험거절" and refunded_trial["booking"]["depositor_name"] == "", (rej, stat, refunded_trial))
    _, t3 = call(c, "POST", "/api/trials", code, {**trial_body, "name": "대기체험"})
    _, t4 = call(c, "POST", "/api/trials", code, {**trial_body, "name": "환불체험"})
    t4id = t4["booking"]["id"]
    call(c, "POST", f"/api/trials/{t4id}/paid", code, {"phone": "010-9999-1020"})
    call(c, "POST", f"/api/trials/{t4id}/decision", code, {"decision": "CONFIRMED"})
    call(c, "POST", f"/api/trials/{t4id}/decision", code, {"decision": "REJECTED"})
    call(c, "POST", f"/api/trials/{t4id}/refunded", code)
    st5, t5 = call(c, "POST", "/api/trials", code, {**trial_body, "name": "미확정환불", "phone": "010-9999-1021"})
    t5id = t5["booking"]["id"]
    call(c, "POST", f"/api/trials/{t5id}/paid", code, {"phone": "010-9999-1021"})
    unsettled_convert = call(c, "POST", f"/api/trials/{t5id}/convert", code, {"product_id": pid["10회권"], "payment_method": "TRANSFER"})[0]
    call(c, "POST", f"/api/trials/{t5id}/decision", code, {"decision": "REJECTED"})
    call(c, "POST", f"/api/trials/{t5id}/refunded", code)
    unconfirmed_lines = [(x["kind"], x["amount"]) for x in payments() if x["trial_booking_id"] == t5id]
    trial_lines = [(x["kind"], x["amount"], x["payment_method"], x["member_id"], x["member_name"], x["cash_receipt_status"]) for x in payments() if x["trial_booking_id"] == t4id]
    check(f"[{label}] 체험비: 확정 때 TRIAL 한 줄, 환불 완료 때 같은 금액의 음수 한 줄(합계 0)",
          len(trial_lines) == 2 and trial_lines[0][0] == "TRIAL" and trial_lines[0][1] > 0 and trial_lines[1][1] == -trial_lines[0][1]
          and all(x[2:5] == ("TRANSFER", None, "환불체험") for x in trial_lines) and trial_lines[1][5] == "NONE" and unsettled_convert == 409 and unconfirmed_lines == [], (trial_lines, unsettled_convert, unconfirmed_lines))

    _, ren = call(c, "POST", "/api/renewals", code, {"member_id": mid, "phone_last4": "1234", "product_id": pid["10회권"], "payment_method": "TRANSFER"})
    waiting_ren = latest_renewal(c, code, mid)
    ren_id = waiting_ren["id"]
    _, appr = call(c, "POST", f"/api/renewals/{ren_id}/approve", code)
    check(f"[{label}] 재등록 요청 → 승인 + 10만 원 이상 현금영수증 배지", [x["cash_receipt_status"] for x in payments() if x["renewal_request_id"] == ren_id] == ["NEEDED"] and appr["member"]["pass"]["total_count"] == 20
          and waiting_ren["depositor_name"] and latest_renewal(c, code, mid)["depositor_name"] == "", appr)
    ren_line = [x for x in payments() if x["renewal_request_id"] == ren_id]
    receipt_ids = [x["id"] for x in call(c, "GET", "/api/dashboard", code)[1]["cash_receipts"]]
    issued = call(c, "POST", f"/api/payments/{ren_line[0]['id']}/cash-receipt-issued", code)[0]
    again = call(c, "POST", f"/api/payments/{ren_line[0]['id']}/cash-receipt-issued", code)[0]
    after_ids = [x["id"] for x in call(c, "GET", "/api/dashboard", code)[1]["cash_receipts"]]
    check(f"[{label}] 재등록 승인 → RENEWAL 결제 한 줄, 현금영수증 할 일에 나왔다가 발급 완료 뒤 사라짐(재발급 400)",
          len(ren_line) == 1 and (ren_line[0]["kind"], ren_line[0]["amount"], ren_line[0]["payment_method"], ren_line[0]["product_title"], ren_line[0]["member_id"]) == ("RENEWAL", 220000, "TRANSFER", "10회권", mid)
          and ren_line[0]["id"] in receipt_ids and issued == 200 and again == 400 and ren_line[0]["id"] not in after_ids, (ren_line, receipt_ids, issued, again))
    _, fm = call(c, "POST", "/api/members", code, {"name": f"{label} 상품검증", "phone": "010-7777-9999", "pass_type": "BOTH", "total_count": 10})
    conn = database.get_conn()
    conn.execute("INSERT INTO pass_products (studio_id, title, pass_type, total_count, days, price, is_active) SELECT studio_id, '비활성', 'BOTH', 5, 30, 1, 0 FROM pass_products WHERE id=?", (pid["10회권"],))
    off_pid = conn.execute("SELECT MAX(id) FROM pass_products").fetchone()[0]
    conn.commit(); conn.close()
    off_listed = off_pid in {p["id"] for p in call(c, "GET", "/api/public/products", code)[1]}
    _, pend = call(c, "POST", "/api/register", code, {"name": f"{label} 대기재등록", "phone": "010-6666-1212", "privacy_agreed": True, "liability_agreed": True})
    pend_ren = call(c, "POST", "/api/renewals", code, {"member_id": pend["member"]["id"], "phone_last4": "1212", "product_id": pid["10회권"]})[0]
    bad_method = call(c, "POST", "/api/renewals", code, {"member_id": fm["id"], "phone_last4": "9999", "product_id": pid["20회권"], "payment_method": "bitcoin"})[0]
    bad = [call(c, "POST", "/api/renewals", code, {"member_id": fm["id"], "phone_last4": "9999", "product_id": x})[0] for x in (other_pid, off_pid, "abc", None, [1], {"a": 1}, 10**20, True)]
    conn = database.get_conn(); rows_after_bad = conn.execute("SELECT COUNT(*) FROM renewal_requests WHERE member_id=?", (fm["id"],)).fetchone()[0]; conn.close()
    _, forged = call(c, "POST", "/api/renewals", code, {"member_id": fm["id"], "phone_last4": "9999", "product_id": pid["20회권"], "add_count": 999, "amount": 0, "add_days": 1, "pass_type": "PERIOD", "pass_title": "조작"})
    fr = latest_renewal(c, code, fm["id"])
    check(f"[{label}] 재등록은 상품 번호만 받음: 조작 값 무시, 타 스튜디오·비활성·잘못된 번호는 400이고 행 없음",
          bad == [400] * 8 and bad_method == 400 and pend_ren == 400 and rows_after_bad == 0 and not off_listed
          and [call(c, "POST", "/api/renewals", code, body)[0] for body in ([1], "x")] == [400, 400]
          and {call(c, "POST", f"/api/members/{reg['member']['id']}/activate", code, {"product_id": x})[0] for x in (other_pid, off_pid, "abc", None, [1], {"a": 1}, 10**20)} == {404}
          and {call(c, "POST", f"/api/trials/{t3['booking']['id']}/convert", code, {"product_id": x})[0] for x in (other_pid, off_pid, [1], 10**20)} == {404} and (fr["add_count"], fr["amount"], fr["add_days"], fr["pass_type"], fr["pass_title"]) == (20, 400000, 60, "BOTH", "20회권"), (bad, rows_after_bad, fr))
    base = {"title": "새수강권", "pass_type": "BOTH", "total_count": 10, "days": 30, "price": 100000}
    invalid = [{**base, "total_count": 1.5}, {**base, "total_count": True}, {**base, "total_count": -1}, {**base, "total_count": 1000}, {**base, "total_count": None},
               {**base, "days": 0}, {**base, "days": 731}, {**base, "price": 999}, {**base, "price": "100000"}, {**base, "title": "10회권"}, {**base, "title": "상담 후 결정"}, {**base, "title": " "},
               {**base, "title": "가" * 21}, {**base, "pass_type": "X"}, {**base, "pass_type": "WEEKLY", "weekly_limit": 8},
               {**base, "title": 123}, {**base, "title": ["a"]}, {**base, "title": True}, {**base, "title": "줄\n바꿈"}, {**base, "title": "\u200b"}, {**base, "title": "10회권\u200b"}]
    count_products = lambda: len(call(c, "GET", "/api/dashboard", code)[1]["products"])
    n_before = count_products()
    invalid_codes = [call(c, "POST", "/api/products", code, b)[0] for b in invalid]
    invalid_codes += [call(c, m, f"/api/products{suffix}", code, b)[0] for b in ([1], "x", 5) for m, suffix in (("POST", ""), ("PUT", f"/{pid['10회권']}"))]
    st_new, weekly = call(c, "POST", "/api/products", code, {**base, "title": " 주 4\u202e회 ", "pass_type": "WEEKLY", "total_count": 5, "weekly_limit": 4})
    listed = next((p for p in call(c, "GET", "/api/public/products", code)[1] if p["id"] == weekly.get("id")), None)
    check(f"[{label}] 상품 생성: 잘못된 값은 400이고 행이 늘지 않음, WEEKLY는 total_count NULL로 저장되어 공개 목록에 나옴",
          invalid_codes == [400] * (len(invalid) + 6) and st_new == 201 and count_products() == n_before + 1
          and weekly["total_count"] is None and weekly["title"] == "주 4회" and listed and listed["weekly_limit"] == 4, (invalid_codes, weekly))
    _, edited = call(c, "PUT", f"/api/products/{weekly['id']}", code, {**weekly, "is_active": True, "title": "주 4회 정기권", "price": 150000})
    dup_edit = call(c, "PUT", f"/api/products/{weekly['id']}", code, {**weekly, "is_active": True, "title": "10회권"})[0]
    _, hidden = call(c, "PUT", f"/api/products/{weekly['id']}", code, {**edited, "is_active": False})
    hidden_listed = weekly["id"] in {p["id"] for p in call(c, "GET", "/api/public/products", code)[1]}
    _, tmp = call(c, "POST", "/api/products", code, {**base, "title": "삭제될 3회권", "total_count": 3})
    _, dm2 = call(c, "POST", "/api/members", code, {"name": f"{label} 삭제상품", "phone": "010-7777-4444", "pass_type": "BOTH", "total_count": 10})
    call(c, "POST", "/api/renewals", code, {"member_id": dm2["id"], "phone_last4": "4444", "product_id": tmp["id"]})
    gone = call(c, "DELETE", f"/api/products/{tmp['id']}", code)[0]
    pending_ren = next(r for r in call(c, "GET", "/api/dashboard", code)[1]["renewal_requests"] if r["member_id"] == dm2["id"])
    _, appr_gone = call(c, "POST", f"/api/renewals/{pending_ren['id']}/approve", code)
    check(f"[{label}] 상품 수정·숨김(공개 목록에서 빠짐)·삭제 뒤에도 접수된 재등록은 원래 값으로 승인",
          edited["price"] == 150000 and dup_edit == 400 and hidden["is_active"] == 0 and not hidden_listed and gone == 200
          and appr_gone["member"]["pass"]["total_count"] == 13 and appr_gone["member"]["pass"]["title"] == "삭제될 3회권", (edited, dup_edit, hidden, appr_gone))
    _, xm = call(c, "POST", "/api/members", code, {"name": f"{label} 연장", "phone": "010-7777-5555", "pass_type": "BOTH", "total_count": 10})
    before = next(m for m in call(c, "GET", "/api/dashboard", code)[1]["members"] if m["id"] == xm["id"])
    ext_bad = call(c, "POST", f"/api/members/{xm['id']}/extend", code, {"product_id": pid["20회권"]})[0]
    real_record_payment = goyo.record_payment
    goyo.record_payment = lambda *a, **k: 1 / 0
    try:
        ext_boom = call(c, "POST", f"/api/members/{xm['id']}/extend", code, {"product_id": pid["20회권"], "payment_method": "TRANSFER"})[0]
    finally:
        goyo.record_payment = real_record_payment
    ext_bodies = [call(c, "POST", f"/api/members/{xm['id']}/extend", code, body)[0] for body in ([1], "x", 5)]
    _, pm = call(c, "POST", "/api/members", code, {"name": f"{label} 홀딩연장", "phone": "010-7777-6666", "pass_type": "BOTH", "total_count": 10})
    call(c, "PUT", f"/api/members/{pm['id']}", code, {"pass_status": "PAUSED"})
    pm_before = next(m for m in call(c, "GET", "/api/dashboard", code)[1]["members"] if m["id"] == pm["id"])
    _, pm_ext = call(c, "POST", f"/api/members/{pm['id']}/extend", code, {"product_id": pid["20회권"], "payment_method": "CARD"})
    pm_end = (date.fromisoformat(pm_before["status"]["end_date"]) + timedelta(days=60)).isoformat()
    _, ext = call(c, "POST", f"/api/members/{xm['id']}/extend", code, {"product_id": pid["20회권"], "payment_method": "TRANSFER", "add_count": 999, "add_days": 1})
    ext_end = date.fromisoformat(before["status"]["end_date"]) + timedelta(days=60)
    ext_lines = [(x["kind"], x["amount"], x["product_title"], x["cash_receipt_status"]) for x in payments() if x["member_id"] == xm["id"]]
    _, reg2 = call(c, "POST", "/api/register", code, {"name": f"{label} 대기연장", "phone": "010-6666-8888", "privacy_agreed": True, "liability_agreed": True})
    pending_ext = call(c, "POST", f"/api/members/{reg2['member']['id']}/extend", code, {"product_id": pid["20회권"], "payment_method": "TRANSFER"})[0]
    reg2_after = next(m for m in call(c, "GET", "/api/dashboard", code)[1]["members"] if m["id"] == reg2["member"]["id"])
    for title, price in (("경계 10만", 100000), ("경계 9만9999", 99999)):
        _, prod = call(c, "POST", "/api/products", code, {**base, "title": title, "price": price})
        call(c, "POST", f"/api/members/{xm['id']}/extend", code, {"product_id": prod["id"], "payment_method": "TRANSFER"})
    call(c, "POST", f"/api/members/{xm['id']}/extend", code, {"product_id": pid["20회권"], "payment_method": "CARD"})
    edge_lines = [(x["product_title"], x["payment_method"], x["cash_receipt_status"]) for x in payments() if x["member_id"] == xm["id"]][1:]
    check(f"[{label}] 연장: 상품 값대로 반영(횟수 합산·기존 만료일 뒤 60일), 본문의 add_count 무시, EXTEND 한 줄, 결제 수단 없으면 400",
          ext_bad == 400 and ext_boom == 500 and ext_bodies == [400] * 3
          and (pm_ext["member"]["pass"]["status"], pm_ext["member"]["pass"]["total_count"], pm_ext["member"]["status"]["end_date"]) == ("PAUSED", pm_before["pass"]["total_count"] + 20, pm_end)
          and ext["member"]["pass"]["total_count"] == before["pass"]["total_count"] + 20 and ext["member"]["status"]["end_date"] == ext_end.isoformat()
          and ext_lines == [("EXTEND", 400000, "20회권", "NEEDED")]
          and edge_lines == [("경계 10만", "TRANSFER", "NEEDED"), ("경계 9만9999", "TRANSFER", "NONE"), ("20회권", "CARD", "NONE")]
          and pending_ext == 400 and reg2_after["status"]["state"] == "PENDING" and not [x for x in payments() if x["member_id"] == reg2["member"]["id"]],
          (ext_bad, ext, ext_lines, edge_lines, pending_ext))
    call(c, "DELETE", f"/api/members/{dm2['id']}", code)
    kept = [x for x in payments() if x["member_name"] == f"{label} 삭제상품"]
    check(f"[{label}] 회원을 삭제해도 결제 줄은 남고 member_id만 NULL", len(kept) == 1 and kept[0]["member_id"] is None, kept)
    for days_ago, carried in ((3, 20), (10, 10)):
        _, lm = call(c, "POST", "/api/members", code, {"name": f"{label} 만료{days_ago}", "phone": "010-7777-1357", "pass_type": "BOTH", "total_count": 10})
        conn = database.get_conn(); conn.execute("UPDATE passes SET end_date=? WHERE member_id=?", ((today_kst() - timedelta(days=days_ago)).isoformat(), lm["id"])); conn.commit(); conn.close()
        call(c, "POST", "/api/renewals", code, {"member_id": lm["id"], "phone_last4": "1357", "product_id": pid["10회권"]})
        _, la = call(c, "POST", f"/api/renewals/{latest_renewal(c, code, lm['id'])['id']}/approve", code)
        check(f"[{label}] 만료 {days_ago}일 뒤 재등록 승인 → 총 {carried}회", la["member"]["pass"]["total_count"] == carried, la)
    _, dm = call(c, "POST", "/api/members", code, {"name": f"{label} 휴면", "phone": "010-7777-2468", "pass_type": "BOTH", "total_count": 10})
    conn = database.get_conn(); conn.execute("UPDATE passes SET end_date=? WHERE member_id=?", ((today_kst() - timedelta(days=31)).isoformat(), dm["id"])); conn.commit(); conn.close()
    _, dash = call(c, "GET", "/api/dashboard", code)
    dormant_m = next((m for m in dash["members"] if m["id"] == dm["id"]), None)
    check(f"[{label}] 만료 31일 뒤 휴면 → 할 일에서 빠지고 회원 목록에는 휴면 표시",
          dormant_m is not None and dormant_m["status"].get("dormant") is True and all(m["id"] != dm["id"] for m in dash["care_list"]), dash["care_list"])
    checkin(c, code, member_id=dm["id"], phone_last4="2468", class_id=a, class_id_explicit=True)
    _, dash = call(c, "GET", "/api/dashboard", code)
    check(f"[{label}] 휴면 회원이 오늘 출석하면 할 일에 다시 나옴", any(m["id"] == dm["id"] for m in dash["care_list"]) and dash["counts"]["dormant"] == 0, dash["counts"])
    _, ren2 = call(c, "POST", "/api/renewals", code, {"member_id": w["id"], "phone_last4": "2468", "product_id": pid["주 2회 정기권"]})

    _, tpls = call(c, "GET", "/api/templates", code)
    tpl = next(t for t in tpls if t["code"] == "TRIAL_ACCEPT" and t["tone"] == "soft")
    _, flipped = call(c, "PUT", f"/api/templates/{tpl['id']}", code, {"body": "본문 \u202e뒤집기"})
    _, edited = call(c, "PUT", f"/api/templates/{tpl['id']}", code, {"body": "수정본 {name}"})
    _, restored = call(c, "POST", f"/api/templates/{tpl['id']}/reset", code)
    check(f"[{label}] 템플릿 24개 · 수정 → 복원", len(tpls) == 24 and edited["body"] == "수정본 {name}" and restored["body"] == tpl["body"] and flipped["body"] == "본문 뒤집기", (len(tpls), edited, restored, flipped))

    return {"class": a, "member": mid, "trial": t3["booking"]["id"], "renewal": latest_renewal(c, code, w["id"])["id"], "log": log_id, "template": tpl["id"], "product": pid["10회권"], "payment": ren_line[0]["id"]}


def snapshot(c, code):
    data = call(c, "GET", "/api/backup", code)[1]
    data.pop("exported_at")
    return data


def pass_lookup_check(ca, cb):
    anon = new_client()
    _, m1 = call(ca, "POST", "/api/members", "studio-a", {"name": "조회 하나", "phone": "010-1111-6161", "pass_type": "BOTH", "total_count": 5})
    _, m2 = call(ca, "POST", "/api/members", "studio-a", {"name": "조회 둘", "phone": "010-2222-6161", "pass_type": "BOTH", "total_count": 5})
    _, other = call(cb, "POST", "/api/members", "studio-b", {"name": "다른 스튜디오", "phone": "010-3333-6161", "pass_type": "BOTH", "total_count": 5})
    lookup = lambda body: call(anon, "POST", "/api/pass/lookup", "studio-a", body)
    snapshot_counts = lambda: (call(ca, "GET", "/api/backup", "studio-a")[1]["attendance_logs"].__len__(), [p["used_count"] for p in call(ca, "GET", "/api/backup", "studio-a")[1]["passes"]])
    before = snapshot_counts()
    _, found = lookup({"phone_last4": "6161"})
    _, picked = lookup({"phone_last4": "6161", "member_id": m2["id"]})
    after = snapshot_counts()
    wrong = [lookup({"phone_last4": "0000", "member_id": m2["id"]})[0], lookup({"phone_last4": "6161", "member_id": other["id"]})[0], lookup({"phone_last4": "5151"})[0]]
    bad = [lookup({"phone_last4": x})[0] for x in ("12a4", "123", 1234, "７７７７")]
    odd_ids = [lookup({"phone_last4": "6161", "member_id": x})[0] for x in (2**70, True)]
    pid = call(anon, "GET", "/api/public/products", "studio-a")[1][0]["id"]
    call(anon, "POST", "/api/renewals", "studio-a", {"member_id": m2["id"], "phone_last4": "6161", "product_id": pid})
    _, again = lookup({"phone_last4": "6161", "member_id": m2["id"]})
    _, ren_res = call(anon, "POST", "/api/renewals", "studio-a", {"member_id": m1["id"], "phone_last4": "6161", "product_id": pid, "depositor_name": "제3자"})
    _, checked = call(anon, "POST", "/api/checkin", "studio-a", {"member_id": m1["id"], "phone_last4": "6161", "class_id": None, "class_id_explicit": True})
    shown = [picked["member"], again["member"], checked["member"]]
    check("내 수강권 조회는 차감하지 않고 본인만 봄: 후보 둘, 선택한 회원의 수강권, 조회 전후 출석·사용 횟수 그대로, 틀린 번호·타 스튜디오는 404, 대기 요청 표시, 개인정보 필드 없음",
          sorted(c["id"] for c in found["candidates"]) == sorted([m1["id"], m2["id"]]) and picked["member"]["id"] == m2["id"] and picked["member"]["status"]["remain"] == 5
          and before == after and wrong == [404, 404, 404] and bad == [400] * 4
          and again["member"]["pending_renewal"]["amount"] > 0
          and odd_ids == [404, 404] and "010-" not in json.dumps(found)
          and all(set(x) <= {"id", "name", "phone_last4", "pass", "status", "pending_renewal", "rejected_renewal"} and set(x["pass"]) == {"title"} for x in shown)
          and all(set(x["status"]) <= {"state", "label", "remain", "remain_text", "end_date", "carry_until"} for x in shown)
          and set(again["member"]["pending_renewal"]) == set(ren_res["renewal"]) == {"pass_title", "amount", "payment_method"}
          and "제3자" not in json.dumps([again, ren_res, checked]), (found, picked, wrong, bad, odd_ids, checked))


def attendance_manage_check(ca, cb):
    today = today_kst()
    iso = lambda n: (today - timedelta(days=n)).isoformat()
    _, c1 = call(ca, "POST", "/api/classes", "studio-a", {"title": "명단 하나", "weekdays": "1,2,3,4,5,6,7", "start_time": "05:00"})
    _, c2 = call(ca, "POST", "/api/classes", "studio-a", {"title": "명단 둘", "weekdays": "1,2,3,4,5,6,7", "start_time": "05:30"})
    _, off = call(ca, "POST", "/api/classes", "studio-a", {"title": "내일만", "weekdays": str((today + timedelta(days=1)).isoweekday()), "start_time": "04:00"})
    _, m = call(ca, "POST", "/api/members", "studio-a", {"name": "명단 회원", "phone": "010-1212-7373", "pass_type": "BOTH", "total_count": 5})
    _, pend = call(new_client(), "POST", "/api/register", "studio-a", {"name": "명단 대기", "phone": "010-1212-7474", "privacy_agreed": True, "liability_agreed": True})
    _, foreign = call(cb, "POST", "/api/members", "studio-b", {"name": "타 스튜디오", "phone": "010-1212-7575", "pass_type": "BOTH", "total_count": 5})
    logs = lambda: len(call(ca, "GET", "/api/backup", "studio-a")[1]["attendance_logs"])
    used = lambda: next(x["used_count"] for x in call(ca, "GET", "/api/backup", "studio-a")[1]["passes"] if x["member_id"] == m["id"])
    roster = lambda day=None: call(ca, "GET", "/api/attendance/roster" + (f"?date={day}" if day else ""), "studio-a")
    manual = lambda mid, day, cid: call(ca, "POST", "/api/attendance/manual", "studio-a", {"member_id": mid, "date": day, "class_id": cid})
    attendees = lambda day, cid: [x["member_id"] for k in roster(day)[1]["classes"] if k["id"] == cid for x in k["attendees"]]

    before = logs()
    rejected = [manual(m["id"], iso(7), c1["id"])[0], manual(m["id"], iso(0), off["id"])[0], manual(pend["member"]["id"], iso(0), c1["id"])[0], manual(foreign["id"], iso(0), c1["id"])[0], manual(m["id"], "아무날", c1["id"])[0]]
    check("수동 출석 거절: 8일 전·그날 열리지 않은 수업·승인 대기 회원은 400/409, 다른 스튜디오 회원은 404, 기록 없음",
          rejected == [400, 400, 409, 404, 400] and logs() == before, rejected)

    ok_today = manual(m["id"], iso(0), c1["id"])
    dup = manual(m["id"], iso(0), c1["id"])
    ok_past = manual(m["id"], iso(2), c1["id"])
    check("강사 수동 출석: 명단에 나오고 QR 출석처럼 1회 차감, 같은 수업 재처리는 409(차감 없음), 지난 날짜도 그 날짜 명단에, 7일 밖 명단은 400, 로그인 없이는 401",
          ok_today[0] == 200 and ok_today[1]["check_status"] == "NORMAL" and dup[0] == 409 and ok_past[0] == 200 and used() == 2
          and attendees(None, c1["id"]) == [m["id"]] and attendees(iso(2), c1["id"]) == [m["id"]]
          and roster(iso(7))[0] == 400 and call(new_client(), "GET", "/api/attendance/roster", "studio-a")[0] == 401
          and [roster("20261221")[0], roster("2026-12-2１")[0]] == [400, 400]
          and manual(m["id"], iso(0), True)[0] == 400
          and not {ok_today[1]["log_id"], ok_past[1]["log_id"]} & {x["log_id"] for k in call(cb, "GET", "/api/attendance/roster", "studio-b")[1]["classes"] + [{"attendees": call(cb, "GET", "/api/attendance/roster", "studio-b")[1]["others"]}] for x in k["attendees"]}, (ok_today, dup, ok_past, used()))

    second = manual(m["id"], iso(0), c2["id"])
    log_id = ok_today[1]["log_id"]
    foreign_cancel = call(cb, "DELETE", f"/api/attendance/{log_id}", "studio-b")[0]
    cancel = call(ca, "DELETE", f"/api/attendance/{log_id}", "studio-a")[0]
    again = call(ca, "DELETE", f"/api/attendance/{log_id}", "studio-a")[0]
    product = next(x["id"] for x in call(ca, "GET", "/api/public/products", "studio-a")[1] if x["pass_type"] == "BOTH")
    extend = lambda mid: call(ca, "POST", f"/api/members/{mid}/extend", "studio-a", {"product_id": product, "payment_method": "CARD"})[0]
    used_of = lambda mid: next(x["used_count"] for x in call(ca, "GET", "/api/backup", "studio-a")[1]["passes"] if x["member_id"] == mid)
    _, reset = call(ca, "POST", "/api/members", "studio-a", {"name": "명단 새기간", "phone": "010-1212-7676", "pass_type": "BOTH", "total_count": 5})
    _, carried = call(ca, "POST", "/api/members", "studio-a", {"name": "명단 이어쓰기", "phone": "010-1212-7777", "pass_type": "BOTH", "total_count": 5})
    old_log = manual(reset["id"], iso(0), c1["id"])[1]["log_id"]
    carry_log = manual(carried["id"], iso(0), c1["id"])[1]["log_id"]
    conn = database.get_conn(); conn.execute("UPDATE passes SET end_date=? WHERE member_id=?", (iso(40), reset["id"])); conn.commit(); conn.close()
    extended = (extend(reset["id"]), extend(carried["id"]))
    new_log = manual(reset["id"], iso(0), c2["id"])[1]["log_id"]
    call(ca, "DELETE", f"/api/attendance/{old_log}", "studio-a")
    kept_after_old = used_of(reset["id"])
    call(ca, "DELETE", f"/api/attendance/{new_log}", "studio-a")
    call(ca, "DELETE", f"/api/attendance/{carry_log}", "studio-a")
    check("출석 취소: 차감이 한 번만 돌아오고 명단에서 사라짐, 다른 스튜디오 기록과 두 번째 취소는 404, 횟수가 새로 시작된 뒤에는 그 전 출석을 취소해도 횟수를 돌리지 않고 이어 쓴 경우에는 돌림",
          (second[0], foreign_cancel, cancel, again) == (200, 404, 200, 404) and used() == 2 and attendees(None, c1["id"]) == [] and m["id"] in attendees(None, c2["id"])
          and extended == (200, 200) and attendees(None, c1["id"]) == [] and kept_after_old == 1 and used_of(reset["id"]) == 0 and used_of(carried["id"]) == 0,
          (second, foreign_cancel, cancel, again, used(), extended, kept_after_old, used_of(reset["id"]), used_of(carried["id"])))


def trial_expiry_check(ca):
    anon = new_client()
    target = (today_kst() + timedelta(days=3)).isoformat()
    mk = lambda title, price, cap, start="10:00": call(ca, "POST", "/api/classes", "studio-a", {"title": title, "weekdays": "1,2,3,4,5,6,7", "start_time": start, "capacity": cap, "trial_price": price})[1]["id"]
    soon = now_kst() + timedelta(hours=12)
    paid_cls, free_cls, soon_cls = mk("만료 유료", 20000, 2), mk("만료 무료", 0, 3), mk("만료 임박반", 20000, 2, soon.strftime("%H:%M"))
    book = lambda cls, name, day=target: call(anon, "POST", "/api/trials", "studio-a", {"name": name, "phone": "010-5151-5252", "class_id": cls, "target_date": day, "privacy_agreed": True, "liability_agreed": True})
    remaining = lambda cls: next(x["remaining"] for x in call(anon, "GET", "/api/trials/slots", "studio-a")[1]["slots"] if x["class_id"] == cls and x["target_date"] == target)
    status = lambda tid: call(anon, "POST", f"/api/trials/{tid}/status", "studio-a", {"phone": "01051515252"})[1]["booking"]
    _, a1 = book(paid_cls, "만료하나")
    _, a2 = book(paid_cls, "만료둘")
    full = book(paid_cls, "만료셋")[0]
    _, reported = book(free_cls, "무료")
    _, soon_booking = book(soon_cls, "임박", soon.date().isoformat())
    _, c3 = book(mk("만료 입금반", 20000, 3), "입금보고")
    call(anon, "POST", f"/api/trials/{c3['booking']['id']}/paid", "studio-a", {"phone": "01051515252"})
    ids = [a1["booking"]["id"], a2["booking"]["id"], reported["booking"]["id"], c3["booking"]["id"]]
    conn = database.get_conn()
    a1_requested = conn.execute("SELECT requested_at FROM trial_bookings WHERE id=?", (a1["booking"]["id"],)).fetchone()[0]
    conn.execute(f"UPDATE trial_bookings SET requested_at=? WHERE id IN ({','.join('?' * len(ids))})", ((now_kst() - timedelta(hours=25)).isoformat(timespec="seconds"), *ids))
    conn.commit(); conn.close()
    late_paid = call(anon, "POST", f"/api/trials/{a2['booking']['id']}/paid", "studio-a", {"phone": "01051515252"})[1]["booking"]
    after = {i: status(i) for i in ids}
    dash_ids = {t["id"] for t in call(ca, "GET", "/api/dashboard", "studio-a")[1]["trial_bookings"]}
    check("미입금 체험 신청은 만료 뒤 자리를 차지하지 않는다",
          full == 409 and a1["booking"]["expires_at"] == (datetime.fromisoformat(a1_requested) + timedelta(hours=24)).isoformat(timespec="seconds")
          and soon_booking["booking"]["expires_at"] == soon.strftime("%Y-%m-%dT%H:%M:00") and reported["booking"]["expires_at"] is None
          and remaining(paid_cls) == 2 and after[a1["booking"]["id"]]["status"] == "EXPIRED" and after[a1["booking"]["id"]]["expires_at"] is None
          and (late_paid["status"], late_paid["payment_status"]) == ("EXPIRED", "REFUND_NEEDED")
          and after[reported["booking"]["id"]]["status"] == "REQUESTED" and (after[c3["booking"]["id"]]["status"], after[c3["booking"]["id"]]["payment_status"]) == ("REQUESTED", "PAID_REPORTED")
          and [call(ca, "POST", f"/api/trials/{a1['booking']['id']}/decision", "studio-a", {"decision": x})[0] for x in ("CONFIRMED", "ATTENDED", "NO_SHOW", "REJECTED", "CANCELLED")] == [409] * 5 and status(a1["booking"]["id"])["status"] == "EXPIRED"
          and call(ca, "POST", f"/api/trials/{a1['booking']['id']}/convert", "studio-a", {})[0] == 409
          and a1["booking"]["id"] not in dash_ids and a2["booking"]["id"] in dash_ids and reported["booking"]["id"] in dash_ids,
          (a1, late_paid, after, full))


def request_limit_check(ca, cb):
    anon = new_client()
    _, m = call(ca, "POST", "/api/members", "studio-a", {"name": "제한 회원", "phone": "010-1313-8484", "pass_type": "BOTH", "total_count": 5})
    call(cb, "POST", "/api/members", "studio-b", {"name": "제한 타스튜디오", "phone": "010-1313-8484", "pass_type": "BOTH", "total_count": 5})
    used = lambda: next(x["used_count"] for x in call(ca, "GET", "/api/backup", "studio-a")[1]["passes"] if x["member_id"] == m["id"])
    guess = lambda last4: call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": last4})[0]
    punch = lambda: call(anon, "POST", "/api/checkin", "studio-a", {"member_id": m["id"], "phone_last4": "8484", "class_id": None, "class_id_explicit": True})[0]
    lookup = lambda: call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": "8484", "member_id": m["id"]})[0]

    malformed = [call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": "12a4"})[0] for _ in range(12)]
    many_ok = [lookup() for _ in range(12)]
    wrong = [guess("0000") for _ in range(10)]
    locked = [guess("8484"), lookup(), call(anon, "POST", "/api/checkin", "studio-a", {"member_id": m["id"], "phone_last4": "0002"})[0]]
    other_studio = call(anon, "POST", "/api/pass/lookup", "studio-b", {"phone_last4": "8484"})[0]
    before = used()
    for entry in goyo.VERIFY_FAILS.values():
        entry["locked_until"] = time.time() - 1
    released = punch()
    check("뒤 4자리를 계속 틀리면 그 스튜디오의 출석·조회가 잠긴다",
          malformed == [400] * 12 and many_ok == [200] * 12 and wrong == [404] * 10 and locked == [429] * 3 and other_studio == 200
          and before == 0 and released == 200 and used() == 1, (malformed, many_ok, wrong, locked, other_studio, before, released, used()))

    goyo.WRITE_LOG.clear()
    _, cls = call(ca, "POST", "/api/classes", "studio-a", {"title": "한도반", "weekdays": "1,2,3,4,5,6,7", "start_time": "11:00", "capacity": 30, "trial_price": 0})
    day = (today_kst() + timedelta(days=2)).isoformat()
    trial = lambda: call(anon, "POST", "/api/trials", "studio-a", {"name": "한도", "phone": "010-8282-8383", "class_id": cls["id"], "target_date": day, "privacy_agreed": True, "liability_agreed": True})[0]
    invalid = [call(anon, "POST", "/api/trials", "studio-a", {"name": ""})[0] for _ in range(12)]
    trials = [trial() for _ in range(11)]
    register = lambda i: call(anon, "POST", "/api/register", "studio-a", {"name": "한도", "phone": f"010-8282-{8400 + i}", "privacy_agreed": True, "liability_agreed": True})[0]
    registers = [register(i) for i in range(21)]
    searches = [call(anon, "GET", "/api/studios/search?q=스튜", None)[0] for _ in range(31)]
    saved = call(ca, "GET", "/api/backup", "studio-a")[1]["trial_bookings"]
    check("체험 신청·등록 카드는 시간당 한도를 넘으면 429이고 저장되지 않는다",
          invalid == [400] * 12 and trials == [201] * 10 + [429] and registers == [201] * 20 + [429] and searches == [200] * 30 + [429]
          and len([t for t in saved if t["name"] == "한도"]) == 10, (invalid, trials, registers, searches))


def trial_date_check(ca):
    anon = new_client()
    today = today_kst()
    mk = lambda title, weekdays, start: call(ca, "POST", "/api/classes", "studio-a", {"title": title, "weekdays": weekdays, "start_time": start, "capacity": 5, "trial_price": 0})[1]["id"]
    started, weekly = mk("날짜 시작함", "1,2,3,4,5,6,7", "00:00"), mk("날짜 요일반", str((today + timedelta(days=2)).isoweekday()), "12:00")
    book = lambda cls, day: call(anon, "POST", "/api/trials", "studio-a", {"name": "날짜", "phone": "010-6363-6464", "class_id": cls, "target_date": day, "privacy_agreed": True, "liability_agreed": True})[0]
    count = lambda: len(call(ca, "GET", "/api/backup", "studio-a")[1]["trial_bookings"])
    before = count()
    rejected = [book(started, "2030-02-31"), book(started, "2030-13-45"), book(started, "0000-00-00"), book(2**70, today.isoformat()), book(started, (today - timedelta(days=1)).isoformat()),
                book(started, (today + timedelta(days=14)).isoformat()), book(weekly, (today + timedelta(days=3)).isoformat()), book(started, today.isoformat())]
    after = count()
    listed = [x for x in call(anon, "GET", "/api/trials/slots", "studio-a")[1]["slots"] if x["class_id"] == started and x["target_date"] == today.isoformat()]
    ok = book(started, (today + timedelta(days=1)).isoformat())
    check("체험 신청은 운영일이고 시작 전인 수업만 받는다",
          rejected == [400] * 8 and before == after and not listed and ok == 201
          and call(ca, "GET", "/api/dashboard", "studio-a")[0] == 200 and call(anon, "GET", "/api/trials/slots", "studio-a")[0] == 200, (rejected, before, after, listed, ok))


def register_payment_check(ca, cb):
    anon = new_client()
    base = {"title": "등록결제용", "pass_type": "BOTH", "total_count": 10, "days": 30, "price": 130000}
    _, product = call(ca, "POST", "/api/products", "studio-a", base)
    _, hidden = call(ca, "POST", "/api/products", "studio-a", {**base, "title": "등록중지용"})
    call(ca, "PUT", f"/api/products/{hidden['id']}", "studio-a", {**hidden, "is_active": False})
    foreign = call(cb, "GET", "/api/public/products", "studio-b")[1][0]["id"]
    card = lambda phone, **extra: call(anon, "POST", "/api/register", "studio-a", {"name": "등록입금", "phone": phone, "privacy_agreed": True, "liability_agreed": True, **extra})
    members = lambda: call(ca, "GET", "/api/backup", "studio-a")[1]["members"]
    before = len(members())
    rejected = [card("010-4040-5051", product_id=x)[0] for x in (hidden["id"], foreign, 10**20, "abc")]
    no_member = len(members()) == before
    _, free = card("010-4040-5052")
    st, made = card("010-4040-5053", product_id=product["id"], preferred_pass="조작", price=1)
    mid = made["member"]["id"]
    paid = lambda phone, **extra: call(anon, "POST", f"/api/register/{mid}/paid", "studio-a", {"phone": phone, **extra})
    fails = lambda: sum(len(e["times"]) for e in goyo.VERIFY_FAILS.values())
    fails_before = fails()
    wrong = paid("010-0000-0000")[0]
    counted = fails() - fails_before
    too_long = paid("010-4040-5053", depositor_name="가" * 31)
    no_product = call(anon, "POST", f"/api/register/{free['member']['id']}/paid", "studio-a", {"phone": "010-4040-5052"})
    numeric = paid("01040405053", depositor_name=12345)
    ok = paid("01040405053")
    again = paid("010-4040-5053")[0]
    _, done = card("010-4040-5054", product_id=product["id"])
    call(ca, "POST", f"/api/members/{done['member']['id']}/activate", "studio-a", {"product_id": product["id"], "payment_method": "CARD"})
    approved_first = call(anon, "POST", f"/api/register/{done['member']['id']}/paid", "studio-a", {"phone": "010-4040-5054"})
    row = next(m for m in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"] if m["id"] == mid)
    approve = call(ca, "POST", f"/api/members/{mid}/activate", "studio-a", {"product_id": product["id"], "payment_method": "CARD"})[0]
    after_approve = paid("010-4040-5053")[0]
    approved_row = next(m for m in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"] if m["id"] == mid)
    check("등록 카드: 고른 상품의 송금 안내가 오고 입금 확인 요청이 강사 화면에만 보인다",
          rejected == [400] * 4 and no_member and free["payment_guide"] is None and free["product"] is None
          and st == 201 and made["payment_guide"]["price"] == 130000 and made["product"] == {"title": "등록결제용", "price": 130000}
          and row["preferred_product_id"] == product["id"] and row["preferred_pass"] == "등록결제용"
          and wrong == 404 and counted == 1 and too_long[0] == 400 and numeric[0] == 400 and no_product[0] == 409 and approved_first[0] == 409 and "등록이 끝난" in approved_first[1]["error"]
          and ok[0] == 200 and ok[1] == {"ok": True, "paid_reported": True, "depositor_name": "등록입금"} and again == 409
          and row["register_depositor"] == "등록입금" and row["register_paid_at"]
          and approve == 200 and after_approve == 409 and approved_row["register_depositor"] == "" and approved_row["register_paid_at"] == row["register_paid_at"], (rejected, free, made, wrong, counted, too_long, no_product, approved_first, ok, again, row, approve, after_approve))


def trial_lookup_check(ca):
    anon = new_client()
    target = (today_kst() + timedelta(days=3)).isoformat()
    cls = call(ca, "POST", "/api/classes", "studio-a", {"title": "조회 체험반", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00", "capacity": 20, "trial_price": 20000})[1]["id"]
    book = lambda name, phone: call(anon, "POST", "/api/trials", "studio-a", {"name": name, "phone": phone, "memo": "비밀 메모", "health_agreed": True, "class_id": cls, "target_date": target, "privacy_agreed": True, "liability_agreed": True})[1]["booking"]["id"]
    lookup = lambda phone: call(new_client(), "POST", "/api/trials/lookup", "studio-a", {"phone": phone})
    fails = lambda: sum(len(e["times"]) for e in goyo.VERIFY_FAILS.values())
    old, recent = book("조회 옛날", "010-6161-7171"), book("조회 최근", "010-6161-7272")
    book("조회 옛날 재신청", "010-6161-7171")
    found = lookup("01061617272")
    before = fails()
    wrong, blank = lookup("010-0000-0000")[0], lookup("")[0]
    counted = fails() - before
    conn = database.get_conn(); conn.execute("UPDATE trial_bookings SET target_date=? WHERE phone=?", ((today_kst() - timedelta(days=15)).isoformat(), "01061617171")); conn.commit(); conn.close()
    stale = lookup("010-6161-7171")[0]
    bad_bodies = [call(new_client(), "POST", "/api/trials/lookup", "studio-a", body)[0] for body in ([1], "x")]
    check("체험 조회: 연락처가 맞으면 그 신청이 오고 개인 정보 키는 없으며, 틀리면 404와 실패 횟수, 15일 지난 신청은 404",
          found[0] == 200 and found[1]["booking"]["id"] == recent and found[1]["payment_guide"]["price"] == 20000
          and not {"phone", "memo", "studio_id", "depositor_name", "converted_member_id", "privacy_agreed"} & set(found[1]["booking"])
          and wrong == 404 and blank == 404 and counted == 2 and stale == 404 and bad_bodies == [400, 400], (found, wrong, blank, counted, stale, old))

    product = next(x["id"] for x in call(ca, "GET", "/api/public/products", "studio-a")[1] if x["pass_type"] == "BOTH")
    dup = book("중복 체험", "010-6161-7373")
    call(ca, "POST", "/api/members", "studio-a", {"name": "기존 회원", "phone": "01061617373", "pass_type": "BOTH", "total_count": 5})
    members = lambda: len(call(ca, "GET", "/api/members", "studio-a")[1])
    count_before = members()
    converted = call(ca, "POST", f"/api/trials/{dup}/convert", "studio-a", {"product_id": product, "payment_method": "CARD"})
    fails_before = fails()
    card_dup = call(anon, "POST", "/api/register", "studio-a", {"name": "중복 카드", "phone": "010-6161-7373", "privacy_agreed": True, "liability_agreed": True})
    check("같은 연락처의 회원이 있으면 체험 전환과 등록 카드가 모두 409이고 회원 수는 그대로이며 카드의 거절은 실패로 센다",
          converted[0] == 409 and "기존 회원" in converted[1]["error"] and card_dup[0] == 409 and "기존 회원" not in card_dup[1]["error"]
          and members() == count_before and fails() - fails_before == 1, (converted, card_dup, count_before))

    attended, other = book("출석 체험", "010-6161-7474"), book("다른 출석 체험", "010-6161-7575")
    for tid in (attended, other):
        for decision in ("CONFIRMED", "ATTENDED"):
            call(ca, "POST", f"/api/trials/{tid}/decision", "studio-a", {"decision": decision})
    _, card = call(anon, "POST", "/api/register", "studio-a", {"name": "출석 체험", "phone": "010-6161-7474", "privacy_agreed": True, "liability_agreed": True})
    trial_row = lambda tid=attended: dict(database.get_conn().execute("SELECT status, converted_member_id FROM trial_bookings WHERE id=?", (tid,)).fetchone())
    after_card = trial_row()
    call(ca, "POST", f"/api/members/{card['member']['id']}/activate", "studio-a", {"product_id": product, "payment_method": "CARD"})
    after_approve = trial_row()
    check("등록 카드: 같은 연락처의 출석 체험은 카드 제출로는 그대로이고 강사 승인 때 새 회원에 이어진다",
          after_card == {"status": "ATTENDED", "converted_member_id": None} and after_approve == {"status": "CONVERTED", "converted_member_id": card["member"]["id"]}
          and trial_row(other) == {"status": "ATTENDED", "converted_member_id": None}, (after_card, after_approve, card))


def trial_cleanup_check(ca):
    anon = new_client()
    target = (today_kst() + timedelta(days=3)).isoformat()
    mk = lambda title: call(ca, "POST", "/api/classes", "studio-a", {"title": title, "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00", "capacity": 20, "trial_price": 20000})[1]["id"]
    book = lambda cls, name, phone: call(anon, "POST", "/api/trials", "studio-a", {"name": name, "phone": phone, "class_id": cls, "target_date": target, "privacy_agreed": True, "liability_agreed": True})[1]["booking"]["id"]
    dash = lambda: {t["id"]: t for t in call(ca, "GET", "/api/dashboard", "studio-a")[1]["trial_bookings"]}
    status = lambda tid, phone: call(anon, "POST", f"/api/trials/{tid}/status", "studio-a", {"phone": phone})
    fails = lambda: sum(len(e["times"]) for e in goyo.VERIFY_FAILS.values())

    busy, idle = mk("삭제 막기"), mk("삭제 허용")
    pending = book(busy, "삭제 대기", "010-7171-0001")
    blocked = call(ca, "DELETE", f"/api/classes/{busy}", "studio-a")
    reported_cls = mk("입금 보고만 된 수업")
    reported = book(reported_cls, "보고 출석", "010-7171-0008")
    call(anon, "POST", f"/api/trials/{reported}/paid", "studio-a", {"phone": "010-7171-0008"})
    call(ca, "POST", f"/api/trials/{reported}/decision", "studio-a", {"decision": "ATTENDED"})
    blocked_reported = call(ca, "DELETE", f"/api/classes/{reported_cls}", "studio-a")[0]
    allowed = call(ca, "DELETE", f"/api/classes/{idle}", "studio-a")[0]
    check("수업 삭제: 진행 중인 체험 신청이 있으면 409이고 신청은 남고, 없으면 삭제된다",
          blocked[0] == 409 and "중지" in blocked[1]["error"] and blocked_reported == 409 and status(pending, "010-7171-0001")[0] == 200 and allowed == 200, (blocked, allowed))

    done, waiting = book(busy, "내리기 완료", "010-7171-0002"), book(busy, "내리기 대기", "010-7171-0003")
    call(anon, "POST", f"/api/trials/{done}/paid", "studio-a", {"phone": "010-7171-0002"})
    for decision in ("CONFIRMED", "ATTENDED"):
        call(ca, "POST", f"/api/trials/{done}/decision", "studio-a", {"decision": decision})
    call(ca, "POST", f"/api/trials/{waiting}/decision", "studio-a", {"decision": "ATTENDED"})
    closed = call(ca, "POST", f"/api/trials/{done}/close", "studio-a")[0]
    not_attended = call(ca, "POST", f"/api/trials/{waiting}/close", "studio-a")[0]
    conn = database.get_conn(); kept = conn.execute("SELECT status FROM trial_bookings WHERE id=?", (done,)).fetchone()[0]; conn.close()
    check("체험 내리기: 입금이 확인된 출석 건만 내려져 대시보드에서 빠지고 상태는 그대로다",
          closed == 200 and not_attended == 409 and done not in dash() and waiting in dash() and kept == "ATTENDED", (closed, not_attended, kept))

    paid, late = book(busy, "취소 입금", "010-7171-0004"), book(busy, "취소 지각", "010-7171-0005")
    call(anon, "POST", f"/api/trials/{paid}/paid", "studio-a", {"phone": "010-7171-0004"})
    call(anon, "POST", f"/api/trials/{late}/paid", "studio-a", {"phone": "010-7171-0005"})
    before = fails()
    wrong = call(anon, "POST", f"/api/trials/{paid}/cancel", "studio-a", {"phone": "010-0000-0000"})[0]
    counted = fails() - before
    cancelled = call(anon, "POST", f"/api/trials/{paid}/cancel", "studio-a", {"phone": "010-7171-0004"})
    again = call(anon, "POST", f"/api/trials/{paid}/cancel", "studio-a", {"phone": "010-7171-0004"})[0]
    revived = call(ca, "POST", f"/api/trials/{paid}/decision", "studio-a", {"decision": "CONFIRMED"})
    conn = database.get_conn(); conn.execute("UPDATE trial_bookings SET target_date=? WHERE id=?", ((today_kst() - timedelta(days=1)).isoformat(), late)); conn.commit(); conn.close()
    started = call(anon, "POST", f"/api/trials/{late}/cancel", "studio-a", {"phone": "010-7171-0005"})
    check("수강생 취소: 입금한 건은 CANCELLED+REFUND_NEEDED로 환불 할 일에 남고, 틀린 연락처는 404, 두 번째와 시작 뒤는 409",
          wrong == 404 and counted == 1 and cancelled[0] == 200 and (cancelled[1]["booking"]["status"], cancelled[1]["booking"]["payment_status"]) == ("CANCELLED", "REFUND_NEEDED")
          and (dash()[paid]["status"], dash()[paid]["payment_status"]) == ("CANCELLED", "REFUND_NEEDED") and again == 409 and revived[0] == 409 and "수강생이 취소한" in revived[1]["error"]
          and started[0] == 409 and "시작된 뒤" in started[1]["error"], (wrong, counted, cancelled, again, started))

    rejected, plain = book(busy, "거절 사유", "010-7171-0006"), book(busy, "취소 사유", "010-7171-0007")
    long_note = call(ca, "POST", f"/api/trials/{rejected}/decision", "studio-a", {"decision": "REJECTED", "note": "가" * 51})[0]
    call(ca, "POST", f"/api/trials/{rejected}/decision", "studio-a", {"decision": "REJECTED", "note": "정원 마감"})
    call(ca, "POST", f"/api/trials/{plain}/decision", "studio-a", {"decision": "CANCELLED", "note": "내부 메모"})
    check("거절 사유는 거절된 건에만 수강생 응답에 실리고 50자를 넘으면 400",
          long_note == 400 and status(rejected, "010-7171-0006")[1]["booking"].get("decision_note") == "정원 마감"
          and "decision_note" not in status(plain, "010-7171-0007")[1]["booking"], (long_note,))


def class_edit_check(ca):
    anon = new_client()
    target = (today_kst() + timedelta(days=3)).isoformat()
    cid = call(ca, "POST", "/api/classes", "studio-a", {"title": "수정반", "weekdays": "1,3,5", "start_time": "10:00", "duration_min": 60, "capacity": 6, "trial_price": 20000})[1]["id"]
    get = lambda: next(x for x in call(ca, "GET", "/api/classes", "studio-a")[1] if x["id"] == cid)
    put = lambda body: call(ca, "PUT", f"/api/classes/{cid}", "studio-a", body)
    original = get()
    bad = [put(body)[0] for body in ({"duration_min": "abc"}, {"capacity": 0}, {"trial_price": -1}, {"duration_min": 5}, {"capacity": 10**30})]
    bad_bodies = [call(ca, method, path, "studio-a", body)[0] for method, path in (("PUT", f"/api/classes/{cid}"), ("POST", "/api/classes")) for body in ([1], "x")]
    emoji_class = call(ca, "POST", "/api/classes", "studio-a", {"title": "아침 요가 \U0001F9D8\u200d\u2640\ufe0f", "weekdays": "2", "start_time": "05:10"})
    emoji = emoji_class[0]
    call(ca, "DELETE", f"/api/classes/{emoji_class[1]['id']}", "studio-a")
    zero_width = call(ca, "POST", "/api/classes", "studio-a", {"title": "가\u200b나", "weekdays": "2", "start_time": "05:20"})
    call(ca, "DELETE", f"/api/classes/{zero_width[1]['id']}", "studio-a")
    check("수업 만들기·수정: 숫자가 아니거나 범위를 벗어난 값, 객체가 아닌 본문은 400이고 저장되지 않으며 결합 이모지는 남고 제로 너비 공백은 지워져 수업명이 만들어진다", bad == [400] * 5 and bad_bodies == [400] * 4 and get() == original and emoji == 201 and zero_width[0] == 201 and zero_width[1]["title"] == "가나", (bad, bad_bodies, emoji, zero_width))

    closed = put({"closed_dates": "2030-01-01"})
    unreal = [put({"closed_dates": value})[0] for value in ("9999-99-99", "2030-02-30", "내일", "٢٠٣٠-٠١-٠١")]
    check("수업 수정: 휴강일만 보내도 다른 값은 그대로이고, 실제 날짜가 아니면 400이고 저장하지 않는다",
          closed[0] == 200 and {**get(), "closed_dates": ""} == {**original, "closed_dates": ""} and unreal == [400] * 4 and get()["closed_dates"] == "2030-01-01", (closed, unreal, get()))

    put({"weekdays": ",".join(str(d) for d in range(1, 8))})
    call(anon, "POST", "/api/trials", "studio-a", {"name": "수정 체험", "phone": "010-7272-0001", "class_id": cid, "target_date": target, "privacy_agreed": True, "liability_agreed": True})
    blocked = [put({"start_time": "11:00"}), put({"weekdays": "1,2"})]
    renamed, same_time = put({"title": "수정반 이름"}), put({"start_time": "10:00"})
    check("수업 수정: 진행 중인 체험 신청이 있으면 요일·시간 변경은 409이고 이름이나 같은 값은 저장된다",
          [b[0] for b in blocked] == [409, 409] and "요일·시간" in blocked[0][1]["error"] and renamed[0] == 200 and same_time[0] == 200
          and (get()["title"], get()["start_time"]) == ("수정반 이름", "10:00"), (blocked, renamed, same_time))


def member_edit_check(ca):
    today = today_kst()
    cls = call(ca, "POST", "/api/classes", "studio-a", {"title": "수정 출석반", "weekdays": "1,2,3,4,5,6,7", "start_time": "05:00"})[1]["id"]
    _, m = call(ca, "POST", "/api/members", "studio-a", {"name": "수정 회원", "phone": "010-7373-0001", "pass_type": "BOTH", "total_count": 10, "remaining_count": 4})
    row = lambda: next(x for x in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"] if x["id"] == m["id"])
    put = lambda body: call(ca, "PUT", f"/api/members/{m['id']}", "studio-a", body)
    far = (today + timedelta(days=365 * 5 + 1)).isoformat()
    created_remain = row()["status"]["remain"]
    before = row()
    bad = [put(body)[0] for body in ({"name": "  "}, {"phone": "모름"}, {"phone": "0101234"}, {"end_date": far}, {"end_date": "garbage"}, {"remaining_count": 11}, {"remaining_count": -1}, {"remaining_count": "3"}, {"name": None}, {"phone": 1234567890}, {"memo": ["a"]}, {"name": "저장되면 안 되는 이름", "remaining_count": 11})]
    too_far = call(ca, "POST", "/api/members", "studio-a", {"name": "먼 만료", "phone": "010-7373-0002", "end_date": far})[0]
    short = call(ca, "POST", "/api/members", "studio-a", {"name": "짧은 번호", "phone": "010-123"})[0]
    bad_bodies = [call(ca, "POST", "/api/members", "studio-a", body)[0] for body in ([1], "x")]
    typed = [call(ca, "POST", "/api/members", "studio-a", {"name": "타입", "phone": "010-7373-0003", **body})[0] for body in ({"name": None}, {"phone": 1234567890}, {"memo": ["a"]})]
    check("회원 추가·수정: 잘못된 이름·연락처·만료일·잔여 횟수는 400이고 저장되지 않으며, 추가 때 준 잔여 횟수가 반영된다",
          created_remain == 4 and bad == [400] * 12 and too_far == 400 and short == 400 and bad_bodies == [400, 400] and typed == [400] * 3 and row() == before, (created_remain, bad, too_far, short))

    saved = put({"name": "수정 완료", "phone": "010-7373-9999", "memo": "메모", "remaining_count": 7})
    manual = call(ca, "POST", "/api/attendance/manual", "studio-a", {"member_id": m["id"], "date": today.isoformat(), "class_id": cls})
    check("회원 수정: 잔여 횟수를 고치면 그 값에서 출석 때 1 줄어들고 이름·연락처·메모도 저장된다",
          saved[0] == 200 and saved[1]["status"]["remain"] == 7 and manual[0] == 200 and row()["status"]["remain"] == 6
          and (row()["name"], row()["phone"], row()["memo"]) == ("수정 완료", "01073739999", "메모"), (saved, manual, row()["status"]))

    conn = database.get_conn(); conn.execute("UPDATE passes SET start_date=? WHERE member_id=?", ((today - timedelta(days=100)).isoformat(), m["id"])); conn.commit(); conn.close()
    expired = put({"end_date": (today - timedelta(days=60)).isoformat()})
    before_start = put({"end_date": (today - timedelta(days=400)).isoformat()})[0]
    put({"pass_status": "PAUSED"})
    conn = database.get_conn(); conn.execute("UPDATE passes SET paused_at=? WHERE member_id=?", ((today - timedelta(days=10)).isoformat(), m["id"])); conn.commit(); conn.close()
    new_end = today + timedelta(days=30)
    released = put({"pass_status": "ACTIVE", "end_date": new_end.isoformat()})
    check("회원 수정: 만료일을 고치면 만료 판정에 반영되고 시작일보다 앞서면 400이다",
          expired[0] == 200 and expired[1]["status"]["state"] == "OVERDUE" and before_start == 400
          and released[1]["held_days"] == 10 and released[1]["status"]["end_date"] == (new_end + timedelta(days=10)).isoformat(), (expired[0], expired[1]["status"], before_start, released))


def checkin_identity_check(ca):
    anon = new_client()
    cls = call(ca, "POST", "/api/classes", "studio-a", {"title": "본인 확인반", "weekdays": "1,2,3,4,5,6,7", "start_time": "05:00"})[1]["id"]
    _, first = call(ca, "POST", "/api/members", "studio-a", {"name": "같은 번호 하나", "phone": "010-1515-6262", "pass_type": "BOTH", "total_count": 5})
    _, second = call(ca, "POST", "/api/members", "studio-a", {"name": "같은 번호 둘", "phone": "010-1616-6262", "pass_type": "BOTH", "total_count": 5})
    _, waiting = call(anon, "POST", "/api/register", "studio-a", {"name": "같은 번호 대기", "phone": "010-1717-6262", "privacy_agreed": True, "liability_agreed": True})
    backup = lambda: call(ca, "GET", "/api/backup", "studio-a")[1]
    used = lambda mid: next(x["used_count"] for x in backup()["passes"] if x["member_id"] == mid)
    logs = lambda: len(backup()["attendance_logs"])
    fails = lambda: sum(len(e["times"]) for e in goyo.VERIFY_FAILS.values())
    punch = lambda mid: call(anon, "POST", "/api/checkin", "studio-a", {"member_id": mid, "phone_last4": "6262", "class_id": cls, "class_id_explicit": True})

    _, found = call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": "6262"})
    ids = {c["id"] for c in found["candidates"]}
    pending = punch(waiting["member"]["id"])
    picked = punch(first["id"])
    check("뒤 4자리가 같은 회원이 여럿이면 조회가 모두를 후보로 주고, 고른 사람만 차감되며 대기 회원은 409로 기록이 없다",
          {first["id"], second["id"], waiting["member"]["id"]} <= ids and pending[0] == 409 and picked[0] == 200
          and (used(first["id"]), used(second["id"])) == (1, 0), (found, pending, picked))

    logs_before, fails_before = logs(), fails()
    anonymous = [call(anon, "POST", "/api/checkin", "studio-a", body) for body in ({"phone_last4": "6262"}, {"phone_last4": "6262", "class_id": cls, "class_id_explicit": True})]
    wrong = punch(first["id"] + 10**6)[0]
    check("회원을 고르지 않은 출석은 400이고 기록이 없으며 실패로 세지 않는다(없는 회원은 404로 센다)",
          [a[0] for a in anonymous] == [400, 400] and "먼저 선택" in anonymous[0][1]["error"] and logs() == logs_before and wrong == 404 and fails() - fails_before == 1, (anonymous, logs_before, wrong))


def input_rules_check(ca):
    anon = new_client()
    ok_card = {"name": "입력 검사", "phone": "010-5555-0000", "privacy_agreed": True, "liability_agreed": True}
    cls = call(ca, "POST", "/api/classes", "studio-a", {"title": "입력 검사반", "weekdays": "1,2,3,4,5,6,7", "start_time": "05:00"})[1]["id"]
    target = (today_kst() + timedelta(days=3)).isoformat()
    ok_trial = {"name": "입력 검사", "phone": "010-5555-0000", "class_id": cls, "target_date": target, "privacy_agreed": True, "liability_agreed": True}
    counts = lambda: (len(call(ca, "GET", "/api/members", "studio-a")[1]), len(call(ca, "GET", "/api/backup", "studio-a")[1]["trial_bookings"]))
    fails = lambda: sum(len(e["times"]) for e in goyo.VERIFY_FAILS.values())
    before, fails_before = counts(), fails()
    bad_card = [{"name": "가" * 31}, {"name": "줄\n바꿈"}, {"memo": "가" * 301}, {"phone": "010-123"}, {"phone": 1012345678}, {"emergency_contact": "가족 010"}, {"emergency_relation": "가" * 21}, {"phone": "전화 010-5555-0000 (엄마)"}, {"privacy_agreed": "true"}]
    bad = [call(anon, "POST", "/api/register", "studio-a", {**ok_card, **x})[0] for x in bad_card]
    bad += [call(anon, "POST", "/api/trials", "studio-a", {**ok_trial, **x})[0] for x in bad_card[:5]]
    objects = [call(anon, "POST", "/api/checkin", "studio-a", {"member_id": 1, "phone_last4": "1234", "class_id": {"a": 1}, "class_id_explicit": True})[0],
               call(anon, "POST", "/api/checkin", "studio-a", {"member_id": 1, "phone_last4": "1234", "class_id_explicit": "yes"})[0],
               call(anon, "POST", "/api/checkin", "studio-a", {"member_id": 1, "phone_last4": 1234})[0],
               call(anon, "POST", "/api/attendance/1/class", "studio-a", {"member_id": 1, "phone_last4": "1234", "class_id": ["x"]})[0]]
    check("로그인 없는 입력의 긴 글·줄바꿈·틀린 연락처·객체 값은 400이고 저장되지 않으며 실패로 세지 않는다",
          bad == [400] * 14 and objects == [400] * 4 and counts() == before and fails() == fails_before, (bad, objects, counts(), before))

    card = call(anon, "POST", "/api/register", "studio-a", {**ok_card, "phone": "+82 10-5555-0001", "emergency_relation": "어머니", "emergency_contact": "+82 10-5555-9999"})
    dup = call(anon, "POST", "/api/register", "studio-a", {**ok_card, "phone": "010-5555-0001"})
    trial = call(anon, "POST", "/api/trials", "studio-a", {**ok_trial, "phone": "+82 10-5555-0002"})
    found = call(anon, "POST", "/api/trials/lookup", "studio-a", {"phone": "010-5555-0002"})
    added = call(ca, "POST", "/api/members", "studio-a", {"name": "강사 추가", "phone": "010 5555 0003", "pass_type": "BOTH", "total_count": 5})
    dash = {x["id"]: x for x in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"]}
    phones = (dash[card[1]["member"]["id"]]["phone"], dash[added[1]["id"]]["phone"], dash[added[1]["id"]]["phone_last4"])
    emergency = (dash[card[1]["member"]["id"]]["emergency_relation"], dash[card[1]["member"]["id"]]["emergency_contact"])
    check("연락처는 어떤 형식으로 보내도 숫자만 저장되고 +82 형식도 같은 번호로 중복 확인·조회된다",
          card[0] == 201 and dup[0] == 409 and trial[0] == 201 and found[0] == 200 and found[1]["booking"]["id"] == trial[1]["booking"]["id"]
          and phones == ("01055550001", "01055550003", "0003") and emergency == ("어머니", "01055559999"), (card[0], dup, trial[0], found[0], phones))

    headers = {"X-Studio-Code": "studio-a"}
    not_json = anon.post("/api/register", data="x", content_type="text/plain", headers=headers)
    missing, wrong_method = anon.get("/api/없는경로"), anon.post("/api/health")
    static_missing = anon.get("/없는파일.js")
    check("JSON이 아닌 본문·없는 경로·허용하지 않는 메서드는 JSON 한국어 오류이고 정적 경로의 404는 그대로다",
          (not_json.status_code, missing.status_code, wrong_method.status_code) == (400, 404, 405)
          and all("error" in (r.get_json(silent=True) or {}) for r in (not_json, missing, wrong_method))
          and static_missing.status_code == 404 and static_missing.get_json(silent=True) is None,
          (not_json.data, missing.data, wrong_method.data, static_missing.data[:60]))


def studio_input_check(ca):
    studio = lambda: call(ca, "GET", "/api/studio", "studio-a")[1]
    before = studio()
    goyo.SIGNUP_LOG.clear()
    sets = [{"bank_account": "계좌는 문의 <b>"}, {"kakaopay_url": "http://qr.kakaopay.com/x"}, {"kakaopay_url": "https://evil.example/pay"}, {"kakaopay_url": "https://qr.kakaopay.com/a\"onmouseover=\"x"}, {"kakaopay_url": "https://qr.kakaopay.com.evil.example/x"},
            {"remind_days": 99}, {"remind_days": True}, {"remind_count": -1}, {"phone": "전화는 카톡으로"}, {"name": "가" * 61}, {"closed_dates": "내일"}]
    bad = [call(ca, "POST", "/api/studio", "studio-a", body)[0] for body in sets]
    bad += [call(ca, "POST", "/api/contact", "studio-a", {"member_id": 1, "channel": {"a": 1}})[0],
            call(new_client(), "POST", "/api/studios", None, {"name": "가" * 5000, "code": "long-name-x", "password": "abcd1234abcd"})[0],
            call(ca, "POST", "/api/members", "studio-a", {"name": "숫자검사", "phone": "010-7878-0001", "pass_type": "BOTH", "total_count": "x"})[0],
            call(ca, "GET", "/api/schedule?month=2026-13", "studio-a")[0], call(ca, "GET", "/api/history?month=abc", "studio-a")[0]]
    check("강사 입력의 글자 계좌번호·http 카카오페이 링크·범위 밖 임박 기준·객체 channel·잘못된 month는 400이고 저장되지 않는다",
          bad == [400] * 16 and studio() == before, (bad, studio() == before))

    ok = call(ca, "POST", "/api/studio", "studio-a", {"current_password": "brand-new-pass", "phone": "+82 10-9090-2222", "bank_name": "카카오뱅크", "bank_account": "110-123-456789", "bank_holder": "김고요", "kakaopay_url": "https://qr.kakaopay.com/abc"})
    seoul = call(ca, "POST", "/api/studio", "studio-a", {"phone": "(02) 123-4567"})
    got = studio()
    call(ca, "POST", "/api/studio", "studio-a", {"current_password": "brand-new-pass", "phone": "", "bank_name": "", "bank_account": "", "bank_holder": "", "kakaopay_url": ""})
    cleared = studio()["bank_info"]
    check("대표 연락처·계좌번호는 어떤 형식으로 보내도 숫자만 저장되고 계좌 안내가 그 값으로 만들어진다",
          ok[0] == 200 and ok[1]["phone"] == "01090902222" and ok[1]["bank_account"] == "110123456789" and ok[1]["bank_info"] == "카카오뱅크 110123456789 (김고요)"
          and seoul[0] == 200 and got["phone"] == "021234567" and cleared == "", (ok, seoul[0], got["phone"], cleared))


def trial_door_check(ca):
    anon = new_client()
    tomorrow = (today_kst() + timedelta(days=1)).isoformat()
    cls = call(ca, "POST", "/api/classes", "studio-a", {"title": "입구 출석", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00", "capacity": 20, "trial_price": 20000})[1]["id"]

    def book(name, phone, confirm):
        tid = call(anon, "POST", "/api/trials", "studio-a", {"name": name, "phone": phone, "class_id": cls, "target_date": tomorrow, "privacy_agreed": True, "liability_agreed": True})[1]["booking"]["id"]
        if confirm:
            call(ca, "POST", f"/api/trials/{tid}/decision", "studio-a", {"decision": "CONFIRMED"})
        return tid

    confirmed, waiting, later = book("입구 확정", "010-7272-8101", True), book("입구 대기", "010-7272-8102", False), book("입구 내일", "010-7272-8103", True)
    rejected, no_show, foreign = book("입구 거절", "010-7272-8104", False), book("입구 노쇼", "010-7272-8105", False), book("입구 타처", "010-7272-8106", True)
    conn = database.get_conn()
    conn.execute("UPDATE trial_bookings SET target_date=? WHERE id IN (?, ?, ?, ?, ?)", (today_kst().isoformat(), confirmed, waiting, rejected, no_show, foreign))
    conn.execute("UPDATE trial_bookings SET status='REJECTED' WHERE id=?", (rejected,))
    conn.execute("UPDATE trial_bookings SET status='NO_SHOW' WHERE id=?", (no_show,))
    conn.execute("UPDATE trial_bookings SET studio_id=(SELECT id FROM studios WHERE code='studio-b') WHERE id=?", (foreign,))
    conn.commit(); conn.close()
    member = call(ca, "POST", "/api/members", "studio-a", {"name": "입구 회원", "phone": "010-7373-8101", "pass_type": "BOTH", "total_count": 5})[1]

    def state():
        c = database.get_conn()
        row = (c.execute("SELECT status FROM trial_bookings WHERE id=?", (confirmed,)).fetchone()[0], c.execute("SELECT used_count FROM passes WHERE member_id=?", (member["id"],)).fetchone()[0], c.execute("SELECT COUNT(*) FROM attendance_logs").fetchone()[0])
        c.close()
        return row

    before = state()
    lookup = lambda last4, **extra: call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": last4, **extra})
    door = lookup("8101", include_trials=True)
    plain = lookup("8101")
    kinds = sorted((c["kind"], c["name"]) for c in door[1]["candidates"])
    check("출석 화면의 후보 조회에는 오늘 확정된 체험자가 체험 후보로 함께 나오고, 내 수강권 조회에는 나오지 않는다",
          kinds == [("member", "입구 회원"), ("trial", "입구 확정")] and [c["kind"] for c in plain[1]["candidates"]] == ["member"]
          and lookup("8103", include_trials=True)[0] == 404 and lookup("8102", include_trials=True)[1]["candidates"] == [{"id": waiting, "name": "입구 대기", "kind": "trial"}] and lookup("8101", include_trials="yes")[0] == 400, (door, plain))

    ok = call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": confirmed, "phone_last4": "8101"})
    again = call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": confirmed, "phone_last4": "8101"})
    after = state()
    check("체험 출석: 오늘 확정된 신청은 ATTENDED가 되고 회원 수강권·출석 기록은 그대로이며 다시 찍어도 200이다",
          ok[0] == 200 and ok[1]["already"] is False and again[0] == 200 and again[1]["already"] is True and before[0] == "CONFIRMED" and after == ("ATTENDED", before[1], before[2]), (ok, again, before, after))

    fails = lambda: sum(len(e["times"]) for e in goyo.VERIFY_FAILS.values())
    start = fails()
    bad_format = [call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": confirmed, "phone_last4": "81"})[0], call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": "x", "phone_last4": "8101"})[0]]
    format_counted = fails() - start
    pending = call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": waiting, "phone_last4": "8102"})
    wrong_day = call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": later, "phone_last4": "8103"})
    wrong_last4 = call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": waiting, "phone_last4": "9999"})
    closed = [call(anon, "POST", "/api/checkin/trial", "studio-a", {"trial_id": t, "phone_last4": p})[0] for t, p in ((rejected, "8104"), (no_show, "8105"), (foreign, "8106"))]
    conn = database.get_conn(); statuses = [conn.execute("SELECT status FROM trial_bookings WHERE id=?", (t,)).fetchone()[0] for t in (waiting, later, rejected, no_show, foreign)]; conn.close()
    check("체험 출석: 확정 전은 409, 오늘이 아니거나 뒤 4자리가 틀리면 404이고 본인 확인 실패로 세며 상태는 그대로다",
          pending[0] == 409 and "확정 전" in pending[1]["error"] and wrong_day[0] == 404 and wrong_last4[0] == 404 and fails() - start == 2 + len(closed) and bad_format == [400, 400] and format_counted == 0
          and closed == [404] * 3 and statuses == ["REQUESTED", "CONFIRMED", "REJECTED", "NO_SHOW", "CONFIRMED"], (pending, wrong_day, wrong_last4, bad_format, format_counted, closed, statuses))
    conn = database.get_conn()
    conn.execute("DELETE FROM payments WHERE trial_booking_id IN (SELECT id FROM trial_bookings WHERE class_id=?)", (cls,))
    conn.execute("DELETE FROM trial_bookings WHERE class_id=?", (cls,))
    conn.commit(); conn.close()
    call(ca, "DELETE", f"/api/members/{member['id']}", "studio-a")
    call(ca, "DELETE", f"/api/classes/{cls}", "studio-a")


def renewal_reject_check(ca):
    anon = new_client()
    product = next(x["id"] for x in call(ca, "GET", "/api/public/products", "studio-a")[1] if x["pass_type"] == "BOTH")
    member = call(ca, "POST", "/api/members", "studio-a", {"name": "반려 회원", "phone": "010-7474-8201", "pass_type": "BOTH", "total_count": 5})[1]
    ask = lambda: call(anon, "POST", "/api/renewals", "studio-a", {"member_id": member["id"], "phone_last4": "8201", "product_id": product})
    shown = lambda: call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": "8201", "member_id": member["id"]})[1]["member"]
    queue = lambda: {r["id"]: r for r in call(ca, "GET", "/api/dashboard", "studio-a")[1]["renewal_requests"] if r["member_id"] == member["id"]}
    post = lambda rid, action, body=None: call(ca, "POST", f"/api/renewals/{rid}/{action}", "studio-a", body)[0]
    def depositor(request_id):
        c = database.get_conn()
        found = c.execute("SELECT depositor_name FROM renewal_requests WHERE id=?", (request_id,)).fetchone()[0]
        c.close()
        return found

    remain = shown()["status"]["remain"]
    ask()
    rid = next(iter(queue()))
    bad = [post(rid, "reject", {"refund_needed": v}) for v in ("yes", 1, None)] + [post(rid, "reject", {"note": "가" * 51}), post(rid, "reject", {"note": "두\n줄"}), post(rid, "reject", {}), post(rid, "reject", {"note": " "})]
    still_waiting = queue()[rid]["status"]
    waiting_depositor = depositor(rid)
    rejected = post(rid, "reject", {"note": "금액이 맞지 않아요", "refund_needed": True})
    kept_depositor = depositor(rid)
    seen = shown()
    needed = queue()[rid]["refund_status"]
    candidates = json.dumps([call(anon, "POST", "/api/pass/lookup", "studio-a", {"phone_last4": "8201", **extra})[1] for extra in ({}, {"include_trials": True})], ensure_ascii=False)
    conn = database.get_conn(); paid = conn.execute("SELECT COUNT(*) FROM payments WHERE renewal_request_id=?", (rid,)).fetchone()[0]; conn.close()
    again = ask()

    def age(request_id):
        c = database.get_conn()
        c.execute("UPDATE renewal_requests SET confirmed_at=? WHERE id=?", ((now_kst() - timedelta(days=15)).isoformat(timespec="seconds"), request_id))
        c.commit(); c.close()
    age(rid)
    waiting = shown()
    refunded = post(rid, "refunded")
    check("재등록 반려: 사유·환불 필요를 남기고 수강권과 결제 이력은 그대로이며, 다시 요청해도, 15일이 지나도 환불 필요 안내가 남고, 환불 완료를 누르면 할 일에서 내려가고 안내도 사라진다",
          bad == [400] * 7 and not any(leak in candidates for leak in ("rejected_renewal", "decision_note", "refund_status", "금액이 맞지 않아요")) and still_waiting == "REQUESTED" and rejected == 200 and seen["rejected_renewal"] and seen["rejected_renewal"] == {"decision_note": "금액이 맞지 않아요", "refund_status": "NEEDED"}
          and seen["status"]["remain"] == remain and seen["pending_renewal"] is None and needed == "NEEDED" and paid == 0
          and again[0] == 201 and waiting["pending_renewal"] and waiting["rejected_renewal"] == seen["rejected_renewal"]
          and refunded == 200 and rid not in queue() and shown()["rejected_renewal"] is None
          and waiting_depositor and kept_depositor == waiting_depositor and depositor(rid) == "", (bad, still_waiting, rejected, seen, needed, paid, refunded))

    renewed = shown()
    second = next(iter(queue()))
    second_depositor = depositor(second)
    plain_reject = post(second, "reject", {"note": "늦음"})
    fresh = shown()["rejected_renewal"]
    age(second)
    expired_notice = shown()["rejected_renewal"]
    third = (ask(), next(iter(queue())))[1]
    approved = post(third, "approve")
    closed = [post(rid, "reject", {"note": "또"}), post(rid, "refunded"), post(third, "reject", {"note": "늦음"}), post(third, "refunded")]
    check("재등록 반려 뒤 다시 요청할 수 있고(반려 표시는 사라짐), 환불이 필요 없는 반려 안내는 14일 뒤 사라지고, 이미 처리된 요청의 반려·환불 완료는 409다",
          again[0] == 201 and renewed["rejected_renewal"] is None and renewed["pending_renewal"] and approved == 200 and closed == [409] * 4
          and plain_reject == 200 and fresh and fresh["refund_status"] == "NONE" and expired_notice is None and second_depositor and depositor(second) == "", (again, renewed, approved, closed, plain_reject, fresh, expired_notice))
    conn = database.get_conn()
    conn.execute("DELETE FROM payments WHERE member_id=?", (member["id"],))
    conn.execute("DELETE FROM renewal_requests WHERE member_id=?", (member["id"],))
    conn.commit(); conn.close()
    call(ca, "DELETE", f"/api/members/{member['id']}", "studio-a")


def pass_cancel_check(ca):
    anon = new_client()
    product = next(x for x in call(ca, "GET", "/api/public/products", "studio-a")[1] if x["pass_type"] == "BOTH")
    made = []

    def member(name, phone):
        mid = call(ca, "POST", "/api/members", "studio-a", {"name": name, "phone": phone, "pass_type": "BOTH", "total_count": 5})[1]["id"]
        made.append(mid)
        return mid

    def row(mid):
        return next(x for x in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"] if x["id"] == mid)

    def cancel(mid, body):
        return call(ca, "POST", f"/api/members/{mid}/pass/cancel", "studio-a", body)[0]

    def restore(mid):
        return call(ca, "POST", f"/api/members/{mid}/pass/restore", "studio-a")[0]

    def lines(mid):
        conn = database.get_conn()
        found = [tuple(r) for r in conn.execute("SELECT kind, amount, payment_method, cash_receipt_status FROM payments WHERE member_id=? ORDER BY id", (mid,))]
        conn.close()
        return found

    a = member("취소 회원", "010-7474-8301")
    before = row(a)
    done = cancel(a, {"refund_amount": 150000, "payment_method": "TRANSFER"})
    during = row(a)
    punch = call(anon, "POST", "/api/checkin", "studio-a", {"member_id": a, "phone_last4": "8301", "class_id": None, "class_id_explicit": True})
    after_punch = row(a)
    refund_lines = lines(a)
    restored = restore(a)
    after = row(a)
    check("수강권 취소(환불 15만 원): 상태가 수강권 취소로 바뀌고 출석은 차감 없이 확인 필요로 남으며 환불 줄이 음수로 생기고, 복원하면 상태·잔여·만료일이 그대로이며 상쇄 줄이 더해져 합이 0이다",
          done == 200 and during["status"]["state"] == "CANCELLED" and during["status"]["label"] == "수강권 취소" and during["pass"]["cancelled_at"]
          and punch[0] == 200 and punch[1]["check_status"] == "OVERDUE_VISIT" and "취소" in punch[1]["message"] and after_punch["pass"]["used_count"] == before["pass"]["used_count"]
          and refund_lines[-1][:3] == ("REFUND", -150000, "TRANSFER") and refund_lines[-1][3] == "NONE"
          and restored == 200 and after["status"] == before["status"] and after["pass"]["end_date"] == before["pass"]["end_date"] and after["pass"]["cancelled_at"] is None
          and [x[0] for x in lines(a)][-2:] == ["REFUND", "REFUND_REVERSAL"] and sum(x[1] for x in lines(a)[-2:]) == 0 and lines(a)[-1][3] == "NONE",
          (done, during, punch, refund_lines, restored, after, lines(a)))

    b = member("취소 홀딩", "010-7474-8302")
    call(ca, "PUT", f"/api/members/{b}", "studio-a", {"pass_status": "PAUSED"})
    held = row(b)["pass"]["paused_at"]
    bad = [cancel(b, {"refund_amount": v}) for v in (-1, 10_000_000, "5", 1.5, True)] + [cancel(b, {}), cancel(b, {"refund_amount": 1000}), cancel(b, {"refund_amount": 1000, "payment_method": "BITCOIN"})]
    still_held = row(b)["status"]["state"]
    no_line = cancel(b, {"refund_amount": 0})
    cancelled = row(b)
    blocked = [call(ca, "PUT", f"/api/members/{b}", "studio-a", body)[0] for body in ({"pass_status": "ACTIVE"}, {"pass_status": "PAUSED"}, {"end_date": "2031-01-01"}, {"remaining_count": 1})]
    twice = cancel(b, {"refund_amount": 0})
    back = restore(b)
    restored_b = row(b)
    twice_restore = restore(b)
    waiting = call(anon, "POST", "/api/register", "studio-a", {"name": "취소 대기", "phone": "010-7474-8303", "privacy_agreed": True, "liability_agreed": True})[1]["member"]["id"]
    made.append(waiting)
    check("수강권 취소: 홀딩 중 취소는 복원하면 홀딩으로 돌아오고, 취소 상태의 홀딩·수정·이중 취소와 대기 회원 취소는 409, 금액·수단 형식 오류는 400이며 환불 0원은 결제 줄을 만들지 않는다",
          bad == [400] * 8 and still_held == "PAUSED" and no_line == 200 and lines(b) == [] and cancelled["status"]["state"] == "CANCELLED"
          and blocked == [409] * 4 and twice == 409 and back == 200 and restored_b["status"]["state"] == "PAUSED" and restored_b["pass"]["paused_at"] == held and twice_restore == 409
          and cancel(waiting, {"refund_amount": 0}) == 409, (bad, still_held, no_line, blocked, twice, back, restored_b, twice_restore))

    c = member("취소 재등록", "010-7474-8304")
    cancel(c, {"refund_amount": 0})
    call(anon, "POST", "/api/renewals", "studio-a", {"member_id": c, "phone_last4": "8304", "product_id": product["id"]})
    request_id = next(r["id"] for r in call(ca, "GET", "/api/dashboard", "studio-a")[1]["renewal_requests"] if r["member_id"] == c)
    approved = call(ca, "POST", f"/api/renewals/{request_id}/approve", "studio-a")[0]
    fresh = row(c)
    check("취소된 회원의 재등록 승인은 오늘부터 새 수강권으로 시작하고 취소 칸이 비며, 그 뒤 복원은 409다",
          approved == 200 and fresh["status"]["state"] == "NORMAL" and fresh["pass"]["used_count"] == 0 and fresh["pass"]["total_count"] == product["total_count"]
          and fresh["pass"]["start_date"] == today_kst().isoformat() and fresh["pass"]["end_date"] == (today_kst() + timedelta(days=product["days"])).isoformat()
          and fresh["pass"]["cancelled_at"] is None and fresh["pass"]["status_before_cancel"] is None and restore(c) == 409, (approved, fresh))

    conn = database.get_conn()
    for mid in made:
        conn.execute("DELETE FROM payments WHERE member_id=?", (mid,))
        conn.execute("DELETE FROM renewal_requests WHERE member_id=?", (mid,))
    conn.commit(); conn.close()
    for mid in made:
        call(ca, "DELETE", f"/api/members/{mid}", "studio-a")


def payments_summary_check(ca, cb):
    anon = new_client()
    summary = lambda client, code, month="": call(client, "GET", "/api/payments/summary" + (f"?month={month}" if month else ""), code)

    def snap(client, code):
        return summary(client, code)[1]

    def delta(now, then):
        return {
            "total": now["paid"]["total"] - then["paid"]["total"],
            "method": {k: v - then["paid"]["by_method"][k] for k, v in now["paid"]["by_method"].items()},
            "kind": {k: v - then["paid"]["by_kind"][k] for k, v in now["paid"]["by_kind"].items()},
            "count": now["receivable"]["count"] - then["receivable"]["count"],
            "waiting": now["receivable"]["total"] - then["receivable"]["total"],
            "receipts": now["cash_receipt_needed"] - then["cash_receipt_needed"],
        }

    cheap = call(ca, "POST", "/api/products", "studio-a", {"title": "요약결제용", "pass_type": "BOTH", "total_count": 5, "days": 30, "price": 150000})[1]["id"]
    dear = next(x for x in call(ca, "GET", "/api/public/products", "studio-a")[1] if x["price"] == 220000 and x["pass_type"] == "BOTH")["id"]
    made = [call(ca, "POST", "/api/members", "studio-a", {"name": name, "phone": phone, "pass_type": "BOTH", "total_count": 5})[1]["id"]
            for name, phone in (("요약 이체", "010-7474-8401"), ("요약 카드", "010-7474-8402"))]
    start, start_b = snap(ca, "studio-a"), snap(cb, "studio-b")
    call(anon, "POST", "/api/renewals", "studio-a", {"member_id": made[0], "phone_last4": "8401", "product_id": dear, "payment_method": "TRANSFER"})
    call(anon, "POST", "/api/renewals", "studio-a", {"member_id": made[1], "phone_last4": "8402", "product_id": cheap, "payment_method": "CARD"})
    waiting = snap(ca, "studio-a")
    requests = {r["member_id"]: r["id"] for r in call(ca, "GET", "/api/dashboard", "studio-a")[1]["renewal_requests"] if r["member_id"] in made}
    for mid in made:
        call(ca, "POST", f"/api/renewals/{requests[mid]}/approve", "studio-a")
    approved = snap(ca, "studio-a")
    refunded = call(ca, "POST", f"/api/members/{made[0]}/pass/cancel", "studio-a", {"refund_amount": 50000, "payment_method": "CASH"})[0]
    after_refund = snap(ca, "studio-a")
    items = {(i["kind"], i["name"], i["amount"]) for i in waiting["receivable"]["items"]}
    check("월 매출·미수금: 재등록 승인 대기 2건이 확인 대기에 잡히고, 승인하면 빠지며 받은 돈이 이체 22만 원·카드 15만 원으로 합 37만 원이 되고, 수강권 취소 환불 5만 원이 합계와 환불·현금 소계에 음수로 반영된다",
          delta(waiting, start)["count"] == 2 and delta(waiting, start)["waiting"] == 370000 and {("RENEWAL", "요약 이체", 220000), ("RENEWAL", "요약 카드", 150000)} <= items and delta(waiting, start)["total"] == 0
          and delta(approved, start) == {"total": 370000, "method": {"TRANSFER": 220000, "CARD": 150000, "CASH": 0}, "kind": {"REGISTER": 0, "RENEWAL": 370000, "EXTEND": 0, "TRIAL": 0, "REFUND": 0}, "count": 0, "waiting": 0, "receipts": 1}
          and refunded == 200 and delta(after_refund, start)["total"] == 320000 and delta(after_refund, start)["kind"]["REFUND"] == -50000 and delta(after_refund, start)["method"]["CASH"] == -50000,
          (delta(waiting, start), delta(approved, start), delta(after_refund, start), items))

    other_month = "2020-01"
    check("월 매출·미수금: 다른 스튜디오 건은 섞이지 않고, 지난 달은 받은 돈이 0이며, 월 형식 오류는 400, 로그인 없이는 401이다",
          snap(cb, "studio-b") == start_b and snap(ca, "studio-a")["month"] == today_kst().strftime("%Y-%m") and summary(ca, "studio-a", other_month)[1]["paid"]["total"] == 0
          and [summary(ca, "studio-a", m)[0] for m in ("2026-13", "x", "2026-1")] == [400] * 3 and summary(anon, "studio-a")[0] == 401, (snap(cb, "studio-b"), start_b))

    def receipts():
        return snap(ca, "studio-a")["cash_receipt_needed"], len(call(ca, "GET", "/api/dashboard", "studio-a")[1]["cash_receipts"])

    was_on = receipts()
    bad_flag = [call(ca, "POST", "/api/studio", "studio-a", {"cash_receipt_enabled": v})[0] for v in ("false", 0)]
    off = call(ca, "POST", "/api/studio", "studio-a", {"cash_receipt_enabled": False})[1]["cash_receipt_enabled"]
    call(anon, "POST", "/api/renewals", "studio-a", {"member_id": made[1], "phone_last4": "8402", "product_id": dear, "payment_method": "TRANSFER"})
    off_request = next(r["id"] for r in call(ca, "GET", "/api/dashboard", "studio-a")[1]["renewal_requests"] if r["member_id"] == made[1])
    call(ca, "POST", f"/api/renewals/{off_request}/approve", "studio-a")
    while_off = receipts()
    off_status = query("SELECT cash_receipt_status FROM payments WHERE renewal_request_id=?", off_request)
    on = call(ca, "POST", "/api/studio", "studio-a", {"cash_receipt_enabled": True})[1]["cash_receipt_enabled"]
    check("현금영수증 발급 관리: 기본은 사용이고, 미사용이면 할 일과 미발급 건수가 비며 그동안 받은 22만 원 이체는 발급 대상이 되지 않고, 다시 사용으로 바꾸면 전에 남은 건만 돌아온다(불리언이 아니면 400)",
          call(cb, "GET", "/api/studio", "studio-b")[1]["cash_receipt_enabled"] is True and was_on[0] >= 1 and was_on[0] == was_on[1] and bad_flag == [400, 400]
          and off is False and while_off == (0, 0) and off_status == [("NONE",)] and on is True and receipts() == was_on,
          (was_on, bad_flag, off, while_off, off_status, on, receipts()))

    conn = database.get_conn()
    for mid in made:
        conn.execute("DELETE FROM payments WHERE member_id=?", (mid,))
        conn.execute("DELETE FROM renewal_requests WHERE member_id=?", (mid,))
    conn.commit(); conn.close()
    for mid in made:
        call(ca, "DELETE", f"/api/members/{mid}", "studio-a")
    call(ca, "DELETE", f"/api/products/{cheap}", "studio-a")


def history_kinds_check(ca, cb):
    anon = new_client()
    day = (today_kst() + timedelta(days=1)).isoformat()
    month = day[:7]
    made = {}

    def seed(client, code, member_name, trial_name, phone):
        cls = call(client, "POST", "/api/classes", code, {"title": f"{trial_name}반", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00", "capacity": 20, "trial_price": 20000})[1]["id"]
        mid = call(client, "POST", "/api/members", code, {"name": member_name, "phone": phone, "pass_type": "BOTH", "total_count": 5})[1]["id"]
        call(client, "POST", "/api/contact", code, {"member_id": mid, "channel": "SMS", "reason": "GUIDE"})
        tid = call(anon, "POST", "/api/trials", code, {"name": trial_name, "phone": "010-7474-8999", "memo": "통증 메모", "health_agreed": True, "class_id": cls, "target_date": day, "privacy_agreed": True, "liability_agreed": True})[1]["booking"]["id"]
        call(anon, "POST", f"/api/trials/{tid}/paid", code, {"phone": "01074748999", "depositor_name": "비밀 입금자"})
        made[code] = (cls, mid)

    seed(ca, "studio-a", "기록 회원", "기록 체험", "010-7474-8501")
    seed(cb, "studio-b", "타처 기록", "타처 체험", "010-7474-8502")
    fetch = lambda client, code, kind, m=month: call(client, "GET", f"/api/history?month={m}&kind={kind}", code)
    conn = database.get_conn()
    expected_payments = conn.execute("SELECT COUNT(*) FROM payments WHERE studio_id=(SELECT id FROM studios WHERE code='studio-a') AND substr(paid_at, 1, 7)=?", (today_kst().strftime("%Y-%m"),)).fetchone()[0]
    conn.close()
    pay_status, pay = fetch(ca, "studio-a", "payments", today_kst().strftime("%Y-%m"))
    contacts, trials = fetch(ca, "studio-a", "contacts", today_kst().strftime("%Y-%m"))[1], fetch(ca, "studio-a", "trials")[1]
    own_text = json.dumps([pay, contacts, trials], ensure_ascii=False)
    check("기록 종류: 결제는 그 달의 결제 줄만, 메시지·체험에는 다른 스튜디오 이름이 없고 체험 줄에는 연락처·메모·입금자명이 없으며, 모르는 종류는 400이고 종류가 없으면 출석 응답 그대로다",
          pay_status == 200 and len(pay["items"]) == expected_payments and all(fetch(ca, "studio-a", kind, "2020-01")[1]["items"] == [] for kind in ("payments", "trials", "contacts"))
          and [i["member_name"] for i in contacts["items"]] == ["기록 회원"] and "기록 체험" in [i["name"] for i in trials["items"]] and "타처" not in own_text
          and all(not {"phone", "memo", "depositor_name", "decision_note"} & set(i) for i in trials["items"]) and "비밀" not in own_text and "통증" not in own_text
          and fetch(ca, "studio-a", "bogus")[0] == 400 and set(fetch(ca, "studio-a", "attendance")[1]) == {"month", "kpi", "logs"} and set(call(ca, "GET", "/api/history", "studio-a")[1]) == {"month", "kpi", "logs"}
          and "타처 체험" in [i["name"] for i in fetch(cb, "studio-b", "trials")[1]["items"]], (pay_status, contacts, trials))

    conn = database.get_conn()
    for cls, _ in made.values():
        conn.execute("DELETE FROM trial_bookings WHERE class_id=?", (cls,))
    conn.commit(); conn.close()
    for code, (cls, mid) in made.items():
        client = ca if code == "studio-a" else cb
        call(client, "DELETE", f"/api/members/{mid}", code)
        call(client, "DELETE", f"/api/classes/{cls}", code)


def hold_check(ca):
    anon = new_client()
    _, m = call(ca, "POST", "/api/members", "studio-a", {"name": "홀딩 회원", "phone": "010-1414-9191", "pass_type": "BOTH", "total_count": 5})
    _, pending = call(anon, "POST", "/api/register", "studio-a", {"name": "홀딩 대기", "phone": "010-1414-9292", "privacy_agreed": True, "liability_agreed": True})
    product = next(x["id"] for x in call(ca, "GET", "/api/public/products", "studio-a")[1] if x["pass_type"] == "BOTH")
    row = lambda mid: next(x for x in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"] if x["id"] == mid)
    put = lambda mid, status: call(ca, "PUT", f"/api/members/{mid}", "studio-a", {"pass_status": status})
    end_before = row(m["id"])["pass"]["end_date"]
    bad_end = [call(ca, "POST", "/api/members", "studio-a", {"name": "날짜 오류", "phone": "010-1414-9393", "end_date": v})[0] for v in ("garbage", "2026-13-45", 20260101)]
    dashboard_ok = call(ca, "GET", "/api/dashboard", "studio-a")[0]
    paused = put(m["id"], "PAUSED")[1]
    same = put(m["id"], "PAUSED")[1]
    started = row(m["id"])["pass"]["paused_at"]
    lookup = lambda: call(new_client(), "POST", "/api/pass/lookup", "studio-a", {"phone_last4": "9191", "member_id": m["id"]})[1]["member"]["status"]
    public_while_held = lookup().get("paused_at")
    conn = database.get_conn(); conn.execute("UPDATE passes SET paused_at=? WHERE member_id=?", ((today_kst() - timedelta(days=10)).isoformat(), m["id"])); conn.commit(); conn.close()
    call(ca, "POST", f"/api/members/{m['id']}/extend", "studio-a", {"product_id": product, "payment_method": "CARD"})
    mid_pass = row(m["id"])["pass"]
    released = put(m["id"], "ACTIVE")[1]
    again = put(m["id"], "ACTIVE")[1]
    final = row(m["id"])["pass"]
    public_after = lookup()
    check("홀딩을 풀면 쉰 날수만큼 만료일이 늘고 시작일이 비며, 잘못된 상태는 400·승인 대기는 409",
          started == today_kst().isoformat() and paused["pass"]["paused_at"] == started and "held_days" not in same
          and (mid_pass["status"], mid_pass["paused_at"]) == ("PAUSED", (today_kst() - timedelta(days=10)).isoformat())
          and released["held_days"] == 10 and "held_days" not in again
          and final["end_date"] == (date.fromisoformat(mid_pass["end_date"]) + timedelta(days=10)).isoformat() and final["paused_at"] is None and final["status"] == "ACTIVE"
          and end_before < mid_pass["end_date"] and bad_end == [400] * 3 and public_while_held == started and "paused_at" not in public_after and dashboard_ok == 200 and put(m["id"], "EXPIRED")[0] == 400 and put(pending["member"]["id"], "PAUSED")[0] == 409,
          (paused, same, started, public_while_held, public_after, mid_pass, released, final))


def studio_contact_check(ca):
    anon = new_client()
    public = lambda: call(anon, "GET", "/api/public/studio", "studio-a")[1]
    call(ca, "POST", "/api/studio", "studio-a", {"phone": "010-9090-1111", "phone_public": False})
    hidden = public()
    call(ca, "POST", "/api/studio", "studio-a", {"phone_public": True, "hold_guide": "1회 최대 2주"})
    shown = public()
    too_long = call(ca, "POST", "/api/studio", "studio-a", {"hold_guide": "가" * 301})[0]
    bad_types = [call(ca, "POST", "/api/studio", "studio-a", body)[0] for body in ({"phone_public": "false"}, {"phone_public": 2}, {"hold_guide": 123}, {"hold_guide": ["a"]})]
    still_public = public()["phone"]
    call(ca, "POST", "/api/studio", "studio-a", {"phone": "", "phone_public": True})
    no_phone = public()
    call(ca, "POST", "/api/studio", "studio-a", {"phone": "010-9090-1111", "phone_public": False, "hold_guide": ""})
    check("스튜디오 연락처는 공개로 켠 뒤에만 공개 응답에 실린다", "phone" not in hidden and shown["phone"] == "01090901111" and shown["hold_guide"] == "1회 최대 2주"
          and too_long == 400 and bad_types == [400] * 4 and still_public == "01090901111" and "phone" not in no_phone, (hidden, shown, too_long, bad_types, still_public, no_phone))


def concurrent_approval_check():
    setup = new_client()
    pid = next(p["id"] for p in call(setup, "GET", "/api/public/products", DEMO)[1] if p["title"] == "10회권")
    outcomes = []
    for i in range(8):
        _, member = call(setup, "POST", "/api/members", DEMO, {"name": f"동시승인{i}", "phone": f"010-4242-{1000 + i}", "pass_type": "BOTH", "total_count": 10})
        _, ren = call(setup, "POST", "/api/renewals", DEMO, {"member_id": member["id"], "phone_last4": str(1000 + i), "product_id": pid})
        rid = latest_renewal(setup, DEMO, member["id"])["id"]
        barrier = threading.Barrier(2)
        codes = []

        def approve():
            client = new_client()
            barrier.wait()
            codes.append(call(client, "POST", f"/api/renewals/{rid}/approve", DEMO)[0])

        threads = [threading.Thread(target=approve) for _ in range(2)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        lines = [x for x in call(setup, "GET", "/api/backup", DEMO)[1]["payments"] if x["renewal_request_id"] == rid]
        total = next(m for m in call(setup, "GET", "/api/dashboard", DEMO)[1]["members"] if m["id"] == member["id"])["pass"]["total_count"]
        outcomes.append((tuple(sorted(codes)), len(lines), total))
    check("같은 재등록 요청을 동시에 두 번 승인해도 한 번만 처리됨(결제 한 줄, 횟수 한 번만 증가)", set(outcomes) == {((200, 404), 1, 20)}, outcomes)


def normalized_sql(sql):
    tokens = re.findall(r"""'(?:''|[^'])*'|--[^\n]*|/\*.*?\*/|"[^"]*"|`[^`]*`|\[[^\]]*\]|\w+|[^\s\w]""", sql or "", re.S)
    return " ".join(t.strip('"`[]') for t in tokens if not t.startswith(("--", "/*")))


def db_shape(conn):
    objects = {(r["type"], r["name"]): normalized_sql(r["sql"]) for r in conn.execute("SELECT type, name, sql FROM sqlite_master")}
    tables = [name for kind, name in objects if kind == "table"]
    columns = {t: [tuple(r) for r in conn.execute(f"PRAGMA table_xinfo({t})")] for t in tables}
    foreign_keys = {t: {(r["table"], r["from"], r["to"], r["on_delete"], r["on_update"]) for r in conn.execute(f"PRAGMA foreign_key_list({t})")} for t in tables}
    return objects, columns, foreign_keys


def query(sql, *args):
    conn = database.get_conn()
    rows = [tuple(r) for r in conn.execute(sql, args)]
    conn.commit()
    conn.close()
    return rows


def refuses_to_start():
    try:
        database.init_db()
    except RuntimeError as e:
        return e
    return None


def baseline_db(name):
    database.DB_PATH = os.path.join(TMP_DIR, name)
    conn = database.get_conn()
    with open(database.load_migrations()[0], encoding="utf-8") as f:
        conn.executescript(f.read())
    conn.execute("INSERT INTO studios (code, name) VALUES ('old-one', '옛 스튜디오')")
    conn.execute("INSERT INTO members (studio_id, name, phone, phone_last4) VALUES (1, '옛 회원', '01000000000', '0000')")
    conn.execute("PRAGMA user_version = 1")
    conn.commit()
    conn.close()


def read_bytes(path):
    with open(path, "rb") as f:
        return f.read()


def pre_migration_copies():
    return sorted(glob.glob(database.DB_PATH + ".pre-migration-v*"))


def saved_members(path):
    conn = sqlite3.connect(path)
    found = conn.execute("PRAGMA user_version").fetchone()[0], [r[0] for r in conn.execute("SELECT name FROM members ORDER BY id")]
    conn.close()
    return found


def frozen_migration_check():
    found = {n: hashlib.sha256(read_bytes(os.path.join(database.MIGRATIONS_DIR, n))).hexdigest()
             for n in os.listdir(database.MIGRATIONS_DIR) if n.endswith(".sql")}
    check("마이그레이션 파일은 MIGRATION_HASHES에 적힌 그대로다(새 파일은 목록에 더하고 옛 파일은 고치지 않는다)", found == MIGRATION_HASHES, found)


def migration_checks():
    scenario_db, real_dir = database.DB_PATH, database.MIGRATIONS_DIR
    try:
        baseline_db("upgraded.db")
        database.init_db()
        conn = database.get_conn()
        upgraded = db_shape(conn), conn.execute("PRAGMA user_version").fetchone()[0]
        conn.close()
        database.DB_PATH = os.path.join(TMP_DIR, "fresh.db")
        database.init_db()
        conn = database.get_conn()
        fresh = db_shape(conn), conn.execute("PRAGMA user_version").fetchone()[0]
        conn.close()
        check("0001부터 마이그레이션한 DB와 schema_sqlite.sql로 만든 새 DB는 모양과 버전이 같다", upgraded == fresh, (upgraded, fresh))

        baseline_db("v2.db")
        conn = database.get_conn()
        with open(database.load_migrations()[1], encoding="utf-8") as f:
            conn.executescript(f.read())
        conn.execute("INSERT INTO classes (studio_id, title, weekdays, start_time) VALUES (1, '옛 수업', '1', '10:00')")
        conn.execute("INSERT INTO trial_bookings (studio_id, class_id, target_date, name, phone, requested_at) VALUES (1, 1, '2026-01-01', '옛 체험', '01000000000', '2026-01-01T00:00:00')")
        conn.execute("PRAGMA user_version = 2")
        conn.commit()
        conn.close()
        database.init_db()
        kept = (query("PRAGMA user_version"), query("SELECT name, terms_agreed_at, legal_version, cash_receipt_enabled FROM studios"),
                query("SELECT name, health_agreed, agreed_at, legal_version FROM members"),
                query("SELECT name, health_agreed, agreed_at, legal_version FROM trial_bookings"))
        check("버전 2 DB는 6으로 올라가고 기존 행은 동의 기록 없이, 현금영수증 발급 관리는 사용으로 남는다",
              kept == ([(6,)], [("옛 스튜디오", None, "", 1)], [("옛 회원", 0, None, "")], [("옛 체험", 0, None, "")]), kept)

        fake = os.path.join(TMP_DIR, "migrations")
        os.mkdir(fake)
        shutil.copy(database.load_migrations()[0], fake)
        database.MIGRATIONS_DIR = fake
        second = os.path.join(fake, "0002_fake.sql")

        def write_second(sql):
            with open(second, "w", encoding="utf-8") as f:
                f.write(sql)

        write_second("ALTER TABLE studios ADD COLUMN added TEXT NOT NULL DEFAULT 'x';")
        baseline_db("v1.db")
        database.init_db()
        database.init_db()
        copies = pre_migration_copies()
        kept = query("SELECT s.name, s.added, m.name FROM studios s JOIN members m ON m.studio_id = s.id")
        check("기존 DB에 새 마이그레이션 적용: 데이터 보존, 버전 2, 적용 전 백업(0600, 이름에 버전·시각) 생성",
              kept == [("옛 스튜디오", "x", "옛 회원")] and query("PRAGMA user_version") == [(2,)]
              and len(copies) == 1 and re.fullmatch(re.escape(database.DB_PATH) + r"\.pre-migration-v1\.\d{8}-\d{6}", copies[0])
              and saved_members(copies[0]) == (1, ["옛 회원"]) and os.stat(copies[0]).st_mode & 0o777 == 0o600, (kept, copies))
        conn = database.get_conn()
        late = database.backup_before_migration(conn, 1)
        conn.close()
        check("사본의 버전이 기대와 다르면(다른 프로세스가 먼저 올림) 새 사본을 남기지 않는다",
              late is None and pre_migration_copies() == copies and not glob.glob(database.DB_PATH + "*.tmp"), (late, pre_migration_copies()))

        outcomes = []
        for name, broken_sql in (("syntax.db", "SELECT * FROM no_such_table;"),
                                 ("fk.db", "INSERT INTO members (studio_id, name, phone, phone_last4) VALUES (999, 'x', '0', '0');")):
            write_second(f"ALTER TABLE studios ADD COLUMN doomed TEXT;\n{broken_sql}")
            baseline_db(name)
            error = refuses_to_start()
            copies = pre_migration_copies()
            outcomes.append((
                isinstance(error and error.__cause__, sqlite3.Error) and len(copies) == 1 and copies[0] in str(error),
                query("PRAGMA user_version"), query("SELECT COUNT(*) FROM members"),
                "doomed" in [r[1] for r in query("PRAGMA table_info(studios)")],
            ))
        check("중간에 실패하거나 FK를 깨는 마이그레이션은 RuntimeError이고 DB는 버전 1 그대로(부분 반영 없음)",
              outcomes == [(True, [(1,)], [(1,)], False)] * 2, outcomes)

        write_second("SELECT * FROM no_such_table;")
        baseline_db("restarts.db")
        errors = [str(refuses_to_start()) for _ in range(3)]
        first = pre_migration_copies()
        check("실패하는 마이그레이션으로 재시작을 되풀이해도 사본은 하나이고 오류는 그 사본을 가리킨다",
              len(first) == 1 and all(first[0] in e for e in errors), (first, errors))
        query("INSERT INTO members (studio_id, name, phone, phone_last4) VALUES (1, '더한 회원', '01000000001', '0001')")
        errors = [str(refuses_to_start()) for _ in range(2)]
        copies = pre_migration_copies()
        check("데이터를 더한 뒤 다시 올리면 그 데이터가 든 새 사본이 생기고 오류는 새 사본을 가리킨다(옛 사본은 그대로)",
              len(copies) == 2 and copies[0] == first[0] and all(copies[1] in e for e in errors)
              and [saved_members(c) for c in copies] == [(1, ["옛 회원"]), (1, ["옛 회원", "더한 회원"])], (copies, errors))

        write_second("""
            CREATE TRIGGER fake_trigger AFTER INSERT ON studios BEGIN SELECT 1; END;
            ALTER TABLE studios ADD COLUMN added TEXT; -- 끝 주석""")
        baseline_db("trigger.db")
        error = refuses_to_start()
        accepted = error, query("PRAGMA user_version")
        outcomes = []
        add = "ALTER TABLE studios ADD COLUMN doomed TEXT;\n"
        for n, sql in enumerate((add + "COMMIT;\nSELECT * FROM no_such_table;", add + "COMMIT;", add + "END;", add + "ROLLBACK;",
                                 add + "SAVEPOINT s;\nROLLBACK TO s;\nRELEASE s;", add + "PRAGMA user_version = 2;", add + "/* 안 닫힘", add + "SELECT 1", "")):
            write_second(sql)
            baseline_db(f"refused-{n}.db")
            older = database.DB_PATH + ".pre-migration-v1.20000101-000000"
            with open(older, "wb") as f:
                f.write(b"first backup")
            error = refuses_to_start()
            copies = pre_migration_copies()
            outcomes.append((
                "버전 1 그대로" in str(error), query("PRAGMA user_version"),
                "doomed" in [r[1] for r in query("PRAGMA table_info(studios)")], read_bytes(older),
                len(copies) == 2 and (copies[-1] in str(error) or "닫히지 않았습니다" in str(error)),
            ))
        check("마이그레이션 파일의 COMMIT·END·ROLLBACK·SAVEPOINT·버전 변경·덜 닫힌 끝은 거부(DB·버전 그대로, 옛 사본은 두고 새 사본을 안내), 트리거와 끝 주석은 통과",
              accepted == (None, [(2,)]) and outcomes == [(True, [(1,)], False, b"first backup", True)] * 9, (accepted, outcomes))

        write_second("ALTER TABLE studios ADD COLUMN added TEXT;")
        baseline_db("locked.db")
        holder = database.get_conn()
        holder.execute("BEGIN IMMEDIATE")
        conn = sqlite3.connect(database.DB_PATH, timeout=0.1, isolation_level=None)
        try:
            database.apply_migration(conn, 2, second, "unused")
            message = ""
        except RuntimeError as e:
            message = str(e)
        conn.close()
        holder.close()
        check("다른 프로세스가 DB를 쓰고 있으면 되돌렸다고 하지 않고 시작하지 못했다고 알린다",
              "시작하지 못했습니다" in message and "되돌렸습니다" not in message and query("PRAGMA user_version") == [(1,)], message)

        write_second("SELECT * FROM no_such_table;")
        baseline_db("unsaved.db")
        conn = sqlite3.connect(database.DB_PATH, isolation_level=None)
        try:
            database.apply_migration(conn, 2, second, None)
            message = ""
        except RuntimeError as e:
            message = str(e)
        conn.close()
        check("적용 전 백업이 없으면 실패 메시지에 백업 문장이 없다", "되돌렸습니다" in message and "백업" not in message, message)

        write_second("UPDATE studios SET name = name || '!';")
        baseline_db("twice.db")
        database.init_db()
        conn = database.get_conn()
        conn.isolation_level = None
        skipped = []
        for sql in ("UPDATE studios SET name = name || '!';", "ALTER TABLE studios ADD COLUMN phone TEXT;"):
            write_second(sql)
            try:
                database.apply_migration(conn, 2, second, "unused")
                skipped.append(conn.in_transaction)
            except RuntimeError as e:
                skipped.append(str(e))
        conn.close()
        check("다른 프로세스가 이미 올린 번호는 다시 적용하지 않고 건너뛴다(데이터 변경·DDL 모두)",
              skipped == [False, False] and query("SELECT name FROM studios") == [("옛 스튜디오!",)], (skipped, query("SELECT name FROM studios")))

        baseline_db("rebuild.db")
        query("INSERT INTO studios (code, name) VALUES ('gone', '지운 번호')")
        query("DELETE FROM studios WHERE code = 'gone'")
        table = query("SELECT sql FROM sqlite_master WHERE name = 'studios'")[0][0].replace("CREATE TABLE studios", "CREATE TABLE studios_new", 1)
        index = query("SELECT sql FROM sqlite_master WHERE name = 'idx_studios_owner_email'")[0][0]
        write_second(f"""
            {table};
            INSERT INTO studios_new SELECT * FROM studios;
            INSERT INTO sqlite_sequence(name,seq) SELECT 'studios_new',0 WHERE NOT EXISTS(SELECT 1 FROM sqlite_sequence WHERE name='studios_new');
            UPDATE sqlite_sequence SET seq=(SELECT seq FROM sqlite_sequence WHERE name='studios') WHERE name='studios_new';
            DROP TABLE studios;
            ALTER TABLE studios_new RENAME TO studios;
            {index};
        """)
        database.init_db()
        rebuilt = query("SELECT s.name, m.name FROM studios s JOIN members m ON m.studio_id = s.id"), query("SELECT seq FROM sqlite_sequence WHERE name = 'studios'")
        check("참조되는 테이블을 다시 만드는 마이그레이션 뒤에도 참조 행과 AUTOINCREMENT 번호가 남는다",
              rebuilt == ([("옛 스튜디오", "옛 회원")], [(2,)]), rebuilt)

        os.remove(second)
        baseline_db("versions.db")
        refused = []
        for version in (0, 2):
            query(f"PRAGMA user_version = {version}")
            refused.append(bool(refuses_to_start()) and query("PRAGMA user_version") == [(version,)])
        query("PRAGMA user_version = 1")
        with open(os.path.join(fake, "0003_gap.sql"), "w", encoding="utf-8") as f:
            f.write("SELECT 1;")
        refused.append(bool(refuses_to_start()))
        check("버전이 0이거나 코드보다 큰 기존 DB, 번호가 빠진 마이그레이션 폴더는 시작을 거부한다", refused == [True] * 3, refused)
    finally:
        database.DB_PATH, database.MIGRATIONS_DIR = scenario_db, real_dir


def backup_restore_check():
    scenario_db = database.DB_PATH
    try:
        database.DB_PATH = os.path.join(TMP_DIR, "live.db")
        database.init_db()
        folder = os.path.join(TMP_DIR, "backups")
        os.mkdir(folder)
        for name in ("goyo-20000101-000000.db", "goyo-20000102-000000.db"):
            open(os.path.join(folder, name), "w").close()
        names = lambda: [r[0] for r in query("SELECT name FROM studios ORDER BY id")]
        query("INSERT INTO studios (code, name) VALUES ('bk', '백업 시점')")
        made = run_manage("backup", folder, "--keep", "2")[0]
        files = sorted(os.listdir(folder))
        copy = os.path.join(folder, files[-1])
        mode = os.stat(copy).st_mode & 0o777
        query("UPDATE studios SET name = '바뀐 뒤'")
        holder = database.get_conn()
        holder.execute("BEGIN IMMEDIATE")
        code, out = run_manage("restore", copy, "--yes")
        holder.close()
        busy = code, "쓰는 중" in out, names(), os.path.exists(database.DB_PATH + ".before-restore")
        dry = run_manage("restore", copy)[0], names()
        done = run_manage("restore", copy, "--yes")[0], names(), query("PRAGMA journal_mode")
        undone = run_manage("restore", database.DB_PATH + ".before-restore", "--yes")[0], names()
        broken = os.path.join(TMP_DIR, "broken.db")
        with open(broken, "wb") as f:
            f.write(b"not a database" * 100)
        rejected = run_manage("restore", broken, "--yes")[0], names()
        check("백업(0600, --keep만큼만 남김) → 변경 → 복원하면 백업 시점, --yes 없이는 그대로, 복원 전 DB로 되돌릴 수 있고 깨진 파일은 거부",
              made == 0 and len(files) == 2 and files[0] == "goyo-20000102-000000.db" and mode == 0o600 and dry == (0, ["바뀐 뒤"])
              and done == (0, ["백업 시점"], [("wal",)]) and undone == (0, ["바뀐 뒤"]) and rejected == (1, ["바뀐 뒤"])
              and busy == (1, True, ["바뀐 뒤"], False),
              (made, files, oct(mode), dry, done, undone, rejected, busy))
    finally:
        database.DB_PATH = scenario_db


def backup_guard_check():
    scenario_db, real_dir = database.DB_PATH, database.MIGRATIONS_DIR
    try:
        folder = os.path.join(TMP_DIR, "guarded")
        database.DB_PATH = os.path.join(TMP_DIR, "missing.db")
        missing = run_manage("backup", folder)[0], os.path.exists(database.DB_PATH), os.path.exists(folder)
        open(database.DB_PATH, "w").close()
        empty = run_manage("backup", folder)[0], os.path.exists(folder)
        database.init_db()
        os.makedirs(folder, exist_ok=True)
        open(os.path.join(folder, "goyo-manual.db"), "w").close()
        open(os.path.join(folder, "goyo-20000101-000000.db"), "w").close()
        code, out = run_manage("backup", folder, "--keep", "1")
        made = out.split(": ", 1)[-1].strip()
        check("DB가 없거나 비어 있으면 backup은 아무것도 만들지 않고 실패하고, 정리는 goyo-날짜-시각.db만 지운다",
              missing == (1, False, False) and empty == (1, False) and code == 0
              and sorted(os.listdir(folder)) == sorted(["goyo-manual.db", os.path.basename(made)]),
              (missing, empty, code, os.listdir(folder)))

        fake = os.path.join(TMP_DIR, "restore-migrations")
        os.mkdir(fake)
        shutil.copy(database.load_migrations()[0], fake)
        database.MIGRATIONS_DIR = fake
        second = os.path.join(fake, "0002_fake.sql")

        def write_second(sql):
            with open(second, "w", encoding="utf-8") as f:
                f.write(sql)

        baseline_db("old.db")
        old = database.DB_PATH
        other = os.path.join(TMP_DIR, "other.db")
        conn = sqlite3.connect(other)
        conn.executescript("CREATE TABLE notes (body TEXT); PRAGMA user_version = 1;")
        conn.close()
        write_second("ALTER TABLE studios ADD COLUMN added TEXT;")
        database.DB_PATH = os.path.join(TMP_DIR, "current.db")
        database.init_db()
        query("INSERT INTO studios (code, name) VALUES ('now', '지금 것')")
        before = database.DB_PATH + ".before-restore"

        def state(path):
            conn = sqlite3.connect(path)
            found = [r[0] for r in conn.execute("SELECT name FROM studios")], conn.execute("PRAGMA user_version").fetchone()[0]
            conn.close()
            return found

        foreign = run_manage("restore", other, "--yes")[0], state(database.DB_PATH), os.path.exists(before)
        newer = os.path.join(TMP_DIR, "newer.db")
        shutil.copy(old, newer)
        conn = sqlite3.connect(newer)
        conn.execute("PRAGMA user_version = 99")
        conn.close()
        code, out = run_manage("restore", newer, "--yes")
        check("코드보다 높은 버전의 파일은 복원 거부, DB는 그대로",
              code == 1 and "파일 버전(99)" in out and state(database.DB_PATH) == (["지금 것"], 2) and not os.path.exists(before), (code, out))
        earlier = database.DB_PATH + ".pre-migration-v1.20000101-000000"
        with open(earlier, "wb") as f:
            f.write(b"earlier copy")
        write_second("SELECT * FROM no_such_table;")
        failed = []
        for _ in range(2):
            code, out = run_manage("restore", old, "--yes")
            failed.append((code, "no_such_table" in out and f"{database.DB_PATH}.pre-migration" not in out, state(database.DB_PATH), state(before)))
        check("복원 뒤 마이그레이션이 실패하면 이번에 생긴 사전 백업만 지우고 전부터 있던 사본은 둔다",
              pre_migration_copies() == [earlier] and read_bytes(earlier) == b"earlier copy", pre_migration_copies())
        plain = database.DB_PATH
        database.DB_PATH = f"{TMP_DIR}//current.db"
        code, out = run_manage("restore", old, "--yes")
        database.DB_PATH = plain
        check("DB 경로에 //가 있어도 지운 사전 백업의 경로를 안내하지 않는다",
              code == 1 and "사전 백업은 지웠어요" in out and ".pre-migration-v" not in out and pre_migration_copies() == [earlier], out)
        write_second("ALTER TABLE studios ADD COLUMN added TEXT;")
        upgraded = run_manage("restore", old, "--yes")[0], state(database.DB_PATH), state(before)
        current = (["지금 것"], 2)
        check("고요 DB가 아닌 파일은 복원 거부, 복원 뒤 마이그레이션이 실패하면 복원 전으로 되돌리고 .before-restore도 보존(반복해도 같음), 옛 버전 파일은 올려서 복원",
              foreign == (1, current, False) and failed == [(1, True, current, current)] * 2 and upgraded == (0, (["옛 스튜디오"], 2), current),
              (foreign, failed, upgraded))

        database.DB_PATH = os.path.join(TMP_DIR, "nothing.db")
        write_second("SELECT * FROM no_such_table;")
        code = run_manage("restore", old, "--yes")[0]
        check("DB가 없던 자리에 복원하다 실패하면 만들어진 DB와 사전 백업을 남기지 않는다",
              code == 1 and not os.path.exists(database.DB_PATH) and not pre_migration_copies(), (code, pre_migration_copies()))
    finally:
        database.DB_PATH, database.MIGRATIONS_DIR = scenario_db, real_dir


def wal_purge_check():
    scenario_db = database.DB_PATH
    try:
        database.DB_PATH = os.path.join(TMP_DIR, "wal.db")
        database.init_db()
        # 연결이 하나라도 열려 있어야 서버가 떠 있을 때처럼 WAL 파일이 남는다
        holder = database.get_conn()
        marker = "지워질입금자표식".encode()

        def on_disk():
            found = []
            for path in (database.DB_PATH, database.DB_PATH + "-wal"):
                with open(path, "rb") as f:
                    found.append(marker in f.read())
            return found

        query("INSERT INTO studios (code, name) VALUES ('wal', '흔적')")
        query("INSERT INTO members (studio_id, name, phone, phone_last4, register_paid_at, register_depositor) VALUES (1, '회원', '01000000000', '0000', '2000-01-01T00:00:00', ?)", marker.decode())
        mode = holder.execute("PRAGMA journal_mode").fetchone()[0]
        before = on_disk()
        code = run_manage("purge")[0]
        after = on_disk()
        holder.close()
        check("WAL 모드이고 purge 뒤에는 지운 값이 DB 파일과 -wal 파일 어디에도 남지 않는다",
              mode == "wal" and any(before) and code == 0 and after == [False, False], (mode, before, code, after))

        wal = database.DB_PATH + "-wal"
        holder = database.get_conn()
        holder.execute("SELECT COUNT(*) FROM studios").fetchone()
        query("INSERT INTO studios (code, name) VALUES ('doomed', '삭제될 곳')")
        size = os.path.getsize(wal)
        deleted = run_manage("delete-studio", "doomed", "--yes")[0], os.path.getsize(wal)
        check("delete-studio 뒤에도 WAL 파일이 비워진다", size > 0 and deleted == (0, 0), (size, deleted))

        holder.execute("BEGIN")
        holder.execute("SELECT COUNT(*) FROM studios").fetchone()
        query("UPDATE studios SET name = '읽는 중에 바뀜'")
        code, out = run_manage("purge")
        holder.close()
        check("읽는 연결 때문에 WAL을 못 비우면 purge는 알리고 종료 코드 1", code == 1 and "WAL 파일을 비우지 못했어요" in out, (code, out))
    finally:
        database.DB_PATH = scenario_db


def run_manage(*argv):
    out = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
        code = manage.main(list(argv))
    return code, out.getvalue()


def studio_status_check():
    goyo.SIGNUP_LOG.clear()
    cp, st, _ = create_studio("pending-yoga", "펜딩요가")
    call(cp, "POST", "/api/studio", "pending-yoga", {"current_password": "pass-1234-ok", "bank_name": "국민", "bank_account": "12345678901", "bank_holder": "홍길동", "kakaopay_url": "https://qr.kakaopay.com/abc"})
    anon = new_client()

    _, products = call(anon, "GET", "/api/public/products", "pending-yoga")
    visitors = iter(range(1000, 2000))

    def exposure():
        found = call(anon, "GET", "/api/studios/search?q=펜딩")[1]["studios"]
        pub = call(anon, "GET", "/api/public/studio", "pending-yoga")[1]
        n = next(visitors)
        _, member = call(cp, "POST", "/api/members", "pending-yoga", {"name": f"방문{n}", "phone": f"010-5555-{n}", "pass_type": "BOTH", "total_count": 10})
        renewal = call(anon, "POST", "/api/renewals", "pending-yoga", {"member_id": member["id"], "phone_last4": str(n), "product_id": products[0]["id"], "payment_method": "TRANSFER"})[1]
        return {
            "in_search": bool(found), "verified": pub["verified"],
            "payee_in_public": bool(pub["bank_account"] or pub["bank_info"] or pub["kakaopay_url"]),
            "toss_in_renewal": bool(renewal.get("toss_deeplink")),
            "private_fields": {"owner_email", "owner_phone", "verify_channel", "status"} & set(pub),
        }

    closed = dict(in_search=False, verified=False, payee_in_public=False, toss_in_renewal=False, private_fields=set())
    open_ = dict(in_search=True, verified=True, payee_in_public=True, toss_in_renewal=True, private_fields=set())
    initial = tuple(database.get_conn().execute("SELECT status FROM studios WHERE code='pending-yoga'").fetchone())
    before = exposure()
    run_manage("approve", "pending-yoga"); opened = exposure()
    run_manage("suspend", "pending-yoga"); suspended = exposure()
    own = call(cp, "GET", "/api/studio", "pending-yoga")[1]
    check("새 스튜디오는 PENDING으로 시작해 검색·공개 응답 계좌·재등록 토스 링크가 닫히고 approve 뒤 열리며 suspend 뒤 다시 닫힌다(강사 응답엔 status, 공개엔 원문 없음)",
          st == 201 and initial == ("PENDING",) and before == closed and opened == open_ and suspended == closed and own["status"] == "SUSPENDED",
          (st, initial, before, opened, suspended, own.get("status")))

    goyo.SIGNUP_LOG.clear()
    base = {"name": "검사", "password": "pass-1234-ok", "owner_email": email_of("chk"), **OWNER}
    bodies = [
        {**base, "code": "chk-a", "owner_phone": "02-123-4567"}, {**base, "code": "chk-b", "owner_phone": ""},
        {**base, "code": "chk-c", "verify_channels": ["http://instagram.com/x"]}, {**base, "code": "chk-d", "verify_channels": ["https://x.kr/" + "a" * 300]},
        {**base, "code": "chk-e", "verify_channels": "https://x.kr/a"}, {**base, "code": "chk-f", "verify_channels": ["https://x.kr/a"] * 7},
        {**base, "code": "chk-g", "verify_channels": ["https://x.kr/\u202egpj"]},
        {**{k: v for k, v in base.items() if k != "owner_email"}, "code": "chk-h"}, {**base, "code": "chk-i", "owner_email": "no-at-sign.example.com"},
        {**base, "code": "chk-k", "owner_email": "a@b.com."}, {**base, "code": "chk-l", "owner_email": "a\u3164@b.com"},
    ]
    bad = [call(new_client(), "POST", "/api/studios", body=b)[0] for b in bodies]
    conn = database.get_conn(); made = conn.execute("SELECT COUNT(*) FROM studios WHERE code LIKE 'chk-%'").fetchone()[0]
    saved = conn.execute("SELECT owner_phone FROM studios WHERE code='pending-yoga'").fetchone(); conn.close()
    links = ["https://www.instagram.com/goyo_studio", "https://naver.me/abc123"]
    none_body = {k: v for k, v in base.items() if k != "verify_channels"}
    good = [call(new_client(), "POST", "/api/studios", body=b)[0] for b in ({**none_body, "code": "chk-none"}, {**base, "code": "chk-two", "verify_channels": links, "owner_email": " Chk-Two@Example.COM "})]
    counted = lambda: sum(map(len, goyo.SIGNUP_LOG.values()))
    n0 = counted()
    taken = call(new_client(), "POST", "/api/studios", body={**base, "code": "chk-j", "owner_email": email_of("CHK-TWO")})[0]
    n1 = counted()
    used_code = [call(new_client(), "POST", "/api/studios", body={**base, "code": "chk-two", "owner_email": email_of(x)}) for x in ("chk-unused", "chk-two")]
    added = n1 - n0, counted() - n1
    conn = database.get_conn(); stored = [r[0] for r in conn.execute("SELECT verify_channel FROM studios WHERE code IN ('chk-none', 'chk-two') ORDER BY code")]
    stored_email = conn.execute("SELECT owner_email FROM studios WHERE code='chk-two'").fetchone()[0]; conn.close()
    check("개설 입력 검사: 휴대폰·공개 채널·이메일이 틀리면 400이고 스튜디오가 생기지 않으며, 채널은 없거나 여러 개여도 되고, 휴대폰은 숫자만·이메일은 소문자로 저장하며 이미 쓰는 이메일은 409, 이미 쓰는 코드는 이메일 가입 여부와 무관하게 같은 409, 개설 한도에는 이메일 409만 한 번 셈",
          bad == [400] * 11 and made == 0 and tuple(saved) == ("01012345678",) and good == [201, 201] and stored == ["", "\n".join(links)]
          and stored_email == email_of("chk-two") and taken == 409 and used_code[0] == used_code[1] and used_code[0][0] == 409 and added == (1, 0),
          (bad, made, tuple(saved), good, stored, stored_email, taken, used_code, added))

    login = lambda pw, email=email_of("pending-yoga"): call(new_client(), "POST", "/api/auth/login", body={"email": email, "password": pw})[0]
    code, out = run_manage("reset-password", "pending-yoga")
    temp = out.rsplit(": ", 1)[-1].strip()
    demo = run_manage("reset-password", DEMO)[0], run_manage("suspend", DEMO)[0]
    missing = run_manage("approve", "no-such-code")[0]
    reset_logins = login("pass-1234-ok"), login(temp)
    changed = run_manage("set-email", "pending-yoga", "Fixed@Example.com")[0]
    email_logins = login(temp), login(temp, "fixed@example.com")
    check("reset-password: 옛 비밀번호 로그인 실패·옛 세션 401·임시 비밀번호 로그인 성공, 데모·없는 코드는 종료 코드 1, set-email 뒤에는 새 이메일로만 로그인",
          code == 0 and reset_logins == (401, 200) and call(cp, "GET", "/api/studio", "pending-yoga")[0] == 401 and demo == (1, 1) and missing == 1
          and changed == 0 and email_logins == (401, 200),
          (code, reset_logins, demo, missing, changed, email_logins))


def closed_studio_check():
    goyo.SIGNUP_LOG.clear()
    cc, _, _ = create_studio("closed-yoga", "닫힌요가")
    anon = new_client()
    cls = call(cc, "POST", "/api/classes", "closed-yoga", {"title": "체험반", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00", "capacity": 3, "trial_price": 20000})[1]["id"]
    _, member = call(cc, "POST", "/api/members", "closed-yoga", {"name": "기존회원", "phone": "010-4040-5050", "pass_type": "BOTH", "total_count": 10})
    call(cc, "POST", "/api/studio", "closed-yoga", {"current_password": "pass-1234-ok", "bank_name": "국민", "bank_account": "12345678901", "bank_holder": "홍길동", "kakaopay_url": "https://qr.kakaopay.com/abc"})
    target = (today_kst() + timedelta(days=3)).isoformat()
    counts = lambda: tuple(database.get_conn().execute(f"SELECT COUNT(*) FROM {t} WHERE studio_id=(SELECT id FROM studios WHERE code='closed-yoga')").fetchone()[0] for t in ("members", "trial_bookings"))
    attempt = lambda: (call(anon, "POST", "/api/register", "closed-yoga", {"name": "신규", "phone": "010-4141-5151", "privacy_agreed": True, "liability_agreed": True})[0],
                       call(anon, "POST", "/api/trials", "closed-yoga", {"name": "체험", "phone": "010-4242-5252", "class_id": cls, "target_date": target, "privacy_agreed": True, "liability_agreed": True})[0])
    base = counts()
    pending = attempt(), counts() == base
    guide = lambda: call(anon, "POST", "/api/trials/lookup", "closed-yoga", {"phone": "010-4242-5252"})[1]["payment_guide"]
    payee_open = lambda g: bool(g["bank_account"] and g["toss_deeplink"] and g["kakaopay_url"])
    payee_shown = lambda g: bool(g["bank_info"] or g["bank_name"] or g["bank_account"] or g["bank_holder"] or g["toss_deeplink"] or g["kakaopay_url"])
    run_manage("approve", "closed-yoga"); opened = attempt()
    guide_open = guide()
    run_manage("suspend", "closed-yoga")
    guide_closed = guide()
    suspended = attempt()
    visit = call(anon, "POST", "/api/checkin", "closed-yoga", {"member_id": member["id"], "phone_last4": "5050", "class_id": None, "class_id_explicit": True})[0]
    check("확인 전·정지 스튜디오는 등록 카드·체험 신청이 403이고 행이 생기지 않으며, 승인 뒤 201, 정지 중에도 기존 회원 출석은 된다",
          pending == ((403, 403), True) and opened == (201, 201) and suspended == (403, 403) and counts() == (base[0] + 1, base[1] + 1) and visit == 200
          and payee_open(guide_open) and not payee_shown(guide_closed),
          (pending, opened, suspended, counts(), visit, guide_open, guide_closed))


def owner_protection_check(demo_client):
    pw = "pass-1234-ok"
    goyo.SIGNUP_LOG.clear()
    cg, _, _ = create_studio("pay-guard", "계좌보호")
    bank = lambda: tuple(database.get_conn().execute("SELECT bank_name, bank_account, bank_holder FROM studios WHERE code='pay-guard'").fetchone())
    mine = {"bank_name": "국민", "bank_account": "12345678901", "bank_holder": "홍길동"}
    none = call(cg, "POST", "/api/studio", "pay-guard", mine)
    wrong = call(cg, "POST", "/api/studio", "pay-guard", {**mine, "current_password": "nope-nope"})
    unchanged = bank() == ("", "", "")
    right = call(cg, "POST", "/api/studio", "pay-guard", {**mine, "current_password": pw})[0]
    same = call(cg, "POST", "/api/studio", "pay-guard", mine)[0]
    other = call(cg, "POST", "/api/studio", "pay-guard", {"remind_days": 5})[0]
    no_holder = call(cg, "POST", "/api/studio", "pay-guard", {"bank_account": "99999999999", "bank_holder": "", "current_password": pw})[0]
    demo = call(demo_client, "POST", "/api/studio", DEMO, {"bank_name": "국민", "bank_account": "12345678901", "bank_holder": "김고요"})[0]
    check("계좌 변경은 현재 비밀번호 필요(없음·틀림 403 PASSWORD_REQUIRED·저장 안 됨), 맞거나 값이 같거나 무관한 설정이면 통과, 예금주 없는 계좌 400, 데모 예외",
          (none[0], none[1].get("code"), wrong[0], unchanged, right, same, other, no_holder, demo, bank()) == (403, "PASSWORD_REQUIRED", 403, True, 200, 200, 200, 400, 200, ("국민", "12345678901", "홍길동")),
          (none, wrong, unchanged, right, same, other, no_holder, demo, bank()))

    def login(code, password, n):
        return new_client().post("/api/auth/login", json={"email": email_of(code), "password": password}, environ_overrides={"REMOTE_ADDR": f"10.1.0.{n}"}).status_code

    goyo.SIGNUP_LOG.clear()
    create_studio("lock-a", "잠금에이"); create_studio("lock-b", "잠금비")
    cc, _, _ = create_studio("lock-c", "잠금씨")
    device_cookie = lambda code: f"goyo_dev_{goyo.load_studio_by_code(code)['id']}"
    cc.delete_cookie(device_cookie("lock-c"))
    goyo.LOGIN_FAILS.clear()
    fails = [login("lock-a", "wrong-password", n) for n in range(5)]
    locked = login("lock-a", pw, 99)
    other_ok = login("lock-b", pw, 99)
    for n in range(3):
        login("lock-c", "wrong-password", n)
    bank_wrong = call(cc, "POST", "/api/studio", "lock-c", {**mine, "current_password": "nope-nope"})[0]
    pw_wrong = call(cc, "POST", "/api/auth/password", "lock-c", {"current_password": "nope-nope", "new_password": "brand-new-pass"})[0]
    paths = (login("lock-c", pw, 99), call(cc, "POST", "/api/studio", "lock-c", {**mine, "current_password": pw})[0],
             call(cc, "POST", "/api/auth/password", "lock-c", {"current_password": pw, "new_password": "brand-new-pass"})[0], call(cc, "GET", "/api/dashboard", "lock-c")[0])
    check("로그인 잠금은 이메일 기준(IP를 바꿔도 5회 뒤 429·다른 스튜디오 무관), 계좌 변경·비밀번호 변경의 틀린 비밀번호도 같은 카운터에 더해지고 잠긴 동안 429(로그인된 다른 기능은 유지)",
          fails == [401] * 5 and locked == 429 and other_ok == 200 and (bank_wrong, pw_wrong) == (403, 400) and paths == (429, 429, 429, 200), (fails, locked, other_ok, bank_wrong, pw_wrong, paths))
    goyo.LOGIN_FAILS.clear()

    cap, goyo.LOGIN_FAILS_MAX = goyo.LOGIN_FAILS_MAX, 3
    try:
        for key in ["locked"] * 5 + ["old", "mid", "new"]:
            goyo.note_login_failure(key)
        evicted = sorted(goyo.LOGIN_FAILS)
    finally:
        goyo.LOGIN_FAILS_MAX = cap
    check("잠금 기록이 상한을 넘으면 잠기지 않은 가장 오래된 기록부터 버린다", evicted == ["locked", "mid", "new"], evicted)
    goyo.LOGIN_FAILS.clear()

    devs = {}
    for code in ("dev-a", "dev-b", "dev-c", "dev-d", "dev-e"):
        goyo.SIGNUP_LOG.clear()
        devs[code] = create_studio(code, code)[0]
    goyo.LOGIN_FAILS.clear()
    def trusted(code):
        client = new_client()
        call(client, "POST", "/api/auth/login", body={"email": email_of(code), "password": pw})
        return client
    wrong_login = lambda client, code, n: client.post("/api/auth/login", json={"email": email_of(code), "password": "wrong-password"}, environ_overrides={"REMOTE_ADDR": f"10.2.0.{n}"}).status_code
    for n in range(5):
        wrong_login(new_client(), "dev-a", n)
    stranger = login("dev-a", pw, 90)
    ta = devs["dev-a"]
    a_login = call(ta, "POST", "/api/auth/login", body={"email": email_of("dev-a"), "password": pw})[0]
    a_bank = call(ta, "POST", "/api/studio", "dev-a", {**mine, "current_password": pw})[0]
    a_pw = call(ta, "POST", "/api/auth/password", "dev-a", {"current_password": pw, "new_password": "brand-new-pass"})[0]
    tb = trusted("dev-b")
    b_fails = [wrong_login(tb, "dev-b", n) for n in range(5)]
    b_locked = wrong_login(tb, "dev-b", 6)
    b_stranger = login("dev-b", pw, 91)
    tc = trusted("dev-c")
    old_cookie = tc.get_cookie(device_cookie("dev-c")).value
    call(tc, "POST", "/api/auth/password", "dev-c", {"current_password": pw, "new_password": "brand-new-pass"})
    stale = new_client(); stale.set_cookie(device_cookie("dev-c"), old_cookie)
    for n in range(5):
        wrong_login(stale, "dev-c", n)
    c_stranger = login("dev-c", "brand-new-pass", 92)
    c_keys = [k for k in goyo.LOGIN_FAILS if "dev-c" in str(k)]
    forged = new_client(); forged.set_cookie(device_cookie("dev-d"), "forgednonce.0123456789abcdef")
    for n in range(3):
        wrong_login(forged, "dev-d", n)
    d_keys = [k for k in goyo.LOGIN_FAILS if "dev-d" in str(k)]
    d_counted = goyo.LOGIN_FAILS[email_of("dev-d")][0]
    odd = new_client(); odd.set_cookie(device_cookie("dev-d"), "nonce.서명")
    d_odd = wrong_login(odd, "dev-d", 4)
    call(devs["dev-d"], "POST", "/api/auth/login", body={"email": email_of("dev-d"), "password": pw})
    d_after_trusted = goyo.LOGIN_FAILS.get(email_of("dev-d"), (0,))[0]
    login("dev-d", pw, 93)
    te = devs["dev-e"]
    e_key = (email_of("dev-e"), te.get_cookie(device_cookie("dev-e")).value.split(".")[0])
    e_count = lambda: goyo.LOGIN_FAILS.get(e_key, (0,))[0]
    bad_bank = {**mine, "current_password": "nope-nope"}
    for _ in range(2):
        call(te, "POST", "/api/studio", "dev-e", bad_bank)
    call(te, "POST", "/api/auth/password", "dev-e", {"current_password": "nope-nope", "new_password": "brand-new-pass"})
    e_wrong = e_count()
    call(te, "POST", "/api/studio", "dev-e", {**mine, "current_password": pw})
    e_bank_reset = e_key not in goyo.LOGIN_FAILS
    call(te, "POST", "/api/auth/password", "dev-e", {"current_password": "nope-nope", "new_password": "brand-new-pass"})
    e_pw_wrong = e_count()
    call(te, "POST", "/api/auth/password", "dev-e", {"current_password": pw, "new_password": "brand-new-pass"})
    e_pw_reset = e_key not in goyo.LOGIN_FAILS
    check("기기 쿠키: 쿠키 있는 브라우저는 낯선 브라우저가 잠가도 로그인·계좌 변경·비밀번호 변경이 되고, 자기가 5번 틀리면 그 브라우저만 잠김",
          (stranger, a_login, a_bank, a_pw) == (429, 200, 200, 200) and b_fails == [401] * 5 and b_locked == 429 and b_stranger == 200, (stranger, a_login, a_bank, a_pw, b_fails, b_locked, b_stranger))
    check("기기 쿠키: 비밀번호를 바꾸면 예전 쿠키는 무효라 이메일 카운터로 세고, 서명을 꾸민 쿠키도 이메일 카운터로만 센다(새 키를 만들지 않음). 성공은 자기 카운터만 지우고, 계좌 변경·비밀번호 변경의 틀린 비밀번호도 쿠키 키로 세어졌다가 성공하면 지워진다",
          c_stranger == 429 and c_keys == [email_of("dev-c")] and d_keys == [email_of("dev-d")] and d_counted == 3 and d_odd == 401 and d_after_trusted == 4 and email_of("dev-d") not in goyo.LOGIN_FAILS
          and (e_wrong, e_bank_reset, e_pw_wrong, e_pw_reset) == (3, True, 1, True),
          (c_stranger, c_keys, d_keys, d_counted, d_odd, d_after_trusted, e_wrong, e_bank_reset, e_pw_wrong, e_pw_reset))
    goyo.LOGIN_FAILS.clear()

    goyo.SIGNUP_LOG.clear()
    cr, _, _ = create_studio("rep-yoga", "신고대상")
    anon = new_client()
    report = lambda reason, code="rep-yoga": call(anon, "POST", "/api/public/report", code, {"reason": reason})[0]
    bad = [report("짧음"), report("가" * 301), report(None), report("\x00" * 10)]
    conn = database.get_conn(); none_saved = conn.execute("SELECT COUNT(*) FROM studio_reports").fetchone()[0]; conn.close()
    first = report("광고성 계좌 안내를 보냈어요")
    demo_report = report("데모를 신고합니다", DEMO)
    second, third, fourth = report("두 번째 신고 사유"), report("세 번째 신고 사유"), report("네 번째 신고 사유")
    code, out = run_manage("reports", "rep-yoga")
    lines = out.strip().splitlines()
    leaked = json.dumps(call(cr, "GET", "/api/backup", "rep-yoga")[1]) + json.dumps(call(cr, "GET", "/api/dashboard", "rep-yoga")[1]) + json.dumps(call(cr, "GET", "/api/studio", "rep-yoga")[1])
    check("신고: 입력 검사 400(저장 안 됨)·저장 201·같은 IP 연타 429·데모 403, manage reports는 최근 것부터 출력, 강사 응답·대시보드·백업에는 없음",
          bad == [400] * 4 and none_saved == 0 and (first, second, third, fourth, demo_report) == (201, 201, 201, 429, 403)
          and code == 0 and len(lines) == 3 and "세 번째 신고 사유" in lines[0] and "rep-yoga" in lines[0] and "광고성" in lines[2] and "신고 사유" not in leaked and "studio_reports" not in leaked,
          (bad, none_saved, first, second, third, fourth, demo_report, lines))

    goyo.SIGNUP_LOG.clear()
    create_studio("rep-cap", "신고상한"); create_studio("rep-other", "신고다른곳"); create_studio("rep-purge", "신고정리")
    post = lambda code, i: (goyo.WRITE_LOG.clear(), call(new_client(), "POST", "/api/public/report", code, {"reason": f"상한 확인 신고 {i}"}))[1][0]
    statuses = [post("rep-cap", i) for i in range(11)]
    conn = database.get_conn()
    other_id = conn.execute("SELECT id FROM studios WHERE code='rep-other'").fetchone()[0]
    yesterday = (database.now_kst() - timedelta(days=1)).isoformat(timespec="seconds")
    for i in range(10):
        conn.execute("INSERT INTO studio_reports (studio_id, reason, reported_at) VALUES (?, ?, ?)", (other_id, f"어제 신고 {i}", yesterday))
    conn.commit(); conn.close()
    other = post("rep-other", 0)
    conn = database.get_conn(); stored = conn.execute("SELECT COUNT(*) FROM studio_reports WHERE studio_id=(SELECT id FROM studios WHERE code='rep-cap')").fetchone()[0]; conn.close()
    code, out = run_manage("resolve-reports", "rep-cap")
    conn = database.get_conn(); handled = conn.execute("SELECT COUNT(*) FROM studio_reports WHERE handled_at IS NOT NULL").fetchone()[0]; conn.close()
    listing = run_manage("reports", "rep-cap")[1].splitlines()[0]
    check("신고 하루 상한: 스튜디오당 10건까지 201·11번째 429(행 수 10 그대로)·다른 스튜디오 무관·어제 접수분은 오늘 개수에 안 들어감, resolve-reports가 처리 시각을 찍고 reports가 처리 날짜를 보여 줌",
          statuses == [201] * 10 + [429] and other == 201 and stored == 10 and code == 0 and handled == 10 and "처리 " in listing, (statuses, other, stored, handled, listing))

    ago = lambda days: (database.now_kst() - timedelta(days=days)).isoformat(timespec="seconds")
    conn = database.get_conn()
    sid = conn.execute("SELECT id FROM studios WHERE code='rep-purge'").fetchone()[0]
    for reason, reported, handled_at in (("처리91", 100, 91), ("접수366", 366, None), ("처리89", 100, 89), ("미처리364", 364, None)):
        conn.execute("INSERT INTO studio_reports (studio_id, reason, reported_at, handled_at) VALUES (?, ?, ?, ?)", (sid, reason, ago(reported), ago(handled_at) if handled_at else None))
    conn.commit()
    code, out = run_manage("purge-reports")
    kept = sorted(r[0] for r in conn.execute("SELECT reason FROM studio_reports WHERE studio_id=?", (sid,)))
    conn.close()
    check("purge-reports: 처리 91일·접수 366일 지난 신고만 지우고 처리 89일·미처리 364일은 남김", code == 0 and kept == sorted(["처리89", "미처리364"]), (code, out, kept))


def retention_check():
    goyo.SIGNUP_LOG.clear()
    c, _, _ = create_studio("keep-a", "보관 확인")
    run_manage("approve", "keep-a")
    anon = new_client()
    rows = lambda sql, *args: [tuple(r) for r in database.get_conn().execute(sql, args).fetchall()]
    sid = rows("SELECT id FROM studios WHERE code='keep-a'")[0][0]
    today_iso = today_kst().isoformat()
    cls = call(c, "POST", "/api/classes", "keep-a", {"title": "취소반", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00"})[1]["id"]
    add = lambda name, phone: call(c, "POST", "/api/members", "keep-a", {"name": name, "phone": phone, "total_count": 10})[1]["id"]
    mid, gone = add("이력회원", "010-8181-0001"), add("삭제회원", "010-8181-0002")
    for member in (mid, gone):
        log = call(c, "POST", "/api/attendance/manual", "keep-a", {"date": today_iso, "class_id": cls, "member_id": member})[1]["log_id"]
        call(c, "DELETE", f"/api/attendance/{log}", "keep-a")
    log = call(c, "POST", "/api/attendance/manual", "keep-a", {"date": today_iso, "class_id": cls, "member_id": mid})[1]["log_id"]
    call(c, "PUT", f"/api/members/{mid}", "keep-a", {"remaining_count": 10})
    call(c, "DELETE", f"/api/attendance/{log}", "keep-a")
    call(c, "DELETE", f"/api/members/{gone}", "keep-a")
    history = call(c, "GET", "/api/history?kind=cancellations", "keep-a")[1]["items"]
    backup = call(c, "GET", "/api/backup", "keep-a")[1]["attendance_cancellations"]
    looked = json.dumps(call(anon, "POST", "/api/pass/lookup", "keep-a", {"phone_last4": "0001"})[1])
    check("출석 취소는 이력(수업·날짜·복원 횟수)으로 남아 강사 기록·백업에 나오고 수강생 응답에는 없으며 회원을 삭제하면 함께 지워진다",
          [(x["member_name"], x["class_title"], x["session_date"], x["count_restored"]) for x in history] == [("이력회원", "취소반", today_iso, 0), ("이력회원", "취소반", today_iso, 1)]
          and [x["member_id"] for x in backup] == [mid] * 2 and "cancel" not in looked, (history, backup, looked))

    ago = lambda days: (now_kst() - timedelta(days=days)).isoformat(timespec="seconds")
    pid = call(c, "GET", "/api/public/products", "keep-a")[1][0]["id"]
    call(c, "POST", f"/api/members/{mid}/extend", "keep-a", {"product_id": pid, "payment_method": "CARD"})
    call(c, "POST", f"/api/members/{mid}/pass/cancel", "keep-a", {"refund_amount": 1000, "payment_method": "CASH"})
    conn = database.get_conn()
    conn.execute("UPDATE payments SET paid_at=? WHERE studio_id=? AND kind='REFUND'", (ago(366), sid))
    first, second = [r[0] for r in conn.execute("SELECT id FROM attendance_cancellations WHERE studio_id=? ORDER BY id", (sid,))]
    conn.executemany("UPDATE attendance_cancellations SET cancelled_at=? WHERE id=?", [(ago(366), first), (ago(364), second)])
    for days in (91, 89):
        conn.execute("INSERT INTO members (studio_id, name, phone, phone_last4, register_paid_at, register_depositor) VALUES (?, ?, '01000000000', '0000', ?, '입금인')", (sid, f"카드{days}", ago(days)))
        conn.execute("INSERT INTO renewal_requests (studio_id, member_id, pass_title, depositor_name, requested_at) VALUES (?, ?, ?, '입금인', ?)", (sid, mid, f"요청{days}", ago(days)))
        conn.execute("INSERT INTO trial_bookings (studio_id, class_id, target_date, name, phone, depositor_name, payment_status, status, requested_at, updated_at) VALUES (?, ?, ?, ?, '01000000000', '입금인', 'REFUND_NEEDED', 'CANCELLED', ?, ?)",
                     (sid, cls, today_iso, f"체험{days}", ago(200), ago(days)))
    conn.execute("INSERT INTO renewal_requests (studio_id, member_id, pass_title, depositor_name, status, refund_status, requested_at, confirmed_at) VALUES (?, ?, '최근반려', '입금인', 'REJECTED', 'NEEDED', ?, ?)", (sid, mid, ago(200), ago(1)))
    conn.commit(); conn.close()
    status, out = run_manage("purge")
    restored = call(c, "POST", f"/api/members/{mid}/pass/restore", "keep-a")[0]
    kept = (rows("SELECT name FROM members WHERE studio_id=? AND register_depositor <> ''", sid),
            rows("SELECT pass_title FROM renewal_requests WHERE studio_id=? AND depositor_name <> '' ORDER BY pass_title", sid),
            rows("SELECT name FROM trial_bookings WHERE studio_id=? AND depositor_name <> ''", sid),
            rows("SELECT kind FROM payments WHERE studio_id=?", sid),
            rows("SELECT COUNT(*) FROM attendance_cancellations WHERE studio_id=?", sid))
    check("purge: 1년 지난 결제·취소 이력은 지우고 90일 넘게 방치된 입금자명만 비우며 건수만 출력, 환불 줄이 지워진 취소 수강권도 복원된다",
          status == 0 and kept == ([("카드89",)], [("요청89",), ("최근반려",)], [("체험89",)], [("EXTEND",)], [(1,)]) and restored == 200
          and not any(word in out for word in ("입금인", "카드9", "010")), (kept, out, restored))


def decision_guard_check():
    goyo.SIGNUP_LOG.clear()
    c, _, _ = create_studio("guard-a", "처리 확인")
    run_manage("approve", "guard-a")
    cls = call(c, "POST", "/api/classes", "guard-a", {"title": "체험반", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00"})[1]["id"]
    tid = call(new_client(), "POST", "/api/trials", "guard-a", {"name": "확정전", "phone": "010-8282-0001", "class_id": cls, "target_date": (today_kst() + timedelta(days=1)).isoformat(), "privacy_agreed": True, "liability_agreed": True})[1]["booking"]["id"]
    early = [call(c, "POST", f"/api/trials/{tid}/decision", "guard-a", {"decision": d})[0] for d in ("ATTENDED", "NO_SHOW")]
    state = database.get_conn().execute("SELECT status FROM trial_bookings WHERE id=?", (tid,)).fetchone()[0]
    mid = call(c, "POST", "/api/members", "guard-a", {"name": "보강", "phone": "010-8282-0002"})[1]["id"]
    log = call(c, "POST", "/api/attendance/manual", "guard-a", {"date": today_kst().isoformat(), "class_id": cls, "member_id": mid})[1]["log_id"]
    makeups = [call(c, "POST", f"/api/attendance/{log}/makeup", "guard-a")[0] for _ in range(2)]
    note = database.get_conn().execute("SELECT note FROM attendance_logs WHERE id=?", (log,)).fetchone()[0]
    check("확정 전 체험의 출석·노쇼 처리는 409이고 상태 그대로, 보강 인정은 한 번만(두 번째 409)",
          early == [409, 409] and state == "REQUESTED" and makeups == [200, 409] and note.count("보강 인정") == 1, (early, state, makeups, note))


def consent_check():
    goyo.SIGNUP_LOG.clear()
    body = {"name": "동의 확인", "code": "agree-a", "password": "pass-1234-ok", "owner_email": email_of("agree-a"), **OWNER}
    owner = new_client()
    refused = [call(owner, "POST", "/api/studios", body={**body, "terms_agreed": v})[0] for v in (None, False, "true", 1)]
    made = call(owner, "POST", "/api/studios", body=body)[0]
    agreed_at, version = query("SELECT terms_agreed_at, legal_version FROM studios WHERE code='agree-a'")[0]
    check("개설: 약관에 동의하지 않으면 400, 동의하면 시각과 약관 판 저장, 데모 스튜디오는 빈 값",
          refused == [400] * 4 and made == 201 and agreed_at and version == goyo.LEGAL_VERSION
          and query("SELECT terms_agreed_at, legal_version FROM studios WHERE code=?", DEMO) == [(None, "")], (refused, made, agreed_at, version))
    documents = read_bytes(os.path.join(database.BASE_DIR, "web", "src", "legal", "documents.ts")).decode()
    check("서버의 약관 판은 documents.ts의 LEGAL_VERSION과 같다", f"LEGAL_VERSION = '{goyo.LEGAL_VERSION}'" in documents)

    run_manage("approve", "agree-a")
    anon = new_client()
    cls = call(owner, "POST", "/api/classes", "agree-a", {"title": "체험반", "weekdays": "1,2,3,4,5,6,7", "start_time": "10:00", "capacity": 10})[1]["id"]
    day = (today_kst() + timedelta(days=1)).isoformat()
    card = lambda phone, **extra: call(anon, "POST", "/api/register", "agree-a", {"name": "동의 카드", "phone": phone, "privacy_agreed": True, "liability_agreed": True, **extra})
    trial = lambda phone, **extra: call(anon, "POST", "/api/trials", "agree-a", {"name": "동의 체험", "phone": phone, "class_id": cls, "target_date": day, "privacy_agreed": True, "liability_agreed": True, **extra})
    columns = "health_agreed, agreed_at IS NOT NULL, legal_version, memo"
    for label, send, table in (("등록 카드", card, "members"), ("체험 신청", trial, "trial_bookings")):
        refused = [send("010-3131-0001", memo="무릎"), send("010-3131-0001", memo="무릎", health_agreed=False)]
        typed = [send("010-3131-0001", health_agreed=v)[0] for v in ("true", 1, None)]
        saved = [send("010-3131-0001", memo="무릎", health_agreed=True)[0], send("010-3131-0002")[0]]
        rows = query(f"SELECT {columns} FROM {table} WHERE studio_id=(SELECT id FROM studios WHERE code='agree-a') ORDER BY id")
        check(f"{label}: 건강 정보 동의 없이 메모를 내면 400, health_agreed는 불리언만, 동의 여부·시각·약관 판 저장",
              [(st, data.get("error")) for st, data in refused] == [(400, goyo.HEALTH_CONSENT_MESSAGE)] * 2 and typed == [400] * 3
              and saved == [201, 201] and rows == [(1, 1, goyo.LEGAL_VERSION, "무릎"), (0, 1, goyo.LEGAL_VERSION, "")], (refused, typed, saved, rows))

    st_card, carded = card("010-3131-0003", memo="허리", health_agreed=True)
    st_trial, booked = trial("010-3131-0004", memo="허리", health_agreed=True)
    tid = booked["booking"]["id"]
    who = {"phone": "010-3131-0004"}
    exposed = json.dumps([carded, booked,
                          call(anon, "POST", "/api/trials/lookup", "agree-a", who)[1],
                          call(anon, "POST", f"/api/trials/{tid}/status", "agree-a", who)[1],
                          call(anon, "POST", f"/api/trials/{tid}/paid", "agree-a", who)[1],
                          call(anon, "POST", "/api/pass/lookup", "agree-a", {"phone_last4": "0003"})[1],
                          call(anon, "POST", "/api/checkin", "agree-a", {"member_id": carded["member"]["id"], "phone_last4": "0003"})[1],
                          call(anon, "GET", "/api/public/studio", "agree-a")[1]])
    check("수강생 응답에는 동의 열이 없다", st_card == 201 and st_trial == 201 and "booking" in exposed
          and not any(key in exposed for key in ("health_agreed", "agreed_at", "legal_version")), exposed)

    pid = call(owner, "GET", "/api/public/products", "agree-a")[1][0]["id"]
    call(owner, "POST", f"/api/trials/{tid}/decision", "agree-a", {"decision": "CONFIRMED"})
    converted = call(owner, "POST", f"/api/trials/{tid}/convert", "agree-a", {"product_id": pid, "payment_method": "CARD"})[1]["member"]["id"]
    original = query("SELECT health_agreed, agreed_at, legal_version FROM trial_bookings WHERE id=?", tid)
    check("본 등록 전환은 체험 때의 동의 기록을 옮긴다",
          query("SELECT health_agreed, agreed_at, legal_version FROM members WHERE id=?", converted) == original and original[0][0] == 1, original)

    old = (today_kst() - timedelta(days=366)).isoformat()
    recent = (today_kst() - timedelta(days=365)).isoformat()
    other = trial("010-3131-0005")[1]["booking"]["id"]
    query("UPDATE trial_bookings SET target_date=? WHERE id=?", old, tid)
    query("UPDATE trial_bookings SET target_date=? WHERE id=?", recent, other)
    status, out = run_manage("purge")
    check("purge: 체험일이 1년 지난 신청만 지우고 그 결제 줄과 전환된 회원은 남는다",
          status == 0 and "체험 신청 삭제 1건" in out
          and query("SELECT id FROM trial_bookings WHERE id IN (?, ?)", tid, other) == [(other,)]
          and query("SELECT member_id, kind FROM payments WHERE trial_booking_id=? ORDER BY id", tid) == [(None, "TRIAL"), (converted, "REGISTER")]
          and query("SELECT registered_via FROM members WHERE id=?", converted) == [("TRIAL_CONVERT",)]
          and not query("PRAGMA foreign_key_check"), (status, out))

    members = {m["id"]: m for m in call(owner, "GET", "/api/members", "agree-a")[1]}
    check("강사의 회원 응답에는 health_agreed가 불리언으로 실린다(수강생 응답에는 없음)",
          members[converted].get("health_agreed") is True and {m.get("health_agreed") for m in members.values()} == {True, False}, members)

    drop = lambda client, code, trial_id: call(client, "DELETE", f"/api/trials/{trial_id}", code)[0]
    gone = trial("010-3131-0006", memo="무릎", health_agreed=True)[1]["booking"]["id"]
    stranger, _, _ = create_studio("agree-b", "다른 곳")
    opened = drop(owner, "agree-a", gone)
    call(owner, "POST", f"/api/trials/{gone}/decision", "agree-a", {"decision": "REJECTED"})
    foreign = drop(stranger, "agree-b", gone)
    removed = drop(owner, "agree-a", gone)
    check("체험 신청 삭제: 진행 중이면 409, 다른 스튜디오는 404, 처리가 끝난 신청은 200",
          (opened, foreign, removed) == (409, 404, 200) and not query("SELECT 1 FROM trial_bookings WHERE id=?", gone), (opened, foreign, removed))

    owed = trial("010-3131-0008")[1]["booking"]["id"]
    call(anon, "POST", f"/api/trials/{owed}/paid", "agree-a", {"phone": "010-3131-0008"})
    call(owner, "POST", f"/api/trials/{owed}/decision", "agree-a", {"decision": "REJECTED"})
    past = trial("010-3131-0009")[1]["booking"]["id"]
    call(owner, "POST", f"/api/trials/{past}/decision", "agree-a", {"decision": "CONFIRMED"})
    query("UPDATE trial_bookings SET target_date=? WHERE id=?", today_kst().isoformat(), past)
    today_drop = drop(owner, "agree-a", past)
    query("UPDATE trial_bookings SET target_date=? WHERE id=?", (today_kst() - timedelta(days=1)).isoformat(), past)
    settled = (drop(owner, "agree-a", owed), today_drop, drop(owner, "agree-a", past))
    check("체험 신청 삭제: 환불이 남은 거절 건과 오늘인 확정 건은 409, 체험일이 지난 입금 확인 확정 건은 200", settled == (409, 409, 200), settled)

    linked = trial("010-3131-0007", memo="허리", health_agreed=True)[1]["booking"]["id"]
    call(owner, "POST", f"/api/trials/{linked}/decision", "agree-a", {"decision": "CONFIRMED"})
    member_id = call(owner, "POST", f"/api/trials/{linked}/convert", "agree-a", {"product_id": pid, "payment_method": "CARD"})[1]["member"]["id"]
    deleted = call(owner, "DELETE", f"/api/members/{member_id}", "agree-a")[0]
    check("회원 삭제는 연결된 체험 신청도 지우고 결제 줄은 남긴다",
          deleted == 200 and not query("SELECT 1 FROM trial_bookings WHERE id=?", linked)
          and query("SELECT kind FROM payments WHERE trial_booking_id=? ORDER BY id", linked) == [("TRIAL",), ("REGISTER",)], deleted)

    moved = [(r.status_code, r.headers.get("Location")) for r in (anon.get(path) for path in ("/Terms", "/terms/", "/Privacy/?a=1", "/Support", "/support/"))]
    check("약관·문의 주소의 대문자·끝 슬래시는 /terms·/privacy·/support로 301",
          moved == [(301, "/terms"), (301, "/terms"), (301, "/privacy?a=1"), (301, "/support"), (301, "/support")], moved)


def delete_studio_check():
    goyo.SIGNUP_LOG.clear()
    c, _, _ = create_studio("bye-a", "삭제 대상")
    call(c, "POST", "/api/members", "bye-a", {"name": "삭제될 회원", "phone": "010-8383-0001"})
    upload(c, "bye-a", "STUDIO", b"\xff\xd8\xff0")
    count = lambda table: database.get_conn().execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0]
    tables = ("studios", "members", "passes", "pass_products", "message_templates", "studio_photos")
    before = [count(t) for t in tables]
    dry = run_manage("delete-studio", "bye-a")
    untouched = [count(t) for t in tables] == before
    demo = run_manage("delete-studio", DEMO, "--yes")[0]
    done = run_manage("delete-studio", "bye-a", "--yes")[0]
    removed = [b - count(t) for b, t in zip(before, tables)]
    orphans = database.get_conn().execute("PRAGMA foreign_key_check").fetchall()
    gone = call(c, "GET", "/api/dashboard", "bye-a")[0]
    goyo.SIGNUP_LOG.clear()
    create_studio("bye-a", "같은 코드")
    reused = call(c, "GET", "/api/dashboard", "bye-a")[0]
    check("delete-studio: --yes 없이는 건수만, 데모 거절, --yes면 모든 행 삭제·옛 세션은 같은 코드가 다시 생겨도 401",
          dry[0] == 0 and "members 1" in dry[1] and "삭제될" not in dry[1] and untouched and demo == 1 and done == 0
          and removed == [1, 1, 1, 5, 24, 1] and not orphans and (gone, reused) == (404, 401), (dry, demo, done, removed, gone, reused))


def social_login_check():
    pw = "pass-1234-ok"
    keys = {p: (f"{p}-id", f"{p}-secret") for p in ("kakao", "naver", "google")}
    real = goyo.SOCIAL_KEYS, goyo.OAUTH, goyo.social_redirect, goyo.social_identity
    who = [None]
    issued, states = [], {}

    def fake_identity(provider):
        if isinstance(who[0], Exception):
            raise who[0]
        return who[0]

    def refusal(fn, *args):
        try:
            fn(*args)
        except RuntimeError as e:
            return str(e)

    def fake_redirect(provider, redirect_uri):
        issued.append(f"s{len(issued)}")
        goyo.session[f"_state_{provider}_{issued[-1]}"] = {"data": {}}
        return goyo.redirect(f"https://{provider}.test/authorize?redirect_uri={redirect_uri}&state={issued[-1]}")

    def start(client, provider="kakao", intent="login"):
        location = client.get(f"/api/auth/social/{provider}/start?intent={intent}").headers.get("Location")
        states[client] = parse_qs(urlsplit(location).query).get("state", [""])[0]
        return location

    def finish(client, provider="kakao", query_string="code=c", state=None):
        state = states.get(client, "") if state is None else state
        return client.get(f"/api/auth/social/{provider}/callback?{query_string}&state={state}").headers.get("Location")

    def social(client, identity, provider="kakao", intent="login"):
        who[0] = identity
        start(client, provider, intent)
        return finish(client, provider)

    def session_of(client):
        with client.session_transaction() as s:
            return dict(s)

    def link(client, code, identity, provider="kakao", password=pw):
        status = call(client, "POST", f"/api/auth/social/{provider}/link", code, {"password": password})[0]
        return social(client, identity, provider, "link") if status == 200 else status

    def rows(code):
        return query("SELECT l.provider, l.provider_uid FROM studio_social_links l JOIN studios s ON s.id = l.studio_id WHERE s.code=? ORDER BY l.provider", code)

    def studio(code, name):
        goyo.SIGNUP_LOG.clear()
        return create_studio(code, name)[0]

    def signed_up(client, code, **extra):
        goyo.SIGNUP_LOG.clear()
        return call(client, "POST", "/api/studios", body={"name": code, "code": code, "password": pw, "owner_email": email_of(code), **OWNER, **extra})

    def authenticated(client, code):
        return call(client, "GET", "/api/auth/me", code)[1]["authenticated"]

    def expire(client, key):
        with client.session_transaction() as s:
            s[key] = {**s[key], "exp": time.time() - 1}

    def grant(client, code, password=pw):
        return call(client, "POST", "/api/auth/social/kakao/link", code, {"password": password})[0]

    def admin(code, result):
        return f"/{code}/admin?tab=settings&social={result}"

    half = [refusal(goyo.parse_social_keys, {f"GOYO_KAKAO_CLIENT_{k}": "x"}) for k in ("ID", "SECRET")]
    both = goyo.parse_social_keys({"GOYO_GOOGLE_CLIENT_ID": "i", "GOYO_GOOGLE_CLIENT_SECRET": "s", "GOYO_NAVER_CLIENT_ID": ""})
    saved_module = sys.modules.get("authlib.integrations.flask_client")
    sys.modules["authlib.integrations.flask_client"] = None
    try:
        no_library = refusal(goyo.build_oauth, keys)
    finally:
        sys.modules.pop("authlib.integrations.flask_client")
        if saved_module:
            sys.modules["authlib.integrations.flask_client"] = saved_module
    check("소셜 키는 ID·SECRET이 둘 다 있어야 켜지고 하나뿐이거나 Authlib이 없으면 기동 거부",
          all(half) and both == {"google": ("i", "s")} and "Authlib" in (no_library or ""), (half, both, no_library))

    goyo.SOCIAL_KEYS = {p: keys[p] for p in ("google", "kakao")}
    goyo.social_redirect = fake_redirect
    goyo.social_identity = fake_identity
    try:
        goyo.LOGIN_FAILS.clear()
        anon = new_client()
        listed = call(anon, "GET", "/api/auth/social")[1]
        status = lambda path: anon.get(path).status_code
        refused = [status(f"/api/auth/social/{p}") for p in ("naver/start?intent=login", "naver/callback?code=c", "kakao/start?intent=other", "kakao/start?intent=signup", "kakao/start", "kakao/start?intent=link")]
        refused_to = anon.get("/api/auth/social/kakao/start?intent=link").headers.get("Location")
        first_start = anon.get("/api/auth/social/kakao/start?intent=login")
        goyo.BASE_URL, base = "https://goyostudio.kr", goyo.BASE_URL
        try:
            based = anon.get("/api/auth/social/google/start?intent=login").headers["Location"]
        finally:
            goyo.BASE_URL = base
        check("소셜 제공자 목록은 켜진 것만 고정 순서, 꺼진 제공자 404·모르는 intent 400·허가 없는 link는 제공자 대신 화면으로, 돌아올 주소는 대표 주소 우선",
              listed == {"providers": ["kakao", "google"]} and refused == [404, 404, 400, 400, 400, 302] and refused_to == "/?social=failed" and first_start.status_code == 302
              and first_start.headers["Location"].startswith("https://kakao.test/authorize?redirect_uri=http://localhost/api/auth/social/kakao/callback&")
              and based.startswith("https://google.test/authorize?redirect_uri=https://goyostudio.kr/api/auth/social/google/callback&"),
              (listed, refused, refused_to, first_start.headers.get("Location"), based))

        ca, cb = studio("soc-a", "소셜에이"), studio("soc-b", "소셜비")
        goyo.LOGIN_FAILS.clear()
        ask = lambda body: call(ca, "POST", "/api/auth/social/kakao/link", "soc-a", body)
        missing = ask({})
        uncounted = dict(goyo.LOGIN_FAILS)
        wrong = [ask({"password": "nope-nope"}) for _ in range(5)]
        locked = ask({"password": pw})[0], call(ca, "POST", "/api/auth/password", "soc-a", {"current_password": pw, "new_password": "brand-new-pass"})[0]
        goyo.LOGIN_FAILS.clear()
        nobody = call(new_client(), "POST", "/api/auth/social/kakao/link", "soc-a", {"password": pw})[0]
        demo = new_client()
        demo_link = call(demo, "POST", "/api/auth/social/kakao/link", DEMO, {"password": pw})
        demo_refused = (demo_link[0], demo_link[1].get("code"), call(demo, "DELETE", "/api/auth/social/kakao", DEMO)[0])
        check("연결은 현재 비밀번호 필요(없음·틀림 403 PASSWORD_REQUIRED, 틀린 것만 계좌 변경과 같이 세고 5회면 비밀번호 변경까지 잠김), 로그인 없으면 401, 데모 403",
              (missing[0], missing[1].get("code"), uncounted, [(s, d.get("code")) for s, d in wrong], locked, nobody, demo_refused)
              == (403, "PASSWORD_REQUIRED", {}, [(403, "PASSWORD_REQUIRED")] * 5, (429, 429), 401, (403, None, 403)),
              (missing, uncounted, wrong, locked, nobody, demo_refused))

        owner = ("uid-a", "soc@example.com")
        granted = call(ca, "POST", "/api/auth/social/kakao/link", "soc-a", {"password": pw})[1]
        done = social(ca, owner, intent="link")
        used_up = ca.get("/api/auth/social/kakao/start?intent=link").headers.get("Location")
        mine = call(ca, "GET", "/api/auth/social")[1]
        twice = ask({"password": pw})[0]
        call(ca, "POST", "/api/auth/logout")
        gone = "linked" in call(ca, "GET", "/api/auth/social")[1]
        entered = social(ca, owner)
        cookie = ca.get_cookie(f"goyo_dev_{goyo.load_studio_by_code('soc-a')['id']}")
        check("연결 → 로그아웃 → 소셜 로그인 성공(기기 쿠키 발급), 허가는 한 번만, 이미 연결된 제공자는 409, linked는 강사 세션에만",
              granted == {"url": "/api/auth/social/kakao/start?intent=link"} and done == admin("soc-a", "linked") and used_up == admin("soc-a", "failed")
              and [(r["provider"], bool(r["linked_at"])) for r in mine["linked"]] == [("kakao", True)] and twice == 409 and not gone
              and entered == "/soc-a/admin" and authenticated(ca, "soc-a") and cookie is not None,
              (granted, done, used_up, mine, twice, gone, entered, cookie))

        other = new_client()
        stranger = social(other, ("uid-other", email_of("soc-a")))
        pending = call(other, "GET", "/api/auth/social/pending")[1]
        check("이메일이 같아도 고유 ID가 다르면 로그인되지 않고 개설 대기, pending 응답에 고유 ID 없음",
              stranger == "/?social=signup" and not authenticated(other, "soc-a") and pending == {"provider": "kakao", "email": email_of("soc-a")}, (stranger, pending))

        taken = link(cb, "soc-b", owner)
        check("다른 스튜디오에 연결된 소셜 계정은 taken이고 기존 연결 유지",
              taken == admin("soc-b", "taken") and rows("soc-a") == [("kakao", "uid-a")] and rows("soc-b") == [], (taken, rows("soc-a"), rows("soc-b")))

        grant(cb, "soc-b")
        expire(cb, "social_link")
        who[0] = ("uid-b", None)
        expired = start(cb, intent="link")
        grant(cb, "soc-b")
        start(cb, intent="link")
        expire(cb, "social_flow")
        late = finish(cb)
        grant(cb, "soc-b")
        start(cb, intent="link")
        with cb.session_transaction() as s:
            s["social_flow"] = {**s["social_flow"], "studio_id": s["social_flow"]["studio_id"] - 1}
        swapped = finish(cb)
        grant(cb, "soc-b")
        with cb.session_transaction() as s:
            s["social_link"] = {**s["social_link"], "studio_id": s["social_link"]["studio_id"] - 1}
        borrowed = start(cb, intent="link")
        grant(cb, "soc-b")
        wrong_provider = start(cb, "google", "link"), start(cb, intent="link")
        grant(cb, "soc-b")
        start(cb, intent="link")
        crossed = finish(cb, "google")
        grant(cb, "soc-b")
        start(cb, intent="link")
        stale_hash = query("SELECT password_hash FROM studios WHERE code='soc-b'")[0][0]
        query("UPDATE studios SET password_hash='changed' WHERE code='soc-b'")
        stale = finish(cb)
        query("UPDATE studios SET password_hash=? WHERE code='soc-b'", stale_hash)
        check("만료·다른 스튜디오·다른 제공자의 허가와 흐름, 그 사이 비밀번호가 바뀐 세션은 연결하지 않는다",
              [expired, late, swapped, borrowed, *wrong_provider, crossed] == [admin("soc-b", "failed")] * 7
              and stale == "/?social=failed" and rows("soc-b") == [],
              (expired, late, swapped, borrowed, wrong_provider, crossed, stale, rows("soc-b")))

        asked = []
        goyo.social_identity = lambda provider: asked.append(provider) or fake_identity(provider)
        who[0] = ("uid-b", None)
        tabs = new_client()
        call(tabs, "POST", "/api/auth/login", body={"email": email_of("soc-b"), "password": pw})
        grant(tabs, "soc-b")
        start(tabs, intent="link")
        first = states[tabs]
        start(tabs)
        link_then_login = finish(tabs, state=first), list(asked), rows("soc-b"), finish(tabs), list(asked)
        call(tabs, "POST", "/api/auth/logout")
        call(tabs, "POST", "/api/auth/login", body={"email": email_of("soc-b"), "password": pw})
        asked.clear()
        start(tabs)
        first = states[tabs]
        grant(tabs, "soc-b")
        start(tabs, intent="link")
        login_then_link = finish(tabs, state=first), list(asked), rows("soc-b"), finish(tabs), finish(tabs), list(asked)
        check("진행 중인 흐름은 하나: 먼저 시작한 탭의 콜백은 제공자에게 묻지 않고 failed, 나중 것만 한 번 처리",
              link_then_login == (admin("soc-b", "failed"), [], [], "/?social=signup", ["kakao"])
              and login_then_link == (admin("soc-b", "failed"), [], [], admin("soc-b", "linked"), admin("soc-b", "failed"), ["kakao"]),
              (link_then_login, login_then_link))
        goyo.social_identity = fake_identity
        call(tabs, "DELETE", "/api/auth/social/kakao", "soc-b")

        grant(tabs, "soc-b")
        start(tabs)
        dropped_grant = "social_link" in session_of(tabs), start(tabs, intent="link")
        for _ in range(3):
            start(tabs)
        kept = [k for k in session_of(tabs) if k.startswith("_state_")]
        check("login으로 시작하면 남은 연결 허가가 지워지고, 이전 Authlib state 항목은 쌓이지 않는다",
              dropped_grant == (False, admin("soc-b", "failed")) and kept == [f"_state_kakao_{states[tabs]}"], (dropped_grant, kept))

        def broken_redirect(provider, redirect_uri):
            raise ValueError("leak")

        grant(tabs, "soc-b")
        goyo.social_redirect = broken_redirect
        unreachable = [start(new_client()), start(tabs, intent="link")]
        goyo.social_redirect = fake_redirect
        check("start에서 제공자 쪽 예외는 500이 아니라 failed, 연결이면 설정 탭",
              unreachable == ["/?social=failed", admin("soc-b", "failed")], unreachable)

        def leftovers(key):
            client = new_client()
            who[0] = ("uid-left", "left@example.com")
            if key == "social_pending":
                social(client, who[0])
            else:
                call(client, "POST", "/api/auth/login", body={"email": email_of("soc-b"), "password": pw})
                grant(client, "soc-b")
                if key == "social_flow":
                    start(client, intent="link")
            had = key in session_of(client)
            expire(client, key)
            client.get("/api/health")
            return had, key in session_of(client), "uid-left" in json.dumps(session_of(client)) or "left@example.com" in json.dumps(session_of(client))

        swept = [leftovers(k) for k in ("social_pending", "social_flow", "social_link")]
        check("만료된 대기 신원·흐름·허가는 아무 요청이나 한 번 하면 세션 쿠키에서 지워진다", swept == [(True, False, False)] * 3, swept)

        def refused_code(client, code):
            status, body = signed_up(client, code, social=True)
            return status, body.get("code")

        newcomer = new_client()
        social(newcomer, ("uid-new", "Not An Email"), )
        unusable = call(newcomer, "GET", "/api/auth/social/pending")[1]
        mistyped = [signed_up(newcomer, "soc-new", social=v)[0] for v in ("true", 1, None)]
        dropped = call(newcomer, "DELETE", "/api/auth/social/pending")[0], call(newcomer, "GET", "/api/auth/social/pending")[1], refused_code(newcomer, "soc-new")
        social(newcomer, ("uid-new", None), )
        expire(newcomer, "social_pending")
        stale_pending = call(newcomer, "GET", "/api/auth/social/pending")[1], refused_code(newcomer, "soc-new")
        social(newcomer, ("uid-new", None), )
        no_password = signed_up(newcomer, "soc-new", social=True, password="")[0]
        made = signed_up(newcomer, "soc-new", social=True)[0]
        cleared = call(newcomer, "GET", "/api/auth/social/pending")[1]
        next_login = social(new_client(), ("uid-new", None))
        check("social은 불리언만 받는다", mistyped == [400] * 3, mistyped)
        check("대기 신원: 쓸 수 없는 이메일은 null, 삭제·만료 뒤 social 개설 400 SOCIAL_EXPIRED, 비밀번호는 필수, social 개설은 연결되고 다음 소셜 로그인이 그 스튜디오로",
              unusable == {"provider": "kakao", "email": None} and dropped == (200, {"provider": None}, (400, "SOCIAL_EXPIRED")) and stale_pending == ({"provider": None}, (400, "SOCIAL_EXPIRED"))
              and no_password == 400 and made == 201 and cleared == {"provider": None} and rows("soc-new") == [("kakao", "uid-new")] and next_login == "/soc-new/admin",
              (unusable, dropped, stale_pending, no_password, made, cleared, next_login))

        plain, racer = new_client(), new_client()
        social(plain, ("uid-plain", None), )
        social(racer, ("uid-race", None), )
        unlinked = signed_up(plain, "soc-plain")[0], rows("soc-plain")
        link(cb, "soc-b", ("uid-race", None))
        lost = refused_code(racer, "soc-race"), query("SELECT COUNT(*) FROM studios WHERE code='soc-race'")
        check("social 없이 개설하면 연결 안 됨, 그 사이 다른 스튜디오에 연결된 계정으로 개설하면 409이고 만들지 않음",
              unlinked == (201, []) and lost == ((409, "SOCIAL_TAKEN"), [(0,)]), (unlinked, lost))

        real_owner, goyo.social_link_owner = goyo.social_link_owner, lambda conn, provider, uid: None
        try:
            unchecked = refused_code(racer, "soc-race"), link(plain, "soc-plain", ("uid-race", None))
        finally:
            goyo.social_link_owner = real_owner
        check("사전 확인이 빠져도 DB 제약이 남의 연결을 지키고 409·taken으로 답한다",
              unchecked == ((409, "SOCIAL_TAKEN"), admin("soc-plain", "taken")) and rows("soc-b") == [("kakao", "uid-race")]
              and rows("soc-plain") == [] and query("SELECT COUNT(*) FROM studios WHERE code='soc-race'") == [(0,)],
              (unchecked, rows("soc-plain"), rows("soc-b")))

        link(ca, "soc-a", ("uid-a-google", None), "google")
        other_device = new_client()
        social(other_device, owner)
        call(ca, "POST", "/api/auth/social/kakao/link", "soc-a", {"password": pw})
        before = len(rows("soc-a"))
        changed = call(ca, "POST", "/api/auth/password", "soc-a", {"current_password": pw, "new_password": "brand-new-pass"})[0]
        after_change = rows("soc-a"), social(new_client(), owner), authenticated(other_device, "soc-a"), authenticated(ca, "soc-a")
        run_manage("reset-password", "soc-b")
        after_reset = rows("soc-b"), social(new_client(), ("uid-race", None)), rows("soc-new")
        check("비밀번호 변경·reset-password는 그 스튜디오의 소셜 연결을 모두 끊고 소셜로 로그인한 다른 기기도 풀린다",
              before == 2 and changed == 200 and after_change == ([], "/?social=signup", False, True)
              and after_reset == ([], "/?social=signup", [("kakao", "uid-new")]), (before, changed, after_change, after_reset))

        grant(ca, "soc-a", "brand-new-pass")
        start(ca, intent="link")
        call(ca, "POST", "/api/auth/password", "soc-a", {"current_password": "brand-new-pass", "new_password": "brand-new-pass"})
        who[0] = owner
        interrupted = finish(ca)
        check("비밀번호를 바꾸면 진행 중이던 연결도 이어지지 않는다", interrupted == admin("soc-a", "failed") and rows("soc-a") == [], (interrupted, rows("soc-a")))

        link(ca, "soc-a", owner, password="brand-new-pass")
        link(ca, "soc-a", ("uid-a-google", None), "google", "brand-new-pass")
        unlink = lambda client, code: call(client, "DELETE", "/api/auth/social/kakao", code)[0]
        unlinking = unlink(new_client(), "soc-a"), unlink(ca, "soc-a"), unlink(ca, "soc-a"), rows("soc-a"), social(new_client(), owner)
        check("연결 끊기: 로그인 필요, 그 제공자만 지우고 없으면 404, 끊은 계정으로는 로그인 안 됨",
              unlinking == (401, 200, 404, [("google", "uid-a-google")], "/?social=signup"), unlinking)

        run_manage("suspend", "soc-new")
        suspended = new_client()
        by_password = new_client()
        password_status = call(by_password, "POST", "/api/auth/login", body={"email": email_of("soc-new"), "password": pw})[0]
        check("정지 스튜디오의 소셜 로그인은 비밀번호 로그인과 같다",
              password_status == 200 and social(suspended, ("uid-new", None)) == "/soc-new/admin" and authenticated(suspended, "soc-new") == authenticated(by_password, "soc-new") is True,
              password_status)

        goyo.SOCIAL_LOG.clear()
        leak = "leak<script>"
        trouble = new_client()

        def returned(client, query_string, intent="login"):
            if intent == "link":
                grant(client, "soc-a", "brand-new-pass")
            start(client, intent=intent)
            return finish(client, query_string=query_string)

        records = []
        handler = logging.Handler()
        handler.emit = lambda record: records.append(record.getMessage())
        goyo.app.logger.addHandler(handler)
        try:
            outcomes = [social(trouble, ValueError(leak)),
                        returned(trouble, f"error=access_denied&error_description={leak}"),
                        returned(trouble, f"error=invalid_scope&error_description={leak}"),
                        returned(trouble, f"error={leak}"),
                        returned(ca, "error=server_error", "link"),
                        returned(ca, "error=access_denied", "link")]
            who[0] = ValueError(leak)
            outcomes.append(returned(ca, "code=c", "link"))
        finally:
            goyo.app.logger.removeHandler(handler)
        check("access_denied만 cancelled, 다른 error와 예외는 failed, 연결 흐름이면 설정 탭, 로그에는 오류 코드 모양만",
              outcomes == ["/?social=failed", "/?social=cancelled", "/?social=failed", "/?social=failed",
                           admin("soc-a", "failed"), admin("soc-a", "cancelled"), admin("soc-a", "failed")]
              and [r.split(": ", 1)[1] for r in records] == ["kakao ValueError", "kakao invalid_scope", "kakao unknown", "kakao server_error", "kakao ValueError"]
              and not authenticated(trouble, "soc-a"), (outcomes, records))

        goyo.SOCIAL_LOG.clear()
        blocked, asked = new_client(), []
        start(blocked)
        who[0] = ("uid-new", None)
        goyo.social_identity = lambda provider: asked.append(provider) or fake_identity(provider)
        limited = [new_client().get("/api/auth/social/kakao/callback?error=x").headers.get("Location") for _ in range(20)]
        limited.append(finish(blocked))
        elsewhere = new_client().get("/api/auth/social/kakao/callback?error=x", environ_overrides={"REMOTE_ADDR": "10.7.0.1"}).status_code
        check("callback은 접속 주소별 10분 20번 뒤 제공자에게 묻지 않고 failed, 세션을 만들지 않는다",
              limited == ["/?social=failed"] * 21 and elsewhere == 302 and not asked and not authenticated(blocked, "soc-new"),
              (limited, elsewhere, asked))
        goyo.social_identity = fake_identity
        goyo.SOCIAL_LOG.clear()

        columns = [r[1] for r in query("PRAGMA table_info(studio_social_links)")]
        had = rows("soc-new")
        run_manage("delete-studio", "soc-new", "--yes")
        orphans = query("SELECT COUNT(*) FROM studio_social_links WHERE studio_id NOT IN (SELECT id FROM studios)")
        check("연결 테이블에는 제공자·고유 ID·시각만 남고 스튜디오를 지우면 함께 지워진다",
              columns == ["id", "studio_id", "provider", "provider_uid", "linked_at"] and had == [("kakao", "uid-new")]
              and rows("soc-new") == [] and orphans == [(0,)], (columns, had, orphans))
    finally:
        goyo.SOCIAL_KEYS, goyo.OAUTH, goyo.social_redirect, goyo.social_identity = real

    try:
        import authlib.integrations.flask_client  # noqa: F401
    except ImportError:
        if os.environ.get("CI"):
            check("진짜 Authlib으로 소셜 로그인", False, "CI인데 Authlib이 없어요")
        else:
            print("SKIP  진짜 Authlib으로 소셜 로그인 (Authlib 없음)")
        return

    token, sent = "provider-access-token", []
    replies = {
        "https://accounts.google.com/.well-known/openid-configuration": {
            "issuer": "https://accounts.google.com", "authorization_endpoint": "https://accounts.google.com/o/oauth2/v2/auth",
            "token_endpoint": "https://oauth2.googleapis.com/token", "jwks_uri": "https://www.googleapis.com/oauth2/v3/certs"},
        "https://kauth.kakao.com/oauth/token": {"access_token": token, "token_type": "bearer", "expires_in": 21599},
        "https://nid.naver.com/oauth2.0/token": {"access_token": token, "token_type": "bearer", "expires_in": "3600"},
        "https://kapi.kakao.com/v2/user/me": {"id": 1234567, "kakao_account": {"email": "kakao@example.com"}},
        "https://openapi.naver.com/v1/nid/me": {"resultcode": "00", "response": {"id": "naver-uid", "email": "naver@example.com"}},
    }

    def fake_send(adapter, prepared, **kwargs):
        sent.append((prepared, kwargs.get("timeout")))
        url = prepared.url.split("?")[0]
        if url not in replies:
            raise AssertionError(f"바깥으로 나가는 요청: {url}")
        response = requests.Response()
        response.status_code, response.url, response.request = 200, prepared.url, prepared
        response.headers["Content-Type"] = "application/json"
        response._content = json.dumps(replies[url]).encode()
        return response

    def begin(client, provider):
        location = urlsplit(client.get(f"/api/auth/social/{provider}/start?intent=login").headers["Location"])
        return f"{location.scheme}://{location.netloc}{location.path}", {k: v[0] for k, v in parse_qs(location.query).items()}

    import requests

    real_send, requests.adapters.HTTPAdapter.send = requests.adapters.HTTPAdapter.send, fake_send
    try:
        goyo.SOCIAL_KEYS = keys
        goyo.OAUTH = goyo.build_oauth(keys)
        goyo.SOCIAL_LOG.clear()
        repeated = new_client()
        sizes = []
        for _ in range(10):
            begin(repeated, "kakao")
            sizes.append(len(repeated.get_cookie("session").value))
        check("Authlib: 끝내지 않은 시작을 10번 되풀이해도 세션 쿠키가 커지지 않는다", sizes[-1] <= sizes[0] * 1.5, sizes)

        authorize = {"kakao": "https://kauth.kakao.com/oauth/authorize", "naver": "https://nid.naver.com/oauth2.0/authorize", "google": "https://accounts.google.com/o/oauth2/v2/auth"}
        starts = {p: begin(new_client(), p) for p in keys}
        check("Authlib start: 각 제공자의 인가 주소에 client_id·redirect_uri·state·scope",
              all(url == authorize[p] and q.get("client_id") == f"{p}-id" and q.get("redirect_uri") == f"http://localhost/api/auth/social/{p}/callback"
                  and q.get("response_type") == "code" and q.get("state") and q.get("scope") == ("openid email" if p == "google" else None)
                  for p, (url, q) in starts.items()), starts)

        sent.clear()
        forged = {}
        for p in keys:
            client = new_client()
            begin(client, p)
            with client.session_transaction() as s:
                s["social_flow"] = {**s["social_flow"], "state": "wrong"}
            forged[p] = finish(client, p, "code=abc", "wrong")
            with client.session_transaction() as s:
                forged[p] = forged[p], "studio_id" in s, "social_pending" in s
        check("Authlib: state가 틀린 callback은 failed, 세션·대기 신원 없음, 토큰 요청 없음",
              forged == {p: ("/?social=failed", False, False) for p in keys} and not [r for r, _ in sent if r.method == "POST"], (forged, [r.url for r, _ in sent]))

        for p, uid in (("kakao", "1234567"), ("naver", "naver-uid")):
            sent.clear()
            client = new_client()
            _, q = begin(client, p)
            landed = finish(client, p, "code=abc", q["state"])
            asked = call(client, "GET", "/api/auth/social/pending")[1]
            with client.session_transaction() as s:
                stored, identity = json.dumps(dict(s)), s.get("social_pending", {}).get("uid")
            calls = [r for r, _ in sent]
            body = parse_qs(calls[0].body) if calls else {}
            check(f"Authlib {p}: 토큰 교환(client_secret_post)·사용자 조회 뒤 고유 ID로 대기 신원, 토큰은 세션에 없고 5초 제한",
                  landed == "/?social=signup" and asked == {"provider": p, "email": f"{p}@example.com"} and identity == uid and token not in stored
                  and len(calls) == 2 and body.get("code") == ["abc"] and body.get("client_id") == [f"{p}-id"] and body.get("client_secret") == [f"{p}-secret"]
                  and body.get("redirect_uri") == [f"http://localhost/api/auth/social/{p}/callback"] and "Authorization" not in calls[0].headers
                  and (p != "naver" or body.get("state") == [q["state"]]) and calls[1].headers.get("Authorization") == f"Bearer {token}"
                  and [t for _, t in sent] == [5, 5], (landed, asked, identity, body, [(r.url, t) for r, t in sent]))
    finally:
        requests.adapters.HTTPAdapter.send = real_send
        goyo.SOCIAL_KEYS, goyo.OAUTH = real[0], real[1]


def production_check():
    anon = new_client()
    call(anon, "POST", "/api/reset", DEMO)
    mid = call(anon, "GET", "/api/members", DEMO)[1][0]["id"]
    trial = next(t for t in call(anon, "GET", "/api/dashboard", DEMO)[1]["trial_bookings"] if t["status"] == "REQUESTED")["id"]
    status = lambda method, path, body=None: call(anon, method, path, DEMO, body)[0]
    member = call(anon, "GET", "/api/members", DEMO)[1][0]
    kept_fields = {"name": member["name"], "phone": member["phone"], "memo": member["memo"]}
    cid = call(anon, "GET", "/api/classes", DEMO)[1][0]["id"]
    goyo.IS_PRODUCTION = True
    try:
        card = call(anon, "POST", "/api/register", DEMO, {"name": "데모카드", "phone": "010-8484-0002", "memo": "글", "health_agreed": True, "emergency_contact": "010-8484-0003",
                                                          "emergency_relation": "글", "privacy_agreed": True, "liability_agreed": True})[1]["member"]["id"]
        blocked = [status("POST", "/api/studio", {"name": "바뀐 이름"}), status("POST", "/api/members", {"name": "글", "phone": "010-8484-0001"}),
                   status("PUT", f"/api/members/{mid}", {"memo": "글"}), status("POST", "/api/templates", {"title": "글", "body": "글"}),
                   status("POST", "/api/classes", {"title": "글", "weekdays": "1"}), status("POST", f"/api/trials/{trial}/decision", {"decision": "REJECTED", "note": "아무 글"})]
        allowed = [status("GET", "/api/dashboard"), status("PUT", f"/api/members/{mid}", {"pass_status": "PAUSED"}),
                   status("PUT", f"/api/members/{member['id']}", kept_fields), status("POST", "/api/studio", {"closed_dates": ""}),
                   status("PUT", f"/api/classes/{cid}", {"closed_dates": ""}),
                   status("POST", "/api/studio/closures", {"date": "2030-01-01", "extend": True}), status("DELETE", "/api/studio/closures/2030-01-01?revert=1"),
                   status("POST", f"/api/trials/{trial}/decision", {"decision": "CONFIRMED", "note": "입금 확인"})]
        slot = next(x for x in call(anon, "GET", "/api/trials/slots", DEMO)[1]["slots"] if x["remaining"] > 0)
        booked = call(anon, "POST", "/api/trials", DEMO, {"name": "데모체험", "phone": "010-8484-0004", "memo": "글", "health_agreed": True, "class_id": slot["class_id"],
                                                          "target_date": slot["target_date"], "privacy_agreed": True, "liability_agreed": True})[1]["booking"]["id"]
    finally:
        goyo.IS_PRODUCTION = False
    login = lambda ip: anon.post("/api/auth/login", json={"email": "nobody", "password": "x"}, environ_overrides={"REMOTE_ADDR": ip}).status_code
    tries = [login("10.9.0.1") for _ in range(31)]
    other = login("10.9.0.2")
    goyo.SIGNUP_LOG.clear()
    create_studio("ip-mine", "내 스튜디오"); create_studio("ip-other", "남의 스튜디오")
    body = {"email": email_of("ip-mine"), "password": "pass-1234-ok"}
    device, stranger = new_client(), new_client()
    call(device, "POST", "/api/auth/login", body=body)
    call(stranger, "POST", "/api/auth/login", body={**body, "email": email_of("ip-other")})
    goyo.LOGIN_IP_LOG.clear()
    for _ in range(30):
        login("10.9.0.3")
    from_blocked = lambda client: client.post("/api/auth/login", json=body, environ_overrides={"REMOTE_ADDR": "10.9.0.3"}).status_code
    by_cookie = [from_blocked(device) for _ in range(31)]
    wrong_cookie = from_blocked(stranger)
    memo = query("SELECT memo FROM trial_bookings WHERE id=?", booked)
    stored = tuple(database.get_conn().execute("SELECT memo, emergency_contact, emergency_relation FROM members WHERE id=?", (card,)).fetchone())
    check("운영 데모는 글을 받는 쓰기만 403(버튼 상태 전이는 허용)이고 공개 폼의 자유 글은 저장하지 않으며, 로그인은 접속 주소별 10분 30번 뒤 429",
          blocked == [403] * 6 and allowed == [200] * 8 and stored == ("", "", "") and memo == [("",)] and tries == [401] * 30 + [429] and other == 401, (blocked, allowed, stored, memo, tries, other))
    check("접속 주소 한도에 걸려도 그 스튜디오의 기기 쿠키면 로그인되고(기기별 10분 30번 뒤 429), 다른 스튜디오의 쿠키는 429",
          by_cookie == [200] * 30 + [429] and wrong_cookie == 429, (by_cookie, wrong_cookie))


def share_address_check():
    goyo.SIGNUP_LOG.clear()
    evil = '"><script>x()</script>'
    cs, _, _ = create_studio("share-yoga", "공유" + evil)
    create_studio("share-off", "정지될곳")
    upload(cs, "share-yoga", "PROFILE", b"\xff\xd8\xff\xd9")
    run_manage("suspend", "share-off")
    create_studio("share-ok", "승인된곳")
    run_manage("approve", "share-ok")
    call(cs, "POST", "/api/studio", "share-yoga", {"intro_tagline": "첫\x00 줄\u202e\n둘째 👩\u200d👧"})

    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    dist = os.path.join(TMP_DIR, "dist")
    os.makedirs(dist)
    shutil.copy(os.path.join(root, "web", "index.html"), dist)
    shutil.copy(os.path.join(root, "web", "public", "manifest.webmanifest"), dist)
    real_dist, goyo.WEB_DIST_DIR = goyo.WEB_DIST_DIR, dist
    anon = new_client()
    get = lambda path, **kwargs: anon.get(path, **kwargs)
    try:
        pages = [get(f"/share-yoga/{p}") for p in ("", "trial", "register", "about", "pass", "admin")]
        missing = [get(p) for p in ("/no-such-studio/", "/assets/", "/about/trial")]
        outside = [get(p).status_code for p in ("/ab/", "/share-yoga/qr", "/share-yoga/trial/x", "/API/trial")]
        slash = get("/share-yoga?x=1")
        canonical = [(r.status_code, r.headers.get("Location")) for r in map(get, (
            "/share-yoga/trial/?x=%2F", "/share-yoga/admin/", "/SHARE-YOGA/", "/Share-Yoga", "/Share-Yoga/trial?x=1", "/share-yoga?q=%0d%0a"))]
        raw_query = get("/share-yoga", environ_overrides={"QUERY_STRING": "q=\xff\r\n"})
        check("끝 슬래시·대문자 코드는 정식 주소로 301(쿼리 보존), UTF-8이 아닌 바이트·줄바꿈 쿼리도 500이 아니다",
              canonical == [(301, f"/share-yoga/{p}") for p in ("trial?x=%2F", "admin", "", "", "trial?x=1", "?q=%0d%0a")]
              and (raw_query.status_code, raw_query.headers["Location"]) == (301, "/share-yoga/?q=%FF%0D%0A"),
              (canonical, raw_query.status_code))
        api_get = get("/api/register")
        check("스튜디오 주소는 index.html(no-cache), 없는 코드는 앱 본문 404, 형식 밖 404, /api/ 응답은 JSON 그대로",
              all(r.status_code == 200 and r.headers["Cache-Control"] == "no-cache" and '<div id="root">' in r.text for r in pages)
              and all(r.status_code == 404 and '<div id="root">' in r.text for r in missing) and outside == [404] * 4
              and (slash.status_code, slash.headers["Location"]) == (301, "/share-yoga/?x=1") and api_get.status_code == 404 and api_get.is_json,
              ([r.status_code for r in pages], [r.status_code for r in missing], outside, slash.status_code, api_get.status_code))

        trial, admin = pages[1].text, pages[5].text
        off = get("/share-off/trial").text
        check("미리보기 태그: 스튜디오 이름(이스케이프)·프로필 사진, admin·정지 스튜디오는 기본값",
              'og:title" content="공유&quot;&gt;&lt;script&gt;x()&lt;/script&gt; · 체험 신청"' in trial and "<script>x()" not in trial
              and "/api/public/photos/" in trial and "?studio=share-yoga" in trial and "head:meta" not in trial
              and all('og:title" content="고요 스튜디오"' in t and "og-default.png" in t for t in (admin, off)), trial)
        check("미리보기 설명에서 제어·방향 전환 문자를 빼고 결합 이모지는 둔다", 'og:description" content="첫 줄 둘째 👩\u200d👧"' in trial, trial)
        legal = [get("/terms"), get("/privacy"), get("/support")]
        check("/terms·/privacy·/support는 200, 문서 제목, 홈처럼 검색에 노출",
              [r.status_code for r in legal] == [200, 200, 200] and all('<div id="root">' in r.text and "noindex" not in r.text for r in legal)
              and "<title>이용약관 · 고요 스튜디오</title>" in legal[0].text and "<title>개인정보 처리방침 · 고요 스튜디오</title>" in legal[1].text
              and "<title>문의 · 고요 스튜디오</title>" in legal[2].text,
              [(r.status_code, r.text[:200]) for r in legal])

        screens = ("", "trial", "register", "about", "pass", "admin")
        hidden = {path: 'name="robots" content="noindex"' in get(path).text
                  for path in [f"/{c}/{p}" for c in ("share-ok", "share-yoga", "share-off", "no-such-studio") for p in screens]
                  + [f"/{DEMO}/about", "/", "/?mode=qr&studio=share-ok"]}
        check("검색에 걸리는 것은 승인된 스튜디오의 소개와 홈뿐, 나머지는 noindex (승인 대기도 미리보기는 유지)",
              [path for path, noindex in hidden.items() if not noindex] == ["/share-ok/about", "/"] and "share-yoga" in trial, hidden)

        with open(os.path.join(root, "web", "src", "App.tsx"), encoding="utf-8") as f:
            block = re.search(r"const PAGE_TITLES[^{]*\{([^}]*)\}", f.read())[1]
        titles = dict(re.findall(r"(\w+): '([^']*)'", block))
        check("화면 이름 문구가 서버(PAGE_META)와 App.tsx(PAGE_TITLES)에서 같다",
              titles == {page: label for page, (label, _) in goyo.PAGE_META.items()}, titles)

        def rejected(value, production=False):
            try:
                goyo.parse_base_url(value, production)
            except RuntimeError:
                return True
            return False

        bad = ("goyostudio.kr", "ftp://a.kr", "https://a.kr/app", "https://a.kr?x=1", "https://u@a.kr", "https://a.kr:99999", "https://", "/", "https://goyo\u017ftudio.kr", "http://[::1]")
        parsed = [goyo.parse_base_url(v, False) for v in ("", "https://GoyoStudio.kr:443/", "http://a.kr:80", "http://127.0.0.1:8000")]
        check("GOYO_BASE_URL은 호스트[:포트]만 받고 기본 포트를 떼며, 운영에서는 https 값이 필수",
              all(map(rejected, bad)) and rejected("", True) and rejected("http://a.kr", True) and not rejected("https://a.kr", True)
              and parsed == ["", "https://goyostudio.kr", "http://a.kr", "http://127.0.0.1:8000"], (list(map(rejected, bad)), parsed))

        manifest = get("/share-yoga/manifest.webmanifest")
        data = json.loads(manifest.data)
        check("스튜디오별 매니페스트: start_url·scope·이름, index.html이 그것을 가리키고 없는 코드는 404",
              manifest.mimetype == "application/manifest+json" and data["start_url"] == data["scope"] == "/share-yoga/"
              and data["name"] == "공유" + evil and 'href="/share-yoga/manifest.webmanifest"' in trial
              and get("/no-such-studio/manifest.webmanifest").status_code == 404, data)

        goyo.BASE_URL = "https://goyostudio.kr"
        www = get("/share-yoga/trial?x=1", base_url="https://www.goyostudio.kr")
        health = get("/api/health", base_url="http://127.0.0.1:8000").status_code
        main_host = get("/share-yoga/", base_url="https://goyostudio.kr")
        encoded = get("/share-yoga/a%2Fb%3Fc%23d%0d%0ae?x=%2F", base_url="https://www.goyostudio.kr")
        absolute = get("/share-yoga/", base_url="https://www.goyostudio.kr", environ_overrides={"RAW_URI": "http://evil.example/x"})
        check("절대 형식 원본은 넘길 주소에 쓰지 않는다",
              absolute.headers.get("Location") == "https://goyostudio.kr/share-yoga/", absolute.headers.get("Location"))
        index = get("/index.html?studio=share-yoga", base_url="https://goyostudio.kr")
        check("/index.html은 쿼리를 둔 채 /로 301", (index.status_code, index.headers.get("Location")) == (301, "/?studio=share-yoga"),
              (index.status_code, index.headers.get("Location")))
        check("대표 주소로 넘길 때 경로의 인코딩이 풀리지 않는다",
              (encoded.status_code, encoded.headers["Location"]) == (301, "https://goyostudio.kr/share-yoga/a%2Fb%3Fc%23d%0d%0ae?x=%2F"),
              (encoded.status_code, encoded.headers.get("Location")))
        check("대표 주소 설정: 다른 호스트는 301(/api/는 제외), 대표 호스트는 goyo-base-url과 대표 주소의 og:url",
              (www.status_code, www.headers["Location"]) == (301, "https://goyostudio.kr/share-yoga/trial?x=1") and health == 200
              and 'name="goyo-base-url" content="https://goyostudio.kr"' in main_host.text
              and 'og:url" content="https://goyostudio.kr/share-yoga/"' in main_host.text, (www.status_code, health, main_host.status_code))
    finally:
        goyo.WEB_DIST_DIR = real_dist
        goyo.BASE_URL = ""


def proxy_cache_check():
    def load(hops, env="production", domain="", base_url="https://goyo.test", **extra):
        saved = {name: os.environ.get(name) for name in ("GOYO_ENV", "GOYO_SECRET_KEY", "GOYO_BASE_URL", "GOYO_DOMAIN", *extra)}
        os.environ.update(GOYO_PROXY_HOPS=hops, GOYO_ENV=env, GOYO_SECRET_KEY="smoke", GOYO_BASE_URL=base_url, GOYO_DOMAIN=domain, **extra)
        spec = importlib.util.spec_from_file_location(f"goyo_hops_{hops}", goyo.__file__)
        module = importlib.util.module_from_spec(spec)
        try:
            with contextlib.redirect_stdout(io.StringIO()):
                spec.loader.exec_module(module)
        except RuntimeError:
            return None
        finally:
            del os.environ["GOYO_PROXY_HOPS"]
            for name, value in saved.items():
                os.environ.pop(name, None)
                if value is not None:
                    os.environ[name] = value
        return module

    def search(module, forwarded):
        return module.app.test_client().get("/api/studios/search?q=x", headers={"X-Forwarded-For": forwarded}).status_code

    one, zero = load("1"), load("0", "")
    spoofed = [search(one, f"203.0.113.{n}, 198.51.100.1") for n in range(31)]
    neighbor = search(one, "198.51.100.1, 198.51.100.2")
    ignored = [search(zero, f"203.0.113.{n}") for n in range(31)]
    check("GOYO_PROXY_HOPS=1은 X-Forwarded-For의 마지막 값을 접속 IP로 쓰고(앞에 꾸며 붙여도 제한에 걸림), 0은 헤더를 무시, 0~2 밖의 값과 운영이 아닌 프록시 설정은 기동 거부, X-Forwarded-Proto는 안 믿음",
          spoofed == [200] * 30 + [429] and neighbor == 200 and ignored == [200] * 30 + [429]
          and [load(v) for v in ("3", "-1", "one")] == [None] * 3 and load("1", "") is None and one.app.wsgi_app.x_proto == 0, (spoofed[-2:], neighbor, ignored[-2:]))

    check("GOYO_DOMAIN이 있으면 운영 모드가 아닐 때 기동 거부",
          load("0", "", "goyo.test") is None and load("0", "production", "goyo.test") is not None)

    def signup_cookies(module, code):
        body = {"name": code, "code": code, "password": "pass-1234-ok", "owner_email": email_of(code), **OWNER}
        res = module.app.test_client().post("/api/studios", json=body)
        return [value for name, value in res.headers if name == "Set-Cookie"]

    insecure = load("0", base_url="http://goyo.test", GOYO_INSECURE_HTTP="1")
    http_cookies = signup_cookies(insecure, "http-yoga") if insecure else []
    secure = load("0", GOYO_INSECURE_HTTP="1")
    https_cookies = signup_cookies(secure, "https-yoga") if secure else []
    check("운영에서 http:// 대표 주소는 GOYO_INSECURE_HTTP=1일 때만 뜨고 그때만 세션·기기 쿠키의 Secure가 빠지며, 소셜 키·GOYO_DOMAIN과 함께거나 운영 모드 밖이면 기동 거부",
          load("0", base_url="http://goyo.test") is None
          and len(http_cookies) == 2 and not any("Secure" in cookie for cookie in http_cookies)
          and len(https_cookies) == 2 and all("Secure" in cookie for cookie in https_cookies)
          and load("0", base_url="http://goyo.test", GOYO_INSECURE_HTTP="1", GOYO_KAKAO_CLIENT_ID="i", GOYO_KAKAO_CLIENT_SECRET="s") is None
          and load("0", domain="goyo.test", base_url="http://goyo.test", GOYO_INSECURE_HTTP="1") is None
          and load("0", "", base_url="http://goyo.test", GOYO_INSECURE_HTTP="1") is None,
          (http_cookies, https_cookies))

    real_static = goyo.app.static_folder
    goyo.app.static_folder = tempfile.mkdtemp(dir=TMP_DIR)
    os.makedirs(os.path.join(goyo.app.static_folder, "assets"))
    with open(os.path.join(goyo.app.static_folder, "assets", "a.js"), "w") as f:
        f.write("1")
    try:
        client = new_client()
        api = [client.get(path, headers={"X-Studio-Code": DEMO}).headers.get("Cache-Control") for path in ("/api/health", "/api/dashboard", "/api/no-such")]
        conn = database.get_conn()
        photo = conn.execute("SELECT p.id, s.code FROM studio_photos p JOIN studios s ON s.id=p.studio_id").fetchone()
        conn.close()
        kept = [client.get(path).headers.get("Cache-Control") for path in (f"/api/public/photos/{photo['id']}?studio={photo['code']}", "/assets/a.js")]
    finally:
        goyo.app.static_folder = real_static
    check("/api 응답은 no-store, 사진과 해시 붙은 정적 파일은 기존 캐시 헤더 유지",
          api == ["no-store"] * 3 and kept == ["public, max-age=86400", "public, max-age=31536000, immutable"], (api, kept))


def daily_check():
    real = database.DB_PATH, manage.purge, manage.backup, manage.write_time, manage.now_kst, manage.ping_opener.open
    real_purge, real_backup, real_write = real[1:4]
    folder = tempfile.mkdtemp(dir=TMP_DIR)
    database.DB_PATH = os.path.join(folder, "goyo.db")
    database.init_db()
    pings, sleeps, attempts = [], [], []
    manage.ping_opener.open = lambda url, timeout: pings.append((url, timeout)) or io.BytesIO()
    os.environ["GOYO_JOBS_PING_URL"] = "https://ping.example/secret"
    at = datetime.strptime("04:30", "%H:%M").time()
    due = datetime(2030, 1, 2, 4, 30)
    backups = lambda: len(os.listdir(os.path.join(folder, "backups")))
    out = io.StringIO()

    def tick(now):
        manage.now_kst = lambda: now
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            return manage.daily_tick(at, now, sleeps.append)

    try:
        early = tick(due - timedelta(minutes=1))
        manage.write_time("daily-first-run", due)
        waiting = (manage.daily_check(due - timedelta(minutes=1)), manage.daily_check(due))
        manage.purge = lambda: attempts.append(1) or 1
        tick(due)
        check("daily: 정리가 계속 실패하면 10분 간격으로 3번 더 시도하고 성공 파일도 핑도 없음, 첫 실행 시각이 지나면 unhealthy",
              not early and waiting == (0, 1) and len(attempts) == 4 and sleeps == [600] * 3
              and manage.read_time("daily-success") is None and not pings, (early, waiting, len(attempts), sleeps, pings))
        manage.purge = real_purge
        ran = tick(due + timedelta(days=1))
        made = backups()
        again = tick(due + timedelta(days=1, hours=5))
        check("daily: 성공하면 성공 파일과 핑 한 번, 같은 날에는 다시 돌지 않고 핑 주소는 출력에 없음",
              ran and not again and manage.read_time("daily-success") == due + timedelta(days=1) and backups() == made
              and pings == [("https://ping.example/secret", 5)] and "secret" not in out.getvalue(), (ran, again, pings, out.getvalue()))
        stored = os.path.join(folder, "backups")
        renewed = []
        for day, content in ((10, b""), (11, b"not a database" * 100)):
            with open(os.path.join(stored, f"goyo-203001{2 + day}-000000.db"), "wb") as f:
                f.write(content)
            count = backups()
            tick(due + timedelta(days=day))
            renewed.append(backups() - count)
        check("daily: 그날 백업 파일이 비었거나 깨졌으면 새로 뜨고, 열 수 없는 파일은 온전하지 않다고 본다",
              renewed == [1, 1] and not manage.is_good_copy(stored)
              and all(f"온전하지 않은 백업 파일이 있어요: goyo-203001{d}-000000.db\n" in out.getvalue() for d in (12, 13)), renewed)
        manage.write_time("daily-success", due + timedelta(days=1))
        del pings[1:]
        manage.purge = lambda: 1
        tick(due + timedelta(days=2))
        health = [manage.daily_check(due + timedelta(days=1, hours=h)) for h in (25, 26)]
        made = backups()
        tick(due + timedelta(days=2, hours=1))
        restarted = backups() - made

        def broken(*args):
            raise OSError("disk")

        manage.purge, manage.backup = real_purge, broken
        ran = tick(due + timedelta(days=3))
        manage.backup, manage.write_time = real_backup, broken
        unwritten = tick(due + timedelta(days=4))
        manage.write_time = real_write
        os.environ["GOYO_JOBS_PING_URL"] = "http://ping.example/secret"
        check("daily: 실패한 날(백업만 실패, 성공 시각 쓰기 실패 포함)은 성공 시각과 핑이 그대로이고 그날 다시 돌아도 백업은 안 늘며, 26시간이 지나면 unhealthy",
              ran and unwritten and restarted == 0 and manage.read_time("daily-success") == due + timedelta(days=1)
              and len(pings) == 1 and health == [0, 1], (ran, unwritten, restarted, health, pings))

        manage.write_time("daily-success", due + timedelta(days=30))
        future = manage.daily_check(due + timedelta(days=5)), tick(due + timedelta(days=5))
        os.environ["GOYO_JOBS_AT"] = "4시"
        with contextlib.redirect_stderr(out):
            bad_at = manage.daily()
        del os.environ["GOYO_JOBS_AT"]
        redirects = [(type(h), h.redirect_request(None, None, 302, "", {}, "http://ping.example/next"))
                     for h in manage.ping_opener.handlers if isinstance(h, manage.HTTPRedirectHandler)]
        check("daily: 미래의 성공 시각은 무효, http 핑 주소와 넘김은 안 따라감, GOYO_JOBS_AT 형식 오류는 종료 코드 1",
              future == (1, True) and len(pings) == 1 and redirects == [(manage.NoRedirect, None)] and bad_at == 1, (future, pings, redirects, bad_at))
    finally:
        database.DB_PATH, manage.purge, manage.backup, manage.write_time, manage.now_kst, manage.ping_opener.open = real
        del os.environ["GOYO_JOBS_PING_URL"]


def main():
    demo_client = new_client()
    ca, st_a, data_a = create_studio("studio-a", "스튜디오 에이")
    cb, st_b, _ = create_studio("studio-b", "스튜디오 비")
    run_manage("approve", "studio-a")
    run_manage("approve", "studio-b")

    _, prods_a = call(ca, "GET", "/api/public/products", "studio-a")
    _, dash_a = call(ca, "GET", "/api/dashboard", "studio-a")
    check("새 스튜디오에 기본 상품 5종, 다른 스튜디오 상품은 목록에 없음",
          [p["title"] for p in prods_a] == [p[0] for p in database.DEFAULT_PASS_PRODUCTS]
          and len(dash_a["products"]) == 5 and not ({p["id"] for p in prods_a} & {p["id"] for p in call(cb, "GET", "/api/public/products", "studio-b")[1]}), prods_a)
    check("개설 201 + 공개 스튜디오 응답에 password_hash 없음", st_a == 201 and data_a["ok"] and "password_hash" not in data_a["studio"], data_a)
    dup_status, _ = call(new_client(), "POST", "/api/studios", body={"name": "중복", "code": "studio-a", "password": "pass-1234-ok", "owner_email": email_of("dup"), **OWNER})
    bad = [call(new_client(), "POST", "/api/studios", body={"name": "x", "code": cd, "password": pw})[0]
           for cd, pw in (("AB", "pass-1234-ok"), ("Has_Upper", "pass-1234-ok"), ("admin", "pass-1234-ok"), ("goyo-jeju", "pass-1234-ok"), ("short-pw", "1234567"))]
    check("개설 중복 코드 409, 형식·예약어·짧은 비밀번호 400", dup_status == 409 and bad == [400] * 5, (dup_status, bad))

    scenario("데모", demo_client, DEMO, True)
    ids = scenario("A", ca, "studio-a", False)

    def care_soft():
        return next(t["body"] for t in call(ca, "GET", "/api/templates", "studio-a")[1] if t["code"] == "CARE_OVERDUE" and t["tone"] == "soft")

    _, before = call(ca, "GET", "/api/studio", "studio-a")
    soft_before = care_soft()
    _, after = call(ca, "POST", "/api/studio", "studio-a", {"remind_days": before["remind_days"] + 3})
    same = all(after[k] == before[k] for k in before if k != "remind_days")
    soft_same = care_soft() == soft_before
    call(ca, "POST", "/api/studio", "studio-a", {"msg_soft": "바뀐 문구 {name}"})
    check("설정 부분 수정은 보낸 필드만 바꾸고 템플릿 본문은 msg_soft를 보낼 때만 바뀐다",
          after["remind_days"] == before["remind_days"] + 3 and same and soft_same and care_soft() == "바뀐 문구 {name}", (before, after))

    _, period = call(ca, "POST", "/api/members", "studio-a", {"name": "기간권", "phone": "010-3333-4444", "pass_type": "PERIOD", "total_count": 10, "weekly_limit": 2, "end_date": ""})
    _, weekly = call(ca, "POST", "/api/members", "studio-a", {"name": "주간권", "phone": "010-3333-5555", "pass_type": "WEEKLY", "total_count": 10})
    p, w = period["pass"], weekly["pass"]
    check("회원 추가는 수강권 유형에 맞지 않는 횟수·주당 한도를 비우고 빈 만료일은 오늘+30일",
          (p["total_count"], p["weekly_limit"], p["end_date"]) == (None, None, (today_kst() + timedelta(days=30)).isoformat())
          and w["total_count"] is None and w["weekly_limit"] == 2, (p, w))

    off_day = today_kst() + timedelta(days=3)
    off_iso = off_day.isoformat()
    slot_dates = lambda: {s["target_date"] for s in call(new_client(), "GET", "/api/trials/slots", "studio-a")[1]["slots"]}
    open_before = off_iso in slot_dates()
    call(ca, "POST", "/api/studio", "studio-a", {"closed_dates": off_iso})
    closed_hidden = off_iso not in slot_dates()
    call(ca, "POST", "/api/studio", "studio-a", {"closed_dates": ""})
    check("스튜디오 휴무일로 지정한 날은 체험 슬롯에서 빠지고 비우면 돌아온다", open_before and closed_hidden and off_iso in slot_dates(), (open_before, closed_hidden))

    _, daily = call(ca, "POST", "/api/classes", "studio-a", {"title": "매일 수업", "weekdays": "1,2,3,4,5,6,7", "start_time": "06:00"})
    _, held = call(ca, "POST", "/api/members", "studio-a", {"name": "홀딩권", "phone": "010-3333-6666", "pass_type": "PERIOD"})
    call(ca, "PUT", f"/api/members/{held['id']}", "studio-a", {"pass_status": "PAUSED"})
    _, ended = call(ca, "POST", "/api/members", "studio-a", {"name": "먼저끝", "phone": "010-3333-7777", "pass_type": "PERIOD", "end_date": (today_kst() + timedelta(days=1)).isoformat()})
    end_of = lambda m: query("SELECT end_date FROM passes WHERE member_id=? ORDER BY id DESC LIMIT 1", m["id"])[0][0]
    plus = lambda iso, days: (date.fromisoformat(iso) + timedelta(days=days)).isoformat()
    ends = lambda: [end_of(m) for m in (period, weekly, held, ended)]
    base = ends()
    off2_iso = plus(off_iso, 1)
    _, preview = call(ca, "GET", f"/api/studio/closures/preview?date={off_iso}", "studio-a")
    st_close, closing = call(ca, "POST", "/api/studio/closures", "studio-a", {"date": off_iso, "extend": True})
    _, repeat = call(ca, "POST", "/api/studio/closures", "studio-a", {"date": off_iso, "extend": True})
    once = ends()
    _, dash = call(ca, "GET", "/api/dashboard", "studio-a")
    noted = next(m for m in dash["members"] if m["id"] == period["id"])["status"].get("closure_extended")
    old_iso = plus(today_kst().isoformat(), -8)
    old = call(ca, "POST", "/api/studio/closures", "studio-a", {"date": old_iso, "extend": True})[1]["extended"]
    call(ca, "DELETE", f"/api/studio/closures/{old_iso}", "studio-a")
    bad_closures = [call(ca, "POST", "/api/studio/closures", "studio-a", body)[0] for body in ({"date": "2030-02-30"}, {"date": off_iso, "extend": "yes"}, {})]
    check("휴무일 연장은 그날 유효한 이용 중 수강권만 하루 늘리고 홀딩·그 전에 끝난 수강권은 그대로, 같은 날을 다시 처리해도 한 번만 늘고, 오래 지난 날과 틀린 입력은 늘리지 않는다",
          st_close == 200 and {period["id"], weekly["id"]} <= {t["id"] for t in preview["targets"]} == {x["id"] for x in closing["extended"]} and not {held["id"], ended["id"]} & {t["id"] for t in preview["targets"]}
          and repeat["extended"] == [] and once == [plus(base[0], 1), plus(base[1], 1), base[2], base[3]] and off_iso in closing["studio"]["closed_dates"].split(",")
          and dash["closure_extensions"] == {off_iso: len(closing["extended"])} and noted == off_iso and old == [] and bad_closures == [400] * 3 and ends() == once,
          (st_close, preview, closing, repeat, base, once, dash["closure_extensions"], noted, old, bad_closures))

    call(ca, "POST", "/api/studio/closures", "studio-a", {"date": off2_iso, "extend": True})
    twice = ends()
    weekly_product = next(x for x in dash["products"] if x["pass_type"] == "WEEKLY" and x["is_active"])
    call(ca, "POST", f"/api/members/{weekly['id']}/extend", "studio-a", {"product_id": weekly_product["id"], "payment_method": "CARD"})
    renewed = end_of(weekly)
    _, undo = call(ca, "DELETE", f"/api/studio/closures/{off_iso}?revert=1", "studio-a")
    after_first = ends()
    _, undo2 = call(ca, "DELETE", f"/api/studio/closures/{off2_iso}?revert=1", "studio-a")
    check("휴무일을 지우며 되돌리면 늘린 만료일이 날짜별로 하루씩 돌아가고, 그 사이 수강권을 연장한 회원은 깎지 않고 이름을 알려 준다",
          twice[:2] == [plus(base[0], 2), plus(base[1], 2)] and "주간권" in undo["skipped"] and "기간권" not in undo["skipped"] and after_first[0] == plus(base[0], 1)
          and undo2["skipped"] == ["주간권"] and ends() == [base[0], renewed, base[2], base[3]] and renewed > twice[1] and undo2["studio"]["closed_dates"] == ""
          and call(ca, "GET", "/api/dashboard", "studio-a")[1]["closure_extensions"] == {off_iso: 1, off2_iso: 1},
          (base, twice, renewed, undo, after_first, undo2, ends()))
    call(ca, "POST", "/api/studio/closures", "studio-a", {"date": off_iso, "extend": True})
    call(ca, "POST", f"/api/members/{period['id']}/pass/cancel", "studio-a", {"refund_amount": 0})
    period_product = next(x for x in dash["products"] if x["pass_type"] == "PERIOD" and x["is_active"])
    call(ca, "POST", f"/api/members/{period['id']}/extend", "studio-a", {"product_id": period_product["id"], "payment_method": "CARD"})
    restarted = next(m for m in call(ca, "GET", "/api/dashboard", "studio-a")[1]["members"] if m["id"] == period["id"])["status"]
    again = [x["id"] for x in call(ca, "POST", "/api/studio/closures", "studio-a", {"date": off_iso, "extend": True})[1]["extended"]]
    check("취소 뒤 새로 시작한 수강권은 취소 전의 휴무 연장을 물려받지 않고 그날 연장을 새로 받는다",
          "closure_extended" not in restarted and again == [period["id"]] and end_of(period) == plus(restarted["end_date"], 1), (restarted, again, end_of(period)))
    call(ca, "DELETE", f"/api/studio/closures/{off_iso}?revert=1", "studio-a")
    call(ca, "DELETE", f"/api/classes/{daily['id']}", "studio-a")

    one_off_day = today_kst() + timedelta(days=4)
    st_off, one_off = call(ca, "POST", "/api/classes", "studio-a", {"title": "하루 특강", "one_off_date": one_off_day.isoformat(), "start_time": "15:00"})
    bad_off = call(ca, "POST", "/api/classes", "studio-a", {"title": "잘못", "one_off_date": "2026-02-30", "start_time": "15:00"})[0]
    _, sched = call(ca, "GET", f"/api/schedule?month={one_off_day:%Y-%m}", "studio-a")
    off_dates = {x["date"] for x in sched["sessions"] if x["class_id"] == one_off["id"]}
    bad_create = call(ca, "POST", "/api/classes", "studio-a", {"title": "시간 오류", "weekdays": "1", "start_time": "25:00"})[0]
    bad_time = [call(ca, "PUT", f"/api/classes/{one_off['id']}", "studio-a", {"start_time": x})[0] for x in ("9:00", "25:00", "09:60")]
    time_kept = next(x["start_time"] for x in call(ca, "GET", "/api/classes", "studio-a")[1] if x["id"] == one_off["id"])
    check("일회성 수업은 월간 일정에서 그 날짜에만 나오고 없는 날짜는 400, 형식이 틀린 시작 시간 수정은 400이고 저장되지 않는다",
          st_off == 201 and off_dates == {one_off_day.isoformat()} and bad_off == 400 and bad_create == 400 and bad_time == [400] * 3 and time_kept == "15:00", (st_off, off_dates, bad_off, bad_time, time_kept))
    call(ca, "DELETE", f"/api/classes/{one_off['id']}", "studio-a")

    instructor_calls = [
        ("GET", "/api/dashboard", None), ("GET", "/api/studio", None), ("POST", "/api/studio", {"name": "x"}),
        ("GET", "/api/studio/closures/preview?date=2030-01-01", None), ("POST", "/api/studio/closures", {"date": "2030-01-01"}), ("DELETE", "/api/studio/closures/2030-01-01", None),
        ("GET", "/api/classes", None), ("POST", "/api/classes", {}), ("PUT", "/api/classes/1", {}), ("DELETE", "/api/classes/1", None),
        ("GET", "/api/schedule", None), ("POST", "/api/trials/1/decision", {"decision": "CONFIRMED"}), ("POST", "/api/trials/1/refunded", None),
        ("POST", "/api/trials/1/convert", {}), ("GET", "/api/members", None), ("POST", "/api/members", {}), ("PUT", "/api/members/1", {}),
        ("DELETE", "/api/members/1", None), ("POST", "/api/members/1/activate", {}), ("POST", "/api/members/1/extend", {}),
        ("POST", "/api/renewals/1/approve", None), ("POST", "/api/renewals/1/reject", None), ("GET", "/api/history", None),
        ("POST", "/api/attendance/1/makeup", None), ("GET", "/api/templates", None), ("POST", "/api/templates", {}),
        ("PUT", "/api/templates/1", {}), ("DELETE", "/api/templates/1", None), ("POST", "/api/templates/1/reset", None),
        ("POST", "/api/contact", {"member_id": 1}), ("GET", "/api/backup", None), ("POST", "/api/auth/password", {}),
        ("POST", "/api/payments/1/cash-receipt-issued", None), ("POST", "/api/products", {}), ("PUT", "/api/products/1", {}), ("DELETE", "/api/products/1", None),
    ]
    anon = new_client()
    codes = {(m, p): call(anon, m, p, "studio-a", b)[0] for m, p, b in instructor_calls}
    check("로그인 없이 강사 전용 엔드포인트는 전부 401", set(codes.values()) == {401}, {k: v for k, v in codes.items() if v != 401})
    st, body = call(anon, "GET", "/api/dashboard", "studio-a")
    check("401 응답 형태", body == {"error": "로그인이 필요해요.", "code": "AUTH_REQUIRED"}, body)
    demo_codes = [call(new_client(), m, p, DEMO, b)[0] for m, p, b in (("GET", "/api/dashboard", None), ("GET", "/api/studio", None), ("GET", "/api/templates", None), ("GET", "/api/members", None))]
    check("데모 스튜디오는 로그인 없이 강사 전용도 200", demo_codes == [200] * 4, demo_codes)
    check("A 세션으로 B의 강사 전용 호출은 401", call(ca, "GET", "/api/dashboard", "studio-b")[0] == 401)
    check("스튜디오 코드 없음·없는 코드는 404", call(new_client(), "GET", "/api/public/studio")[0] == 404 and call(new_client(), "GET", "/api/public/studio", "nope-nope")[0] == 404)

    call(cb, "POST", "/api/members", "studio-b", {"name": "B 회원", "phone": "010-0000-1234", "pass_type": "BOTH", "total_count": 5})
    _, no_trial_class = call(ca, "POST", "/api/classes", "studio-a", {"title": "비체험반", "weekdays": "1", "start_time": "12:00", "allow_trial": False})
    call(ca, "POST", "/api/studio", "studio-a", {"phone": "010-7777-0000", "intro_tagline": "한 줄", "intro_studio": "스튜디오 글", "intro_instructor": "강사 글", "link_instagram": "https://instagram.com/a"})
    about_res = call(new_client(), "GET", "/api/public/about", "studio-a")
    about, about_text = about_res[1], json.dumps(about_res[1])
    no_trial = [c for c in about["classes"] if c["title"] == "비체험반"]
    check("소개 저장 → 공개 about에 반영, 연락처·해시·정원 미노출, 체험 미운영 수업은 allow_trial 거짓",
          about["intro_tagline"] == "한 줄" and about["link_instagram"] == "https://instagram.com/a" and about["studio_guide"] == before["studio_guide"]
          and "010-7777-0000" not in about_text and "password_hash" not in about_text and "capacity" not in about_text and "closed_dates" not in about_text
          and no_trial and no_trial[0]["allow_trial"] is False
          and about["products"] == [{k: v for k, v in p.items() if k != "id"} for p in call(new_client(), "GET", "/api/public/products", "studio-a")[1]]
          and about["products"] and "비활성" not in about_text, about)

    today_iso = today_kst().isoformat()
    call(ca, "PUT", f"/api/classes/{no_trial_class['id']}", "studio-a", {"closed_dates": today_iso})
    picked = {"zonecode": "63208", "road": "제주특별자치도 제주시 광양9길 10", "jibun": "제주특별자치도 제주시 이도이동 1176-1", "building": "제주시청",
              "sido": "제주특별자치도", "sigungu": "제주시", "bname": "이도이동", "bcode": "5011010400", "detail": "2층"}
    bad_addresses = ("제주시 광양9길 10", {**picked, "zonecode": "6320"}, {**picked, "bcode": "50110"}, {**picked, "road": "", "jibun": ""},
                     {**picked, "road": "가\n나"}, {**picked, "detail": "가" * 61}, {**picked, "building": 3})
    refused = [call(ca, "POST", "/api/studio", "studio-a", {"address": a})[0] for a in bad_addresses]
    saved_address = call(ca, "POST", "/api/studio", "studio-a", {"address": {**picked, "extra": "x"}})[1]
    kept_address = call(ca, "POST", "/api/studio", "studio-a", {"studio_guide": before["studio_guide"]})[1]["address"]
    shown_address = call(new_client(), "GET", "/api/public/about", "studio-a")[1]["address"]
    cleared = call(ca, "POST", "/api/studio", "studio-a", {"address": None})[1]
    check("주소: 검색에서 고른 모양만 저장하고 공개 about에 실림, 다른 항목 저장에는 그대로, null이면 비움, 다른 스튜디오는 빈 채",
          refused == [400] * len(bad_addresses) and saved_address["address"] == picked and "addr_road" not in saved_address and kept_address == picked and shown_address == picked
          and cleared["address"] is None and call(new_client(), "GET", "/api/public/about", "studio-a")[1]["address"] is None
          and call(cb, "GET", "/api/studio", "studio-b")[1]["address"] is None, (refused, saved_address.get("address"), shown_address))

    closed_about = call(new_client(), "GET", "/api/public/about", "studio-a")[1]
    closed_cls = [c for c in closed_about["classes"] if c["title"] == "비체험반"][0]
    check("이번 주 휴강일은 공개 about 수업의 closed_this_week로만 노출", closed_cls["closed_this_week"] == [today_iso] and "closed_dates" not in closed_cls, closed_cls)
    call(ca, "PUT", f"/api/classes/{no_trial_class['id']}", "studio-a", {"closed_dates": ""})

    jpeg = b"\xff\xd8\xff" + b"0" * 100
    bad_type = upload(ca, "studio-a", "STUDIO", b"\x89PNG" + b"0" * 100)[0]
    too_big = upload(ca, "studio-a", "STUDIO", b"\xff\xd8\xff" + b"0" * 600 * 1024)[0]
    huge = upload(ca, "studio-a", "STUDIO", b"\xff\xd8\xff" + b"0" * 2 * 1024 * 1024)
    p1 = upload(ca, "studio-a", "PROFILE", jpeg)[1]
    p2 = upload(ca, "studio-a", "PROFILE", jpeg)[1]
    studio_ids = [upload(ca, "studio-a", "STUDIO", jpeg)[1]["id"] for _ in range(5)]
    sixth = upload(ca, "studio-a", "STUDIO", jpeg)[0]
    png = b"\x89PNG\r\n\x1a\n" + b"0" * 100
    logo1 = upload(ca, "studio-a", "LOGO", jpeg)[1]
    logo2 = upload(ca, "studio-a", "LOGO", png)[1]
    logo_served = new_client().get(f"/api/public/photos/{logo2['id']}?studio=studio-a")
    logo_about = call(new_client(), "GET", "/api/public/about", "studio-a")[1]["photos"]
    logo_gone = call(ca, "DELETE", f"/api/studio/photos/{logo2['id']}", "studio-a")[1]["photos"]
    check("로고: PNG·JPEG만 받고 한 장만 남김, 공개 about에 실림, 프로필 사진은 그대로, 삭제하면 비움",
          upload(ca, "studio-a", "LOGO", b"GIF89a" + b"0" * 100)[0] == 400 and logo2["photos"]["logo"] == logo2["id"] != logo1["id"]
          and logo_served.mimetype == "image/png" and logo_about == {"profile": p2["id"], "logo": logo2["id"], "studio": studio_ids}
          and logo_gone["logo"] is None and logo_gone["profile"] == p2["id"]
          and new_client().get(f"/api/public/photos/{logo1['id']}?studio=studio-a").status_code == 404, (logo2, logo_about, logo_gone))
    served = new_client().get(f"/api/public/photos/{p2['id']}?studio=studio-a")
    cross = new_client().get(f"/api/public/photos/{p2['id']}?studio=studio-b").status_code
    cross_delete = call(cb, "DELETE", f"/api/studio/photos/{p2['id']}", "studio-b")[0]
    _, deleted = call(ca, "DELETE", f"/api/studio/photos/{studio_ids[0]}", "studio-a")
    check("사진: JPEG 아님·용량 초과·2MB 초과 본문·6번째 거절, 프로필 대체, 다른 스튜디오 404, 데모 업로드 403",
          (bad_type, too_big, sixth, cross, cross_delete) == (400, 413, 400, 404, 404) and huge[0] == 413 and "error" in huge[1] and p2["photos"]["profile"] == p2["id"] != p1["id"]
          and served.status_code == 200 and served.mimetype == "image/jpeg" and served.headers["X-Content-Type-Options"] == "nosniff"
          and len(deleted["photos"]["studio"]) == 4 and upload(demo_client, DEMO, "PROFILE", jpeg)[0] == 403, (bad_type, too_big, sixth, cross, cross_delete))

    link_codes = [call(ca, "POST", "/api/studio", "studio-a", {"link_map": v})[0] for v in ("http://map.example", "javascript:alert(1)", "", "https://map.example", "https://", "https://a b", "https://x\njavascript:1")]
    demo_link = call(demo_client, "POST", "/api/studio", DEMO, {"link_kakao": "https://pf.kakao.com/x"})[0]
    check("링크는 https만 허용(빈 값 허용), 데모의 링크 저장은 403", link_codes == [400, 400, 200, 200, 400, 400, 400] and demo_link == 403, (link_codes, demo_link))

    a_before = snapshot(ca, "studio-a")
    b_hit = checkin(cb, "studio-b", phone_last4="1234", class_id_explicit=True, class_id=None)
    b_before = snapshot(cb, "studio-b")
    check("같은 뒤 4자리라도 출석은 요청한 스튜디오 회원으로만 처리", b_hit.get("member", {}).get("name") == "B 회원" and snapshot(ca, "studio-a") == a_before, b_hit)

    attempts = [
        ("PUT", f"/api/classes/{ids['class']}", {"title": "해킹"}), ("DELETE", f"/api/classes/{ids['class']}", None),
        ("PUT", f"/api/members/{ids['member']}", {"name": "해킹"}), ("DELETE", f"/api/members/{ids['member']}", None),
        ("POST", f"/api/members/{ids['member']}/activate", {}), ("POST", f"/api/members/{ids['member']}/extend", {}),
        ("POST", "/api/contact", {"member_id": ids["member"]}),
        ("POST", f"/api/trials/{ids['trial']}/decision", {"decision": "REJECTED"}), ("POST", f"/api/trials/{ids['trial']}/refunded", None),
        ("POST", f"/api/trials/{ids['trial']}/convert", {}), ("POST", f"/api/trials/{ids['trial']}/paid", {"phone": "010-9999-1020"}),
        ("POST", f"/api/trials/{ids['trial']}/status", {"phone": "010-9999-1020"}),
        ("POST", f"/api/renewals/{ids['renewal']}/approve", None), ("POST", f"/api/renewals/{ids['renewal']}/reject", {"note": "사유"}),
        ("POST", f"/api/attendance/{ids['log']}/makeup", None), ("POST", f"/api/attendance/{ids['log']}/class", {"class_id": ids["class"], "member_id": ids["member"], "phone_last4": "1234"}),
        ("PUT", f"/api/templates/{ids['template']}", {"body": "해킹"}), ("DELETE", f"/api/templates/{ids['template']}", None),
        ("POST", f"/api/templates/{ids['template']}/reset", None),
        ("POST", f"/api/payments/{ids['payment']}/cash-receipt-issued", None),
        ("PUT", f"/api/products/{ids['product']}", {"title": "해킹"}), ("DELETE", f"/api/products/{ids['product']}", None),
    ]
    res = {(m, p): call(cb, m, p, "studio-b", b)[0] for m, p, b in attempts}
    check("B가 A의 수업·회원·체험·재등록·출석·템플릿·수강권을 id로 건드리면 전부 404", set(res.values()) == {404}, {k: v for k, v in res.items() if v != 404})
    check("B의 시도 뒤에도 A 데이터는 그대로", snapshot(ca, "studio-a") == a_before)
    cross = call(cb, "POST", "/api/renewals", "studio-b", {"member_id": ids["member"], "phone_last4": "1234", "pass_type": "BOTH"})[0]
    wrong_last4 = call(ca, "POST", "/api/checkin", "studio-a", {"member_id": ids["member"], "phone_last4": "0000"})
    raw = json.dumps(wrong_last4[1])
    check("다른 스튜디오·틀린 뒤 4자리의 member_id는 404이고 연락처 노출 없음", cross == 404 and wrong_last4[0] == 404 and "010" not in raw and "phone\"" not in raw, (cross, wrong_last4))

    _, pub = call(new_client(), "GET", "/api/public/studio", "studio-a")
    contract = {"code", "name", "instructor_name", "categories", "bank_info", "bank_name", "bank_account", "bank_holder", "toss_link_enabled", "kakaopay_url", "renewal_guide", "hold_guide", "is_demo", "verified"}
    check("GET /api/public/studio는 계약 필드만", set(pub) == contract, set(pub) ^ contract)
    _, found = call(new_client(), "GET", "/api/studios/search?q=스튜")
    _, one = call(new_client(), "GET", "/api/studios/search?q=스")
    check("검색 응답은 code·name·categories뿐, 1글자는 빈 결과", found["studios"] and all(set(s) == {"code", "name", "categories"} for s in found["studios"]) and one == {"studios": []}, (found, one))
    leaks = [json.dumps(call(ca, "GET", p, "studio-a")[1]) for p in ("/api/studio", "/api/dashboard", "/api/backup")] + [json.dumps(call(new_client(), "GET", "/api/trials/slots", "studio-a")[1])]
    check("강사용·슬롯 응답 어디에도 password_hash 없음", not any(k in text for text in leaks for k in BANNED_KEYS))

    d_before = snapshot(demo_client, DEMO)
    forbid = call(ca, "POST", "/api/reset", "studio-a")[0]
    reset_ok = call(demo_client, "POST", "/api/reset", DEMO)[0]
    check("데모 초기화는 데모만 — 다른 스튜디오 행은 그대로, 비데모는 403",
          forbid == 403 and reset_ok == 200 and snapshot(ca, "studio-a") == a_before and snapshot(cb, "studio-b") == b_before and snapshot(demo_client, DEMO) != d_before)

    goyo.LOGIN_FAILS.clear()
    lock = new_client()
    wrong = [call(lock, "POST", "/api/auth/login", body={"email": email_of("studio-a"), "password": "wrong-password"})[0] for _ in range(5)]
    locked = call(lock, "POST", "/api/auth/login", body={"email": email_of("studio-a"), "password": "pass-1234-ok"})[0]
    goyo.LOGIN_FAILS.clear()
    junk = [call(lock, "POST", "/api/auth/login", body={"email": "x" * 500, "password": "wrong-password"})[0] for _ in range(6)]
    check("로그인 5회 실패 뒤 올바른 비밀번호도 429, 이메일 형식이 아닌 문자열의 실패는 세지 않는다(6번 실패해도 401·기록 없음)",
          wrong == [401] * 5 and locked == 429 and junk == [401] * 6 and not goyo.LOGIN_FAILS, (wrong, locked, junk, goyo.LOGIN_FAILS))
    goyo.LOGIN_FAILS.clear()

    c2 = new_client()
    by_code = call(c2, "POST", "/api/auth/login", body={"code": "studio-a", "password": "pass-1234-ok"})[0]
    ok_status, _ = call(c2, "POST", "/api/auth/login", body={"email": "Studio-A@Example.COM", "password": "pass-1234-ok"})
    me1 = call(c2, "GET", "/api/auth/me", "studio-a")[1]
    own1 = call(c2, "GET", "/api/auth/session")[1]
    call(c2, "POST", "/api/auth/logout")
    me2 = call(c2, "GET", "/api/auth/me", "studio-a")[1]
    own2 = [call(c, "GET", "/api/auth/session")[1] for c in (c2, new_client())]
    demo_me = call(new_client(), "GET", "/api/auth/me", DEMO)[1]
    check("이메일(대소문자 무관)로 로그인 → me 인증됨 → 로그아웃 → 미인증, 스튜디오 코드로는 로그인 불가, 데모는 항상 인증", by_code == 401 and ok_status == 200 and me1["authenticated"] and not me2["authenticated"] and demo_me == {"authenticated": True, "is_demo": True}, (by_code, me1, me2, demo_me))
    check("코드 없이 세션의 스튜디오를 알려 주고(코드·이름만), 로그아웃했거나 처음 온 브라우저에는 null",
          own1["studio"].keys() == {"code", "name"} and own1["studio"]["code"] == "studio-a" and own2 == [{"studio": None}] * 2, (own1, own2))

    pw_wrong = call(ca, "POST", "/api/auth/password", "studio-a", {"current_password": "nope", "new_password": "brand-new-pass"})[0]
    other = new_client()
    call(other, "POST", "/api/auth/login", body={"email": email_of("studio-a"), "password": "pass-1234-ok"})
    pw_ok = call(ca, "POST", "/api/auth/password", "studio-a", {"current_password": "pass-1234-ok", "new_password": "brand-new-pass"})[0]
    relogin = call(new_client(), "POST", "/api/auth/login", body={"email": email_of("studio-a"), "password": "brand-new-pass"})[0]
    same_ok = call(ca, "GET", "/api/dashboard", "studio-a")[0]
    other_out = call(other, "GET", "/api/dashboard", "studio-a")[0]
    demo_pw = call(demo_client, "POST", "/api/auth/password", DEMO, {"current_password": "x", "new_password": "brand-new-pass"})[0]
    check("비밀번호 변경: 현재 비밀번호 확인, 새 비밀번호로 로그인, 변경한 세션은 유지·다른 기기는 401, 데모는 403",
          (pw_wrong, pw_ok, relogin, same_ok, other_out, demo_pw) == (400, 200, 200, 200, 401, 403), (pw_wrong, pw_ok, relogin, same_ok, other_out, demo_pw))

    goyo.SIGNUP_LOG.clear()
    made = [call(new_client(), "POST", "/api/studios", body={"name": f"연타{i}", "code": f"burst-{i}", "password": "pass-1234-ok", "owner_email": email_of(f"burst-{i}"), **OWNER})[0] for i in range(6)]
    check("개설은 IP당 시간당 5건, 6번째는 429", made == [201] * 5 + [429], made)

    pass_lookup_check(ca, cb)
    attendance_manage_check(ca, cb)
    trial_expiry_check(ca)
    trial_date_check(ca)
    register_payment_check(ca, cb)
    hold_check(ca)
    trial_lookup_check(ca)
    trial_cleanup_check(ca)
    class_edit_check(ca)
    member_edit_check(ca)
    checkin_identity_check(ca)
    input_rules_check(ca)
    studio_input_check(ca)
    trial_door_check(ca)
    renewal_reject_check(ca)
    pass_cancel_check(ca)
    payments_summary_check(ca, cb)
    history_kinds_check(ca, cb)
    studio_contact_check(ca)
    request_limit_check(ca, cb)
    studio_status_check()
    closed_studio_check()
    owner_protection_check(demo_client)
    concurrent_approval_check()
    retention_check()
    decision_guard_check()
    consent_check()
    delete_studio_check()
    social_login_check()
    share_address_check()
    production_check()
    frozen_migration_check()
    migration_checks()
    backup_restore_check()
    backup_guard_check()
    wal_purge_check()
    proxy_cache_check()
    daily_check()

    failed = RESULTS.count(False)
    print(f"\n{RESULTS.count(True)} PASS / {failed} FAIL")
    shutil.rmtree(TMP_DIR, ignore_errors=True)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()

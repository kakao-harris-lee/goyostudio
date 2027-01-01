from datetime import timedelta
from database import get_conn, lock_for_write, now_kst, seed_default_products, today_kst

DEFAULT_TEMPLATES = [
    ("CARE_OVERDUE", "만료 임박 · 만료 후 방문", "soft",
     "{name}님, 오늘도 수고하셨어요 :) 기존 수강권이 {end_date}({status_label}) 기준이라 확인 차 안내드려요. 누락되신 보강 일정이나 연장 여부는 편하게 말씀해 주세요!\n내 수강권 확인: {pass_link}"),
    ("CARE_OVERDUE", "만료 임박 · 만료 후 방문", "plain",
     "[{studio}] {name}님 수강권 안내입니다. 현재 {status_label} (만료일 {end_date}, 잔여 {remain}). 연장 또는 보강 확인이 필요하시면 답장 부탁드립니다.\n내 수강권 확인: {pass_link}"),

    ("REGISTER_LINK", "등록 카드 링크 안내", "soft",
     "[{studio}] 안녕하세요! 첫 수업 전 아래 링크에서 간단한 회원 등록 카드를 작성해 주세요 :)\n{link}"),
    ("REGISTER_LINK", "등록 카드 링크 안내", "plain",
     "[{studio}] 신규 회원 등록 카드 작성 링크 안내드립니다.\n{link}"),

    ("TRIAL_ACCEPT", "체험 수락 · 확정 안내", "soft",
     "[{studio}] {name}님, {target_date} {start_time} {class_title} 1회 체험이 확정되었어요 :) {studio_guide} 편하게 오세요!"),
    ("TRIAL_ACCEPT", "체험 수락 · 확정 안내", "plain",
     "[{studio}] {name}님 {target_date} {start_time} {class_title} 체험 예약 확정 안내입니다.\n{studio_guide}"),

    ("TRIAL_REJECT", "체험 거절 · 환불 안내", "soft",
     "[{studio}] {name}님, 죄송하지만 {target_date} {start_time} {class_title} 시간대는 진행이 어렵습니다. 이미 입금하신 경우 계좌 남겨주시면 바로 환불 도와드릴게요. 다른 편하신 시간 알려주시면 안내드릴게요!"),
    ("TRIAL_REJECT", "체험 거절 · 환불 안내", "plain",
     "[{studio}] {name}님, {target_date} {start_time} {class_title} 체험 신청이 마감/일정 사유로 취소되었습니다. 기입금 건은 환불 계좌 확인 후 즉시 처리됩니다."),

    ("TRIAL_CONVERT", "체험 후 본 등록 전환", "soft",
     "{name}님, 오늘 {class_title} 체험 어떠셨나요? :) 몸에 맞으셨다면 정규 수강권으로 이어가실 수 있어요. 궁금한 점은 편하게 물어보세요!\n{bank_info}"),
    ("TRIAL_CONVERT", "체험 후 본 등록 전환", "plain",
     "[{studio}] {name}님, 체험 수업 참여 감사합니다. 정규 등록 희망 시 아래 안내로 진행하실 수 있습니다.\n{bank_info}"),

    ("RENEWAL_DONE", "재등록 승인 완료", "soft",
     "{name}님, 수강권 연장이 완료되었어요 :) (잔여 {remain} / 만료일 {end_date}) 다음 수업 때 뵐게요!"),
    ("RENEWAL_DONE", "재등록 승인 완료", "plain",
     "[{studio}] {name}님 재등록 승인 완료 안내드립니다. (잔여 {remain} / 만료일 {end_date})"),

    ("RENEWAL_REJECT", "재등록 반려 안내", "soft",
     "[{studio}] {name}님, 재등록 요청을 진행하지 못했어요. 사유: {reason}. 이미 입금하신 경우 확인 후 환불해 드릴게요. 수강권을 다시 확인해 요청해 주시면 바로 살펴볼게요."),
    ("RENEWAL_REJECT", "재등록 반려 안내", "plain",
     "[{studio}] {name}님, 재등록 요청이 반려되었습니다. 사유: {reason}. 기입금 건은 확인 후 환불 처리됩니다."),

    ("REGISTER_DONE", "등록 승인 완료", "soft",
     "{name}님, 등록이 완료되었어요 :) 이제 QR로 바로 출석하실 수 있어요. (잔여 {remain} / 만료일 {end_date}) 첫 수업에서 뵐게요."),
    ("REGISTER_DONE", "등록 승인 완료", "plain",
     "[{studio}] {name}님 등록 승인 완료 안내드립니다. (잔여 {remain} / 만료일 {end_date})"),

    ("CLASS_CLOSED", "휴강 · 시간 변경 공지", "soft",
     "[{studio}] 안내드립니다 :) {target_date} {class_title} 수업은 스튜디오 사정으로 휴강됩니다. 일정 확인 부탁드리며 양해 감사해요!"),
    ("CLASS_CLOSED", "휴강 · 시간 변경 공지", "plain",
     "[{studio}] {target_date} {class_title} 휴강 안내드립니다. 대체 일정 및 문의는 회신 부탁드립니다."),

    ("CLASS_CLOSED_EXTENDED", "휴강 · 만료일 연장 안내", "soft",
     "[{studio}] {name}님, {target_date} 수업은 스튜디오 사정으로 쉬어요. 대신 수강권 만료일을 하루 늘려 {end_date}까지 이용하실 수 있어요. 양해 부탁드려요 :)"),
    ("CLASS_CLOSED_EXTENDED", "휴강 · 만료일 연장 안내", "plain",
     "[{studio}] {name}님, {target_date} 휴강 안내드립니다. 수강권 만료일을 하루 연장해 {end_date}까지 이용하실 수 있습니다."),

    ("FAQ_INFO", "위치 · 주차 · 복장 FAQ", "soft",
     "[{studio}] 방문 전 안내드려요 :)\n{studio_guide}\n문의나 예약 변경은 언제든 답장 주세요!"),
    ("FAQ_INFO", "위치 · 주차 · 복장 FAQ", "plain",
     "[{studio}] 이용 안내입니다.\n{studio_guide}"),

    ("TRIAL_NOSHOW", "체험 노쇼 · 당일 취소 안내", "soft",
     "{name}님, 오늘 {start_time} {class_title} 수업에 못 오셔서 걱정되어 연락드려요. 괜찮으시면 다음 가능 일정 함께 조율해 볼까요?"),
    ("TRIAL_NOSHOW", "체험 노쇼 · 당일 취소 안내", "plain",
     "[{studio}] {name}님, {target_date} {start_time} {class_title} 미참석 확인되어 안내드립니다. 일정 재조정이 필요하시면 연락 주세요."),
]


def get_default_template_body(code, tone):
    for c, _, t, body in DEFAULT_TEMPLATES:
        if c == code and t == tone:
            return body
    return None


def seed_templates(conn, studio_id):
    cur = conn.cursor()
    for code, title, tone, body in DEFAULT_TEMPLATES:
        cur.execute(
            """
            INSERT INTO message_templates (studio_id, code, title, tone, body, is_custom, is_builtin)
            VALUES (%s, %s, %s, %s, %s, 0, 1)
            ON CONFLICT DO NOTHING
            """,
            (studio_id, code, title, tone, body),
        )


def _next_date_for_weekdays(start_d, weekdays_csv):
    allowed = {int(x) for x in weekdays_csv.split(",") if x.strip().isdigit()}
    for i in range(1, 15):
        cand = start_d + timedelta(days=i)
        if cand.isoweekday() in allowed:
            return cand.isoformat()
    return (start_d + timedelta(days=1)).isoformat()


def seed_demo_data(force=False):
    conn = get_conn()
    cur = conn.cursor()
    # 날짜가 바뀐 직후 두 요청이 함께 데모를 다시 만들면 뒤쪽이 스튜디오 코드 중복으로 실패한다
    lock_for_write(conn)

    today = today_kst()
    demo = cur.execute("SELECT created_at FROM studios WHERE is_demo = 1 ORDER BY id DESC LIMIT 1").fetchone()
    if demo and not force and str(demo["created_at"])[:10] == today.isoformat():
        conn.close()
        return

    # 데모 스튜디오에서 진행 중인 출석이 끝난 뒤에 지운다. 함께 돌면 서로의 행을 기다리다 교착이 난다
    for demo_studio in cur.execute("SELECT id FROM studios WHERE is_demo = 1 ORDER BY id").fetchall():
        lock_for_write(conn, demo_studio["id"])
    cur.execute("DELETE FROM studios WHERE is_demo = 1")

    monday = today - timedelta(days=today.isoweekday() - 1)
    d = lambda delta: (today + timedelta(days=delta)).isoformat()

    msg_soft = get_default_template_body("CARE_OVERDUE", "soft")
    msg_plain = get_default_template_body("CARE_OVERDUE", "plain")
    bank_name = "카카오뱅크"
    bank_account = "3333000000000"
    bank_holder = "김고요"
    bank_info = f"{bank_name} {bank_account} ({bank_holder})"
    studio_guide = "건물 뒤 무료 주차 3대 · 편한 운동복과 개인 물 챙겨 5분 전 도착 부탁드려요."
    renewal_guide = "만료일 이전 연장 시 기존 만료일 다음 날부터 적용됩니다. 만료 후 연장 시 재등록일 기준으로 시작됩니다."

    cur.execute(
        """
        INSERT INTO studios (
            code, name, instructor_name, categories, phone, studio_guide,
            grace_days, remind_days, remind_count,
            bank_info, bank_name, bank_account, bank_holder, toss_link_enabled, kakaopay_url,
            renewal_guide, msg_soft, msg_plain, is_demo, status, created_at
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1, 'VERIFIED', %s) RETURNING id
        """,
        (
            "goyo-jeju", "고요 필라테스", "원장님", "필라테스, 요가, 바레", "01000000000", studio_guide,
            7, 7, 2,
            bank_info, bank_name, bank_account, bank_holder, 1, "",
            renewal_guide, msg_soft, msg_plain, now_kst().strftime("%Y-%m-%d %H:%M:%S"),
        ),
    )
    studio_id = cur.fetchone()["id"]
    # 지도에서 실제로 찾아지는 주소여야 찾아오시는 길 버튼을 눌러 볼 수 있다
    cur.execute(
        "UPDATE studios SET addr_zonecode=%s, addr_road=%s, addr_jibun=%s, addr_building=%s, addr_sido=%s, addr_sigungu=%s, addr_bname=%s, addr_bcode=%s, addr_detail=%s WHERE id=%s",
        ("63208", "제주특별자치도 제주시 광양9길 10", "제주특별자치도 제주시 이도이동 1176-1", "제주시청", "제주특별자치도", "제주시", "이도이동", "5011010400", "2층", studio_id),
    )
    cur.execute(
        "UPDATE studios SET intro_tagline=%s, intro_studio=%s, intro_instructor=%s WHERE id=%s",
        (
            "제주 바다 옆, 조용히 몸을 돌보는 작은 스튜디오",
            "고요 필라테스는 최대 6명이 함께하는 소규모 스튜디오예요.\n새벽 요가부터 저녁 릴랙스까지, 하루 중 편한 시간에 오세요.",
            "10년째 몸을 가르치고 있어요. 처음이라 낯설어도 괜찮아요. 가장 편한 자세부터 같이 찾아드릴게요.",
            studio_id,
        ),
    )
    seed_templates(conn, studio_id)
    seed_default_products(conn, studio_id)

    # 반복 수업 시간표 (새벽/오전 연강/오후/저녁/주말)
    classes_data = [
        ("새벽 하타 요가", "1,2,3,4,5,6", "07:00", 50, 6, 1, 20000, ""),
        ("모닝 리포머", "1,3,5", "09:00", 50, 4, 1, 25000, ""),
        ("오전 바레 코어", "1,3,5", "10:00", 50, 6, 1, 25000, ""),
        ("화목 소도구 필라테스", "2,4", "14:00", 50, 4, 1, 25000, ""),
        ("저녁 릴랙스 요가", "1,2,3,4,5,6", "19:00", 50, 6, 1, 20000, ""),
        ("주말 모닝 요가", "6,7", "10:30", 60, 6, 1, 25000, ""),
    ]
    class_ids = []
    for title, wds, st, dur, cap, allow_t, price, closed in classes_data:
        cur.execute(
            """
            INSERT INTO classes (studio_id, title, weekdays, start_time, duration_min, capacity, allow_trial, trial_price, closed_dates, is_active)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1) RETURNING id
            """,
            (studio_id, title, wds, st, dur, cap, allow_t, price, closed),
        )
        class_ids.append(cur.fetchone()["id"])

    # 샘플 회원 (횟수권 정상/임박/만료, 주2회, 매일 자유, 홀딩, 재등록 요청 대기)
    members_data = [
        ("김지은", "01011111234", "1234", "어깨 긴장 주의", "10회권", "BOTH", 10, 4, None, d(-18), d(28), "ACTIVE"),
        ("박서연", "01022225678", "5678", "허리 디스크 병력", "10회권", "BOTH", 10, 9, None, d(-25), d(5), "ACTIVE"),
        ("김민지", "01033339012", "9012", "주 2회 오전 선호", "8회권", "BOTH", 8, 8, None, d(-37), d(-7), "ACTIVE"),
        ("정유진", "01055552468", "2468", "주 2회 저녁 참여", "주 2회 정기권", "WEEKLY", None, 0, 2, d(-10), d(20), "ACTIVE"),
        ("한소희", "01066667777", "7777", "매일 새벽 수련", "매일 자유 1개월", "PERIOD", None, 0, None, d(-5), d(25), "ACTIVE"),
        ("윤채원", "01077778888", "8888", "연장 입금 확인 대기", "10회권", "BOTH", 10, 8, None, d(-24), d(6), "ACTIVE"),
        ("최하윤", "01044443456", "3456", "출산 후 회복", "12회권", "BOTH", 12, 3, None, d(-20), d(40), "PAUSED"),
    ]

    member_ids = []
    pass_ids = []
    for name, phone, last4, memo, title, ptype, total, used, wlim, sdate, edate, status in members_data:
        cur.execute(
            "INSERT INTO members (studio_id, name, phone, phone_last4, memo, privacy_agreed, liability_agreed) VALUES (%s, %s, %s, %s, %s, 1, 1) RETURNING id",
            (studio_id, name, phone, last4, memo),
        )
        mid = cur.fetchone()["id"]
        member_ids.append(mid)
        cur.execute(
            """
            INSERT INTO passes (member_id, title, pass_type, total_count, used_count, weekly_limit, start_date, end_date, status, paused_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
            """,
            (mid, title, ptype, total, used, wlim, sdate, edate, status, d(-5) if status == "PAUSED" else None),
        )
        pass_ids.append(cur.fetchone()["id"])

    # 샘플 출석 로그 (정유진 이번 주 1회 포함)
    weekly_log_date = monday.isoformat()
    sample_logs = [
        (member_ids[0], pass_ids[0], class_ids[0], d(-2), f"{d(-2)}T06:55:00", "NORMAL", 1, "새벽 하타 요가 정상 출석"),
        (member_ids[1], pass_ids[1], class_ids[1], d(-1), f"{d(-1)}T08:52:00", "EXPIRING", 1, "모닝 리포머 만료 임박 출석"),
        (member_ids[2], pass_ids[2], class_ids[4], d(-1), f"{d(-1)}T18:55:00", "OVERDUE_VISIT", 0, "만료 후 방문 (확인 필요)"),
        (member_ids[3], pass_ids[3], class_ids[4], weekly_log_date, f"{weekly_log_date}T18:56:00", "NORMAL", 0, "주 2회 정기권 (1/2회)"),
        (member_ids[0], pass_ids[0], class_ids[0], d(-35), f"{d(-35)}T06:58:00", "NORMAL", 1, "지난달 정상 출석"),
        (member_ids[2], pass_ids[2], class_ids[4], d(-32), f"{d(-32)}T18:50:00", "MAKEUP_APPROVED", 0, "개인 사정 보강 인정"),
    ]
    for mid, pid, cid, sdate, ts, st, ded, note in sample_logs:
        cur.execute(
            """
            INSERT INTO attendance_logs (studio_id, member_id, pass_id, class_id, session_date, checked_at, check_status, count_deducted, note)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (studio_id, mid, pid, cid, sdate, ts, st, ded, note),
        )

    cur.execute(
        """
        INSERT INTO payments (studio_id, member_id, member_name, kind, product_title, amount, payment_method, paid_at, cash_receipt_status)
        VALUES (%s, %s, %s, 'REGISTER', '10회권', 220000, 'TRANSFER', %s, 'NEEDED')
        """,
        (studio_id, member_ids[0], members_data[0][0], f"{d(-2)}T10:20:00"),
    )

    # 샘플 1회 체험 신청 (입금 보고 상태 — 강사 수락/거절 즉시 테스트)
    trial_date = _next_date_for_weekdays(today, "1,2,3,4,5,6")
    cur.execute(
        """
        INSERT INTO trial_bookings (studio_id, class_id, target_date, name, phone, memo, price, payment_status, depositor_name, privacy_agreed, liability_agreed, status, requested_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'PAID_REPORTED', %s, 1, 1, 'REQUESTED', %s)
        """,
        (studio_id, class_ids[0], trial_date, "이도연", "01099991020", "[통증/주의] 손목 통증 / 요가 처음입니다", 20000, "이도연", f"{today.isoformat()}T08:15:00"),
    )

    # 샘플 재등록 요청 (윤채원, 220,000원 계좌이체 — 승인 시 10만 원 이상 현금영수증 배지 즉시 확인)
    cur.execute(
        """
        INSERT INTO renewal_requests (studio_id, member_id, pass_title, pass_type, add_count, weekly_limit, add_days, amount, payment_method, depositor_name, status, requested_at)
        VALUES (%s, %s, %s, 'BOTH', 10, NULL, 30, 220000, 'TRANSFER', %s, 'REQUESTED', %s)
        """,
        (studio_id, member_ids[5], "10회권", "윤채원", f"{today.isoformat()}T08:30:00"),
    )

    conn.commit()
    conn.close()

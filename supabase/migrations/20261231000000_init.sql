-- 고요 스튜디오 스키마 (Postgres, 테이블 16개)
-- 날짜와 시각은 앱이 ISO 문자열로 넣고 비교하므로 TEXT로 둔다. 참·거짓은 0/1 정수다.
-- 정수는 SQLite 때와 같은 64비트(BIGINT)로 둔다.

CREATE TABLE studios (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code              TEXT UNIQUE NOT NULL,
    name              TEXT NOT NULL,
    instructor_name   TEXT NOT NULL DEFAULT '원장님',
    categories        TEXT NOT NULL DEFAULT '필라테스',
    phone             TEXT DEFAULT '',
    phone_public      BIGINT NOT NULL DEFAULT 0,     -- 1이면 수강생 화면에 연락처를 보여 준다
    hold_guide        TEXT NOT NULL DEFAULT '',       -- 홀딩 규칙 안내 (300자)
    studio_guide      TEXT NOT NULL DEFAULT '',       -- 주소·주차·복장 공통 안내 ({studio_guide})
    grace_days        BIGINT NOT NULL DEFAULT 7,
    remind_days       BIGINT NOT NULL DEFAULT 7,
    remind_count      BIGINT NOT NULL DEFAULT 2,
    bank_info         TEXT NOT NULL DEFAULT '',       -- 표시용 통합 계좌 텍스트
    bank_name         TEXT NOT NULL DEFAULT '',       -- 토스 딥링크용 은행명
    bank_account      TEXT NOT NULL DEFAULT '',       -- 계좌번호
    bank_holder       TEXT NOT NULL DEFAULT '',       -- 예금주
    toss_link_enabled BIGINT NOT NULL DEFAULT 1,
    kakaopay_url      TEXT NOT NULL DEFAULT '',       -- 선택 입력 (https://qr.kakaopay.com/...)
    renewal_guide     TEXT NOT NULL DEFAULT '',
    msg_soft          TEXT NOT NULL DEFAULT '',
    msg_plain         TEXT NOT NULL DEFAULT '',
    password_hash     TEXT NOT NULL DEFAULT '',       -- werkzeug 해시, 데모 스튜디오는 빈 값(로그인 없음)
    is_demo           BIGINT NOT NULL DEFAULT 0,     -- 1이면 로그인 없이 쓰는 공개 데모
    intro_tagline     TEXT NOT NULL DEFAULT '',       -- 소개 페이지 한 줄 소개 (60자)
    intro_studio      TEXT NOT NULL DEFAULT '',       -- 스튜디오 소개글 (1000자)
    intro_instructor  TEXT NOT NULL DEFAULT '',       -- 강사 소개글 (1000자)
    link_instagram    TEXT NOT NULL DEFAULT '',       -- https:// 링크 (300자)
    link_kakao        TEXT NOT NULL DEFAULT '',
    link_map          TEXT NOT NULL DEFAULT '',
    closed_dates      TEXT NOT NULL DEFAULT '',       -- 스튜디오 전체 휴무일 YYYY-MM-DD CSV
    status            TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VERIFIED', 'SUSPENDED')), -- VERIFIED만 검색에 나오고 수강생 화면에 계좌가 열린다
    owner_phone       TEXT NOT NULL DEFAULT '',       -- 강사 휴대폰 (운영자 본인 확인용, 공개 안 함)
    owner_email       TEXT NOT NULL DEFAULT '',       -- 강사 로그인 아이디, 소문자 저장 (데모는 빈 값, 공개 안 함)
    verify_channel    TEXT NOT NULL DEFAULT '',       -- 스튜디오를 확인할 https:// 주소 0~6개, 줄바꿈 구분 (공개 안 함)
    created_at        TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    terms_agreed_at   TEXT,                           -- 개설 때 약관에 동의한 시각 (데모·시드는 NULL)
    legal_version     TEXT NOT NULL DEFAULT '',       -- 동의한 약관 판
    cash_receipt_enabled BIGINT NOT NULL DEFAULT 1,  -- 0이면 현금영수증 발급 할 일과 안내를 만들지 않는다
    addr_zonecode     TEXT NOT NULL DEFAULT '',       -- 우편번호 5자리. addr_*는 주소 검색(카카오 우편번호 서비스)에서 고른 값
    addr_road         TEXT NOT NULL DEFAULT '',       -- 도로명 주소
    addr_jibun        TEXT NOT NULL DEFAULT '',       -- 지번 주소
    addr_building     TEXT NOT NULL DEFAULT '',       -- 건물 이름
    addr_sido         TEXT NOT NULL DEFAULT '',       -- 시·도
    addr_sigungu      TEXT NOT NULL DEFAULT '',       -- 시·군·구
    addr_bname        TEXT NOT NULL DEFAULT '',       -- 법정동·리 이름
    addr_bcode        TEXT NOT NULL DEFAULT '',       -- 법정동 코드 10자리
    addr_detail       TEXT NOT NULL DEFAULT ''        -- 운영자가 적는 상세 주소 (층·호수, 60자)
);

CREATE UNIQUE INDEX idx_studios_owner_email ON studios(owner_email) WHERE owner_email <> '';

CREATE TABLE pass_products (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id   BIGINT NOT NULL,
    title       TEXT NOT NULL,
    pass_type   TEXT NOT NULL,                      -- 'BOTH' 횟수권 | 'WEEKLY' 주 N회 | 'PERIOD' 기간권
    total_count BIGINT,                            -- BOTH만
    weekly_limit BIGINT,                           -- WEEKLY만
    days        BIGINT NOT NULL,
    price       BIGINT NOT NULL DEFAULT 0,
    is_active   BIGINT NOT NULL DEFAULT 1,
    sort_order  BIGINT NOT NULL DEFAULT 0,
    created_at  TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    UNIQUE (studio_id, title),
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE
);

CREATE INDEX idx_pass_products_studio ON pass_products(studio_id, is_active, sort_order);

CREATE TABLE members (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id         BIGINT NOT NULL,
    name              TEXT NOT NULL,
    phone             TEXT NOT NULL,
    phone_last4       TEXT NOT NULL,
    memo              TEXT DEFAULT '',
    emergency_contact TEXT NOT NULL DEFAULT '',
    emergency_relation TEXT NOT NULL DEFAULT '',
    preferred_pass    TEXT DEFAULT '',
    preferred_product_id BIGINT,                   -- 등록 카드에서 고른 판매 상품 (고르지 않으면 NULL)
    register_paid_at  TEXT,                         -- 등록 카드 입금 확인 요청 시각. 승인 뒤에도 남는 이력이며 재등록은 renewal_requests가 따로 맡는다
    register_depositor TEXT DEFAULT '',             -- 등록 카드 입금 확인 요청 때 낸 입금자명 (비우면 회원 이름). 강사가 승인하면 비운다
    privacy_agreed    BIGINT NOT NULL DEFAULT 0,
    liability_agreed  BIGINT NOT NULL DEFAULT 0,
    registered_via    TEXT NOT NULL DEFAULT 'INSTRUCTOR', -- 'INSTRUCTOR' | 'SELF_CARD' | 'TRIAL_CONVERT'
    created_at        TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    health_agreed     BIGINT NOT NULL DEFAULT 0,      -- 수강생이 직접 낸 건강 정보 동의
    agreed_at         TEXT,                            -- 수강생이 동의한 시각 (강사가 추가한 회원은 NULL)
    legal_version     TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (preferred_product_id) REFERENCES pass_products(id) ON DELETE SET NULL
);

CREATE INDEX idx_members_last4 ON members(studio_id, phone_last4);

CREATE TABLE passes (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id       BIGINT NOT NULL,
    title           TEXT NOT NULL,
    pass_type       TEXT NOT NULL DEFAULT 'BOTH',   -- 'BOTH' | 'WEEKLY' | 'PERIOD'
    total_count     BIGINT,                        -- WEEKLY/PERIOD는 NULL
    used_count      BIGINT NOT NULL DEFAULT 0,
    counted_after_log_id BIGINT,                   -- used_count를 0부터 다시 세기 시작한 시점의 마지막 출석 기록 번호 (NULL이면 처음부터). attendance_logs.id는 IDENTITY라 번호가 재사용되지 않는다
    weekly_limit    BIGINT,                        -- WEEKLY 전용 (예: 2, 3)
    start_date      TEXT NOT NULL,
    end_date        TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'ACTIVE', -- 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'PAUSED' | 'CANCELLED'
    paused_at       TEXT,                           -- 홀딩 시작일 YYYY-MM-DD. status가 PAUSED일 때만 값이 있고, 해제하면 쉰 날수만큼 end_date를 늘린 뒤 NULL
    cancelled_at    TEXT,                           -- 수강권을 취소한 시각(ISO). status가 CANCELLED일 때만 값이 있고, 복원하거나 새 수강권으로 시작하면 NULL
    status_before_cancel TEXT,                      -- 취소 직전 status('ACTIVE' | 'PAUSED'). 복원 때 이 값으로 되돌린다
    cancel_refund_payment_id BIGINT,               -- 취소 때 남긴 환불 결제 줄(payments.id). 환불이 0원이면 NULL. 복원 때 이 줄을 상쇄한다
    created_at      TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE TABLE classes (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id       BIGINT NOT NULL,
    title           TEXT NOT NULL,
    weekdays        TEXT NOT NULL,                  -- ISO 요일 CSV ("1,3,5", 월=1..일=7)
    start_time      TEXT NOT NULL,                  -- HH:MM
    duration_min    BIGINT NOT NULL DEFAULT 50,
    capacity        BIGINT NOT NULL DEFAULT 4,     -- 체험 신청을 받는 자리 수
    allow_trial     BIGINT NOT NULL DEFAULT 1,
    trial_price     BIGINT NOT NULL DEFAULT 25000,
    closed_dates    TEXT NOT NULL DEFAULT '',       -- YYYY-MM-DD CSV
    one_off_date    TEXT,                           -- YYYY-MM-DD, NULL이면 요일 반복 수업
    is_active       BIGINT NOT NULL DEFAULT 1,
    created_at      TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE
);

CREATE TABLE trial_bookings (
    id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id           BIGINT NOT NULL,
    class_id            BIGINT NOT NULL,
    target_date         TEXT NOT NULL,              -- YYYY-MM-DD
    name                TEXT NOT NULL,
    phone               TEXT NOT NULL,
    memo                TEXT DEFAULT '',
    price               BIGINT NOT NULL DEFAULT 0, -- 신청 시점 체험비 스냅샷
    payment_status      TEXT NOT NULL DEFAULT 'UNPAID', -- 'UNPAID' | 'PAID_REPORTED' | 'CONFIRMED' | 'REFUND_NEEDED' | 'REFUNDED'
    depositor_name      TEXT DEFAULT '',            -- 입금 보고 때 낸 입금자명. 입금을 확인하거나 환불을 마치면 비운다
    privacy_agreed      BIGINT NOT NULL DEFAULT 0,
    liability_agreed    BIGINT NOT NULL DEFAULT 0,
    status              TEXT NOT NULL DEFAULT 'REQUESTED',
    -- 'REQUESTED' | 'CONFIRMED' | 'REJECTED' | 'ATTENDED' | 'NO_SHOW' | 'CONVERTED' | 'CANCELLED' | 'EXPIRED'
    decision_note       TEXT DEFAULT '',
    converted_member_id BIGINT,
    requested_at        TEXT NOT NULL,
    updated_at          TEXT,
    closed_at           TEXT,                       -- 강사가 완료 건을 할 일 목록에서 내린 시각 (NULL이면 목록에 보임)
    health_agreed       BIGINT NOT NULL DEFAULT 0,
    agreed_at           TEXT,
    legal_version       TEXT NOT NULL DEFAULT '',
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE CASCADE,
    FOREIGN KEY (converted_member_id) REFERENCES members(id) ON DELETE SET NULL
);

CREATE INDEX idx_trials_slot ON trial_bookings(studio_id, class_id, target_date);

CREATE TABLE renewal_requests (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id       BIGINT NOT NULL,
    member_id       BIGINT NOT NULL,
    pass_title      TEXT NOT NULL,
    pass_type       TEXT NOT NULL DEFAULT 'BOTH',   -- 'BOTH' | 'WEEKLY' | 'PERIOD'
    add_count       BIGINT,                        -- WEEKLY/PERIOD는 NULL 가능
    weekly_limit    BIGINT,
    add_days        BIGINT NOT NULL DEFAULT 30,
    amount          BIGINT NOT NULL DEFAULT 0,     -- 결제/이체 금액 (10만원 이상 현금영수증 체크)
    payment_method  TEXT NOT NULL DEFAULT 'TRANSFER', -- 'TRANSFER' | 'CARD' | 'CASH'
    depositor_name  TEXT DEFAULT '',                -- 요청 때 낸 입금자명. 승인하거나, 환불 없이 반려하거나, 환불을 마치면 비운다
    status          TEXT NOT NULL DEFAULT 'REQUESTED', -- 'REQUESTED' | 'APPROVED' | 'REJECTED'
    decision_note   TEXT NOT NULL DEFAULT '',       -- 반려 사유 (수강생 화면에 보임)
    refund_status   TEXT NOT NULL DEFAULT 'NONE',   -- 'NONE' | 'NEEDED' | 'DONE' (입금을 받은 채 반려한 요청)
    requested_at    TEXT NOT NULL,
    confirmed_at    TEXT,
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE INDEX idx_renewals_status ON renewal_requests(studio_id, status);

CREATE TABLE attendance_logs (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id       BIGINT NOT NULL,
    member_id       BIGINT NOT NULL,
    pass_id         BIGINT,
    class_id        BIGINT,                        -- 시간표 외/자율 수업은 NULL
    session_date    TEXT,                           -- YYYY-MM-DD (슬롯 기준일)
    checked_at      TEXT NOT NULL,
    check_status    TEXT NOT NULL,                  -- 'NORMAL' | 'EXPIRING' | 'OVERDUE_VISIT' | 'MAKEUP_APPROVED'
    count_deducted  BIGINT NOT NULL DEFAULT 0,
    note            TEXT DEFAULT '',
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
    FOREIGN KEY (pass_id) REFERENCES passes(id) ON DELETE SET NULL,
    FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL
);

CREATE INDEX idx_logs_checked_at ON attendance_logs(studio_id, checked_at);
CREATE INDEX idx_logs_slot ON attendance_logs(member_id, session_date, class_id);
CREATE INDEX idx_logs_pass ON attendance_logs(pass_id);

CREATE TABLE attendance_cancellations (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id       BIGINT NOT NULL,
    member_id       BIGINT NOT NULL,
    class_id        BIGINT,                        -- 시간표 외 수업이거나 수업이 삭제되면 NULL
    class_title     TEXT NOT NULL DEFAULT '',       -- 취소 시점 수업명 복사
    session_date    TEXT NOT NULL,                  -- YYYY-MM-DD
    checked_at      TEXT NOT NULL,                  -- 취소한 출석의 체크 시각
    count_restored  BIGINT NOT NULL DEFAULT 0,     -- 수강권에 되돌린 횟수 (0이면 복원 없음)
    cancelled_at    TEXT NOT NULL,
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
    FOREIGN KEY (class_id) REFERENCES classes(id) ON DELETE SET NULL
);

CREATE INDEX idx_cancellations_session ON attendance_cancellations(studio_id, session_date);

CREATE TABLE contact_logs (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    member_id       BIGINT NOT NULL,
    channel         TEXT NOT NULL,                  -- 'SMS' | 'SHARE' | 'COPY'
    reason          TEXT NOT NULL,
    sent_at         TEXT NOT NULL,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE TABLE message_templates (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id   BIGINT NOT NULL,
    code        TEXT NOT NULL,
    title       TEXT NOT NULL,
    tone        TEXT NOT NULL DEFAULT 'soft',       -- 'soft' | 'plain'
    body        TEXT NOT NULL,
    is_custom   BIGINT NOT NULL DEFAULT 0,         -- 0=내장 기본, 1=사용자 추가/수정
    is_builtin  BIGINT NOT NULL DEFAULT 1,         -- 1=기본 복원 가능
    updated_at  TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    UNIQUE (studio_id, code, tone),
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE
);

CREATE TABLE studio_photos (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id   BIGINT NOT NULL,
    kind        TEXT NOT NULL,                      -- 'PROFILE' | 'STUDIO'
    mime        TEXT NOT NULL,
    path        TEXT NOT NULL,                      -- Supabase Storage 버킷 안의 경로
    created_at  TEXT DEFAULT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS'),
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE
);

CREATE TABLE payments (
    id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id              BIGINT NOT NULL,
    member_id              BIGINT,                     -- 체험비는 NULL, 회원이 지워져도 기록은 남음
    member_name            TEXT NOT NULL,               -- 그 시점 이름 복사
    kind                   TEXT NOT NULL,               -- 'REGISTER' | 'RENEWAL' | 'EXTEND' | 'TRIAL' | 'REFUND'(수강권 취소 환불, 음수) | 'REFUND_REVERSAL'(복원 때 환불을 되돌리는 줄, 양수)
    product_title          TEXT NOT NULL,
    amount                 BIGINT NOT NULL,            -- 환불은 음수
    payment_method         TEXT NOT NULL,               -- 'TRANSFER' | 'CARD' | 'CASH'
    paid_at                TEXT NOT NULL,
    cash_receipt_status    TEXT NOT NULL DEFAULT 'NONE', -- 'NONE' | 'NEEDED' | 'ISSUED'
    cash_receipt_issued_at TEXT,
    renewal_request_id     BIGINT,
    trial_booking_id       BIGINT,
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
);

CREATE INDEX idx_payments_studio ON payments(studio_id, paid_at);
CREATE UNIQUE INDEX idx_payments_renewal ON payments(renewal_request_id) WHERE renewal_request_id IS NOT NULL;
CREATE UNIQUE INDEX idx_payments_trial_received ON payments(trial_booking_id) WHERE kind = 'TRIAL' AND amount > 0;
CREATE UNIQUE INDEX idx_payments_trial_refund ON payments(trial_booking_id) WHERE kind = 'TRIAL' AND amount < 0;

CREATE TABLE studio_reports (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id   BIGINT NOT NULL,
    reason      TEXT NOT NULL,                      -- 신고자 정보는 받지 않는다
    reported_at TEXT NOT NULL,
    handled_at  TEXT,
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE
);

CREATE TABLE studio_social_links (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id    BIGINT NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    provider     TEXT NOT NULL CHECK (provider IN ('kakao', 'naver', 'google')),
    provider_uid TEXT NOT NULL,
    linked_at    TEXT NOT NULL,
    UNIQUE (provider, provider_uid),
    UNIQUE (studio_id, provider)
);

CREATE TABLE closure_extensions (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    studio_id       BIGINT NOT NULL,
    closed_date     TEXT NOT NULL,                  -- 만료일을 늘린 스튜디오 휴무일 YYYY-MM-DD
    pass_id         BIGINT NOT NULL,
    member_id       BIGINT NOT NULL,
    end_date_before TEXT NOT NULL,
    end_date_after  TEXT NOT NULL,                  -- 되돌릴 때 수강권 만료일이 이 값(뒤에 얹힌 휴무 연장 포함) 그대로인지 본다
    created_at      TEXT NOT NULL,
    reverted_at     TEXT,                           -- 휴무일을 지우며 되돌렸거나 취소 뒤 새 수강권으로 시작한 시각 (NULL이면 연장이 살아 있음)
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (pass_id) REFERENCES passes(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_closure_extensions_pass ON closure_extensions(pass_id, closed_date) WHERE reverted_at IS NULL;
CREATE INDEX idx_closure_extensions_date ON closure_extensions(studio_id, closed_date);

-- 앱 서버만 DB에 접속한다. Supabase의 공개 키(anon)로는 어떤 행도 읽거나 쓰지 못하게 정책 없이 RLS를 켠다
ALTER TABLE studios ENABLE ROW LEVEL SECURITY;
ALTER TABLE pass_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE passes ENABLE ROW LEVEL SECURITY;
ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE trial_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE renewal_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_cancellations ENABLE ROW LEVEL SECURITY;
ALTER TABLE contact_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE message_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE studio_social_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE closure_extensions ENABLE ROW LEVEL SECURITY;

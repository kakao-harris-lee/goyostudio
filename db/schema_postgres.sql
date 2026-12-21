-- 고요 스튜디오 MVP v4.1 - PostgreSQL / Supabase 배포용 스키마 (9 Tables)

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TABLE studios (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code              VARCHAR(32) UNIQUE NOT NULL,
    name              VARCHAR(60) NOT NULL,
    instructor_name   VARCHAR(40) NOT NULL DEFAULT '원장님',
    categories        TEXT NOT NULL DEFAULT '필라테스',
    phone             VARCHAR(20) DEFAULT '',
    studio_guide      TEXT NOT NULL DEFAULT '',
    grace_days        INT NOT NULL DEFAULT 7,
    remind_days       INT NOT NULL DEFAULT 7,
    remind_count      INT NOT NULL DEFAULT 2,
    bank_info         TEXT NOT NULL DEFAULT '',
    bank_name         VARCHAR(30) NOT NULL DEFAULT '',
    bank_account      VARCHAR(40) NOT NULL DEFAULT '',
    bank_holder       VARCHAR(40) NOT NULL DEFAULT '',
    toss_link_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    kakaopay_url      TEXT NOT NULL DEFAULT '',
    renewal_guide     TEXT NOT NULL DEFAULT '',
    msg_soft          TEXT NOT NULL DEFAULT '',
    msg_plain         TEXT NOT NULL DEFAULT '',
    password_hash     TEXT NOT NULL DEFAULT '',
    is_demo           BOOLEAN NOT NULL DEFAULT FALSE,
    intro_tagline     VARCHAR(60) NOT NULL DEFAULT '',
    intro_studio      TEXT NOT NULL DEFAULT '',
    intro_instructor  TEXT NOT NULL DEFAULT '',
    link_instagram    VARCHAR(300) NOT NULL DEFAULT '',
    link_kakao        VARCHAR(300) NOT NULL DEFAULT '',
    link_map          VARCHAR(300) NOT NULL DEFAULT '',
    closed_dates      TEXT NOT NULL DEFAULT '',
    created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE members (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id         UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    name              VARCHAR(40) NOT NULL,
    phone             VARCHAR(20) NOT NULL,
    phone_last4       CHAR(4) NOT NULL,
    memo              TEXT DEFAULT '',
    emergency_contact VARCHAR(30) DEFAULT '',
    preferred_pass    VARCHAR(40) DEFAULT '',
    privacy_agreed    BOOLEAN NOT NULL DEFAULT FALSE,
    liability_agreed  BOOLEAN NOT NULL DEFAULT FALSE,
    registered_via    VARCHAR(16) NOT NULL DEFAULT 'INSTRUCTOR',
    created_at        TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_members_last4 ON members(studio_id, phone_last4);

CREATE TABLE passes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    title           VARCHAR(60) NOT NULL,
    pass_type       VARCHAR(10) NOT NULL DEFAULT 'BOTH',
    total_count     INT,
    used_count      INT NOT NULL DEFAULT 0,
    weekly_limit    INT,
    start_date      DATE NOT NULL,
    end_date        DATE NOT NULL,
    status          VARCHAR(15) NOT NULL DEFAULT 'ACTIVE',
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE classes (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id       UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    title           VARCHAR(60) NOT NULL,
    weekdays        VARCHAR(20) NOT NULL,
    start_time      CHAR(5) NOT NULL,
    duration_min    INT NOT NULL DEFAULT 50,
    capacity        INT NOT NULL DEFAULT 4,
    allow_trial     BOOLEAN NOT NULL DEFAULT TRUE,
    trial_price     INT NOT NULL DEFAULT 25000,
    closed_dates    TEXT NOT NULL DEFAULT '',
    one_off_date    DATE,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE trial_bookings (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id           UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    class_id            UUID NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    target_date         DATE NOT NULL,
    name                VARCHAR(40) NOT NULL,
    phone               VARCHAR(20) NOT NULL,
    memo                TEXT DEFAULT '',
    price               INT NOT NULL DEFAULT 0,
    payment_status      VARCHAR(16) NOT NULL DEFAULT 'UNPAID', -- 'UNPAID' | 'PAID_REPORTED' | 'CONFIRMED' | 'REFUND_NEEDED' | 'REFUNDED'
    depositor_name      VARCHAR(40) DEFAULT '',
    privacy_agreed      BOOLEAN NOT NULL DEFAULT FALSE,
    liability_agreed    BOOLEAN NOT NULL DEFAULT FALSE,
    status              VARCHAR(16) NOT NULL DEFAULT 'REQUESTED',
    decision_note       TEXT DEFAULT '',
    converted_member_id UUID REFERENCES members(id) ON DELETE SET NULL,
    requested_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ
);

CREATE INDEX idx_trials_slot ON trial_bookings(studio_id, class_id, target_date);

CREATE TABLE renewal_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id       UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    pass_title      VARCHAR(60) NOT NULL,
    pass_type       VARCHAR(10) NOT NULL DEFAULT 'BOTH',
    add_count       INT,
    weekly_limit    INT,
    add_days        INT NOT NULL DEFAULT 30,
    amount          INT NOT NULL DEFAULT 0,
    payment_method  VARCHAR(16) NOT NULL DEFAULT 'TRANSFER',
    depositor_name  VARCHAR(40) DEFAULT '',
    status          VARCHAR(16) NOT NULL DEFAULT 'REQUESTED',
    requested_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    confirmed_at    TIMESTAMPTZ
);

CREATE INDEX idx_renewals_status ON renewal_requests(studio_id, status);

CREATE TABLE attendance_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id       UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    pass_id         UUID REFERENCES passes(id) ON DELETE SET NULL,
    class_id        UUID REFERENCES classes(id) ON DELETE SET NULL,
    session_date    DATE,
    checked_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    check_status    VARCHAR(20) NOT NULL,
    count_deducted  INT NOT NULL DEFAULT 0,
    note            VARCHAR(160) DEFAULT ''
);

CREATE INDEX idx_logs_checked_at ON attendance_logs(studio_id, checked_at DESC);
CREATE INDEX idx_logs_slot ON attendance_logs(member_id, session_date, class_id);

CREATE TABLE contact_logs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id       UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
    channel         VARCHAR(15) NOT NULL,
    reason          VARCHAR(20) NOT NULL,
    sent_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE message_templates (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id   UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    code        VARCHAR(32) NOT NULL,
    title       VARCHAR(60) NOT NULL,
    tone        VARCHAR(10) NOT NULL DEFAULT 'soft',
    body        TEXT NOT NULL,
    is_custom   BOOLEAN NOT NULL DEFAULT FALSE,
    is_builtin  BOOLEAN NOT NULL DEFAULT TRUE,
    updated_at  TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (studio_id, code, tone)
);

CREATE TABLE studio_photos (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    studio_id   UUID NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    kind        VARCHAR(10) NOT NULL,
    mime        VARCHAR(30) NOT NULL,
    data        BYTEA NOT NULL,
    created_at  TIMESTAMPTZ DEFAULT NOW()
);

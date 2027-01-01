import calendar
import hmac
import json
import os
import re
import secrets
import select
import time
import unicodedata
from datetime import date, datetime, timedelta
from functools import wraps
from html import escape
from urllib.parse import parse_qs, quote, urlencode, urlsplit

import psycopg
from flask import Flask, Response, abort, g, jsonify, make_response, redirect, request, send_from_directory, session
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.routing import BaseConverter
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.serving import WSGIRequestHandler

import storage
from database import DATABASE_URL, lock_for_write, normalize_email, now_kst, seed_default_products, today_kst
from seed import seed_demo_data, seed_templates, get_default_template_body

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEB_DIST_DIR = os.path.join(BASE_DIR, "web", "dist")
IS_PRODUCTION = os.environ.get("GOYO_ENV") == "production"
INSECURE_HTTP = os.environ.get("GOYO_INSECURE_HTTP") == "1"
BASE_URL_RE = re.compile(r"(https?)://([a-z0-9-]+(?:\.[a-z0-9-]+)*)(?::([0-9]{1,5}))?/?", re.IGNORECASE | re.ASCII)


def parse_base_url(value, production, insecure_http=False):
    match = BASE_URL_RE.fullmatch(value)
    if value and (not match or not 0 < int(match[3] or 1) < 65536):
        raise RuntimeError("GOYO_BASE_URL은 https://호스트 또는 http://호스트:포트 형태여야 해요. (경로·쿼리·사용자 정보 불가)")
    if production and not (match and (match[1].lower() == "https" or insecure_http)):
        raise RuntimeError("GOYO_ENV=production에서는 https://로 시작하는 GOYO_BASE_URL이 필요해요. (인증서를 붙이기 전이면 GOYO_INSECURE_HTTP=1로 http:// 주소를 허용)")
    if not match:
        return ""
    scheme, host, port = match[1].lower(), match[2].lower(), int(match[3] or 0)
    # request.host에는 기본 포트가 없어서, 남겨 두면 같은 주소로 끝없이 넘긴다
    return f"{scheme}://{host}" + (f":{port}" if port not in (0, 443 if scheme == "https" else 80) else "")


if os.environ.get("GOYO_DOMAIN") and not IS_PRODUCTION:
    raise RuntimeError("GOYO_DOMAIN이 있으면(공개 배포) GOYO_ENV=production이어야 해요.")
if INSECURE_HTTP and not IS_PRODUCTION:
    raise RuntimeError("GOYO_INSECURE_HTTP는 GOYO_ENV=production에서만 써요.")
BASE_URL = parse_base_url(os.environ.get("GOYO_BASE_URL", ""), IS_PRODUCTION, INSECURE_HTTP)
# http로 오가는 쿠키에 Secure를 붙이면 브라우저가 버려서 로그인이 되지 않는다
SECURE_COOKIES = IS_PRODUCTION and BASE_URL.startswith("https://")
if os.environ.get("GOYO_DOMAIN") and not SECURE_COOKIES:
    raise RuntimeError("GOYO_DOMAIN이 있으면(HTTPS 프록시 배포) GOYO_BASE_URL은 https://여야 해요.")
if IS_PRODUCTION and not SECURE_COOKIES:
    print("[경고] 대표 주소가 http://라 로그인 쿠키에 Secure를 붙이지 않습니다. 인증서를 붙이면 https:// 주소로 바꿔 주세요.")
SECRET_KEY = os.environ.get("GOYO_SECRET_KEY")
if not SECRET_KEY:
    if IS_PRODUCTION:
        raise RuntimeError("GOYO_SECRET_KEY 환경 변수가 필요합니다. (GOYO_ENV=production)")
    SECRET_KEY = secrets.token_hex(32)
    print("[경고] GOYO_SECRET_KEY가 없어 임시 키를 사용합니다. 서버를 재시작하면 모든 로그인이 풀립니다.")

app = Flask(__name__, static_folder=WEB_DIST_DIR, static_url_path="")
app.config.update(
    SECRET_KEY=SECRET_KEY,
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=SECURE_COOKIES,
    PERMANENT_SESSION_LIFETIME=timedelta(days=14),
    MAX_CONTENT_LENGTH=2 * 1024 * 1024,
)
PROXY_HOPS = os.environ.get("GOYO_PROXY_HOPS") or "0"
if PROXY_HOPS not in ("0", "1", "2"):
    raise RuntimeError("GOYO_PROXY_HOPS는 0, 1, 2 중 하나여야 해요.")
if PROXY_HOPS != "0" and not IS_PRODUCTION:
    raise RuntimeError("GOYO_PROXY_HOPS가 1 이상이면(HTTPS 프록시 뒤) GOYO_ENV=production이 필요해요.")
# 대표 주소 판정이 Host에 기대므로 접속 주소만 믿는다. x_proto는 기본값이 1이라 0을 적어야 꺼진다
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=int(PROXY_HOPS), x_proto=0)

# worker가 하나라 제공자 응답을 무한정 기다리면 서비스 전체가 멈춘다
SOCIAL_TIMEOUT_SEC = 5
SOCIAL_CLIENTS = {
    "kakao": {
        "authorize_url": "https://kauth.kakao.com/oauth/authorize",
        "access_token_url": "https://kauth.kakao.com/oauth/token",
        "client_kwargs": {"token_endpoint_auth_method": "client_secret_post", "default_timeout": SOCIAL_TIMEOUT_SEC},
    },
    "naver": {
        "authorize_url": "https://nid.naver.com/oauth2.0/authorize",
        "access_token_url": "https://nid.naver.com/oauth2.0/token",
        "client_kwargs": {"token_endpoint_auth_method": "client_secret_post", "default_timeout": SOCIAL_TIMEOUT_SEC},
    },
    "google": {
        "server_metadata_url": "https://accounts.google.com/.well-known/openid-configuration",
        "client_kwargs": {"scope": "openid email", "default_timeout": SOCIAL_TIMEOUT_SEC},
    },
}


def parse_social_keys(env):
    keys = {}
    for provider in SOCIAL_CLIENTS:
        names = f"GOYO_{provider.upper()}_CLIENT_ID", f"GOYO_{provider.upper()}_CLIENT_SECRET"
        client_id, client_secret = (env.get(name, "") for name in names)
        if bool(client_id) != bool(client_secret):
            raise RuntimeError(f"{names[0]}와 {names[1]}은 둘 다 넣거나 둘 다 비워야 해요.")
        if client_id:
            keys[provider] = (client_id, client_secret)
    return keys


def build_oauth(keys):
    try:
        from authlib.integrations.flask_client import OAuth
    except ImportError as e:
        raise RuntimeError("소셜 로그인 키를 넣었는데 Authlib이 없어요. `pip install -r requirements.txt`를 실행해 주세요.") from e
    oauth = OAuth(app)
    for provider, (client_id, client_secret) in keys.items():
        oauth.register(provider, client_id=client_id, client_secret=client_secret, **SOCIAL_CLIENTS[provider])
    return oauth


SOCIAL_KEYS = parse_social_keys(os.environ)
if SOCIAL_KEYS and IS_PRODUCTION and not SECURE_COOKIES:
    raise RuntimeError("http:// 대표 주소에서는 소셜 로그인을 켤 수 없어요. 인증서를 붙여 https:// 주소로 바꾼 뒤에 켜 주세요.")
OAUTH = build_oauth(SOCIAL_KEYS) if SOCIAL_KEYS else None


def social_redirect(provider, redirect_uri):
    return OAUTH.create_client(provider).authorize_redirect(redirect_uri)


def social_identity(provider):
    client = OAUTH.create_client(provider)
    if provider == "google":
        claims = client.authorize_access_token()["userinfo"]
        return str(claims["sub"]), claims.get("email")
    if provider == "naver":
        # 네이버 토큰 요청은 state를 요구하는데 Authlib은 대조에만 쓰고 보내지 않는다
        token = client.authorize_access_token(body=urlencode({"state": request.args.get("state", "")}))
        url = "https://openapi.naver.com/v1/nid/me"
    else:
        token = client.authorize_access_token()
        url = "https://kapi.kakao.com/v2/user/me"
    response = client.get(url, token=token)
    response.raise_for_status()
    profile = response.json()
    if provider == "naver":
        return str(profile["response"]["id"]), profile["response"].get("email")
    return str(profile["id"]), profile.get("kakao_account", {}).get("email")


class StudioCodeConverter(BaseConverter):
    # api를 빼지 않으면 GET /api/register 같은 요청이 JSON 404 대신 화면을 받는다
    regex = r"(?!(?i:api)\Z)[A-Za-z0-9-]{3,30}"


app.url_map.converters["studio"] = StudioCodeConverter


def with_query(url):
    query = quote(request.query_string, safe="!$%&'()*+,/:;=?@[]")
    return f"{url}?{query}" if query else url


@app.before_request
def redirect_to_base_url():
    # 컨테이너 healthcheck가 127.0.0.1의 /api/health를 부르므로 /api/는 넘기지 않는다
    if not BASE_URL or request.method not in ("GET", "HEAD") or request.path.startswith("/api/"):
        return None
    if request.host.lower() != urlsplit(BASE_URL).netloc.lower():
        # request.path는 %2F·%3F까지 풀린 값이라 원본을 쓴다. 절대 형식 원본은 호스트를 바꿀 수 있어 쓰지 않는다
        raw = request.environ.get("RAW_URI") or request.environ.get("REQUEST_URI") or ""
        path = raw.partition("?")[0].encode("latin-1") if raw.startswith("/") else request.path
        return redirect(with_query(BASE_URL + quote(path, safe="/%:@!$&'()*+,;=")), 301)


@app.before_request
def drop_expired_social():
    # 쿠키는 서명만 되어 읽을 수 있으므로 만료된 신원·허가를 남겨 두지 않는다. 해시 자산에는 Vary: Cookie가 붙지 않게 한다
    if request.endpoint == "static":
        return
    for key in ("social_pending", "social_flow", "social_link"):
        if key in session and session[key]["exp"] <= time.time():
            del session[key]


@app.after_request
def set_cache_headers(response):
    if request.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    # /assets/../index.html은 해시 없는 파일을 내주므로 오래 캐시하면 안 된다
    hashed = request.path.startswith("/assets/") and ".." not in request.path
    if request.endpoint == "static" and hashed and response.status_code in (200, 206, 304):
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    return response


@app.errorhandler(413)
def request_too_large(_):
    return jsonify({"error": "요청 내용이 너무 커요. 크기를 줄여서 다시 시도해 주세요."}), 413

JSON_ERROR_MESSAGES = {
    400: "요청 형식이 올바르지 않아요.",
    404: "찾을 수 없어요.",
    405: "허용되지 않는 요청이에요.",
    500: "서버에서 문제가 생겼어요. 잠시 후 다시 시도해 주세요.",
}


@app.errorhandler(400)
@app.errorhandler(405)
@app.errorhandler(500)
def json_error(error):
    return jsonify({"error": JSON_ERROR_MESSAGES[error.code]}), error.code


@app.errorhandler(404)
def not_found(error):
    if request.path.startswith("/api/"):
        return json_error(error)
    return error


@app.errorhandler(psycopg.DataError)
def unstorable_input(error):
    # Postgres는 글자 사이의 NUL(0x00)처럼 저장할 수 없는 값을 거절한다
    return jsonify({"error": "입력에 쓸 수 없는 문자가 있어요."}), 400


@app.errorhandler(psycopg.OperationalError)
def database_unavailable(error):
    app.logger.error("DB 연결 오류: %s", type(error).__name__)
    return jsonify({"error": "잠시 후 다시 시도해 주세요."}), 503


seed_demo_data(force=False)
IDLE_CHECK_SEC = 30


def check_idle_connection(conn):
    # 확인 한 번이 DB 왕복 한 번이라 방금 쓴 연결은 그대로 쓴다. 쉬던 연결과, 쉬는 사이 서버가 무언가 보낸 연결(끊김 알림)만 확인해 끊겼으면 바꾼다
    if time.monotonic() - getattr(conn, "_goyo_used_at", 0) > IDLE_CHECK_SEC or select.select([conn.fileno()], [], [], 0)[0]:
        ConnectionPool.check_connection(conn)


# gunicorn 스레드 수(8)만큼만 연다. 수업 시작 무렵에 요청이 한꺼번에 몰려도 새 연결을 기다리지 않게 절반은 열어 둔다
POOL = ConnectionPool(DATABASE_URL, kwargs={"row_factory": dict_row}, min_size=4, max_size=8, check=check_idle_connection, open=True)

OCCUPIED_TRIAL_STATUSES = ("REQUESTED", "CONFIRMED", "ATTENDED")
WINDOW_MARGIN_MIN = 30
CASH_RECEIPT_THRESHOLD = 100000
TRIAL_PAYMENT_HOURS = 24
TRIAL_SLOT_DAYS = 14
TRIAL_LOOKUP_DAYS = 14
DEPOSITOR_MAX = 30
NAME_MAX = 30
MEMO_MAX = 300
EMERGENCY_RELATION_MAX = 20
STUDIO_TEXT_RULES = {
    "name": ("스튜디오 이름", 60, True, True),
    "instructor_name": ("운영자 호칭", 30, True, True),
    "categories": ("종목", 60, True, False),
    "studio_guide": ("위치·주차·복장 안내", 500, False, False),
    "renewal_guide": ("연장 기준 안내", 300, False, False),
    "bank_name": ("은행", 20, True, False),
    "bank_holder": ("예금주", 30, True, False),
    "bank_info": ("계좌 안내", 100, True, False),
    "msg_soft": ("부드러운 안내 문구", 1000, False, True),
    "msg_plain": ("담백한 안내 문구", 1000, False, True),
}
ADDRESS_LIMITS = {"zonecode": 5, "road": 120, "jibun": 120, "building": 60, "sido": 20, "sigungu": 30, "bname": 30, "bcode": 10, "detail": 60}
ADDRESS_MESSAGE = "주소는 주소 검색에서 골라 주세요."
STUDIO_NUMBER_RULES = {"remind_days": ("만료 임박 기준 일수", 60), "remind_count": ("잔여 임박 기준 횟수", 50), "grace_days": ("재등록 유예 기간", 365)}
KAKAOPAY_RE = re.compile(r"^https://(qr|link)\.kakaopay\.com/[A-Za-z0-9._~/?=&%-]*$")
NAME_MESSAGE = "이름은 줄바꿈 없이 1~30자로 입력해 주세요."
PHONE_MESSAGE = "연락처는 휴대폰 번호(010-1234-5678)로 입력해 주세요."
MEMO_MESSAGE = "메모는 300자 이하로 입력해 주세요."
EMERGENCY_MESSAGE = "비상 연락처는 전화번호(010-1234-5678)로 입력해 주세요."
EMERGENCY_RELATION_MESSAGE = f"비상 연락처 관계는 줄바꿈 없이 {EMERGENCY_RELATION_MAX}자 이하로 입력해 주세요."
HOLD_GUIDE_MAX = 300
DEPOSITOR_TOO_LONG_MESSAGE = f"입금자명은 줄바꿈 없이 {DEPOSITOR_MAX}자 이내로 입력해 주세요."
CLASS_INPUT_MESSAGE = "수업명, 요일, 시작 시간(HH:MM)을 정확히 입력해 주세요."
PASS_END_MAX_DAYS = 365 * 5
PASS_END_RANGE_MESSAGE = "만료일은 시작일부터 오늘 기준 5년 안으로 입력해 주세요."
REMAINING_ONLY_MESSAGE = "잔여 횟수는 횟수권에서만 고칠 수 있어요."
REMAINING_RANGE_MESSAGE = "잔여 횟수는 0회 이상 총 횟수 이하의 숫자로 입력해 주세요."
CLASS_NUMBER_MESSAGE = "수업 시간/정원/체험비는 숫자로 입력해 주세요."
EXPIRED_TRIAL_MESSAGE = "입금 확인 요청이 없어 자동 취소된 신청이에요."
DORMANT_AFTER_DAYS = 30
CLOSURE_EXTEND_PAST_DAYS = 7
CLOSURE_NOTICE_DAYS = 7
TRIAL_KEEP_DAYS = 14
TRIAL_NOTE_MAX = 50
REJECTED_RENEWAL_NOTICE_DAYS = 14
HOLD_VISIT_NOTE = "홀딩 중 방문 (확인 필요)"
CANCELLED_PASS_MESSAGE = "수강권을 복원한 뒤 해 주세요."

LOGIN_MAX_FAILS = 5
LOGIN_LOCK_SEC = 300
LOGIN_FAILS_MAX = 10_000
LOGIN_IP_MAX = 30
LOGIN_IP_WINDOW_SEC = 600
DEVICE_COOKIE_MAX_AGE = 180 * 24 * 3600
SIGNUP_MAX_PER_HOUR = 5
MIN_PASSWORD_LEN = 8
LEGAL_VERSION = "2026-12-31-1"
HEALTH_CONSENT_MESSAGE = "건강 정보를 적으려면 건강 정보 수집·이용에 동의해 주세요."
LEGAL_TITLES = {"terms": "이용약관", "privacy": "개인정보 처리방침", "support": "문의"}
# 없는 이메일의 로그인도 해시 계산을 거치게 해, 응답 시간으로 가입 여부를 알 수 없게 한다
DUMMY_PASSWORD_HASH = generate_password_hash(secrets.token_urlsafe(16))
INTRO_LIMITS = {"intro_tagline": 60, "intro_studio": 1000, "intro_instructor": 1000, "link_instagram": 300, "link_kakao": 300, "link_map": 300}
INTRO_LINK_RE = re.compile(r"^https://[^\s\x00-\x1f\x7f/?#]+[^\s\x00-\x1f\x7f]*$")
INTRO_LINK_KEYS = ("link_instagram", "link_kakao", "link_map")
INTRO_LABELS = {"intro_tagline": "한 줄 소개", "intro_studio": "스튜디오 소개", "intro_instructor": "운영자 소개", "link_instagram": "인스타그램 링크", "link_kakao": "카카오톡 링크", "link_map": "지도 링크"}
PHOTO_MAX_BYTES = 600 * 1024
STUDIO_PHOTO_MAX = 5
STUDIO_CODE_RE = re.compile(r"^[a-z0-9-]{3,30}$")
RESERVED_CODES = {"admin", "api", "demo", "goyo-jeju", "login", "logout", "auth", "public", "static", "studio", "studios", "root",
                  "assets", "about", "trial", "register", "pass", "qr", "terms", "privacy", "manifest", "www", "help", "support", "new"}
SITE_NAME = "고요 스튜디오"
SITE_DESCRIPTION = "요가·필라테스 1인 스튜디오의 출석, 수업, 수강권을 한곳에서 관리해요. 수강생은 앱 설치 없이 QR로 출석해요."
OG_DESCRIPTION_MAX = 100
PAGE_META = {
    "qr": ("출석 체크", "QR로 출석하고 남은 횟수와 만료일을 확인해요."),
    "trial": ("체험 신청", "1회 체험 수업을 신청해요."),
    "register": ("수강 등록", "수강 등록 카드를 작성해요."),
    "about": ("소개", "스튜디오 소개와 시간표를 확인해요."),
    "pass": ("내 수강권", "남은 횟수와 만료일을 확인해요."),
}
INDEX_CACHE = {}

# 프로세스 메모리 방식이라 단일 프로세스 전제 (테스트에서 .clear()로 초기화)
LOGIN_FAILS = {}
LOGIN_IP_LOG = {}
SIGNUP_LOG = {}
VERIFY_FAILS = {}
WRITE_LOG = {}
SEARCH_LOG = {}
SOCIAL_LOG = {}
SOCIAL_CALLBACK_MAX = 20
SOCIAL_CALLBACK_WINDOW_SEC = 600
SOCIAL_TTL_SEC = 600
SOCIAL_TAKEN_MESSAGE = "이 소셜 계정은 이미 다른 스튜디오에 연결돼 있어요."
VERIFY_FAIL_MAX = 10
VERIFY_FAIL_WINDOW_SEC = 600
VERIFY_LOCK_SEC = 600
WRITE_LIMITS = {"trial": 10, "register": 20, "renewal": 20, "report": 3}
REPORT_REASON_MIN = 5
REPORT_REASON_MAX = 300
REPORT_DAILY_MAX = 10
WRITE_WINDOW_SEC = 3600
SEARCH_LIMIT = 30
SEARCH_WINDOW_SEC = 60
VERIFY_LOCK_MESSAGE = "확인 시도가 너무 많아요. 10분 뒤에 다시 시도해 주세요."
TOO_MANY_MESSAGE = "요청이 너무 많아요. 잠시 후 다시 시도해 주세요."
SIGNUP_LIMIT_MESSAGE = "스튜디오 개설 요청이 너무 많아요. 잠시 후 다시 시도해 주세요."

OWNED_ROW_SQL = {
    "classes": "SELECT * FROM classes WHERE id=%s AND studio_id=%s",
    "members": "SELECT * FROM members WHERE id=%s AND studio_id=%s",
    "trial_bookings": "SELECT * FROM trial_bookings WHERE id=%s AND studio_id=%s",
    "renewal_requests": "SELECT * FROM renewal_requests WHERE id=%s AND studio_id=%s",
    "attendance_logs": "SELECT * FROM attendance_logs WHERE id=%s AND studio_id=%s",
    "message_templates": "SELECT * FROM message_templates WHERE id=%s AND studio_id=%s",
    "pass_products": "SELECT * FROM pass_products WHERE id=%s AND studio_id=%s",
    "payments": "SELECT * FROM payments WHERE id=%s AND studio_id=%s",
}


# 읽기만 하는 POST. 조회 요청처럼 트랜잭션 없이 돈다
READ_ONLY_POSTS = {"lookup_pass"}


def get_conn():
    # 요청 하나가 연결 하나를 쓴다. 커밋하지 않은 변경은 요청이 끝날 때 되돌린다
    if "conn" not in g:
        g.conn = POOL.getconn()
        # 조회 요청은 트랜잭션을 열고 닫는 왕복(BEGIN, ROLLBACK)을 하지 않는다. 쓰기 잠금을 잡으면 lock_for_write가 트랜잭션으로 바꾼다
        g.conn.autocommit = request.method in ("GET", "HEAD") or request.endpoint in READ_ONLY_POSTS
    return g.conn


@app.teardown_appcontext
def release_request_connection(_):
    conn = g.pop("conn", None)
    if conn:
        # 끊긴 연결에서 rollback이 실패해도 자리는 풀에 돌려준다. 풀이 닫힌 연결을 버리고 새로 만든다
        try:
            if not conn.broken:
                conn.rollback()
        except psycopg.Error:
            conn.close()
        finally:
            conn._goyo_used_at = time.monotonic()
            POOL.putconn(conn)


def like_contains(q):
    # Postgres의 LIKE는 역슬래시가 이스케이프 문자다. %와 _는 예전처럼 와일드카드로 둔다
    return "%" + q.replace("\\", "\\\\") + "%"


def json_body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        abort(make_response(error_response("요청 형식이 올바르지 않아요.", 400)))
    return data


def parse_date(s):
    return datetime.strptime(s, "%Y-%m-%d").date()


def hhmm_to_min(hhmm):
    h, m = str(hhmm).split(":")
    return int(h) * 60 + int(m)


def week_bounds(target_date):
    monday = target_date - timedelta(days=target_date.isoweekday() - 1)
    sunday = monday + timedelta(days=6)
    return monday.isoformat(), sunday.isoformat()


def get_owned(conn, table, row_id, studio_id):
    return conn.execute(OWNED_ROW_SQL[table], (row_id, studio_id)).fetchone()


OPEN_TRIAL_SQL = "(status IN ('REQUESTED', 'CONFIRMED') OR payment_status IN ('PAID_REPORTED', 'REFUND_NEEDED'))"
PAYMENT_METHODS = ("TRANSFER", "CARD", "CASH")
REFUND_MAX = 9_999_999


def record_payment(conn, studio_id, member_id, member_name, kind, product_title, amount, method, renewal_request_id=None, trial_booking_id=None):
    enabled = conn.execute("SELECT cash_receipt_enabled FROM studios WHERE id = %s", (studio_id,)).fetchone()["cash_receipt_enabled"]
    needs_receipt = enabled and kind != "REFUND_REVERSAL" and method in ("TRANSFER", "CASH") and amount >= CASH_RECEIPT_THRESHOLD
    cur = conn.execute(
        """
        INSERT INTO payments (studio_id, member_id, member_name, kind, product_title, amount, payment_method, paid_at, cash_receipt_status, renewal_request_id, trial_booking_id)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
        """,
        (studio_id, member_id, member_name, kind, product_title, amount, method, now_kst().isoformat(timespec="seconds"),
         "NEEDED" if needs_receipt else "NONE", renewal_request_id, trial_booking_id),
    )
    return cur.fetchone()["id"]


def is_sql_int(value):
    return type(value) is int and -(2**63) <= value < 2**63


def find_active_product(conn, studio_id, product_id):
    if not is_sql_int(product_id):
        return None
    return conn.execute(
        "SELECT * FROM pass_products WHERE id = %s AND studio_id = %s AND is_active = 1", (product_id, studio_id)
    ).fetchone()


def only_digits(value):
    return re.sub(r"\D", "", str(value or ""))


MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
CONTACT_CHANNELS = ("SMS", "SHARE", "COPY")
TEMPLATE_TONES = ("soft", "plain")
TEMPLATE_TITLE_MAX = 40
TEMPLATE_BODY_MAX = 1000
TEMPLATE_MESSAGE = f"템플릿 이름은 줄바꿈 없이 1~{TEMPLATE_TITLE_MAX}자, 내용은 1~{TEMPLATE_BODY_MAX}자로 입력해 주세요."
LAST4_MESSAGE = "연락처 뒤 4자리를 숫자로 입력해 주세요."


def valid_last4(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9]{4}", value) is not None


PHONE_CHARS_RE = re.compile(r"[0-9 ()+.-]*")


def normalize_mobile(value):
    if not isinstance(value, str) or not PHONE_CHARS_RE.fullmatch(value):
        return None
    digits = only_digits(value)
    if digits.startswith("82") and digits[2:3] == "1":
        digits = "0" + digits[2:]
    return digits if re.fullmatch(r"01[0-9]{8,9}", digits) else None


def normalize_phone(value):
    if not isinstance(value, str) or not PHONE_CHARS_RE.fullmatch(value):
        return None
    if not value.strip():
        return ""
    digits = only_digits(value)
    if digits.startswith("82"):
        digits = "0" + digits[2:]
    return digits if re.fullmatch(r"0[0-9]{8,10}", digits) else None


def normalize_account(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9 -]*", value):
        return None
    if not value.strip():
        return ""
    digits = only_digits(value)
    return digits if 7 <= len(digits) <= 16 else None


# str.strip()이 떼는 공백 전부와 U+200D. 정규식 대신 strip(chars)를 써야 입력 길이에 선형이다
TRIM_CHARS = "\t\n\x0b\x0c\r\x1c\x1d\x1e\x1f \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\u200d"


def clean_text(value, limit, single_line=True):
    if not isinstance(value, str):
        return None
    # 붙여넣기에 끼는 보이지 않는 서식 문자는 지운다. U+200D는 🧘‍♀️처럼 이어 붙인 이모지에 쓰인다
    text = "".join(ch for ch in value if ch == "\u200d" or unicodedata.category(ch) != "Cf")
    text = text.strip(TRIM_CHARS)
    allowed = "" if single_line else "\n\r\t"
    hidden = any(ch not in allowed and ch != "\u200d" and (cat[0] == "C" or cat in ("Zl", "Zp")) for ch, cat in ((ch, unicodedata.category(ch)) for ch in text))
    return None if hidden or len(text) > limit else text


def person_fields(data, current=None):
    name = clean_text(data.get("name", current["name"] if current else ""), NAME_MAX)
    phone = current["phone"] if current and "phone" not in data else normalize_mobile(data.get("phone"))
    memo = clean_text(data.get("memo", (current["memo"] or "") if current else ""), MEMO_MAX, single_line=False)
    error = NAME_MESSAGE if not name else PHONE_MESSAGE if not phone else MEMO_MESSAGE if memo is None else None
    return name, phone, memo, error


def studio_dict(studio):
    d = dict(studio)
    d.pop("password_hash", None)
    d["is_demo"] = bool(d["is_demo"])
    d["cash_receipt_enabled"] = bool(d["cash_receipt_enabled"])
    d["address"] = studio_address(studio)
    for key in ADDRESS_LIMITS:
        del d[f"addr_{key}"]
    return d


def studio_address(studio):
    if not (studio["addr_road"] or studio["addr_jibun"]):
        return None
    return {key: studio[f"addr_{key}"] for key in ADDRESS_LIMITS}


def is_verified(studio):
    return studio["status"] == "VERIFIED"


def public_studio(studio):
    verified = is_verified(studio)
    public = {
        "code": studio["code"],
        "name": studio["name"],
        "instructor_name": studio["instructor_name"],
        "categories": studio["categories"],
        "verified": verified,
        "bank_info": studio["bank_info"] if verified else "",
        "bank_name": studio["bank_name"] if verified else "",
        "bank_account": studio["bank_account"] if verified else "",
        "bank_holder": studio["bank_holder"] if verified else "",
        "toss_link_enabled": bool(studio["toss_link_enabled"]),
        "kakaopay_url": studio["kakaopay_url"] if verified else "",
        "renewal_guide": studio["renewal_guide"],
        "hold_guide": studio["hold_guide"],
        "is_demo": bool(studio["is_demo"]),
    }
    if studio["phone_public"] and studio["phone"]:
        public["phone"] = studio["phone"]
    return public


PUBLIC_STATUS_KEYS = ("state", "label", "remain", "remain_text", "end_date", "carry_until", "paused_at", "closure_extended")
PUBLIC_RENEWAL_KEYS = ("pass_title", "amount", "payment_method")
PUBLIC_REJECTED_RENEWAL_KEYS = ("decision_note", "refund_status")


def public_renewal(renewal, keys=PUBLIC_RENEWAL_KEYS):
    return {k: renewal[k] for k in keys} if renewal else None


def public_member(member):
    return {
        "id": member["id"],
        "name": member["name"],
        "phone_last4": member["phone_last4"],
        "pass": {"title": member["pass"]["title"]} if member["pass"] else None,
        "status": {k: member["status"][k] for k in PUBLIC_STATUS_KEYS if k in member["status"]},
        "pending_renewal": public_renewal(member["pending_renewal"]),
        "rejected_renewal": public_renewal(member["rejected_renewal"], PUBLIC_REJECTED_RENEWAL_KEYS),
    }


PUBLIC_TRIAL_KEYS = ("id", "class_title", "target_date", "start_time", "name", "status", "payment_status", "expires_at")


def public_trial(booking):
    public = {k: booking[k] for k in PUBLIC_TRIAL_KEYS}
    if booking["status"] == "REJECTED":
        public["decision_note"] = booking["decision_note"]
    return public


def member_with_phone(conn, studio_id, phone):
    digits = only_digits(phone)
    rows = conn.execute("SELECT id, name, phone FROM members WHERE studio_id=%s AND phone_last4=%s ORDER BY id", (studio_id, digits[-4:]))
    return next((m for m in rows if only_digits(m["phone"]) == digits), None)


def guest_member(conn, studio, data):
    last4 = data.get("phone_last4")
    member_id = data.get("member_id")
    if not is_sql_int(member_id):
        return None
    m = conn.execute("SELECT * FROM members WHERE id=%s AND studio_id=%s", (member_id, studio["id"])).fetchone()
    if not m or m["phone_last4"] != last4:
        return None
    return m


def with_josa(word, after_consonant, after_vowel):
    last = word[-1:]
    # 숫자는 읽는 소리(영·일·삼·육·칠·팔)의 받침을 따른다
    has_batchim = last in set("013678") or ("가" <= last <= "힣" and (ord(last) - ord("가")) % 28)
    return word + (after_consonant if has_batchim else after_vowel)


def error_response(message, status, **extra):
    return jsonify({"error": message, **extra}), status


def load_studio_by_code(code):
    conn = get_conn()
    studio = conn.execute("SELECT * FROM studios WHERE code=%s", (code,)).fetchone()
    if studio and studio["is_demo"] and str(studio["created_at"])[:10] != today_kst().isoformat():
        seed_demo_data(force=True)
        return load_studio_by_code(code)
    return studio


def password_token(studio):
    # 세션 쿠키는 서명만 되고 읽을 수 있으므로 해시 조각을 그대로 넣지 않는다
    return hmac.new(app.secret_key.encode(), studio["password_hash"].encode(), "sha256").hexdigest()[:32]


def device_signature(studio, nonce):
    message = f"device-cookie:{studio['id']}:{nonce}:{studio['password_hash']}"
    return hmac.new(app.secret_key.encode(), message.encode(), "sha256").hexdigest()


def device_nonce(studio):
    if not studio or not studio["password_hash"]:
        return None
    nonce, _, signature = request.cookies.get(f"goyo_dev_{studio['id']}", "").partition(".")
    if nonce and signature and hmac.compare_digest(signature.encode(), device_signature(studio, nonce).encode()):
        return nonce
    return None


def login_fail_key(studio, email):
    nonce = device_nonce(studio)
    return (email, nonce) if nonce else email


def issue_device_cookie(response, studio):
    nonce = device_nonce(studio) or secrets.token_urlsafe(16)
    response.set_cookie(f"goyo_dev_{studio['id']}", f"{nonce}.{device_signature(studio, nonce)}", max_age=DEVICE_COOKIE_MAX_AGE,
                        path="/", httponly=True, samesite="Lax", secure=SECURE_COOKIES)
    return response


def login_session(studio):
    session.clear()
    session.permanent = True
    session["studio_id"] = studio["id"]
    session["pw"] = password_token(studio)


def is_logged_in(studio):
    return session.get("studio_id") == studio["id"] and session.get("pw") == password_token(studio)


# 공개 데모는 로그인 없이 누구나 쓰므로, 운영에서는 글을 남길 수 없는 요청만 받는다
DEMO_BUTTON_ENDPOINTS = {
    "activate_member", "add_closure", "approve_makeup", "approve_renewal", "cancel_pass", "close_trial", "convert_trial_to_member", "extend_pass",
    "manual_attendance", "mark_cash_receipt_issued", "mark_renewal_refunded", "mark_trial_refunded", "reset_template", "restore_pass",
}
# web/이 버튼으로 채워 보내는 글. 화면의 선택지를 바꾸면 여기도 바꾼다
DEMO_PRESET_TEXTS = {
    "decide_trial": ("note", ("", "입금 확인", "노쇼", "정원 마감", "일정 불가", "다른 시간 제안")),
    "reject_renewal": ("note", ("입금이 확인되지 않았어요", "금액이 맞지 않아요", "수강권을 다시 골라 주세요")),
    "log_contact": ("reason", ("EXPIRING", "OVERDUE", "PAUSED", "NORMAL", "PENDING", "CANCELLED", "MESSAGE")),
}


def demo_write_allowed(studio):
    if request.method == "DELETE" or request.endpoint in DEMO_BUTTON_ENDPOINTS:
        return True
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return False
    if request.endpoint == "member_detail":
        # 수정 화면은 만료일·횟수만 바꿔도 이름·연락처·메모를 함께 보내므로 저장될 값이 그대로면 받는다
        sent = data.keys() & {"name", "phone", "memo"}
        if not sent:
            return True
        m = get_owned(get_conn(), "members", request.view_args["member_id"], studio["id"])
        if not m:
            return False
        name, phone, memo, error = person_fields(data, m)
        return not error and (name, phone, memo) == (m["name"], m["phone"], m["memo"] or "")
    if request.endpoint == "studio_endpoint":
        return data.keys() == {"closed_dates"}
    if request.endpoint == "class_detail":
        return data.keys() <= {"is_active", "allow_trial", "closed_dates"}
    if request.endpoint == "product_detail":
        # 숨기기 버튼은 상품 전체를 다시 보내므로 이름이 그대로일 때만 받는다
        row = get_conn().execute("SELECT title FROM pass_products WHERE id=%s AND studio_id=%s", (request.view_args["product_id"], studio["id"])).fetchone()
        return bool(row) and data.get("title") == row["title"]
    if request.endpoint in DEMO_PRESET_TEXTS:
        key, presets = DEMO_PRESET_TEXTS[request.endpoint]
        return data.get(key, "") in presets
    return False


def studio_api(instructor=False, query_code=False):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            code = request.headers.get("X-Studio-Code", "").strip()
            if query_code and not code:
                code = request.args.get("studio", "").strip()
            studio = load_studio_by_code(code)
            if not studio:
                return error_response("스튜디오를 찾을 수 없어요.", 404)
            if instructor and not studio["is_demo"] and not is_logged_in(studio):
                return error_response("로그인이 필요해요.", 401, code="AUTH_REQUIRED")
            if IS_PRODUCTION and instructor and studio["is_demo"] and request.method != "GET" and not demo_write_allowed(studio):
                return error_response("데모에서는 글을 바꿀 수 없어요.", 403)
            g.studio = studio
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def client_ip():
    return request.remote_addr or "unknown"


def recent_times(log, key, window):
    now = time.time()
    if len(log) > 1000:
        for k in [k for k, v in list(log.items()) if not v or now - v[-1] >= window]:
            del log[k]
    times = [t for t in log.get(key, []) if now - t < window]
    if times:
        log[key] = times
    else:
        log.pop(key, None)
    return times


def verify_guarded(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        entry = VERIFY_FAILS.get((client_ip(), g.studio["id"]))
        if entry and entry["locked_until"] > time.time() and not is_logged_in(g.studio):
            return error_response(VERIFY_LOCK_MESSAGE, 429)
        return fn(*args, **kwargs)
    return wrapper


def note_verify_failure():
    studio = g.studio
    if is_logged_in(studio):
        return
    now = time.time()
    key = (client_ip(), studio["id"])
    if len(VERIFY_FAILS) > 1000:
        for k in [k for k, v in list(VERIFY_FAILS.items()) if v["locked_until"] <= now and not any(now - t < VERIFY_FAIL_WINDOW_SEC for t in v["times"])]:
            del VERIFY_FAILS[k]
    entry = VERIFY_FAILS.setdefault(key, {"times": [], "locked_until": 0})
    entry["times"] = [t for t in entry["times"] if now - t < VERIFY_FAIL_WINDOW_SEC] + [now]
    if len(entry["times"]) >= VERIFY_FAIL_MAX:
        entry["times"] = []
        entry["locked_until"] = now + VERIFY_LOCK_SEC


CLOSED_STUDIO_MESSAGE = "스튜디오 확인이 끝난 뒤에 신청할 수 있어요. 운영자에게 직접 문의해 주세요."
LOGIN_LOCKED_MESSAGE = "로그인 시도가 너무 많아요. 5분 뒤에 다시 시도해 주세요."


def login_locked(key):
    return LOGIN_FAILS.get(key, (0, 0, 0))[1] > time.time()


def note_login_failure(key):
    now = time.time()
    if len(LOGIN_FAILS) > 1000:
        for k in [k for k, (_, until, last) in list(LOGIN_FAILS.items()) if until <= now and now - last >= LOGIN_LOCK_SEC]:
            del LOGIN_FAILS[k]
    # 다시 넣어야 dict 순서가 마지막 실패 순서가 되어 맨 앞이 가장 오래된 기록이 된다
    fails, until, _ = LOGIN_FAILS.pop(key, (0, 0, 0))
    fails = 1 if until and until <= now else fails + 1
    LOGIN_FAILS[key] = (fails, now + LOGIN_LOCK_SEC if fails >= LOGIN_MAX_FAILS else 0, now)
    while len(LOGIN_FAILS) > LOGIN_FAILS_MAX:
        # 방금 넣은 기록까지 빼 주지 않으면 나머지가 모두 잠겼을 때 새 대상의 실패가 쌓이지 않는다
        unlocked = (k for k, (_, until, _) in list(LOGIN_FAILS.items()) if until <= now and k != key)
        LOGIN_FAILS.pop(next(unlocked, next(iter(LOGIN_FAILS))), None)


def verified_studio_only(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not is_verified(g.studio):
            return error_response(CLOSED_STUDIO_MESSAGE, 403)
        return fn(*args, **kwargs)
    return wrapper


def write_limited(kind):
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            key = (kind, client_ip(), g.studio["id"])
            exempt = is_logged_in(g.studio)
            if not exempt and len(recent_times(WRITE_LOG, key, WRITE_WINDOW_SEC)) >= WRITE_LIMITS[kind]:
                return error_response(TOO_MANY_MESSAGE, 429)
            response = make_response(fn(*args, **kwargs))
            if not exempt and response.status_code < 300:
                WRITE_LOG.setdefault(key, []).append(time.time())
            return response
        return wrapper
    return decorator


def depositor_name_from(data, fallback):
    provided = data.get("depositor_name")
    if provided is None:
        return fallback
    text = clean_text(provided, DEPOSITOR_MAX)
    return None if text is None else text or fallback


def build_payment_guide(studio, price):
    verified = is_verified(studio)
    return {
        "price": price,
        "bank_info": studio["bank_info"] if verified else "",
        "bank_name": studio["bank_name"] if verified else "",
        "bank_account": studio["bank_account"] if verified else "",
        "bank_holder": studio["bank_holder"] if verified else "",
        "toss_deeplink": build_toss_deeplink(studio, price),
        "kakaopay_url": studio["kakaopay_url"] if verified else "",
    }


def guest_trial(conn, trial_id, studio, data):
    t = get_owned(conn, "trial_bookings", trial_id, studio["id"])
    phone = normalize_mobile(data.get("phone"))
    if not t or not phone or only_digits(t["phone"]) != phone:
        return None
    return t


def format_bank_info(bank_name, bank_account, bank_holder, fallback=""):
    if bank_name or bank_account:
        holder_part = f"({bank_holder})" if bank_holder else ""
        return " ".join(part for part in (bank_name, bank_account, holder_part) if part)
    return fallback


def build_toss_deeplink(studio_row, amount):
    if not studio_row["toss_link_enabled"] or not is_verified(studio_row):
        return ""
    bank = (studio_row["bank_name"] or "").strip()
    acc_digits = re.sub(r"\D", "", studio_row["bank_account"] or "")
    amt = int(amount or 0)
    if not bank or not acc_digits:
        return ""
    from urllib.parse import quote
    q = f"bank={quote(bank)}&accountNo={acc_digits}"
    if amt > 0:
        q += f"&amount={amt}"
    return f"supertoss://send?{q}"


def active_classes(conn, studio_id):
    return conn.execute(
        "SELECT * FROM classes WHERE studio_id = %s AND is_active = 1 ORDER BY start_time ASC, id ASC",
        (studio_id,),
    ).fetchall()


def classes_on_date(rows, studio_closed, target_date):
    wd = str(target_date.isoweekday())
    date_iso = target_date.isoformat()
    if date_iso in studio_closed.split(","):
        return []
    result = []
    for r in rows:
        if r["one_off_date"]:
            if r["one_off_date"] == date_iso:
                result.append(dict(r))
            continue
        wds = [x.strip() for x in (r["weekdays"] or "").split(",") if x.strip()]
        closed = {x.strip() for x in (r["closed_dates"] or "").split(",") if x.strip()}
        if wd in wds and date_iso not in closed:
            result.append(dict(r))
    return result


def get_classes_on_date(conn, studio, target_date):
    return classes_on_date(active_classes(conn, studio["id"]), studio["closed_dates"], target_date)


def valid_start_time(value):
    return re.fullmatch(r"([01][0-9]|2[0-3]):[0-5][0-9]", value) is not None


def trial_expires_at(t, start_time):
    if t["status"] != "REQUESTED" or t["payment_status"] != "UNPAID" or t["price"] <= 0:
        return None
    by_request = datetime.fromisoformat(t["requested_at"]) + timedelta(hours=TRIAL_PAYMENT_HOURS)
    return min(by_request, datetime.fromisoformat(f"{t['target_date']}T{start_time}:00"))


def expire_unpaid_trials(conn, studio_id):
    now = now_kst()
    rows = conn.execute(
        """
        SELECT t.*, c.start_time FROM trial_bookings t JOIN classes c ON c.id = t.class_id
        WHERE t.studio_id = %s AND t.status = 'REQUESTED' AND t.payment_status = 'UNPAID' AND t.price > 0
        """,
        (studio_id,),
    ).fetchall()
    ids = [t["id"] for t in rows if trial_expires_at(t, t["start_time"]) <= now]
    for trial_id in ids:
        conn.execute(
            "UPDATE trial_bookings SET status='EXPIRED', updated_at=%s WHERE id=%s AND status='REQUESTED' AND payment_status='UNPAID'",
            (now.isoformat(timespec="seconds"), trial_id),
        )
    # 쓰기 잠금 안에서 불리면 호출한 쪽이 커밋할 때까지 잠금을 놓지 않는다.
    if ids and not conn.execute("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()").fetchone():
        conn.commit()


def with_expiry(booking):
    expires = trial_expires_at(booking, booking["start_time"])
    booking["expires_at"] = expires.isoformat(timespec="seconds") if expires else None
    return booking


def occupied_trials_between(conn, studio_id, first_iso, last_iso):
    rows = conn.execute(
        """
        SELECT class_id, target_date, COUNT(*) AS cnt FROM trial_bookings
        WHERE studio_id = %s AND target_date BETWEEN %s AND %s
          AND status IN ('REQUESTED', 'CONFIRMED', 'ATTENDED')
        GROUP BY class_id, target_date
        """,
        (studio_id, first_iso, last_iso),
    ).fetchall()
    return {(r["class_id"], r["target_date"]): r["cnt"] for r in rows}


def count_occupied_trials(conn, studio_id, class_id, target_date_iso):
    row = conn.execute(
        """
        SELECT COUNT(*) AS cnt FROM trial_bookings
        WHERE studio_id = %s AND class_id = %s AND target_date = %s
          AND status IN ('REQUESTED', 'CONFIRMED', 'ATTENDED')
        """,
        (studio_id, class_id, target_date_iso),
    ).fetchone()
    return row["cnt"]


def count_week_visits(conn, member_id, target_date):
    mon, sun = week_bounds(target_date)
    row = conn.execute(
        """
        SELECT COUNT(*) AS cnt FROM attendance_logs
        WHERE member_id = %s
          AND COALESCE(session_date, substr(checked_at, 1, 10)) BETWEEN %s AND %s
          AND check_status IN ('NORMAL', 'EXPIRING')
        """,
        (member_id, mon, sun),
    ).fetchone()
    return row["cnt"]


def count_today_visits(conn, member_id, date_iso):
    row = conn.execute(
        """
        SELECT COUNT(*) AS cnt FROM attendance_logs
        WHERE member_id = %s
          AND COALESCE(session_date, substr(checked_at, 1, 10)) = %s
          AND check_status IN ('NORMAL', 'EXPIRING', 'OVERDUE_VISIT', 'MAKEUP_APPROVED')
        """,
        (member_id, date_iso),
    ).fetchone()
    return row["cnt"]


def evaluate_member(conn, member_row, pass_row, studio_row, today=None, week_used=None):
    today = today or today_kst()
    if not pass_row:
        return {"state": "PENDING", "label": "등록 확인 대기", "remain": None, "remain_text": "-", "end_date": "-", "pass_type": "BOTH"}

    ptype = pass_row["pass_type"] or "BOTH"
    if pass_row["status"] == "PENDING":
        return {"state": "PENDING", "label": "등록 카드 제출됨", "remain": None, "remain_text": "대기", "end_date": pass_row["end_date"], "pass_type": ptype}
    if pass_row["status"] == "CANCELLED":
        return {"state": "CANCELLED", "label": "수강권 취소", "remain": None, "remain_text": "-", "end_date": pass_row["end_date"], "pass_type": ptype}

    end_d = parse_date(pass_row["end_date"])
    days_left = (end_d - today).days
    dormant = {"dormant": True} if -days_left > DORMANT_AFTER_DAYS else {}

    if ptype == "WEEKLY":
        wlim = pass_row["weekly_limit"] or 2
        if week_used is None:
            week_used = count_week_visits(conn, member_row["id"], today)
        remain_week = max(0, wlim - week_used)
        remain_text = f"이번 주 {week_used}/{wlim}회"
        if pass_row["status"] == "PAUSED":
            return {"state": "PAUSED", "label": "홀딩 중", "remain": remain_week, "remain_text": remain_text, "week_used": week_used, "weekly_limit": wlim, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
        if today > end_d:
            return {"state": "OVERDUE", "label": "기간 만료", "remain": remain_week, "remain_text": remain_text, "week_used": week_used, "weekly_limit": wlim, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype, **dormant}
        if days_left <= studio_row["remind_days"]:
            return {"state": "EXPIRING", "label": f"만료 임박 (D-{max(0, days_left)})", "remain": remain_week, "remain_text": remain_text, "week_used": week_used, "weekly_limit": wlim, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
        if week_used >= wlim:
            return {"state": "NORMAL", "label": f"주간 한도 완료 ({week_used}/{wlim})", "remain": 0, "remain_text": remain_text, "week_used": week_used, "weekly_limit": wlim, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
        return {"state": "NORMAL", "label": f"정상 ({week_used}/{wlim}회)", "remain": remain_week, "remain_text": remain_text, "week_used": week_used, "weekly_limit": wlim, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}

    if ptype == "PERIOD":
        remain_text = "자유 이용"
        if pass_row["status"] == "PAUSED":
            return {"state": "PAUSED", "label": "홀딩 중", "remain": None, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
        if today > end_d:
            return {"state": "OVERDUE", "label": "기간 만료", "remain": None, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype, **dormant}
        if days_left <= studio_row["remind_days"]:
            return {"state": "EXPIRING", "label": f"만료 임박 (D-{max(0, days_left)})", "remain": None, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
        return {"state": "NORMAL", "label": "정상 (자유)", "remain": None, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}

    total = pass_row["total_count"]
    used = pass_row["used_count"]
    remain = max(0, (total - used)) if total is not None else None
    remain_text = f"{remain}회" if remain is not None else "-"
    if pass_row["status"] == "PAUSED":
        return {"state": "PAUSED", "label": "홀딩 중", "remain": remain, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
    if (today > end_d) or (remain is not None and remain <= 0):
        expired = today > end_d
        result = {"state": "OVERDUE", "label": f"기간 만료 (잔여 {remain}회)" if expired and remain else "남은 횟수 없음", "remain": remain, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype, **dormant}
        carry_end = end_d + timedelta(days=studio_row["grace_days"])
        if expired and remain and today <= carry_end:
            result["carry_until"] = carry_end.isoformat()
        return result
    if (days_left <= studio_row["remind_days"]) or (remain is not None and remain <= studio_row["remind_count"]):
        return {"state": "EXPIRING", "label": f"만료 임박 (D-{max(0, days_left)})", "remain": remain, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}
    return {"state": "NORMAL", "label": "정상", "remain": remain, "remain_text": remain_text, "end_date": pass_row["end_date"], "days_left": days_left, "pass_type": ptype}


# 회원 한 명에 딸린 값(수강권, 이번 주 출석, 연락, 재등록 요청)을 회원 수와 상관없이 한 번에 읽는다
MEMBER_EXTRAS_SQL = """
    SELECT m.id AS member_id,
      (SELECT row_to_json(p) FROM passes p WHERE p.member_id = m.id ORDER BY p.id DESC LIMIT 1) AS pass,
      (SELECT COUNT(*) FROM attendance_logs l WHERE l.member_id = m.id
         AND COALESCE(l.session_date, substr(l.checked_at, 1, 10)) BETWEEN %(monday)s AND %(sunday)s
         AND l.check_status IN ('NORMAL', 'EXPIRING')) AS week_used,
      (SELECT COUNT(*) FROM attendance_logs l WHERE l.member_id = m.id AND l.check_status = 'OVERDUE_VISIT') AS overdue_visits,
      (SELECT MAX(e.closed_date) FROM closure_extensions e
         WHERE e.pass_id = (SELECT MAX(id) FROM passes WHERE member_id = m.id) AND e.reverted_at IS NULL AND e.closed_date >= %(notice_from)s) AS closure_extended,
      (SELECT json_build_object('channel', c.channel, 'sent_at', c.sent_at) FROM contact_logs c
         WHERE c.member_id = m.id AND c.sent_at LIKE %(today_like)s ORDER BY c.id DESC LIMIT 1) AS contacted_today,
      (SELECT row_to_json(r) FROM renewal_requests r WHERE r.member_id = m.id AND r.status = 'REQUESTED' ORDER BY r.id DESC LIMIT 1) AS pending_renewal,
      (SELECT row_to_json(r) FROM renewal_requests r WHERE r.member_id = m.id AND r.status = 'APPROVED' ORDER BY r.id DESC LIMIT 1) AS last_renewal,
      (SELECT row_to_json(r) FROM renewal_requests r WHERE r.member_id = m.id AND r.status = 'REJECTED' ORDER BY r.id DESC LIMIT 1) AS rejected_renewal,
      (SELECT MAX(r.id) FROM renewal_requests r WHERE r.member_id = m.id) AS last_request_id
    FROM unnest(%(ids)s::bigint[]) AS m(id)
"""


def member_dicts(conn, members, studio):
    if not members:
        return []
    today = today_kst()
    monday, sunday = week_bounds(today)
    extras = {r["member_id"]: r for r in conn.execute(MEMBER_EXTRAS_SQL, {
        "ids": [m["id"] for m in members], "monday": monday, "sunday": sunday, "today_like": f"{today.isoformat()}%",
        "notice_from": (today - timedelta(days=CLOSURE_NOTICE_DAYS)).isoformat(),
    })}
    return [member_dict(m, extras[m["id"]], studio, today) for m in members]


def row_to_member_dict(conn, m, studio):
    return member_dicts(conn, [m], studio)[0]


def member_dict(m, extra, studio, today):
    p = extra["pass"]
    ev = evaluate_member(None, m, p, studio, today, week_used=extra["week_used"])
    if ev["state"] == "PAUSED":
        ev["paused_at"] = p["paused_at"]
    if p and ev["state"] not in ("PENDING", "CANCELLED") and extra["closure_extended"]:
        ev["closure_extended"] = extra["closure_extended"]
    contacted_today, overdue_cnt = extra["contacted_today"], extra["overdue_visits"]
    pending_renewal, last_renewal, rejected_renewal = extra["pending_renewal"], extra["last_renewal"], extra["rejected_renewal"]
    if rejected_renewal and rejected_renewal["refund_status"] != "NEEDED":
        notice_ends = datetime.fromisoformat(rejected_renewal["confirmed_at"]) + timedelta(days=REJECTED_RENEWAL_NOTICE_DAYS)
        if rejected_renewal["id"] != extra["last_request_id"] or notice_ends <= now_kst():
            rejected_renewal = None
    m_dict = dict(m)
    return {
        "id": m["id"],
        "name": m["name"],
        "phone": m["phone"],
        "phone_last4": m["phone_last4"],
        "memo": m["memo"] or "",
        "emergency_contact": m_dict.get("emergency_contact", ""),
        "emergency_relation": m_dict.get("emergency_relation", ""),
        "preferred_pass": m_dict.get("preferred_pass", ""),
        "preferred_product_id": m_dict.get("preferred_product_id"),
        "register_paid_at": m_dict.get("register_paid_at"),
        "register_depositor": m_dict.get("register_depositor", ""),
        "privacy_agreed": bool(m_dict.get("privacy_agreed", 0)),
        "liability_agreed": bool(m_dict.get("liability_agreed", 0)),
        "health_agreed": bool(m["health_agreed"]),
        "registered_via": m_dict.get("registered_via", "INSTRUCTOR"),
        "pass": p,
        "status": ev,
        "overdue_visits": overdue_cnt,
        "contacted_today": contacted_today,
        "pending_renewal": pending_renewal,
        "last_renewal": last_renewal,
        "rejected_renewal": rejected_renewal,
    }


def pass_defaults_from_choice(pass_type, total_count=None, weekly_limit=None, title=""):
    pt = (pass_type or "BOTH").upper()
    if pt == "WEEKLY":
        wl = int(weekly_limit or 2)
        return "WEEKLY", None, wl, (title or f"주 {wl}회 정기권")
    if pt == "PERIOD":
        return "PERIOD", None, None, (title or "매일 자유 1개월")
    tc = int(total_count if total_count not in (None, "") else 10)
    return "BOTH", tc, None, (title or f"{tc}회권")


@app.route("/api/public/products")
@studio_api()
def public_products():
    conn = get_conn()
    rows = conn.execute(
        "SELECT id, title, pass_type, total_count, weekly_limit, days, price FROM pass_products WHERE studio_id = %s AND is_active = 1 ORDER BY sort_order, id",
        (g.studio["id"],),
    ).fetchall()
    return jsonify([dict(r) for r in rows])


def read_index():
    path = os.path.join(WEB_DIST_DIR, "index.html")
    version = (path, os.stat(path).st_mtime_ns)
    if INDEX_CACHE.get("version") != version:
        with open(path, encoding="utf-8") as f:
            INDEX_CACHE.update(version=version, html=f.read())
    return INDEX_CACHE["html"]


def render_index(code=None, page=None):
    if not os.path.isfile(os.path.join(WEB_DIST_DIR, "index.html")):
        return Response("화면이 아직 빌드되지 않았어요. 먼저 `cd web && npm run build`를 실행해 주세요.\n", 503, mimetype="text/plain")
    studio = load_studio_by_code(code) if code else None
    base = BASE_URL or request.url_root.rstrip("/")
    title, description, image = SITE_NAME, SITE_DESCRIPTION, f"{base}/og-default.png"
    if page in LEGAL_TITLES:
        title = f"{LEGAL_TITLES[page]} · {SITE_NAME}"
    # 로그인 없이 /api/public/about이 내주는 값만 쓴다
    if studio and studio["status"] != "SUSPENDED" and page != "admin":
        label, fallback = PAGE_META[page]
        title = f"{studio['name']} · {label}"
        intro = studio["intro_tagline"] or studio["intro_studio"]
        intro = " ".join("".join(c for c in intro if c.isprintable() or c.isspace() or c == "\u200d").split())
        description = intro[:OG_DESCRIPTION_MAX] or fallback
        conn = get_conn()
        photos = photo_ids(conn, studio["id"])
        if photos["profile"]:
            image = photos["urls"][photos["profile"]]
    properties = {"og:type": "website", "og:site_name": SITE_NAME, "og:title": title, "og:description": description,
                  "og:image": image, "og:url": base + request.path}
    tags = [f"<title>{escape(title)}</title>"]
    tags += [f'<meta property="{key}" content="{escape(value, quote=True)}" />' for key, value in properties.items()]
    tags.append('<meta name="twitter:card" content="summary_large_image" />')
    indexable = page == "about" and studio and studio["status"] == "VERIFIED" and not studio["is_demo"] if code else "studio" not in request.args
    if not indexable:
        tags.append('<meta name="robots" content="noindex" />')
    if BASE_URL:
        tags.append(f'<meta name="goyo-base-url" content="{escape(BASE_URL, quote=True)}" />')
    body = re.sub(r"<!-- head:meta -->.*?<!-- /head:meta -->", lambda _: "\n    ".join(tags), read_index(), flags=re.S)
    if studio:
        body = body.replace('href="/manifest.webmanifest"', f'href="/{studio["code"]}/manifest.webmanifest"')
    return Response(body, 404 if code and not studio else 200, mimetype="text/html", headers={"Cache-Control": "no-cache"})


@app.route("/")
def serve_index():
    return render_index()


@app.route("/index.html")
def redirect_index():
    return redirect(with_query("/"), 301)


@app.route("/terms", defaults={"page": "terms"})
@app.route("/privacy", defaults={"page": "privacy"})
@app.route("/support", defaults={"page": "support"})
def serve_legal(page):
    return render_index(page=page)


@app.route("/<studio:code>")
def redirect_studio(code):
    code = code.lower()
    return redirect(with_query(f"/{code}" if code in LEGAL_TITLES else f"/{code}/"), 301)


@app.route("/<studio:code>/", defaults={"page": "qr"})
@app.route("/<studio:code>/<any(trial,register,about,pass,admin):page>")
@app.route("/<studio:code>/<any(trial,register,about,pass,admin):page>/")
def serve_studio(code, page):
    if page == "qr" and code.lower() in LEGAL_TITLES:
        return redirect(with_query(f"/{code.lower()}"), 301)
    canonical = f"/{code.lower()}/" + ("" if page == "qr" else page)
    if request.path != canonical:
        return redirect(with_query(canonical), 301)
    return render_index(code, page)


@app.route("/<studio:code>/manifest.webmanifest")
def studio_manifest(code):
    studio = load_studio_by_code(code)
    if not studio:
        abort(404)
    with open(os.path.join(WEB_DIST_DIR, "manifest.webmanifest"), encoding="utf-8") as f:
        manifest = json.load(f)
    name = SITE_NAME if studio["status"] == "SUSPENDED" else studio["name"]
    manifest.update(name=name, short_name=name, start_url=f"/{code}/", scope=f"/{code}/")
    return Response(json.dumps(manifest, ensure_ascii=False), mimetype="application/manifest+json", headers={"Cache-Control": "no-cache"})


@app.route("/api/health")
def health():
    return jsonify({"ok": True, "date": today_kst().isoformat(), "version": "v4"})


@app.route("/api/public/studio")
@studio_api()
def public_studio_endpoint():
    return jsonify(public_studio(g.studio))


@app.route("/api/studios/search")
def search_studios():
    if len(recent_times(SEARCH_LOG, client_ip(), SEARCH_WINDOW_SEC)) >= SEARCH_LIMIT:
        return error_response(TOO_MANY_MESSAGE, 429)
    SEARCH_LOG.setdefault(client_ip(), []).append(time.time())
    q = request.args.get("q", "").strip()
    if len(q) < 2:
        return jsonify({"studios": []})
    like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    conn = get_conn()
    rows = conn.execute(
        "SELECT code, name, categories FROM studios WHERE status = 'VERIFIED' AND name ILIKE %s ESCAPE '\\' ORDER BY name COLLATE \"C\" ASC LIMIT 10",
        (like,),
    ).fetchall()
    return jsonify({"studios": [dict(r) for r in rows]})


@app.route("/api/studios", methods=["POST"])
def create_studio():
    data = json_body()
    name = clean_text(data.get("name", ""), 60)
    code = data.get("code", "")
    password = data.get("password", "")
    instructor_name = clean_text(data.get("instructor_name", "원장님"), 30)

    now = time.time()
    if len([t for t in SIGNUP_LOG.get(client_ip(), []) if now - t < 3600]) >= SIGNUP_MAX_PER_HOUR:
        return error_response(SIGNUP_LIMIT_MESSAGE, 429)

    if not name:
        return error_response("스튜디오 이름을 줄바꿈 없이 1~60자로 입력해 주세요.", 400)
    if not instructor_name:
        return error_response("운영자 호칭은 줄바꿈 없이 1~30자로 입력해 주세요.", 400)
    if not isinstance(code, str) or not STUDIO_CODE_RE.match(code.strip()):
        return error_response("스튜디오 코드는 영문 소문자·숫자·하이픈 3~30자로 입력해 주세요.", 400)
    code = code.strip()
    if code in RESERVED_CODES:
        return error_response("사용할 수 없는 스튜디오 코드예요.", 400)
    owner_email = normalize_email(data.get("owner_email"))
    if not owner_email:
        return error_response("로그인에 쓸 이메일을 name@example.com 형식의 영문 주소로 입력해 주세요.", 400)
    if not isinstance(password, str) or len(password) < MIN_PASSWORD_LEN or len(password) > 128:
        return error_response(f"비밀번호는 {MIN_PASSWORD_LEN}자 이상 128자 이하로 입력해 주세요.", 400)
    owner_phone = normalize_mobile(data.get("owner_phone"))
    if not owner_phone:
        return error_response("운영자 휴대폰 번호를 010으로 시작하는 번호로 입력해 주세요.", 400)
    verify_channels = data.get("verify_channels", [])
    if not isinstance(verify_channels, list) or len(verify_channels) > 6:
        return error_response("SNS·페이지 링크는 6개 이하의 목록으로 보내 주세요.", 400)
    verify_channels = [v.strip() if isinstance(v, str) else "" for v in verify_channels]
    # 운영자 터미널(manage.py list)에 그대로 출력되므로 제어·방향 전환 문자를 받지 않는다
    if any(len(v) > 300 or not INTRO_LINK_RE.match(v) or not v.isprintable() for v in verify_channels):
        return error_response("SNS·페이지 링크는 https:// 로 시작하는 300자 이하로 입력해 주세요.", 400)
    use_social = data.get("social", False)
    if not isinstance(use_social, bool):
        return error_response("요청 형식이 올바르지 않아요.", 400)
    social = session.get("social_pending") if use_social else None
    if use_social and not social:
        return error_response("소셜 로그인 정보가 만료됐어요. 소셜 로그인을 다시 해 주세요.", 400, code="SOCIAL_EXPIRED")
    if data.get("terms_agreed") is not True:
        return error_response("이용약관과 개인정보 처리방침에 동의해 주세요.", 400)

    password_hash = generate_password_hash(password)
    conn = get_conn()
    # 확인과 저장이 한 잠금 안에 있어야 동시에 들어온 요청도 같은 순서로 판정되고 요청 수 한도를 넘지 못한다
    lock_for_write(conn)
    recent = [t for t in SIGNUP_LOG.get(client_ip(), []) if now - t < 3600]
    SIGNUP_LOG[client_ip()] = recent
    if len(recent) >= SIGNUP_MAX_PER_HOUR:
        return error_response(SIGNUP_LIMIT_MESSAGE, 429)
    if conn.execute("SELECT 1 FROM studios WHERE code=%s", (code,)).fetchone():
        return error_response("이미 사용 중인 스튜디오 코드예요.", 409)
    if conn.execute("SELECT 1 FROM studios WHERE owner_email=%s AND owner_email <> ''", (owner_email,)).fetchone():
        # 가입된 이메일인지 무제한으로 알아보지 못하도록 성공한 개설과 같은 한도에 센다
        recent.append(now)
        return error_response("이미 가입된 이메일이에요. 그 이메일로 로그인해 주세요.", 409)
    if social and social_link_owner(conn, social["provider"], social["uid"]):
        return error_response(SOCIAL_TAKEN_MESSAGE, 409, code="SOCIAL_TAKEN")
    cur = conn.execute(
        "INSERT INTO studios (code, name, instructor_name, password_hash, owner_email, owner_phone, verify_channel, msg_soft, msg_plain, created_at, terms_agreed_at, legal_version) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id",
        (
            code, name, instructor_name, password_hash, owner_email, owner_phone, "\n".join(verify_channels),
            get_default_template_body("CARE_OVERDUE", "soft"),
            get_default_template_body("CARE_OVERDUE", "plain"),
            now_kst().strftime("%Y-%m-%d %H:%M:%S"),
            now_kst().isoformat(timespec="seconds"),
            LEGAL_VERSION,
        ),
    )
    studio_id = cur.fetchone()["id"]
    seed_templates(conn, studio_id)
    seed_default_products(conn, studio_id)
    if social:
        try:
            save_social_link(conn, studio_id, social["provider"], social["uid"])
        except psycopg.errors.UniqueViolation:
            return error_response(SOCIAL_TAKEN_MESSAGE, 409, code="SOCIAL_TAKEN")
    recent.append(now)
    conn.commit()
    studio = conn.execute("SELECT * FROM studios WHERE id=%s", (studio_id,)).fetchone()

    login_session(studio)
    return issue_device_cookie(jsonify({"ok": True, "studio": public_studio(studio)}), studio), 201


@app.route("/api/public/report", methods=["POST"])
@studio_api()
@write_limited("report")
def report_studio():
    if g.studio["is_demo"]:
        return error_response("데모 스튜디오는 신고할 수 없어요.", 403)
    reason = clean_text(json_body().get("reason"), REPORT_REASON_MAX, single_line=False)
    if not reason or len(reason) < REPORT_REASON_MIN:
        return error_response(f"신고 사유를 {REPORT_REASON_MIN}~{REPORT_REASON_MAX}자로 적어 주세요.", 400)
    now = now_kst()
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    saved = conn.execute(
        "INSERT INTO studio_reports (studio_id, reason, reported_at) SELECT %s, %s, %s WHERE (SELECT COUNT(*) FROM studio_reports WHERE studio_id=%s AND substr(reported_at, 1, 10)=%s) < %s",
        (g.studio["id"], reason, now.isoformat(timespec="seconds"), g.studio["id"], now.date().isoformat(), REPORT_DAILY_MAX),
    ).rowcount
    conn.commit()
    if not saved:
        return error_response("오늘은 이 스튜디오의 신고를 더 받을 수 없어요. 내일 다시 보내 주세요.", 429)
    return jsonify({"ok": True}), 201


@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    body = request.get_json(silent=True)
    email = normalize_email(body.get("email")) if isinstance(body, dict) else None

    conn = get_conn()
    studio = conn.execute("SELECT * FROM studios WHERE owner_email=%s AND owner_email <> ''", (email,)).fetchone() if email else None
    # 없는 이메일·형식 오류도 기기 쿠키가 없는 시도로 센다. 그래야 응답으로 가입 여부가 드러나지 않는다
    limit_key = device_nonce(studio) or client_ip()
    if len(recent_times(LOGIN_IP_LOG, limit_key, LOGIN_IP_WINDOW_SEC)) >= LOGIN_IP_MAX:
        return error_response("로그인 시도가 너무 많아요. 10분 뒤에 다시 시도해 주세요.", 429)
    LOGIN_IP_LOG.setdefault(limit_key, []).append(time.time())
    password = str(json_body().get("password", ""))
    fail_key = login_fail_key(studio, email)
    if login_locked(fail_key):
        return error_response(LOGIN_LOCKED_MESSAGE, 429)

    known = bool(studio and studio["password_hash"])
    matched = check_password_hash(studio["password_hash"] if known else DUMMY_PASSWORD_HASH, password)
    if not (known and matched):
        if email:
            note_login_failure(fail_key)
        return error_response("이메일 또는 비밀번호가 맞지 않아요.", 401)

    LOGIN_FAILS.pop(fail_key, None)
    login_session(studio)
    return issue_device_cookie(jsonify({"ok": True, "studio": public_studio(studio)}), studio)


@app.route("/api/auth/logout", methods=["POST"])
def auth_logout():
    session.clear()
    return jsonify({"ok": True})


@app.route("/api/auth/me")
@studio_api()
def auth_me():
    is_demo = bool(g.studio["is_demo"])
    return jsonify({"authenticated": is_demo or is_logged_in(g.studio), "is_demo": is_demo})


@app.route("/api/auth/password", methods=["POST"])
@studio_api(instructor=True)
def auth_password():
    studio = g.studio
    if studio["is_demo"]:
        return error_response("데모 스튜디오는 비밀번호를 바꿀 수 없어요.", 403)
    data = json_body()
    new_password = str(data.get("new_password", ""))
    fail_key = login_fail_key(studio, studio["owner_email"])
    if login_locked(fail_key):
        return error_response(LOGIN_LOCKED_MESSAGE, 429)
    if not check_password_hash(studio["password_hash"], str(data.get("current_password", ""))):
        note_login_failure(fail_key)
        return error_response("현재 비밀번호가 맞지 않아요.", 400)
    LOGIN_FAILS.pop(fail_key, None)
    if len(new_password) < MIN_PASSWORD_LEN or len(new_password) > 128:
        return error_response(f"비밀번호는 {MIN_PASSWORD_LEN}자 이상 128자 이하로 입력해 주세요.", 400)
    conn = get_conn()
    new_hash = generate_password_hash(new_password)
    conn.execute("UPDATE studios SET password_hash=%s WHERE id=%s", (new_hash, studio["id"]))
    conn.execute("DELETE FROM studio_social_links WHERE studio_id=%s", (studio["id"],))
    conn.commit()
    session.pop("social_link", None)
    session.pop("social_flow", None)
    session["pw"] = password_token({"password_hash": new_hash})
    return issue_device_cookie(jsonify({"ok": True}), {"id": studio["id"], "password_hash": new_hash})


def session_studio(conn):
    studio = conn.execute("SELECT * FROM studios WHERE id=%s", (session.get("studio_id"),)).fetchone()
    return studio if studio and is_logged_in(studio) else None


@app.route("/api/auth/session")
def auth_session():
    conn = get_conn()
    studio = session_studio(conn)
    return jsonify({"studio": {"code": studio["code"], "name": studio["name"]} if studio else None})


def social_link_owner(conn, provider, uid):
    row = conn.execute("SELECT studio_id FROM studio_social_links WHERE provider=%s AND provider_uid=%s", (provider, uid)).fetchone()
    return row["studio_id"] if row else None


def save_social_link(conn, studio_id, provider, uid):
    conn.execute(
        "INSERT INTO studio_social_links (studio_id, provider, provider_uid, linked_at) VALUES (%s, %s, %s, %s) "
        "ON CONFLICT(studio_id, provider) DO UPDATE SET provider_uid=excluded.provider_uid, linked_at=excluded.linked_at",
        (studio_id, provider, uid, now_kst().isoformat(timespec="seconds")),
    )


@app.route("/api/auth/social")
def social_providers():
    result = {"providers": [p for p in SOCIAL_CLIENTS if p in SOCIAL_KEYS]}
    conn = get_conn()
    studio = session_studio(conn)
    if studio:
        rows = conn.execute("SELECT provider, linked_at FROM studio_social_links WHERE studio_id=%s ORDER BY id", (studio["id"],))
        result["linked"] = [dict(r) for r in rows]
    return jsonify(result)


@app.route("/api/auth/social/<provider>/start")
def social_start(provider):
    if provider not in SOCIAL_KEYS:
        abort(404)
    intent = request.args.get("intent")
    if intent not in ("login", "link"):
        return error_response("요청 형식이 올바르지 않아요.", 400)
    grant = session.pop("social_link", None)
    flow = {"provider": provider, "intent": intent, "exp": time.time() + SOCIAL_TTL_SEC}
    failed_to = "/?social=failed"
    if intent == "link":
        conn = get_conn()
        studio = session_studio(conn)
        # fetch가 아니라 화면 이동이라 JSON 오류는 원문이 그대로 보인다
        if studio:
            failed_to = f"/{studio['code']}/admin?tab=settings&social=failed"
        if not (grant and studio and grant["provider"] == provider and grant["studio_id"] == studio["id"]):
            return redirect(failed_to)
        flow["studio_id"] = studio["id"]
    # 끝내지 않은 시작마다 Authlib이 세션에 state를 더해, 지우지 않으면 쿠키가 한도를 넘는다
    for key in [k for k in session if k.startswith("_state_")]:
        del session[key]
    session.pop("social_flow", None)
    path = f"/api/auth/social/{provider}/callback"
    try:
        response = social_redirect(provider, (BASE_URL or request.url_root.rstrip("/")) + path)
        flow["state"] = parse_qs(urlsplit(response.headers["Location"]).query)["state"][0]
    except Exception as e:
        app.logger.warning("소셜 로그인 시작 실패: %s %s", provider, type(e).__name__)
        return redirect(failed_to)
    session["social_flow"] = flow
    return response


@app.route("/api/auth/social/<provider>/link", methods=["POST"])
@studio_api(instructor=True)
def social_link(provider):
    if provider not in SOCIAL_KEYS:
        abort(404)
    studio = g.studio
    if studio["is_demo"]:
        return error_response("데모 스튜디오는 소셜 계정을 연결할 수 없어요.", 403)
    current = json_body().get("password")
    fail_key = login_fail_key(studio, studio["owner_email"])
    if login_locked(fail_key):
        return error_response(LOGIN_LOCKED_MESSAGE, 429)
    if not isinstance(current, str) or not check_password_hash(studio["password_hash"], current):
        if current is not None:
            note_login_failure(fail_key)
        message = "소셜 계정을 연결하려면 현재 비밀번호를 입력해 주세요." if current is None else "현재 비밀번호가 맞지 않아요."
        return error_response(message, 403, code="PASSWORD_REQUIRED")
    LOGIN_FAILS.pop(fail_key, None)
    conn = get_conn()
    linked = conn.execute("SELECT 1 FROM studio_social_links WHERE studio_id=%s AND provider=%s", (studio["id"], provider)).fetchone()
    if linked:
        return error_response("이미 연결돼 있어요. 연결을 끊은 뒤 다시 해 주세요.", 409)
    session["social_link"] = {"provider": provider, "studio_id": studio["id"], "exp": time.time() + SOCIAL_TTL_SEC}
    return jsonify({"url": f"/api/auth/social/{provider}/start?intent=link"})


@app.route("/api/auth/social/<provider>/callback")
def social_callback(provider):
    if provider not in SOCIAL_KEYS:
        abort(404)
    if len(recent_times(SOCIAL_LOG, client_ip(), SOCIAL_CALLBACK_WINDOW_SEC)) >= SOCIAL_CALLBACK_MAX:
        return redirect("/?social=failed")
    SOCIAL_LOG.setdefault(client_ip(), []).append(time.time())
    flow = session.get("social_flow")
    # 맞지 않는 콜백이 나중에 시작한 흐름까지 지우지 않게, 맞을 때만 꺼낸다
    if not flow or flow["provider"] != provider or flow["state"] != request.args.get("state"):
        conn = get_conn()
        studio = session_studio(conn)
        return redirect(f"/{studio['code']}/admin?tab=settings&social=failed" if studio else "/?social=failed")
    del session["social_flow"]
    intent = flow["intent"]

    failure = None
    error = request.args.get("error")
    if error == "access_denied":
        failure = "cancelled"
    elif error is not None:
        # 누구나 바꿀 수 있는 값이라 오류 코드 모양일 때만 로그에 남긴다
        app.logger.warning("소셜 로그인 실패: %s %s", provider, error if re.fullmatch(r"[a-z_]{1,40}", error) else "unknown")
        failure = "failed"
    else:
        try:
            uid, email = social_identity(provider)
        except Exception as e:
            # 예외 메시지에는 제공자 응답이나 code가 섞일 수 있어 종류만 남긴다
            app.logger.warning("소셜 로그인 실패: %s %s", provider, type(e).__name__)
            failure = "failed"

    conn = get_conn()
    if intent == "link":
        # 제공자 응답을 기다리는 사이에 비밀번호가 바뀌었을 수 있어, 잠금을 잡은 뒤 세션을 확인한다
        lock_for_write(conn)
        studio = session_studio(conn)
        result = failure
        if not result and not (studio and studio["id"] == flow["studio_id"]):
            result = "failed"
        if not result:
            if social_link_owner(conn, provider, uid) not in (None, studio["id"]):
                result = "taken"
            else:
                try:
                    save_social_link(conn, studio["id"], provider, uid)
                    result = "linked"
                except psycopg.errors.UniqueViolation:
                    result = "taken"
        conn.commit()
        return redirect(f"/{studio['code']}/admin?tab=settings&social={result}" if studio else f"/?social={result}")

    if failure:
        return redirect(f"/?social={failure}")
    studio = conn.execute(
        "SELECT s.* FROM studios s JOIN studio_social_links l ON l.studio_id = s.id WHERE l.provider=%s AND l.provider_uid=%s", (provider, uid)
    ).fetchone()
    if not studio:
        session["social_pending"] = {"provider": provider, "uid": uid, "email": normalize_email(email), "exp": time.time() + SOCIAL_TTL_SEC}
        return redirect("/?social=signup")
    login_session(studio)
    return issue_device_cookie(redirect(f"/{studio['code']}/admin"), studio)


@app.route("/api/auth/social/pending", methods=["GET", "DELETE"])
def social_pending():
    if request.method == "DELETE":
        session.pop("social_pending", None)
        return jsonify({"ok": True})
    pending = session.get("social_pending")
    if not pending:
        return jsonify({"provider": None})
    return jsonify({"provider": pending["provider"], "email": pending["email"]})


@app.route("/api/auth/social/<provider>", methods=["DELETE"])
@studio_api(instructor=True)
def social_unlink(provider):
    if g.studio["is_demo"]:
        return error_response("데모 스튜디오는 소셜 계정을 연결할 수 없어요.", 403)
    conn = get_conn()
    removed = conn.execute("DELETE FROM studio_social_links WHERE studio_id=%s AND provider=%s", (g.studio["id"], provider)).rowcount
    conn.commit()
    if not removed:
        return error_response("연결된 소셜 계정이 없어요.", 404)
    return jsonify({"ok": True})


def photo_ids(conn, studio_id):
    rows = conn.execute("SELECT id, kind, path FROM studio_photos WHERE studio_id=%s ORDER BY id ASC", (studio_id,)).fetchall()
    last = {r["kind"]: r["id"] for r in rows}
    return {"profile": last.get("PROFILE"), "logo": last.get("LOGO"), "studio": [r["id"] for r in rows if r["kind"] == "STUDIO"],
            "urls": {r["id"]: storage.public_url(r["path"]) for r in rows}}


def remove_stored(paths):
    # DB에서 이미 지운 사진이다. Storage에서 못 지워도 요청은 성공으로 두고 기록만 남긴다
    try:
        storage.remove(paths)
    except storage.StorageError as e:
        app.logger.warning("Storage 사진 삭제 실패 %s건: %s", len(paths), e)


@app.route("/api/public/about")
@studio_api()
def public_about():
    s = g.studio
    conn = get_conn()
    classes = conn.execute(
        "SELECT title, weekdays, start_time, duration_min, allow_trial, trial_price, closed_dates, one_off_date FROM classes WHERE studio_id=%s AND is_active=1 ORDER BY start_time ASC, id ASC",
        (s["id"],),
    ).fetchall()
    photos = photo_ids(conn, s["id"])
    products = conn.execute(
        "SELECT title, pass_type, total_count, weekly_limit, days, price FROM pass_products WHERE studio_id = %s AND is_active = 1 ORDER BY sort_order, id",
        (s["id"],),
    ).fetchall()
    today_iso = today_kst().isoformat()
    week_start, week_end = week_bounds(today_kst())
    items = []
    studio_closed = {x for x in s["closed_dates"].split(",") if today_iso <= x <= week_end}
    for c in classes:
        item = dict(c)
        if item["one_off_date"] and not week_start <= item["one_off_date"] <= week_end:
            continue
        closed = {x.strip() for x in (item.pop("closed_dates") or "").split(",")}
        item["allow_trial"] = bool(item["allow_trial"])
        item["closed_this_week"] = sorted({d for d in closed if today_iso <= d <= week_end} | studio_closed)
        items.append(item)
    return jsonify({
        **{k: s[k] for k in INTRO_LIMITS},
        "studio_guide": s["studio_guide"],
        "address": studio_address(s),
        "photos": photos,
        "classes": items,
        "products": [dict(p) for p in products],
    })


@app.route("/api/studio/photos", methods=["POST"])
@studio_api(instructor=True)
def upload_studio_photo():
    s = g.studio
    if s["is_demo"]:
        return error_response("데모 스튜디오에서는 사진을 올릴 수 없어요.", 403)
    kind = request.form.get("kind", "")
    if kind not in ("PROFILE", "LOGO", "STUDIO"):
        return error_response("사진 종류를 선택해 주세요.", 400)
    upload = request.files.get("file")
    if not upload:
        return error_response("사진 파일을 선택해 주세요.", 400)
    data = upload.read(PHOTO_MAX_BYTES + 1)
    if len(data) > PHOTO_MAX_BYTES:
        return error_response("사진은 600KB 이하만 올릴 수 있어요.", 413)
    # 로고는 투명 배경을 살리려고 PNG도 받는다
    mime = "image/jpeg" if data[:3] == b"\xff\xd8\xff" else "image/png" if kind == "LOGO" and data[:8] == b"\x89PNG\r\n\x1a\n" else None
    if not mime:
        return error_response("로고는 JPEG나 PNG만 올릴 수 있어요." if kind == "LOGO" else "JPEG 사진만 올릴 수 있어요.", 400)

    conn = get_conn()
    full = lambda: kind == "STUDIO" and len(photo_ids(conn, s["id"])["studio"]) >= STUDIO_PHOTO_MAX
    too_many = error_response(f"스튜디오 사진은 {STUDIO_PHOTO_MAX}장까지 올릴 수 있어요.", 400)
    if full():
        return too_many
    conn.rollback()
    # Storage에 먼저 올리고 DB에 경로를 적는다. 올리는 동안에는 DB 잠금을 잡지 않는다
    path = f"{s['id']}/{secrets.token_hex(16)}"
    try:
        storage.upload(path, data, mime)
    except storage.StorageError as e:
        app.logger.warning("Storage 사진 올리기 실패: %s", e)
        return error_response("사진을 저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 503)
    replaced = []
    try:
        lock_for_write(conn, g.studio["id"])
        if full():
            conn.rollback()
            remove_stored([path])
            return too_many
        if kind != "STUDIO":
            replaced = [r["path"] for r in conn.execute("DELETE FROM studio_photos WHERE studio_id=%s AND kind=%s RETURNING path", (s["id"], kind))]
        cur = conn.execute("INSERT INTO studio_photos (studio_id, kind, mime, path) VALUES (%s, %s, %s, %s) RETURNING id", (s["id"], kind, mime, path))
        conn.commit()
    except Exception:
        remove_stored([path])
        raise
    remove_stored(replaced)
    photos = photo_ids(conn, s["id"])
    return jsonify({"id": cur.fetchone()["id"], "kind": kind, "photos": photos}), 201


@app.route("/api/studio/photos/<int:photo_id>", methods=["DELETE"])
@studio_api(instructor=True)
def delete_studio_photo(photo_id):
    conn = get_conn()
    gone = conn.execute("DELETE FROM studio_photos WHERE id=%s AND studio_id=%s RETURNING path", (photo_id, g.studio["id"])).fetchone()
    if not gone:
        return error_response("사진을 찾을 수 없어요.", 404)
    conn.commit()
    remove_stored([gone["path"]])
    photos = photo_ids(conn, g.studio["id"])
    return jsonify({"photos": photos})


@app.route("/api/studio", methods=["GET", "POST"])
@studio_api(instructor=True)
def studio_endpoint():
    s = g.studio
    if request.method == "GET":
        return jsonify(studio_dict(s))

    data = json_body()
    text = {}
    for key, (label, limit, single_line, required) in STUDIO_TEXT_RULES.items():
        if key not in data:
            continue
        value = clean_text(data[key], limit, single_line)
        if value is None or (required and not value):
            size = f"1~{limit}자로" if required else f"{limit}자 이하로"
            return error_response(f"{label}: {'줄바꿈 없이 ' if single_line else ''}{size} 입력해 주세요.", 400)
        text[key] = value
    numbers = {}
    for key, (label, high) in STUDIO_NUMBER_RULES.items():
        if key in data and not is_int_in(data[key], 0, high):
            return error_response(f"{label}: 0~{high} 사이의 정수로 입력해 주세요.", 400)
        numbers[key] = data.get(key, s[key])

    phone = normalize_phone(data["phone"]) if "phone" in data else s["phone"]
    if phone is None:
        return error_response("스튜디오 연락처는 전화번호(02-123-4567, 010-1234-5678)로 입력해 주세요.", 400)
    bank_account = normalize_account(data["bank_account"]) if "bank_account" in data else s["bank_account"]
    if bank_account is None:
        return error_response("계좌번호는 숫자 7~16자리로 입력해 주세요.", 400)
    kakaopay_url = data.get("kakaopay_url", s["kakaopay_url"])
    if not isinstance(kakaopay_url, str) or (kakaopay_url.strip() and not KAKAOPAY_RE.match(kakaopay_url.strip())):
        return error_response("카카오페이 링크는 https://qr.kakaopay.com/ 또는 https://link.kakaopay.com/ 으로 시작하는 주소를 입력해 주세요.", 400)
    kakaopay_url = kakaopay_url.strip()
    toss_enabled = data.get("toss_link_enabled", bool(s["toss_link_enabled"]))
    if not isinstance(toss_enabled, bool):
        return error_response("토스 송금 버튼은 켜기 또는 끄기로 보내 주세요.", 400)
    cash_receipt_enabled = data.get("cash_receipt_enabled", bool(s["cash_receipt_enabled"]))
    if not isinstance(cash_receipt_enabled, bool):
        return error_response("현금영수증 발급 관리는 사용 또는 미사용으로 보내 주세요.", 400)

    bank_name = text.get("bank_name", s["bank_name"])
    bank_holder = text.get("bank_holder", s["bank_holder"])
    bank_touched = any(k in data for k in ("bank_name", "bank_account", "bank_holder"))
    bank_info = format_bank_info(bank_name, bank_account, bank_holder, text.get("bank_info", "" if bank_touched else s["bank_info"]))
    if bank_account and not bank_holder:
        return error_response("계좌번호를 입력하면 예금주도 입력해 주세요.", 400)
    payee_changed = (bank_name, bank_account, bank_holder, bank_info, kakaopay_url) != (s["bank_name"], s["bank_account"], s["bank_holder"], s["bank_info"], s["kakaopay_url"])
    if payee_changed and not s["is_demo"]:
        fail_key = login_fail_key(s, s["owner_email"])
        if login_locked(fail_key):
            return error_response(LOGIN_LOCKED_MESSAGE, 429)
        current = data.get("current_password")
        if not isinstance(current, str) or not check_password_hash(s["password_hash"], current):
            if current is not None:
                note_login_failure(fail_key)
            message = "송금 받는 곳을 바꾸려면 현재 비밀번호를 입력해 주세요." if current is None else "현재 비밀번호가 맞지 않아요."
            return error_response(message, 403, code="PASSWORD_REQUIRED")
        LOGIN_FAILS.pop(fail_key, None)

    intro = {}
    for key in INTRO_LIMITS:
        value = data.get(key, s[key])
        if not isinstance(value, str):
            return error_response(f"{INTRO_LABELS[key]}: 글로 입력해 주세요.", 400)
        intro[key] = value.strip()
    for key, value in intro.items():
        if len(value) > INTRO_LIMITS[key]:
            return error_response(f"{INTRO_LABELS[key]}는 {INTRO_LIMITS[key]}자 이하로 입력해 주세요.", 400)
        if key in INTRO_LINK_KEYS and value and not INTRO_LINK_RE.match(value):
            return error_response(f"{INTRO_LABELS[key]}는 https:// 로 시작하는 주소를 입력해 주세요.", 400)
    if s["is_demo"] and any(intro[k] != s[k] for k in INTRO_LINK_KEYS):
        return error_response("데모 스튜디오에서는 외부 링크를 저장할 수 없어요.", 403)

    phone_public = data.get("phone_public", bool(s["phone_public"]))
    if not isinstance(phone_public, bool):
        return error_response("연락처 공개 여부는 켜기 또는 끄기로 보내 주세요.", 400)
    hold_guide = data.get("hold_guide", s["hold_guide"])
    if not isinstance(hold_guide, str):
        return error_response("홀딩 규칙은 글로 입력해 주세요.", 400)
    hold_guide = hold_guide.strip()
    if len(hold_guide) > HOLD_GUIDE_MAX:
        return error_response(f"홀딩 규칙은 {HOLD_GUIDE_MAX}자 이하로 입력해 주세요.", 400)

    address = None
    if "address" in data:
        raw = data["address"]
        if raw is not None and not isinstance(raw, dict):
            return error_response(ADDRESS_MESSAGE, 400)
        address = {key: clean_text((raw or {}).get(key, ""), limit) for key, limit in ADDRESS_LIMITS.items()}
        if raw is not None:
            if address["detail"] is None:
                return error_response(f"상세 주소는 줄바꿈 없이 {ADDRESS_LIMITS['detail']}자 이하로 입력해 주세요.", 400)
            # 우편번호 서비스가 주는 값이라 형식이 다르면 화면을 거치지 않은 요청이다
            if None in address.values() or not re.fullmatch(r"[0-9]{5}", address["zonecode"]) or not re.fullmatch(r"([0-9]{10})?", address["bcode"]) or not (address["road"] or address["jibun"]):
                return error_response(ADDRESS_MESSAGE, 400)

    closed_raw = data.get("closed_dates", s["closed_dates"])
    if not isinstance(closed_raw, str):
        return error_response("휴무일은 날짜를 쉼표로 이어 보내 주세요.", 400)
    closed_days = {x.strip() for x in closed_raw.split(",") if x.strip()}
    if not all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) for d in closed_days):
        return error_response("휴무일은 YYYY-MM-DD 형식의 날짜로 입력해 주세요.", 400)
    try:
        closed_dates = ",".join(sorted({parse_date(d).isoformat() for d in closed_days}))
    except ValueError:
        return error_response("휴무일 날짜를 확인해 주세요.", 400)

    conn = get_conn()
    sid = s["id"]
    conn.execute(
        """
        UPDATE studios
        SET name=%s, instructor_name=%s, categories=%s, phone=%s, phone_public=%s, hold_guide=%s, studio_guide=%s,
            intro_tagline=%s, intro_studio=%s, intro_instructor=%s, link_instagram=%s, link_kakao=%s, link_map=%s,
            grace_days=%s, remind_days=%s, remind_count=%s,
            bank_info=%s, bank_name=%s, bank_account=%s, bank_holder=%s, toss_link_enabled=%s, kakaopay_url=%s,
            renewal_guide=%s, msg_soft=%s, msg_plain=%s, closed_dates=%s, cash_receipt_enabled=%s
        WHERE id=%s
        """,
        (
            text.get("name", s["name"]),
            text.get("instructor_name", s["instructor_name"]),
            text.get("categories", s["categories"]),
            phone,
            int(phone_public),
            hold_guide,
            text.get("studio_guide", s["studio_guide"]),
            *(intro[k] for k in INTRO_LIMITS),
            numbers["grace_days"], numbers["remind_days"], numbers["remind_count"],
            bank_info, bank_name, bank_account, bank_holder, int(toss_enabled), kakaopay_url,
            text.get("renewal_guide", s["renewal_guide"]),
            text.get("msg_soft", s["msg_soft"]),
            text.get("msg_plain", s["msg_plain"]),
            closed_dates,
            int(cash_receipt_enabled),
            sid,
        ),
    )

    if address is not None:
        conn.execute(f"UPDATE studios SET {', '.join(f'addr_{key}=%s' for key in ADDRESS_LIMITS)} WHERE id=%s", (*address.values(), sid))
    if "msg_soft" in data:
        conn.execute(
            "UPDATE message_templates SET body=%s, updated_at=to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE studio_id=%s AND code='CARE_OVERDUE' AND tone='soft'",
            (text["msg_soft"], sid),
        )
    if "msg_plain" in data:
        conn.execute(
            "UPDATE message_templates SET body=%s, updated_at=to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE studio_id=%s AND code='CARE_OVERDUE' AND tone='plain'",
            (text["msg_plain"], sid),
        )

    conn.commit()
    updated = studio_dict(conn.execute("SELECT * FROM studios WHERE id=%s", (sid,)).fetchone())
    return jsonify(updated)


CLOSURE_DATE_MESSAGE = "휴무일은 YYYY-MM-DD 형식의 실제 날짜로 입력해 주세요."


def closure_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return None
    try:
        return parse_date(value)
    except ValueError:
        return None


def closure_plan(conn, studio_id, day):
    classes = classes_on_date(active_classes(conn, studio_id), "", day)
    today = today_kst()
    # 원래 수업이 없는 날을 넣어 만료일만 늘어나는 일을 막는다. 지난 날은 그날 홀딩 중이었는지, 만료 뒤 다시 등록했는지
    # 기록이 없어 가릴 수 없으므로 며칠 안으로만 받고, 화면이 대상 이름을 보여 준다
    if not classes or day < today - timedelta(days=CLOSURE_EXTEND_PAST_DAYS):
        return classes, []
    day_iso = day.isoformat()
    targets = conn.execute(
        """
        SELECT m.id AS member_id, m.name, p.id AS pass_id, p.end_date
        FROM members m
        JOIN passes p ON p.id = (SELECT MAX(id) FROM passes WHERE member_id = m.id)
        WHERE m.studio_id = %s AND p.status = 'ACTIVE' AND p.start_date <= %s AND p.end_date >= %s AND p.end_date < %s
          AND (COALESCE(p.pass_type, 'BOTH') != 'BOTH' OR p.used_count < p.total_count)
          AND NOT EXISTS (SELECT 1 FROM closure_extensions e WHERE e.pass_id = p.id AND e.closed_date = %s AND e.reverted_at IS NULL)
        ORDER BY m.name COLLATE "C", m.id
        """,
        (studio_id, day_iso, day_iso, (today + timedelta(days=PASS_END_MAX_DAYS)).isoformat(), day_iso),
    ).fetchall()
    return classes, targets


@app.route("/api/studio/closures/preview")
@studio_api(instructor=True)
def preview_closure():
    day = closure_date(request.args.get("date"))
    if not day:
        return error_response(CLOSURE_DATE_MESSAGE, 400)
    conn = get_conn()
    sid = g.studio["id"]
    classes, targets = closure_plan(conn, sid, day)
    extended_count = conn.execute(
        "SELECT COUNT(*) AS n FROM closure_extensions WHERE studio_id = %s AND closed_date = %s AND reverted_at IS NULL", (sid, day.isoformat())
    ).fetchone()["n"]
    closed = conn.execute("SELECT closed_dates FROM studios WHERE id = %s", (sid,)).fetchone()["closed_dates"]
    return jsonify({
        "date": day.isoformat(),
        "already_closed": day.isoformat() in closed.split(","),
        "classes": [{"title": c["title"], "start_time": c["start_time"]} for c in classes],
        "targets": [{"id": t["member_id"], "name": t["name"]} for t in targets],
        "extended_count": extended_count,
    })


@app.route("/api/studio/closures", methods=["POST"])
@studio_api(instructor=True)
def add_closure():
    data = json_body()
    day = closure_date(data.get("date"))
    if not day:
        return error_response(CLOSURE_DATE_MESSAGE, 400)
    extend = data.get("extend", False)
    if not isinstance(extend, bool):
        return error_response("만료일 연장 여부는 켜기 또는 끄기로 보내 주세요.", 400)
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    sid = g.studio["id"]
    day_iso = day.isoformat()
    closed = conn.execute("SELECT closed_dates FROM studios WHERE id = %s", (sid,)).fetchone()["closed_dates"]
    conn.execute("UPDATE studios SET closed_dates = %s WHERE id = %s", (",".join(sorted({x for x in closed.split(",") if x} | {day_iso})), sid))
    extended = []
    if extend:
        now = now_kst().isoformat(timespec="seconds")
        for t in closure_plan(conn, sid, day)[1]:
            new_end = (parse_date(t["end_date"]) + timedelta(days=1)).isoformat()
            conn.execute("UPDATE passes SET end_date = %s WHERE id = %s", (new_end, t["pass_id"]))
            conn.execute(
                "INSERT INTO closure_extensions (studio_id, closed_date, pass_id, member_id, end_date_before, end_date_after, created_at) VALUES (%s, %s, %s, %s, %s, %s, %s)",
                (sid, day_iso, t["pass_id"], t["member_id"], t["end_date"], new_end, now),
            )
            extended.append({"id": t["member_id"], "name": t["name"], "end_date": new_end})
    conn.commit()
    studio = studio_dict(conn.execute("SELECT * FROM studios WHERE id = %s", (sid,)).fetchone())
    return jsonify({"studio": studio, "extended": extended})


@app.route("/api/studio/closures/<date_iso>", methods=["DELETE"])
@studio_api(instructor=True)
def remove_closure(date_iso):
    day = closure_date(date_iso)
    if not day:
        return error_response(CLOSURE_DATE_MESSAGE, 400)
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    sid = g.studio["id"]
    day_iso = day.isoformat()
    closed = conn.execute("SELECT closed_dates FROM studios WHERE id = %s", (sid,)).fetchone()["closed_dates"]
    conn.execute("UPDATE studios SET closed_dates = %s WHERE id = %s", (",".join(x for x in closed.split(",") if x and x != day_iso), sid))
    reverted, skipped = 0, []
    if request.args.get("revert") == "1":
        rows = conn.execute(
            """
            SELECT e.id, e.pass_id, e.end_date_after, p.end_date, p.status, m.name
            FROM closure_extensions e
            JOIN passes p ON p.id = e.pass_id
            JOIN members m ON m.id = e.member_id
            WHERE e.studio_id = %s AND e.closed_date = %s AND e.reverted_at IS NULL
            ORDER BY e.id
            """,
            (sid, day_iso),
        ).fetchall()
        now = now_kst().isoformat(timespec="seconds")
        for e in rows:
            # 이 연장 뒤에 얹힌 다른 휴무 연장까지만 더한 값이어야, 재등록·홀딩 해제·직접 수정으로 바뀐 만료일을 깎지 않는다
            later = conn.execute(
                "SELECT COUNT(*) AS n FROM closure_extensions WHERE pass_id = %s AND id > %s AND reverted_at IS NULL", (e["pass_id"], e["id"])
            ).fetchone()["n"]
            if e["status"] == "CANCELLED" or parse_date(e["end_date"]) != parse_date(e["end_date_after"]) + timedelta(days=later):
                skipped.append(e["name"])
                continue
            conn.execute("UPDATE passes SET end_date = to_char(end_date::date - 1, 'YYYY-MM-DD') WHERE id = %s", (e["pass_id"],))
            conn.execute(
                "UPDATE closure_extensions SET end_date_before = to_char(end_date_before::date - 1, 'YYYY-MM-DD'), end_date_after = to_char(end_date_after::date - 1, 'YYYY-MM-DD') WHERE pass_id = %s AND id > %s AND reverted_at IS NULL",
                (e["pass_id"], e["id"]),
            )
            conn.execute("UPDATE closure_extensions SET reverted_at = %s WHERE id = %s", (now, e["id"]))
            reverted += 1
    conn.commit()
    studio = studio_dict(conn.execute("SELECT * FROM studios WHERE id = %s", (sid,)).fetchone())
    return jsonify({"studio": studio, "reverted": reverted, "skipped": skipped})


@app.route("/api/dashboard")
@studio_api(instructor=True)
def dashboard():
    conn = get_conn()
    studio = g.studio
    expire_unpaid_trials(conn, studio["id"])

    rows = conn.execute("SELECT * FROM members WHERE studio_id = %s ORDER BY id DESC", (studio["id"],)).fetchall()
    members = member_dicts(conn, rows, studio)
    pending = [m for m in members if m["status"]["state"] == "PENDING"]
    today_iso = today_kst().isoformat()
    today_logs = conn.execute(
        "SELECT member_id, check_status, note FROM attendance_logs WHERE studio_id = %s AND COALESCE(session_date, substr(checked_at,1,10)) = %s",
        (studio["id"], today_iso),
    ).fetchall()
    visited_today = {r["member_id"] for r in today_logs}
    dormant_ids = {m["id"] for m in members if m["status"].get("dormant") and m["id"] not in visited_today}
    overdue = [m for m in members if m["status"]["state"] == "OVERDUE" and m["id"] not in dormant_ids]
    dormant_cnt = len(dormant_ids)
    expiring = [m for m in members if m["status"]["state"] == "EXPIRING"]

    renewal_rows = conn.execute(
        """
        SELECT r.*, m.name AS member_name, m.phone, m.phone_last4
        FROM renewal_requests r
        JOIN members m ON m.id = r.member_id
        WHERE r.studio_id = %s AND (r.status = 'REQUESTED' OR r.refund_status = 'NEEDED')
        ORDER BY r.requested_at DESC
        """,
        (studio["id"],),
    ).fetchall()

    trial_rows = conn.execute(
        """
        SELECT t.*, c.title AS class_title, c.start_time, c.duration_min
        FROM trial_bookings t
        JOIN classes c ON c.id = t.class_id
        WHERE t.studio_id = %s AND t.closed_at IS NULL
          AND (t.status IN ('REQUESTED', 'CONFIRMED', 'ATTENDED', 'REJECTED', 'NO_SHOW', 'CONVERTED') OR (t.status IN ('EXPIRED', 'CANCELLED') AND t.payment_status = 'REFUND_NEEDED'))
          AND NOT (t.status IN ('CONFIRMED', 'ATTENDED', 'NO_SHOW', 'REJECTED') AND t.target_date < %s AND t.payment_status != 'REFUND_NEEDED')
        ORDER BY
          CASE t.status WHEN 'REQUESTED' THEN 0 WHEN 'CONFIRMED' THEN 1 WHEN 'ATTENDED' THEN 2 ELSE 3 END,
          t.target_date ASC, c.start_time ASC, t.id DESC
        """,
        (studio["id"], (today_kst() - timedelta(days=TRIAL_KEEP_DAYS)).isoformat()),
    ).fetchall()

    classes_rows = conn.execute(
        "SELECT * FROM classes WHERE studio_id = %s ORDER BY is_active DESC, start_time ASC, id ASC",
        (studio["id"],),
    ).fetchall()

    tpl_rows = conn.execute(
        "SELECT * FROM message_templates WHERE studio_id = %s ORDER BY id ASC",
        (studio["id"],),
    ).fetchall()

    product_rows = conn.execute(
        "SELECT * FROM pass_products WHERE studio_id = %s ORDER BY sort_order, id",
        (studio["id"],),
    ).fetchall()

    cash_receipt_rows = conn.execute(
        "SELECT id, member_name, product_title, kind, amount, payment_method, paid_at FROM payments WHERE studio_id = %s AND cash_receipt_status = 'NEEDED' ORDER BY paid_at, id",
        (studio["id"],),
    ).fetchall() if studio["cash_receipt_enabled"] else []

    today_checkins = len(today_logs)
    held_today = {r["member_id"] for r in today_logs if r["check_status"] == "OVERDUE_VISIT" and HOLD_VISIT_NOTE in (r["note"] or "")}
    paused_visits = [m for m in members if m["status"]["state"] == "PAUSED" and m["id"] in held_today]
    trial_pending_cnt = sum(1 for t in trial_rows if t["status"] == "REQUESTED")

    closure_counts = {r["closed_date"]: r["cnt"] for r in conn.execute(
        "SELECT closed_date, COUNT(*) AS cnt FROM closure_extensions WHERE studio_id = %s AND reverted_at IS NULL GROUP BY closed_date",
        (studio["id"],),
    ).fetchall()}

    return jsonify({
        "studio": studio_dict(studio),
        "today": today_iso,
        "closure_extensions": closure_counts,
        "counts": {
            "total": len(members),
            "pending": len(pending),
            "overdue": len(overdue),
            "dormant": dormant_cnt,
            "expiring": len(expiring),
            "renewals": len(renewal_rows),
            "trials_pending": trial_pending_cnt,
            "today_checkins": today_checkins,
        },
        "care_list": overdue + expiring,
        "pending_list": pending,
        "paused_visits": paused_visits,
        "renewal_requests": [dict(r) for r in renewal_rows],
        "trial_bookings": [dict(t) for t in trial_rows],
        "classes": [dict(c) for c in classes_rows],
        "templates": [dict(tp) for tp in tpl_rows],
        "products": [dict(p) for p in product_rows],
        "cash_receipts": [dict(r) for r in cash_receipt_rows],
        "members": members,
    })


# ---------- 수업 시간표 관리 ----------
CLASS_TITLE_MAX = 40
CLASS_TITLE_MESSAGE = f"수업명은 줄바꿈 없이 1~{CLASS_TITLE_MAX}자로 입력해 주세요."


def class_numbers(data, duration, capacity, price):
    numbers = (data.get("duration_min", duration), data.get("capacity", capacity), data.get("trial_price", price))
    limits = ((10, 600), (1, 1000), (0, 10_000_000))
    return numbers if all(is_int_in(n, low, high) for n, (low, high) in zip(numbers, limits)) else None


@app.route("/api/classes", methods=["GET", "POST"])
@studio_api(instructor=True)
def classes_endpoint():
    conn = get_conn()
    studio = g.studio
    if request.method == "GET":
        rows = conn.execute(
            "SELECT * FROM classes WHERE studio_id = %s ORDER BY is_active DESC, start_time ASC, id ASC",
            (studio["id"],),
        ).fetchall()
        return jsonify([dict(r) for r in rows])

    data = json_body()
    title = clean_text(data.get("title", ""), CLASS_TITLE_MAX)
    weekdays = ",".join(sorted({x.strip() for x in str(data.get("weekdays", "")).split(",") if x.strip() in set("1234567")}))
    one_off_date = str(data.get("one_off_date") or "").strip() or None
    if one_off_date:
        try:
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", one_off_date):
                raise ValueError
            one_off = parse_date(one_off_date)
        except ValueError:
            return jsonify({"error": "날짜를 확인해 주세요."}), 400
        if one_off < today_kst():
            return jsonify({"error": "오늘 이후 날짜를 골라 주세요."}), 400
        one_off_date, weekdays = one_off.isoformat(), str(one_off.isoweekday())
    start_time = str(data.get("start_time", "10:00")).strip()
    if not title:
        return error_response(CLASS_TITLE_MESSAGE, 400)
    if not weekdays or not valid_start_time(start_time):
        return jsonify({"error": CLASS_INPUT_MESSAGE}), 400
    numbers = class_numbers(data, 50, 4, 25000)
    if not numbers:
        return jsonify({"error": CLASS_NUMBER_MESSAGE}), 400
    duration_min, capacity, trial_price = numbers

    allow_trial = 1 if data.get("allow_trial", True) else 0
    closed_days = set()
    for x in str(data.get("closed_dates", "")).split(","):
        try:
            closed_days.add(parse_date(x.strip()).isoformat())
        except ValueError:
            pass
    closed_dates = ",".join(sorted(closed_days))

    cur = conn.execute(
        """
        INSERT INTO classes (studio_id, title, weekdays, start_time, duration_min, capacity, allow_trial, trial_price, closed_dates, one_off_date, is_active)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1) RETURNING id
        """,
        (studio["id"], title, weekdays, start_time, duration_min, capacity, allow_trial, trial_price, closed_dates, one_off_date),
    )
    cid = cur.fetchone()["id"]
    conn.commit()
    created = dict(conn.execute("SELECT * FROM classes WHERE id=%s", (cid,)).fetchone())
    return jsonify(created), 201


@app.route("/api/classes/<int:class_id>", methods=["PUT", "DELETE"])
@studio_api(instructor=True)
def class_detail(class_id):
    conn = get_conn()
    c = get_owned(conn, "classes", class_id, g.studio["id"])
    if not c:
        return jsonify({"error": "수업을 찾을 수 없어요."}), 404

    if request.method == "DELETE":
        lock_for_write(conn, g.studio["id"])
        expire_unpaid_trials(conn, g.studio["id"])
        open_trial = conn.execute(
            f"SELECT 1 FROM trial_bookings WHERE class_id=%s AND {OPEN_TRIAL_SQL}",
            (class_id,),
        ).fetchone()
        if open_trial:
            return jsonify({"error": "진행 중인 체험 신청이 있어 삭제할 수 없어요. 새 신청을 막으려면 수업을 중지해 주세요."}), 409
        conn.execute("DELETE FROM classes WHERE id=%s", (class_id,))
        conn.commit()
        return jsonify({"ok": True})

    data = json_body()
    lock_for_write(conn, g.studio["id"])
    c = get_owned(conn, "classes", class_id, g.studio["id"])
    if not c:
        return jsonify({"error": "수업을 찾을 수 없어요."}), 404
    title = clean_text(data["title"], CLASS_TITLE_MAX) if "title" in data else c["title"]
    if not title:
        return error_response(CLASS_TITLE_MESSAGE, 400)
    numbers = class_numbers(data, c["duration_min"], c["capacity"], c["trial_price"])
    if not numbers:
        return jsonify({"error": CLASS_NUMBER_MESSAGE}), 400
    weekdays = str(data.get("weekdays", c["weekdays"]))
    weekdays = ",".join(sorted({x.strip() for x in weekdays.split(",") if x.strip() in set("1234567")})) or c["weekdays"]
    closed_dates = c["closed_dates"]
    if "closed_dates" in data:
        closed_raw = data["closed_dates"]
        if not isinstance(closed_raw, str):
            return error_response("휴강일은 날짜를 쉼표로 이어 보내 주세요.", 400)
        closed_days = {x.strip() for x in closed_raw.split(",") if x.strip()}
        if not all(re.fullmatch(r"\d{4}-\d{2}-\d{2}", d) for d in closed_days):
            return error_response("휴강일은 YYYY-MM-DD 형식의 날짜로 입력해 주세요.", 400)
        try:
            closed_dates = ",".join(sorted({parse_date(d).isoformat() for d in closed_days}))
        except ValueError:
            return error_response("휴강일 날짜를 확인해 주세요.", 400)
    start_time = str(data.get("start_time", c["start_time"])).strip() or c["start_time"]
    if not valid_start_time(start_time):
        return jsonify({"error": CLASS_INPUT_MESSAGE}), 400
    if start_time != c["start_time"] or set(weekdays.split(",")) != set(c["weekdays"].split(",")):
        expire_unpaid_trials(conn, g.studio["id"])
        upcoming = conn.execute(
            "SELECT 1 FROM trial_bookings WHERE class_id=%s AND status IN ('REQUESTED', 'CONFIRMED') AND target_date>=%s",
            (class_id, today_kst().isoformat()),
        ).fetchone()
        if upcoming:
            return jsonify({"error": "진행 중인 체험 신청이 있어 요일·시간은 바꿀 수 없어요. 신청을 먼저 정리해 주세요."}), 409
    conn.execute(
        """
        UPDATE classes
        SET title=%s, weekdays=%s, start_time=%s, duration_min=%s, capacity=%s, allow_trial=%s, trial_price=%s, closed_dates=%s, is_active=%s
        WHERE id=%s
        """,
        (
            title,
            weekdays,
            start_time,
            numbers[0],
            numbers[1],
            1 if data.get("allow_trial", bool(c["allow_trial"])) else 0,
            numbers[2],
            closed_dates,
            1 if data.get("is_active", bool(c["is_active"])) else 0,
            class_id,
        ),
    )
    conn.commit()
    updated = dict(conn.execute("SELECT * FROM classes WHERE id=%s", (class_id,)).fetchone())
    return jsonify(updated)


@app.route("/api/schedule")
@studio_api(instructor=True)
def monthly_schedule():
    month = request.args.get("month", today_kst().strftime("%Y-%m"))
    if not MONTH_RE.match(month):
        return jsonify({"error": "월 형식은 YYYY-MM이어야 해요."}), 400
    y, m = map(int, month.split("-"))
    last_day = calendar.monthrange(y, m)[1]

    conn = get_conn()
    studio = g.studio
    sessions = []
    classes = active_classes(conn, studio["id"])
    occupied = occupied_trials_between(conn, studio["id"], date(y, m, 1).isoformat(), date(y, m, last_day).isoformat())
    for day in range(1, last_day + 1):
        dt = date(y, m, day)
        dt_iso = dt.isoformat()
        for c in classes_on_date(classes, studio["closed_dates"], dt):
            booked = occupied.get((c["id"], dt_iso), 0)
            sessions.append({
                "date": dt_iso,
                "weekday": dt.isoweekday(),
                "class_id": c["id"],
                "title": c["title"],
                "start_time": c["start_time"],
                "duration_min": c["duration_min"],
                "capacity": c["capacity"],
                "allow_trial": bool(c["allow_trial"]),
                "trial_price": c["trial_price"],
                "booked": booked,
                "remaining": max(0, c["capacity"] - booked),
            })
    return jsonify({"month": month, "sessions": sessions})


def record_attendance(conn, studio, m, p, ev_before, selected_class, session_date, now_iso, note_suffix=""):
    session_iso = session_date.isoformat()
    selected_cid = selected_class["id"] if selected_class else None
    class_prefix = f"[{selected_class['title']} {selected_class['start_time']}] " if selected_class else "[자율/기타] "
    ptype = p["pass_type"] or "BOTH"
    deducted = 0

    if ev_before["state"] == "CANCELLED":
        note = class_prefix + "수강권 취소 후 방문 (확인 필요)"
        result_state = "OVERDUE_VISIT"
        message = f"수강권이 취소된 상태예요. {studio['instructor_name']}께 문의해 주세요. (차감 없음)"
    elif ev_before["state"] == "PAUSED":
        note = class_prefix + HOLD_VISIT_NOTE
        result_state = "OVERDUE_VISIT"
        message = f"지금은 홀딩 중이에요. 다시 다니시려면 {studio['instructor_name']}께 홀딩 해제를 요청해 주세요. (차감 없음)"
    elif ev_before["state"] == "OVERDUE":
        note = class_prefix + f"만료 후 방문 ({ev_before['end_date']} 기준)"
        result_state = "OVERDUE_VISIT"
        message = f"기존 기간이 {ev_before['end_date']}에 끝났어요. 보강/연장은 {with_josa(studio['instructor_name'], '과', '와')} 확인해 주세요."
    elif ptype == "WEEKLY":
        wlim = p["weekly_limit"] or 2
        week_used = count_week_visits(conn, m["id"], session_date)
        if week_used >= wlim:
            result_state = "OVERDUE_VISIT"
            note = class_prefix + f"주 {wlim}회 한도 초과 ({week_used + 1}번째 방문)"
            message = f"이번 주 {wlim}회 횟수를 모두 사용했어요. 보강/추가 여부는 {with_josa(studio['instructor_name'], '과', '와')} 확인해 주세요."
        else:
            result_state = "EXPIRING" if ev_before["state"] == "EXPIRING" else "NORMAL"
            note = class_prefix + f"주 {wlim}회 정기권 ({week_used + 1}/{wlim}회)"
            message = f"이번 주 {week_used + 1}/{wlim}회 출석 완료 · 만료일 {ev_before['end_date']}"
            if result_state == "EXPIRING":
                message = "곧 만료돼요! " + message
    elif ptype == "PERIOD":
        result_state = "EXPIRING" if ev_before["state"] == "EXPIRING" else "NORMAL"
        note = class_prefix + "자유 기간권 출석"
        message = f"자유 이용 출석 완료 · 만료일 {ev_before['end_date']}"
        if result_state == "EXPIRING":
            message = "곧 만료돼요! " + message
    else:
        p_after = conn.execute("UPDATE passes SET used_count=%s WHERE id=%s RETURNING *", (p["used_count"] + 1, p["id"])).fetchone()
        ev_after = evaluate_member(conn, m, p_after, studio, session_date)
        result_state = "EXPIRING" if ev_after["state"] in ("EXPIRING", "OVERDUE") else "NORMAL"
        deducted = 1
        note = class_prefix + ("만료 임박 출석" if result_state == "EXPIRING" else "정상 출석")
        message = (
            f"곧 만료돼요! 잔여 {ev_after['remain']}회 / 만료일 {ev_after['end_date']}"
            if result_state == "EXPIRING"
            else f"잔여 {ev_after['remain']}회 / 만료일 {ev_after['end_date']}"
        )

    if note_suffix:
        note += note_suffix
    cur = conn.execute(
        """
        INSERT INTO attendance_logs (studio_id, member_id, pass_id, class_id, session_date, checked_at, check_status, count_deducted, note)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id
        """,
        (studio["id"], m["id"], p["id"], selected_cid, session_iso, now_iso, result_state, deducted, note),
    )
    today_cnt = count_today_visits(conn, m["id"], session_iso)
    if today_cnt >= 2 and result_state in ("NORMAL", "EXPIRING"):
        message += f" · 오늘 {today_cnt}번째 수업"
    return {"log_id": cur.fetchone()["id"], "check_status": result_state, "count_deducted": deducted, "message": message, "today_visit_count": today_cnt}


# ---------- 슬롯 기반 QR 출석 ----------
@app.route("/api/checkin", methods=["POST"])
@studio_api()
@verify_guarded
def checkin():
    data = json_body()
    if data.get("member_id") is None:
        return error_response("출석할 회원을 먼저 선택해 주세요.", 400)
    debug_time = str(data.get("debug_time", "")).strip()
    class_id_explicit = data.get("class_id_explicit", False)
    requested_class_id = data.get("class_id")
    if not valid_last4(data.get("phone_last4")):
        return error_response(LAST4_MESSAGE, 400)
    if type(class_id_explicit) is not bool or (requested_class_id is not None and not is_sql_int(requested_class_id)):
        return error_response("수업 선택 값이 올바르지 않아요.", 400)

    conn = get_conn()
    studio = g.studio

    m = guest_member(conn, studio, data)
    if not m:
        note_verify_failure()
        return jsonify({"error": "해당 번호의 회원을 찾을 수 없어요."}), 404

    lock_for_write(conn, g.studio["id"])
    p = conn.execute("SELECT * FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (m["id"],)).fetchone()
    ev_before = evaluate_member(conn, m, p, studio)
    if ev_before["state"] == "PENDING":
        return jsonify({"error": f"등록 카드 확인을 기다리는 중이에요. {studio['instructor_name']}께 수강권 등록을 요청해 주세요."}), 409

    today = today_kst()
    today_iso = today.isoformat()
    if studio["is_demo"] and valid_start_time(debug_time):
        check_hhmm = debug_time
        now_iso = f"{today_iso}T{debug_time}:00"
        now_dt = datetime.fromisoformat(now_iso)
    else:
        now_dt = now_kst()
        check_hhmm = now_dt.strftime("%H:%M")
        now_iso = now_dt.isoformat(timespec="seconds")

    # 잠금을 기다리는 사이 휴무일이 더해졌을 수 있어 요청 처음에 읽은 값을 쓰지 않는다
    studio_closed = conn.execute("SELECT closed_dates FROM studios WHERE id = %s", (studio["id"],)).fetchone()["closed_dates"]
    today_classes = classes_on_date(active_classes(conn, studio["id"]), studio_closed, today)
    selected_class = None

    if class_id_explicit:
        if requested_class_id is not None:
            row = conn.execute("SELECT * FROM classes WHERE id=%s AND studio_id=%s", (requested_class_id, studio["id"])).fetchone()
            selected_class = dict(row) if row else None
    else:
        now_min = hhmm_to_min(check_hhmm)
        matched = []
        for c in today_classes:
            s_min = hhmm_to_min(c["start_time"])
            e_min = s_min + int(c["duration_min"])
            if (s_min - WINDOW_MARGIN_MIN) <= now_min <= (e_min + WINDOW_MARGIN_MIN):
                matched.append(c)
        if len(matched) == 1:
            selected_class = matched[0]
        elif len(matched) >= 2:
            return jsonify({
                "status": "NEED_CLASS_SELECTION",
                "reason": "OVERLAP",
                "member": {"id": m["id"], "name": m["name"], "phone_last4": m["phone_last4"]},
                "check_time": check_hhmm,
                "candidates": matched,
                "allow_free": True,
                "message": "연강 전환 시간이에요. 참여할 수업을 선택해 주세요.",
            })
        elif today_classes:
            return jsonify({
                "status": "NEED_CLASS_SELECTION",
                "reason": "OUT_OF_WINDOW",
                "member": {"id": m["id"], "name": m["name"], "phone_last4": m["phone_last4"]},
                "check_time": check_hhmm,
                "candidates": today_classes,
                "allow_free": True,
                "message": "수업 시간 외 체크예요. 해당 수업을 선택해 주세요.",
            })

    # 슬롯당 중복 방지 (같은 수업 전·후 재스캔만 차단, 다른 수업은 자유 통과!)
    selected_cid = selected_class["id"] if selected_class else None
    if selected_cid is not None:
        dup = conn.execute(
            """
            SELECT * FROM attendance_logs
            WHERE member_id = %s AND session_date = %s AND class_id = %s
            ORDER BY id DESC LIMIT 1
            """,
            (m["id"], today_iso, selected_cid),
        ).fetchone()
        if dup:
            prev_hhmm = dup["checked_at"][11:16]
            member_info = public_member(row_to_member_dict(conn, m, studio))
            return jsonify({
                "status": "CHECKED",
                "check_status": "DUPLICATE_SLOT",
                "log_id": dup["id"],
                "matched_class": selected_class,
                "today_classes": today_classes,
                "message": f"{selected_class['title']}({selected_class['start_time']})은 {prev_hhmm}에 이미 출석 처리되었어요. (추가 차감 없음)",
                "member": member_info,
                "checked_at": dup["checked_at"],
            })
    else:
        recent_free = conn.execute(
            """
            SELECT * FROM attendance_logs
            WHERE member_id = %s AND class_id IS NULL AND session_date = %s
            ORDER BY id DESC LIMIT 1
            """,
            (m["id"], today_iso),
        ).fetchone()
        if recent_free:
            prev_dt = datetime.fromisoformat(recent_free["checked_at"][:19])
            if abs((now_dt - prev_dt).total_seconds()) < 300:
                member_info = public_member(row_to_member_dict(conn, m, studio))
                return jsonify({
                    "status": "CHECKED",
                    "check_status": "DUPLICATE_SLOT",
                    "log_id": recent_free["id"],
                    "matched_class": None,
                    "today_classes": today_classes,
                    "message": f"방금({recent_free['checked_at'][11:16]}) 이미 출석 처리되었어요. (추가 차감 없음)",
                    "member": member_info,
                    "checked_at": recent_free["checked_at"],
                })

    rec = record_attendance(conn, studio, m, p, ev_before, selected_class, today, now_iso)
    log_id, result_state, deducted, message, today_cnt = rec["log_id"], rec["check_status"], rec["count_deducted"], rec["message"], rec["today_visit_count"]

    # 같은 트랜잭션에서 읽고 커밋해야 커밋 뒤에 트랜잭션을 한 번 더 열지 않는다
    member_info = public_member(row_to_member_dict(conn, m, studio))
    conn.commit()
    return jsonify({
        "status": "CHECKED",
        "check_status": result_state,
        "log_id": log_id,
        "matched_class": selected_class,
        "today_classes": today_classes,
        "today_visit_count": today_cnt,
        "count_deducted": deducted,
        "message": message,
        "member": member_info,
        "checked_at": now_iso,
    })


def mark_trial_attended(conn, trial_id, note=""):
    conn.execute(
        "UPDATE trial_bookings SET status='ATTENDED', decision_note=%s, updated_at=%s WHERE id=%s",
        (note, now_kst().isoformat(timespec="seconds"), trial_id),
    )


@app.route("/api/checkin/trial", methods=["POST"])
@studio_api()
@verify_guarded
def checkin_trial():
    data = json_body()
    trial_id = data.get("trial_id")
    if not valid_last4(data.get("phone_last4")):
        return error_response(LAST4_MESSAGE, 400)
    if not is_sql_int(trial_id):
        return error_response("출석할 체험 신청을 먼저 선택해 주세요.", 400)
    conn = get_conn()
    studio = g.studio
    today = today_kst().isoformat()
    lookup = "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id = t.class_id WHERE t.id = %s AND t.studio_id = %s"
    t = conn.execute(lookup, (trial_id, studio["id"])).fetchone()
    if not t or t["phone"][-4:] != data["phone_last4"] or t["target_date"] != today or t["status"] not in ("REQUESTED", "CONFIRMED", "ATTENDED"):
        note_verify_failure()
        return error_response("해당 번호의 체험 신청을 찾을 수 없어요.", 404)
    if t["status"] == "REQUESTED":
        return error_response("체험 신청이 아직 확정 전이에요. 운영자에게 말씀해 주세요.", 409)
    already = t["status"] == "ATTENDED"
    if not already:
        lock_for_write(conn, g.studio["id"])
        t = conn.execute(lookup, (trial_id, studio["id"])).fetchone()
        if t["status"] == "CONFIRMED":
            mark_trial_attended(conn, trial_id)
            conn.commit()
        elif t["status"] == "ATTENDED":
            already = True
        else:
            return error_response("해당 번호의 체험 신청을 찾을 수 없어요.", 404)
    return jsonify({"ok": True, "already": already, "trial": {"name": t["name"], "class_title": t["class_title"], "start_time": t["start_time"]}})


@app.route("/api/pass/lookup", methods=["POST"])
@studio_api()
@verify_guarded
def lookup_pass():
    data = json_body()
    last4 = data.get("phone_last4")
    if not valid_last4(last4):
        return error_response(LAST4_MESSAGE, 400)
    include_trials = data.get("include_trials", False)
    if type(include_trials) is not bool:
        return error_response("요청 형식이 올바르지 않아요.", 400)
    conn = get_conn()
    studio = g.studio
    if "member_id" not in data:
        members = conn.execute("SELECT id, name FROM members WHERE studio_id = %s AND phone_last4 = %s ORDER BY id", (studio["id"], last4)).fetchall()
        rows = [{"id": m["id"], "name": m["name"], "kind": "member"} for m in members]
        if include_trials:
            trials = conn.execute(
                "SELECT id, name FROM trial_bookings WHERE studio_id = %s AND target_date = %s AND status IN ('REQUESTED', 'CONFIRMED', 'ATTENDED') AND right(phone, 4) = %s ORDER BY id",
                (studio["id"], today_kst().isoformat(), last4),
            ).fetchall()
            rows += [{"id": t["id"], "name": t["name"], "kind": "trial"} for t in trials]
        if not rows:
            note_verify_failure()
            return error_response("해당 번호의 회원을 찾을 수 없어요.", 404)
        return jsonify({"candidates": rows})
    member = guest_member(conn, studio, data)
    if not member:
        note_verify_failure()
        return error_response("해당 번호의 회원을 찾을 수 없어요.", 404)
    res = public_member(row_to_member_dict(conn, member, studio))
    return jsonify({"member": res})


@app.route("/api/attendance/<int:log_id>/class", methods=["POST"])
@studio_api()
@verify_guarded
def update_attendance_class(log_id):
    data = json_body()
    new_cid = data.get("class_id")
    if not valid_last4(data.get("phone_last4")):
        return error_response(LAST4_MESSAGE, 400)
    if new_cid is not None and not is_sql_int(new_cid):
        return error_response("수업 선택 값이 올바르지 않아요.", 400)
    conn = get_conn()
    member = guest_member(conn, g.studio, data)
    if member:
        lock_for_write(conn, g.studio["id"])
    log = get_owned(conn, "attendance_logs", log_id, g.studio["id"])
    if not member:
        note_verify_failure()
    if not log or not member or log["member_id"] != member["id"]:
        return jsonify({"error": "출석 기록을 찾을 수 없어요."}), 404

    if new_cid is not None:
        cls_row = get_owned(conn, "classes", new_cid, g.studio["id"])
        if not cls_row:
            return jsonify({"error": "수업을 찾을 수 없어요."}), 404
        dup = conn.execute(
            "SELECT id FROM attendance_logs WHERE member_id=%s AND session_date=%s AND class_id=%s AND id != %s",
            (log["member_id"], log["session_date"], new_cid, log_id),
        ).fetchone()
        if dup:
            return jsonify({"error": "이미 해당 수업으로 출석한 기록이 있어요."}), 409
        label = f"[{cls_row['title']} {cls_row['start_time']}] "
    else:
        cls_row = None
        label = "[자율/기타] "

    cleaned_note = re.sub(r"^\[[^\]]+\]\s*", "", log["note"] or "")
    conn.execute("UPDATE attendance_logs SET class_id=%s, note=%s WHERE id=%s", (new_cid, label + cleaned_note, log_id))
    conn.commit()
    return jsonify({"ok": True, "matched_class": dict(cls_row) if cls_row else None})


# ---------- 1회 체험 신청 · 송금 연결 · 수락/거절 · 전환 ----------
def trial_classes_on(classes, studio, day):
    now = now_kst()
    return [
        c for c in classes_on_date(classes, studio["closed_dates"], day)
        if c["allow_trial"] and (day > now.date() or c["start_time"] > now.strftime("%H:%M"))
    ]


@app.route("/api/trials/slots")
@studio_api()
def trial_slots():
    conn = get_conn()
    studio = g.studio
    expire_unpaid_trials(conn, studio["id"])
    today = today_kst()
    slots = []
    classes = active_classes(conn, studio["id"])
    occupied = occupied_trials_between(conn, studio["id"], today.isoformat(), (today + timedelta(days=TRIAL_SLOT_DAYS - 1)).isoformat())
    for i in range(0, TRIAL_SLOT_DAYS):
        dt = today + timedelta(days=i)
        dt_iso = dt.isoformat()
        for c in trial_classes_on(classes, studio, dt):
            booked = occupied.get((c["id"], dt_iso), 0)
            slots.append({
                "class_id": c["id"],
                "title": c["title"],
                "target_date": dt_iso,
                "weekday": dt.isoweekday(),
                "start_time": c["start_time"],
                "duration_min": c["duration_min"],
                "capacity": c["capacity"],
                "booked": booked,
                "remaining": max(0, c["capacity"] - booked),
                "trial_price": c["trial_price"],
            })
    return jsonify({"slots": slots})


@app.route("/api/trials", methods=["POST"])
@studio_api()
@verified_studio_only
@write_limited("trial")
def create_trial():
    data = json_body()
    name, phone, memo, error = person_fields(data)
    class_id = data.get("class_id")
    target_date = str(data.get("target_date", "")).strip()

    if error:
        return error_response(error, 400)
    if not class_id or not is_sql_int(class_id) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", target_date):
        return jsonify({"error": "참여할 수업과 날짜를 선택해 주세요."}), 400
    if data.get("privacy_agreed") is not True or data.get("liability_agreed") is not True:
        return jsonify({"error": "개인정보 수집 및 안전 유의사항에 동의해 주세요."}), 400
    health_agreed = data.get("health_agreed", False)
    if not isinstance(health_agreed, bool):
        return error_response("요청 형식이 올바르지 않아요.", 400)
    if memo and not health_agreed:
        return error_response(HEALTH_CONSENT_MESSAGE, 400)
    if IS_PRODUCTION and g.studio["is_demo"]:
        memo = ""
    try:
        day = date.fromisoformat(target_date)
    except ValueError:
        return jsonify({"error": "신청할 수 있는 날짜를 선택해 주세요."}), 400
    if not today_kst() <= day < today_kst() + timedelta(days=TRIAL_SLOT_DAYS):
        return jsonify({"error": "신청할 수 있는 날짜를 선택해 주세요."}), 400

    conn = get_conn()
    studio = g.studio
    c = conn.execute("SELECT * FROM classes WHERE id=%s AND studio_id=%s AND is_active=1 AND allow_trial=1", (class_id, studio["id"])).fetchone()
    if not c:
        return jsonify({"error": "체험 신청 가능한 수업을 찾을 수 없어요."}), 404
    if c["id"] not in {x["id"] for x in trial_classes_on(active_classes(conn, studio["id"]), studio, day)}:
        return jsonify({"error": "그 날짜에는 신청할 수 없는 수업이에요. 다른 날짜나 시간을 선택해 주세요."}), 400
    lock_for_write(conn, g.studio["id"])
    expire_unpaid_trials(conn, studio["id"])
    # 잠금 전에 읽은 수업이 그 사이 삭제됐으면 INSERT가 외래 키 위반으로 500이 된다
    if not conn.execute("SELECT 1 FROM classes WHERE id=%s", (c["id"],)).fetchone():
        return jsonify({"error": "체험 신청 가능한 수업을 찾을 수 없어요."}), 404

    booked = count_occupied_trials(conn, studio["id"], c["id"], target_date)
    if booked >= c["capacity"]:
        return jsonify({"error": "해당 시간대 정원이 마감되었어요. 다른 시간을 선택해 주세요."}), 409

    now_iso = now_kst().isoformat(timespec="seconds")
    price = int(c["trial_price"] or 0)
    cur = conn.execute(
        """
        INSERT INTO trial_bookings (studio_id, class_id, target_date, name, phone, memo, price, payment_status, depositor_name, privacy_agreed, liability_agreed, status, requested_at, health_agreed, agreed_at, legal_version)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'UNPAID', '', %s, %s, 'REQUESTED', %s, %s, %s, %s) RETURNING id
        """,
        (
            studio["id"], c["id"], target_date, name, phone,
            memo, price,
            1 if data.get("privacy_agreed") else 0,
            1 if data.get("liability_agreed") else 0,
            now_iso,
            int(health_agreed),
            now_iso,
            LEGAL_VERSION,
        ),
    )
    tid = cur.fetchone()["id"]
    conn.commit()
    booking = with_expiry(dict(conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time, c.duration_min FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.id=%s",
        (tid,),
    ).fetchone()))
    return jsonify({
        "ok": True,
        "booking": public_trial(booking),
        "payment_guide": build_payment_guide(studio, price),
    }), 201


@app.route("/api/trials/<int:trial_id>/paid", methods=["POST"])
@studio_api()
@verify_guarded
def report_trial_paid(trial_id):
    data = json_body()
    conn = get_conn()
    if not guest_trial(conn, trial_id, g.studio, data):
        note_verify_failure()
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    lock_for_write(conn, g.studio["id"])
    expire_unpaid_trials(conn, g.studio["id"])
    t = get_owned(conn, "trial_bookings", trial_id, g.studio["id"])
    if t["payment_status"] != "UNPAID" or t["status"] not in ("REQUESTED", "CONFIRMED", "REJECTED", "CANCELLED", "EXPIRED"):
        return jsonify({"error": "이미 처리된 신청이에요. 화면을 새로 확인해 주세요."}), 409
    depositor = depositor_name_from(data, t["name"])
    if depositor is None:
        return error_response(DEPOSITOR_TOO_LONG_MESSAGE, 400)
    pay_status = "REFUND_NEEDED" if t["status"] in ("REJECTED", "CANCELLED", "EXPIRED") else "PAID_REPORTED"
    conn.execute(
        "UPDATE trial_bookings SET payment_status=%s, depositor_name=%s, updated_at=%s WHERE id=%s AND payment_status='UNPAID'",
        (pay_status, depositor, now_kst().isoformat(timespec="seconds"), trial_id),
    )
    conn.commit()
    updated = with_expiry(dict(conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.id=%s",
        (trial_id,),
    ).fetchone()))
    return jsonify({"ok": True, "booking": public_trial(updated)})


@app.route("/api/trials/<int:trial_id>/status", methods=["POST"])
@studio_api()
@verify_guarded
def trial_status(trial_id):
    data = json_body()
    conn = get_conn()
    expire_unpaid_trials(conn, g.studio["id"])
    t = guest_trial(conn, trial_id, g.studio, data)
    if not t:
        note_verify_failure()
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    booking = with_expiry(dict(conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.id=%s",
        (trial_id,),
    ).fetchone()))
    return jsonify({"ok": True, "booking": public_trial(booking)})


@app.route("/api/trials/lookup", methods=["POST"])
@studio_api()
@verify_guarded
def lookup_trial():
    data = json_body()
    digits = normalize_mobile(data.get("phone"))
    studio = g.studio
    conn = get_conn()
    expire_unpaid_trials(conn, studio["id"])
    oldest = (today_kst() - timedelta(days=TRIAL_LOOKUP_DAYS)).isoformat()
    rows = conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.studio_id=%s AND t.target_date>=%s ORDER BY t.id DESC",
        (studio["id"], oldest),
    ).fetchall()
    found = next((r for r in rows if digits and only_digits(r["phone"]) == digits), None)
    if not found:
        note_verify_failure()
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    return jsonify({
        "ok": True,
        "booking": public_trial(with_expiry(dict(found))),
        "payment_guide": build_payment_guide(studio, found["price"]),
    })


@app.route("/api/trials/<int:trial_id>/cancel", methods=["POST"])
@studio_api()
@verify_guarded
def cancel_trial(trial_id):
    data = json_body()
    conn = get_conn()
    if not guest_trial(conn, trial_id, g.studio, data):
        note_verify_failure()
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    lock_for_write(conn, g.studio["id"])
    expire_unpaid_trials(conn, g.studio["id"])
    t = conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.id=%s",
        (trial_id,),
    ).fetchone()
    if not t:
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    if t["status"] not in ("REQUESTED", "CONFIRMED"):
        return jsonify({"error": "이미 처리된 신청이에요. 화면을 새로 확인해 주세요."}), 409
    if now_kst() >= datetime.fromisoformat(f"{t['target_date']}T{t['start_time']}:00"):
        return jsonify({"error": "수업이 시작된 뒤에는 취소할 수 없어요. 운영자에게 문의해 주세요."}), 409
    pay_status = "REFUND_NEEDED" if t["payment_status"] in ("PAID_REPORTED", "CONFIRMED") else t["payment_status"]
    conn.execute(
        "UPDATE trial_bookings SET status='CANCELLED', payment_status=%s, updated_at=%s WHERE id=%s",
        (pay_status, now_kst().isoformat(timespec="seconds"), trial_id),
    )
    conn.commit()
    cancelled = {**t, "status": "CANCELLED", "payment_status": pay_status}
    return jsonify({"ok": True, "booking": public_trial(with_expiry(cancelled))})


@app.route("/api/trials/<int:trial_id>", methods=["DELETE"])
@studio_api(instructor=True)
def delete_trial(trial_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    expire_unpaid_trials(conn, g.studio["id"])
    if not get_owned(conn, "trial_bookings", trial_id, g.studio["id"]):
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    # 지난 확정 건은 대시보드에서 빠져 출석·노쇼로 끝낼 수 없으므로 삭제를 연다
    if conn.execute(
        f"""SELECT 1 FROM trial_bookings WHERE id=%s AND {OPEN_TRIAL_SQL}
        AND NOT (status='CONFIRMED' AND target_date < %s AND payment_status NOT IN ('PAID_REPORTED', 'REFUND_NEEDED'))""",
        (trial_id, today_kst().isoformat()),
    ).fetchone():
        return jsonify({"error": "진행 중인 체험 신청이에요. 수락·거절·환불을 마친 뒤에 삭제해 주세요."}), 409
    conn.execute("DELETE FROM trial_bookings WHERE id=%s", (trial_id,))
    conn.commit()
    return jsonify({"ok": True})


@app.route("/api/trials/<int:trial_id>/close", methods=["POST"])
@studio_api(instructor=True)
def close_trial(trial_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    t = get_owned(conn, "trial_bookings", trial_id, g.studio["id"])
    if not t:
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    if t["status"] != "ATTENDED" or t["payment_status"] not in ("CONFIRMED", "REFUNDED") or t["closed_at"]:
        return jsonify({"error": "목록에서 내릴 수 없는 신청이에요."}), 409
    conn.execute("UPDATE trial_bookings SET closed_at=%s WHERE id=%s", (now_kst().isoformat(timespec="seconds"), trial_id))
    conn.commit()
    return jsonify({"ok": True})


@app.route("/api/trials/<int:trial_id>/refunded", methods=["POST"])
@studio_api(instructor=True)
def mark_trial_refunded(trial_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    t = get_owned(conn, "trial_bookings", trial_id, g.studio["id"])
    if not t:
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    if t["payment_status"] != "REFUND_NEEDED":
        return jsonify({"error": "환불이 필요한 신청 건이 아니에요."}), 409
    conn.execute(
        "UPDATE trial_bookings SET payment_status='REFUNDED', depositor_name='', updated_at=%s WHERE id=%s",
        (now_kst().isoformat(timespec="seconds"), trial_id),
    )
    if conn.execute("SELECT 1 FROM payments WHERE trial_booking_id = %s AND kind = 'TRIAL' AND amount > 0", (trial_id,)).fetchone():
        record_payment(conn, g.studio["id"], None, t["name"], "TRIAL", "1회 체험", -t["price"], "TRANSFER", trial_booking_id=trial_id)
    conn.commit()
    updated = dict(conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.id=%s",
        (trial_id,),
    ).fetchone())
    return jsonify({"ok": True, "booking": updated})


@app.route("/api/trials/<int:trial_id>/decision", methods=["POST"])
@studio_api(instructor=True)
def decide_trial(trial_id):
    data = json_body()
    decision = str(data.get("decision", "")).upper()
    if decision not in ("CONFIRMED", "REJECTED", "ATTENDED", "NO_SHOW", "CANCELLED"):
        return jsonify({"error": "지원하지 않는 상태예요."}), 400
    note = data.get("note", "")
    if not isinstance(note, str) or len(note.strip()) > TRIAL_NOTE_MAX:
        return error_response(f"사유는 {TRIAL_NOTE_MAX}자 이하의 글로 입력해 주세요.", 400)
    note = note.strip()

    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    expire_unpaid_trials(conn, g.studio["id"])
    t = get_owned(conn, "trial_bookings", trial_id, g.studio["id"])
    if not t:
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404

    if t["status"] == "EXPIRED":
        return jsonify({"error": EXPIRED_TRIAL_MESSAGE}), 409
    if t["status"] == "CANCELLED":
        return jsonify({"error": "수강생이 취소한 신청이에요. 화면을 새로 확인해 주세요."}), 409
    if decision in ("ATTENDED", "NO_SHOW") and t["status"] in ("REQUESTED", "REJECTED"):
        return error_response("확정한 체험만 출석·노쇼 처리할 수 있어요.", 409)
    pay_status = t["payment_status"]
    if decision == "CONFIRMED" and pay_status in ("REFUND_NEEDED", "REFUNDED"):
        return jsonify({"error": "환불 처리 대상인 신청은 확정할 수 없어요."}), 409
    if decision == "CONFIRMED":
        pay_status = "CONFIRMED"
    elif decision in ("REJECTED", "CANCELLED") and pay_status in ("PAID_REPORTED", "CONFIRMED"):
        pay_status = "REFUND_NEEDED"

    if decision == "ATTENDED":
        mark_trial_attended(conn, trial_id, note)
    else:
        conn.execute(
            "UPDATE trial_bookings SET status=%s, payment_status=%s, decision_note=%s, updated_at=%s WHERE id=%s",
            (decision, pay_status, note, now_kst().isoformat(timespec="seconds"), trial_id),
        )
    if decision == "CONFIRMED":
        conn.execute("UPDATE trial_bookings SET depositor_name='' WHERE id=%s", (trial_id,))
    if pay_status == "CONFIRMED" and t["payment_status"] != "CONFIRMED" and t["price"] > 0:
        record_payment(conn, g.studio["id"], None, t["name"], "TRIAL", "1회 체험", t["price"], "TRANSFER", trial_booking_id=trial_id)
    conn.commit()
    updated = dict(conn.execute(
        "SELECT t.*, c.title AS class_title, c.start_time FROM trial_bookings t JOIN classes c ON c.id=t.class_id WHERE t.id=%s",
        (trial_id,),
    ).fetchone())
    return jsonify({"ok": True, "booking": updated})


@app.route("/api/trials/<int:trial_id>/convert", methods=["POST"])
@studio_api(instructor=True)
def convert_trial_to_member(trial_id):
    data = json_body()
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    expire_unpaid_trials(conn, g.studio["id"])
    studio = g.studio
    t = get_owned(conn, "trial_bookings", trial_id, g.studio["id"])
    if not t:
        return jsonify({"error": "체험 신청 내역을 찾을 수 없어요."}), 404
    if t["status"] == "EXPIRED":
        return jsonify({"error": EXPIRED_TRIAL_MESSAGE}), 409
    if t["converted_member_id"]:
        return jsonify({"error": "이미 정식 회원으로 전환된 체험 신청이에요."}), 409
    if t["payment_status"] in ("PAID_REPORTED", "REFUND_NEEDED"):
        return jsonify({"error": "입금 확인이나 환불을 먼저 마친 뒤에 본 등록으로 전환해 주세요."}), 409
    product = find_active_product(conn, studio["id"], data.get("product_id"))
    if not product:
        return jsonify({"error": "수강권을 찾을 수 없어요."}), 404

    pay_method = data.get("payment_method")
    if pay_method not in PAYMENT_METHODS:
        return jsonify({"error": "결제 수단을 선택해 주세요."}), 400

    digits = only_digits(t["phone"])
    same_phone = member_with_phone(conn, studio["id"], t["phone"])
    if same_phone:
        return jsonify({"error": f"같은 연락처의 회원이 이미 있어요. 회원 탭에서 {same_phone['name']}님을 확인해 주세요."}), 409
    last4 = digits[-4:]
    cur = conn.execute(
        """
        INSERT INTO members (studio_id, name, phone, phone_last4, memo, privacy_agreed, liability_agreed, health_agreed, agreed_at, legal_version, registered_via)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'TRIAL_CONVERT') RETURNING id
        """,
        (studio["id"], t["name"], t["phone"], last4, t["memo"], t["privacy_agreed"], t["liability_agreed"], t["health_agreed"], t["agreed_at"], t["legal_version"]),
    )
    mid = cur.fetchone()["id"]

    ptype, total_cnt, wlim, title = pass_defaults_from_choice(product["pass_type"], product["total_count"], product["weekly_limit"], product["title"])
    days = product["days"]
    amount = product["price"]
    today_d = today_kst()
    end_s = (today_d + timedelta(days=days)).isoformat()

    conn.execute(
        """
        INSERT INTO passes (member_id, title, pass_type, total_count, used_count, weekly_limit, start_date, end_date, status)
        VALUES (%s, %s, %s, %s, 0, %s, %s, %s, 'ACTIVE')
        """,
        (mid, title, ptype, total_cnt, wlim, today_d.isoformat(), end_s),
    )
    conn.execute(
        "UPDATE trial_bookings SET status='CONVERTED', converted_member_id=%s, updated_at=%s WHERE id=%s",
        (mid, now_kst().isoformat(timespec="seconds"), trial_id),
    )
    record_payment(conn, studio["id"], mid, t["name"], "REGISTER", title, amount, pay_method, trial_booking_id=trial_id)
    conn.commit()
    m = row_to_member_dict(conn, conn.execute("SELECT * FROM members WHERE id=%s", (mid,)).fetchone(), studio)
    return jsonify({"ok": True, "member": m})


# ---------- 등록 카드 / 회원 관리 ----------
@app.route("/api/register", methods=["POST"])
@studio_api()
@verified_studio_only
@write_limited("register")
@verify_guarded
def self_register():
    data = json_body()
    name, phone, memo, error = person_fields(data)
    emergency = normalize_phone(data.get("emergency_contact", ""))
    emergency_relation = clean_text(data.get("emergency_relation", ""), EMERGENCY_RELATION_MAX)
    if error:
        return error_response(error, 400)
    if emergency is None:
        return error_response(EMERGENCY_MESSAGE, 400)
    if emergency_relation is None:
        return error_response(EMERGENCY_RELATION_MESSAGE, 400)
    if data.get("privacy_agreed") is not True or data.get("liability_agreed") is not True:
        return jsonify({"error": "개인정보 수집 및 안전 유의사항에 동의해 주세요."}), 400
    health_agreed = data.get("health_agreed", False)
    if not isinstance(health_agreed, bool):
        return error_response("요청 형식이 올바르지 않아요.", 400)
    if memo and not health_agreed:
        return error_response(HEALTH_CONSENT_MESSAGE, 400)
    # 공개 데모는 누구나 읽으므로 자유 글과 제3자 정보를 남기지 않는다
    if IS_PRODUCTION and g.studio["is_demo"]:
        memo = emergency = emergency_relation = ""

    conn = get_conn()
    studio = g.studio
    last4 = phone[-4:]
    product = None
    if data.get("product_id") is not None:
        product = find_active_product(conn, studio["id"], data["product_id"])
        if not product:
            return jsonify({"error": "수강권을 다시 선택해 주세요."}), 400
    preferred = product["title"] if product else "상담 후 결정"
    lock_for_write(conn, g.studio["id"])
    if member_with_phone(conn, studio["id"], phone):
        note_verify_failure()
        return jsonify({"error": "이 연락처로 이미 등록 카드나 회원 정보가 있어요. 내 수강권에서 확인해 주세요."}), 409
    cur = conn.execute(
        """
        INSERT INTO members (studio_id, name, phone, phone_last4, memo, emergency_contact, emergency_relation, preferred_pass, preferred_product_id, privacy_agreed, liability_agreed, health_agreed, agreed_at, legal_version, registered_via)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'SELF_CARD') RETURNING id
        """,
        (
            studio["id"], name, phone, last4,
            memo,
            emergency,
            emergency_relation,
            preferred,
            product["id"] if product else None,
            1 if data.get("privacy_agreed") else 0,
            1 if data.get("liability_agreed") else 0,
            int(health_agreed),
            now_kst().isoformat(timespec="seconds"),
            LEGAL_VERSION,
        ),
    )
    mid = cur.fetchone()["id"]
    today_s = today_kst().isoformat()
    conn.execute(
        "INSERT INTO passes (member_id, title, pass_type, total_count, used_count, start_date, end_date, status) VALUES (%s, %s, 'BOTH', 0, 0, %s, %s, 'PENDING')",
        (mid, preferred, today_s, today_s),
    )
    conn.commit()
    res = public_member(row_to_member_dict(conn, conn.execute("SELECT * FROM members WHERE id=%s", (mid,)).fetchone(), studio))
    return jsonify({
        "ok": True,
        "message": f"{name}님 등록 카드가 제출되었어요! {studio['instructor_name']} 확인 후 QR 출석을 바로 이용하실 수 있어요.",
        "member": res,
        "product": {"title": product["title"], "price": product["price"]} if product else None,
        "payment_guide": build_payment_guide(studio, product["price"]) if product else None,
    }), 201


@app.route("/api/register/<int:member_id>/paid", methods=["POST"])
@studio_api()
@verify_guarded
def report_register_paid(member_id):
    data = json_body()
    conn = get_conn()
    m = get_owned(conn, "members", member_id, g.studio["id"])
    phone = normalize_mobile(data.get("phone"))
    if not m or not phone or only_digits(m["phone"]) != phone:
        note_verify_failure()
        return jsonify({"error": "등록 카드를 찾을 수 없어요."}), 404
    lock_for_write(conn, g.studio["id"])
    m = get_owned(conn, "members", member_id, g.studio["id"])
    current = conn.execute("SELECT status FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    if not current or current["status"] != "PENDING":
        return jsonify({"error": "이미 등록이 끝난 회원이에요."}), 409
    if m["register_paid_at"]:
        return jsonify({"error": "이미 입금 확인을 요청했어요."}), 409
    if not m["preferred_product_id"]:
        return jsonify({"error": "수강권이 정해진 뒤에 입금 확인을 요청할 수 있어요."}), 409
    depositor = depositor_name_from(data, m["name"])
    if depositor is None:
        return error_response(DEPOSITOR_TOO_LONG_MESSAGE, 400)
    conn.execute(
        "UPDATE members SET register_paid_at=%s, register_depositor=%s WHERE id=%s",
        (now_kst().isoformat(timespec="seconds"), depositor, member_id),
    )
    conn.commit()
    return jsonify({"ok": True, "paid_reported": True, "depositor_name": depositor})


@app.route("/api/members", methods=["GET", "POST"])
@studio_api(instructor=True)
def members_endpoint():
    conn = get_conn()
    studio = g.studio
    if request.method == "GET":
        q = request.args.get("q", "").strip()
        if q:
            rows = conn.execute(
                "SELECT * FROM members WHERE studio_id=%s AND (name ILIKE %s OR phone_last4 LIKE %s) ORDER BY id DESC",
                (studio["id"], like_contains(q), like_contains(q)),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM members WHERE studio_id=%s ORDER BY id DESC", (studio["id"],)).fetchall()
        return jsonify(member_dicts(conn, rows, studio))

    data = json_body()
    name, phone, memo, error = person_fields(data)
    if error:
        return error_response(error, 400)

    end_s = data.get("end_date") or (today_kst() + timedelta(days=30)).isoformat()
    try:
        end_s = parse_date(end_s).isoformat()
    except (TypeError, ValueError):
        return jsonify({"error": "만료일은 YYYY-MM-DD 형식의 실제 날짜로 입력해 주세요."}), 400
    if date.fromisoformat(end_s) > today_kst() + timedelta(days=PASS_END_MAX_DAYS):
        return jsonify({"error": PASS_END_RANGE_MESSAGE}), 400

    pass_type, total_count, weekly_limit = data.get("pass_type", "BOTH"), data.get("total_count"), data.get("weekly_limit")
    if pass_type not in ("BOTH", "WEEKLY", "PERIOD"):
        return error_response("수강권 유형을 선택해 주세요.", 400)
    if (pass_type == "BOTH" and total_count is not None and not is_int_in(total_count, 1, 999)) or (pass_type == "WEEKLY" and weekly_limit is not None and not is_int_in(weekly_limit, 1, 7)):
        return error_response("횟수는 1~999, 주당 횟수는 1~7 사이의 정수로 입력해 주세요.", 400)
    if clean_text(data.get("pass_title", ""), 20) is None:
        return error_response("수강권 이름은 줄바꿈 없이 20자 이하로 입력해 주세요.", 400)

    ptype, total_cnt, wlim, title = pass_defaults_from_choice(
        data.get("pass_type", "BOTH"),
        data.get("total_count", 10),
        data.get("weekly_limit"),
        data.get("pass_title", ""),
    )
    used_cnt = 0
    if "remaining_count" in data:
        if ptype != "BOTH":
            return jsonify({"error": REMAINING_ONLY_MESSAGE}), 400
        if not is_int_in(data["remaining_count"], 0, total_cnt):
            return jsonify({"error": REMAINING_RANGE_MESSAGE}), 400
        used_cnt = total_cnt - data["remaining_count"]
    cur = conn.execute(
        "INSERT INTO members (studio_id, name, phone, phone_last4, memo, registered_via) VALUES (%s, %s, %s, %s, %s, 'INSTRUCTOR') RETURNING id",
        (studio["id"], name, phone, phone[-4:], memo),
    )
    mid = cur.fetchone()["id"]
    today_s = today_kst().isoformat()
    conn.execute(
        """
        INSERT INTO passes (member_id, title, pass_type, total_count, used_count, weekly_limit, start_date, end_date, status)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'ACTIVE')
        """,
        (mid, title, ptype, total_cnt, used_cnt, wlim, today_s, end_s),
    )
    conn.commit()
    res = row_to_member_dict(conn, conn.execute("SELECT * FROM members WHERE id=%s", (mid,)).fetchone(), studio)
    return jsonify(res), 201


@app.route("/api/members/<int:member_id>/activate", methods=["POST"])
@studio_api(instructor=True)
def activate_member(member_id):
    data = json_body()
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    studio = g.studio
    if not get_owned(conn, "members", member_id, studio["id"]):
        return jsonify({"error": "회원을 찾을 수 없어요."}), 404
    product = find_active_product(conn, studio["id"], data.get("product_id"))
    if not product:
        return jsonify({"error": "수강권을 찾을 수 없어요."}), 404
    pay_method = data.get("payment_method")
    if pay_method not in PAYMENT_METHODS:
        return jsonify({"error": "결제 수단을 선택해 주세요."}), 400
    ptype, total_cnt, wlim, title = pass_defaults_from_choice(product["pass_type"], product["total_count"], product["weekly_limit"], product["title"])
    days = product["days"]
    today_d = today_kst()
    end_s = (today_d + timedelta(days=days)).isoformat()
    p = conn.execute("SELECT * FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    if p and p["status"] != "PENDING":
        return jsonify({"error": "이미 승인된 회원이에요."}), 409
    if p:
        conn.execute(
            "UPDATE passes SET title=%s, pass_type=%s, total_count=%s, used_count=0, weekly_limit=%s, start_date=%s, end_date=%s, status='ACTIVE' WHERE id=%s",
            (title, ptype, total_cnt, wlim, today_d.isoformat(), end_s, p["id"]),
        )
    else:
        conn.execute(
            "INSERT INTO passes (member_id, title, pass_type, total_count, used_count, weekly_limit, start_date, end_date, status) VALUES (%s, %s, %s, %s, 0, %s, %s, %s, 'ACTIVE')",
            (member_id, title, ptype, total_cnt, wlim, today_d.isoformat(), end_s),
        )
    conn.execute("UPDATE members SET register_depositor='' WHERE id=%s", (member_id,))
    member = conn.execute("SELECT * FROM members WHERE id=%s", (member_id,)).fetchone()
    record_payment(conn, studio["id"], member_id, member["name"], "REGISTER", title, product["price"], pay_method)
    digits = only_digits(member["phone"])
    for trial in conn.execute("SELECT id, phone FROM trial_bookings WHERE studio_id=%s AND status='ATTENDED'", (studio["id"],)).fetchall():
        if only_digits(trial["phone"]) == digits:
            conn.execute("UPDATE trial_bookings SET status='CONVERTED', converted_member_id=%s, updated_at=%s WHERE id=%s", (member_id, now_kst().isoformat(timespec="seconds"), trial["id"]))
    conn.commit()
    res = row_to_member_dict(conn, member, studio)
    return jsonify({"ok": True, "member": res})


@app.route("/api/members/<int:member_id>", methods=["PUT", "DELETE"])
@studio_api(instructor=True)
def member_detail(member_id):
    conn = get_conn()
    studio = g.studio
    m = get_owned(conn, "members", member_id, studio["id"])
    if not m:
        return error_response("찾을 수 없어요.", 404)

    if request.method == "DELETE":
        # 회원을 먼저 지우면 ON DELETE SET NULL로 연결이 끊겨 신청의 이름·연락처·메모가 남는다
        conn.execute("DELETE FROM trial_bookings WHERE converted_member_id=%s", (member_id,))
        conn.execute("DELETE FROM members WHERE id=%s", (member_id,))
        conn.commit()
        return jsonify({"ok": True})

    data = json_body()
    lock_for_write(conn, g.studio["id"])
    m = get_owned(conn, "members", member_id, studio["id"])
    if not m:
        return error_response("찾을 수 없어요.", 404)
    name, phone, memo, error = person_fields(data, m)
    if error:
        return error_response(error, 400)
    if "pass_status" in data and data["pass_status"] not in ("ACTIVE", "PAUSED"):
        return error_response("수강권 상태는 이용 중 또는 홀딩만 고를 수 있어요.", 400)

    p = None
    held_days = None
    if any(k in data for k in ("pass_status", "end_date", "remaining_count")):
        p = conn.execute("SELECT * FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
        if not p or p["status"] == "PENDING":
            return jsonify({"error": "승인 대기 중인 회원은 먼저 등록을 승인해 주세요."}), 409
        if p["status"] == "CANCELLED":
            return error_response(CANCELLED_PASS_MESSAGE, 409)
    end_s = p["end_date"] if p else None
    used_count = p["used_count"] if p else None
    if "end_date" in data:
        try:
            end_s = parse_date(data["end_date"]).isoformat()
        except (TypeError, ValueError):
            return jsonify({"error": "만료일은 YYYY-MM-DD 형식의 실제 날짜로 입력해 주세요."}), 400
        if not p["start_date"] <= end_s <= (today_kst() + timedelta(days=PASS_END_MAX_DAYS)).isoformat():
            return jsonify({"error": PASS_END_RANGE_MESSAGE}), 400
    if "remaining_count" in data:
        if p["pass_type"] != "BOTH":
            return jsonify({"error": REMAINING_ONLY_MESSAGE}), 400
        if not is_int_in(data["remaining_count"], 0, p["total_count"]):
            return jsonify({"error": REMAINING_RANGE_MESSAGE}), 400
        used_count = p["total_count"] - data["remaining_count"]

    if "memo" in data or "name" in data or "phone" in data:
        conn.execute(
            "UPDATE members SET name=%s, phone=%s, phone_last4=%s, memo=%s WHERE id=%s",
            (name, phone, phone[-4:], memo, member_id),
        )
    if "end_date" in data or "remaining_count" in data:
        conn.execute("UPDATE passes SET end_date=%s, used_count=%s WHERE id=%s", (end_s, used_count, p["id"]))
    if "pass_status" in data:
        today = today_kst()
        if data["pass_status"] == "PAUSED" and p["status"] != "PAUSED":
            conn.execute("UPDATE passes SET status='PAUSED', paused_at=%s WHERE id=%s", (today.isoformat(), p["id"]))
        elif data["pass_status"] == "ACTIVE" and p["status"] == "PAUSED":
            held_days = (today - parse_date(p["paused_at"])).days
            new_end = (parse_date(end_s) + timedelta(days=held_days)).isoformat()
            conn.execute("UPDATE passes SET status='ACTIVE', end_date=%s, paused_at=NULL WHERE id=%s", (new_end, p["id"]))

    conn.commit()
    updated = row_to_member_dict(conn, conn.execute("SELECT * FROM members WHERE id=%s", (member_id,)).fetchone(), studio)
    if held_days is not None:
        updated["held_days"] = held_days
    return jsonify(updated)


@app.route("/api/members/<int:member_id>/pass/cancel", methods=["POST"])
@studio_api(instructor=True)
def cancel_pass(member_id):
    data = json_body()
    refund = data.get("refund_amount")
    if not is_int_in(refund, 0, REFUND_MAX):
        return error_response(f"환불 금액은 0원 이상 {REFUND_MAX:,}원 이하의 숫자로 입력해 주세요.", 400)
    method = data.get("payment_method")
    if refund > 0 and method not in PAYMENT_METHODS:
        return error_response("환불 수단을 선택해 주세요.", 400)
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    studio = g.studio
    member = get_owned(conn, "members", member_id, studio["id"])
    if not member:
        return error_response("회원을 찾을 수 없어요.", 404)
    p = conn.execute("SELECT * FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    if not p or p["status"] not in ("ACTIVE", "PAUSED"):
        return error_response("취소할 수 있는 수강권이 아니에요. 화면을 새로 확인해 주세요.", 409)
    payment_id = record_payment(conn, studio["id"], member_id, member["name"], "REFUND", p["title"], -refund, method) if refund else None
    conn.execute(
        "UPDATE passes SET status='CANCELLED', status_before_cancel=%s, cancelled_at=%s, cancel_refund_payment_id=%s WHERE id=%s",
        (p["status"], now_kst().isoformat(timespec="seconds"), payment_id, p["id"]),
    )
    conn.commit()
    res = row_to_member_dict(conn, member, studio)
    return jsonify({"ok": True, "member": res})


@app.route("/api/members/<int:member_id>/pass/restore", methods=["POST"])
@studio_api(instructor=True)
def restore_pass(member_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    studio = g.studio
    member = get_owned(conn, "members", member_id, studio["id"])
    if not member:
        return error_response("회원을 찾을 수 없어요.", 404)
    p = conn.execute("SELECT * FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    if not p or p["status"] != "CANCELLED":
        return error_response("복원할 수 있는 취소된 수강권이 아니에요. 화면을 새로 확인해 주세요.", 409)
    # 보유 기간이 지나 환불 줄이 정리됐으면 상쇄할 대상도 없다
    refund = conn.execute("SELECT * FROM payments WHERE id=%s", (p["cancel_refund_payment_id"],)).fetchone()
    if refund:
        record_payment(conn, studio["id"], member_id, member["name"], "REFUND_REVERSAL", refund["product_title"], -refund["amount"], refund["payment_method"])
    conn.execute(
        "UPDATE passes SET status=%s, status_before_cancel=NULL, cancelled_at=NULL, cancel_refund_payment_id=NULL WHERE id=%s",
        (p["status_before_cancel"], p["id"]),
    )
    conn.commit()
    res = row_to_member_dict(conn, member, studio)
    return jsonify({"ok": True, "member": res})


@app.route("/api/members/<int:member_id>/extend", methods=["POST"])
@studio_api(instructor=True)
def extend_pass(member_id):
    data = json_body()
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    studio = g.studio
    member = get_owned(conn, "members", member_id, studio["id"])
    if not member:
        return jsonify({"error": "회원을 찾을 수 없어요."}), 404
    current = conn.execute("SELECT status FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    if not current or current["status"] == "PENDING":
        return jsonify({"error": "승인 대기 중인 회원은 먼저 등록을 승인해 주세요."}), 400
    product = find_active_product(conn, studio["id"], data.get("product_id"))
    if not product:
        return jsonify({"error": "수강권을 찾을 수 없어요."}), 404
    pay_method = data.get("payment_method")
    if pay_method not in PAYMENT_METHODS:
        return jsonify({"error": "결제 수단을 선택해 주세요."}), 400
    apply_pass_extension(conn, studio, member_id, product["title"], product["pass_type"], product["total_count"], product["weekly_limit"], product["days"])
    record_payment(conn, studio["id"], member_id, member["name"], "EXTEND", product["title"], product["price"], pay_method)
    conn.commit()
    res = row_to_member_dict(conn, member, studio)
    return jsonify({"ok": True, "member": res})


MAX_PRODUCTS = 20
DUPLICATE_PRODUCT_MESSAGE = "같은 이름의 수강권이 이미 있어요."


def is_int_in(value, low, high):
    return type(value) is int and low <= value <= high


def validate_product(conn, studio_id, data, own_id=None):
    title = data.get("title")
    title = clean_text(unicodedata.normalize("NFC", title), 20) if isinstance(title, str) else None
    if not title:
        return None, "수강권 이름을 1~20자로 입력해 주세요."
    if title == "상담 후 결정":
        return None, "다른 이름을 써 주세요."
    if conn.execute("SELECT 1 FROM pass_products WHERE studio_id = %s AND title = %s AND id IS DISTINCT FROM %s", (studio_id, title, own_id)).fetchone():
        return None, DUPLICATE_PRODUCT_MESSAGE
    pass_type = data.get("pass_type")
    if pass_type not in ("BOTH", "WEEKLY", "PERIOD"):
        return None, "수강권 유형을 선택해 주세요."
    total_count = data.get("total_count") if pass_type == "BOTH" else None
    weekly_limit = data.get("weekly_limit") if pass_type == "WEEKLY" else None
    if pass_type == "BOTH" and not is_int_in(total_count, 1, 999):
        return None, "횟수는 1~999 사이 정수로 입력해 주세요."
    if pass_type == "WEEKLY" and not is_int_in(weekly_limit, 1, 7):
        return None, "주당 횟수는 1~7 사이 정수로 입력해 주세요."
    if not is_int_in(data.get("days"), 1, 730):
        return None, "기간은 1~730일 사이 정수로 입력해 주세요."
    if not is_int_in(data.get("price"), 1000, 10000000):
        return None, "가격은 1,000원~10,000,000원 사이 정수로 입력해 주세요."
    return (title, pass_type, total_count, weekly_limit, data["days"], data["price"]), None


@app.route("/api/products", methods=["POST"])
@studio_api(instructor=True)
def create_product():
    data = json_body()
    studio_id = g.studio["id"]
    conn = get_conn()
    values, error = validate_product(conn, studio_id, data)
    if not error and conn.execute("SELECT COUNT(*) AS n FROM pass_products WHERE studio_id = %s", (studio_id,)).fetchone()["n"] >= MAX_PRODUCTS:
        error = f"수강권은 {MAX_PRODUCTS}개까지 만들 수 있어요."
    if error:
        return error_response(error, 400)
    try:
        cur = conn.execute(
            """
            INSERT INTO pass_products (studio_id, title, pass_type, total_count, weekly_limit, days, price, sort_order)
            VALUES (%s, %s, %s, %s, %s, %s, %s, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM pass_products WHERE studio_id = %s)) RETURNING id
            """,
            (studio_id, *values, studio_id),
        )
    except psycopg.errors.UniqueViolation:
        return error_response(DUPLICATE_PRODUCT_MESSAGE, 400)
    conn.commit()
    created = dict(conn.execute("SELECT * FROM pass_products WHERE id = %s", (cur.fetchone()["id"],)).fetchone())
    return jsonify(created), 201


@app.route("/api/products/<int:product_id>", methods=["PUT", "DELETE"])
@studio_api(instructor=True)
def product_detail(product_id):
    conn = get_conn()
    product = get_owned(conn, "pass_products", product_id, g.studio["id"])
    if not product:
        return error_response("수강권을 찾을 수 없어요.", 404)
    if request.method == "DELETE":
        conn.execute("DELETE FROM pass_products WHERE id = %s", (product_id,))
        conn.commit()
        return jsonify({"ok": True})
    data = json_body()
    is_active = data.get("is_active", bool(product["is_active"]))
    values, error = validate_product(conn, g.studio["id"], data, product_id)
    if not error and not isinstance(is_active, bool):
        error = "표시 여부를 확인해 주세요."
    if error:
        return error_response(error, 400)
    try:
        conn.execute(
            "UPDATE pass_products SET title=%s, pass_type=%s, total_count=%s, weekly_limit=%s, days=%s, price=%s, is_active=%s WHERE id=%s",
            (*values, int(is_active), product_id),
        )
    except psycopg.errors.UniqueViolation:
        return error_response(DUPLICATE_PRODUCT_MESSAGE, 400)
    conn.commit()
    updated = dict(conn.execute("SELECT * FROM pass_products WHERE id = %s", (product_id,)).fetchone())
    return jsonify(updated)


# ---------- 재등록 요청 & 승인 ----------
@app.route("/api/renewals", methods=["POST"])
@studio_api()
@verify_guarded
@write_limited("renewal")
def create_renewal_request():
    data = json_body()
    member_id = data.get("member_id")
    if not member_id:
        return jsonify({"error": "회원 정보가 필요해요."}), 400
    if not valid_last4(data.get("phone_last4")):
        return error_response(LAST4_MESSAGE, 400)

    conn = get_conn()
    studio = g.studio
    m = guest_member(conn, studio, data)
    if not m:
        note_verify_failure()
        return jsonify({"error": "회원을 찾을 수 없어요."}), 404

    lock_for_write(conn, g.studio["id"])
    current = conn.execute("SELECT status FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    if not current or current["status"] == "PENDING":
        return jsonify({"error": "등록 승인 후에 재등록을 요청할 수 있어요."}), 400

    existing = conn.execute(
        "SELECT id FROM renewal_requests WHERE member_id=%s AND status='REQUESTED'", (member_id,)
    ).fetchone()
    if existing:
        return jsonify({"error": "이미 재등록 확인 대기 중인 요청이 있어요."}), 409

    product = find_active_product(conn, studio["id"], data.get("product_id"))
    if not product:
        return jsonify({"error": "수강권을 다시 선택해 주세요."}), 400
    ptype, add_count, wlim, pass_title = pass_defaults_from_choice(product["pass_type"], product["total_count"], product["weekly_limit"], product["title"])
    add_days = product["days"]
    amount = product["price"]
    payment_method = data.get("payment_method") or "TRANSFER"
    if not isinstance(payment_method, str) or payment_method not in PAYMENT_METHODS:
        return jsonify({"error": "결제 수단을 선택해 주세요."}), 400
    depositor_name = depositor_name_from(data, m["name"])
    if depositor_name is None:
        return error_response(DEPOSITOR_TOO_LONG_MESSAGE, 400)
    now_iso = now_kst().isoformat(timespec="seconds")

    cur = conn.execute(
        """
        INSERT INTO renewal_requests (studio_id, member_id, pass_title, pass_type, add_count, weekly_limit, add_days, amount, payment_method, depositor_name, status, requested_at)
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'REQUESTED', %s) RETURNING id
        """,
        (studio["id"], member_id, pass_title, ptype, add_count, wlim, add_days, amount, payment_method, depositor_name, now_iso),
    )
    req_id = cur.fetchone()["id"]
    conn.commit()
    created = dict(conn.execute("SELECT * FROM renewal_requests WHERE id=%s", (req_id,)).fetchone())
    return jsonify({
        "ok": True,
        "message": f"재등록 확인 요청이 접수되었어요! {studio['instructor_name']} 확인 후 자동으로 갱신돼요.",
        "renewal": public_renewal(created),
        "toss_deeplink": build_toss_deeplink(studio, amount),
    }), 201


def apply_pass_extension(conn, studio, member_id, title, ptype, add_count, weekly_limit, add_days):
    p = conn.execute("SELECT * FROM passes WHERE member_id=%s ORDER BY id DESC LIMIT 1", (member_id,)).fetchone()
    today = today_kst()

    if p:
        status = "PAUSED" if p["status"] == "PAUSED" else "ACTIVE"
        fresh = p["status"] == "CANCELLED"
        end_d = parse_date(p["end_date"])
        base_d = end_d if end_d >= today and not fresh else today
        new_end = (base_d + timedelta(days=add_days)).isoformat()
        if ptype == "BOTH":
            carry = not fresh and (p["pass_type"] or "BOTH") == "BOTH" and (today - end_d).days <= studio["grace_days"]
            new_total = ((p["total_count"] or 0) if carry else 0) + (add_count or (0 if carry else 10))
            new_used = p["used_count"] if carry else 0
            counted_after = p["counted_after_log_id"] if carry else conn.execute("SELECT COALESCE(MAX(id), 0) AS id FROM attendance_logs").fetchone()["id"]
            conn.execute(
                "UPDATE passes SET title=%s, pass_type='BOTH', total_count=%s, used_count=%s, counted_after_log_id=%s, weekly_limit=NULL, end_date=%s, status=%s WHERE id=%s",
                (title, new_total, new_used, counted_after, new_end, status, p["id"]),
            )
        elif ptype == "WEEKLY":
            conn.execute(
                "UPDATE passes SET title=%s, pass_type='WEEKLY', total_count=NULL, weekly_limit=%s, end_date=%s, status=%s WHERE id=%s",
                (title, weekly_limit or 2, new_end, status, p["id"]),
            )
        else:
            conn.execute(
                "UPDATE passes SET title=%s, pass_type='PERIOD', total_count=NULL, weekly_limit=NULL, end_date=%s, status=%s WHERE id=%s",
                (title, new_end, status, p["id"]),
            )
        if fresh:
            conn.execute(
                "UPDATE passes SET start_date=%s, used_count=0, paused_at=NULL, cancelled_at=NULL, status_before_cancel=NULL, cancel_refund_payment_id=NULL WHERE id=%s",
                (today.isoformat(), p["id"]),
            )
            # 같은 줄에서 새로 시작한 수강권이 취소 전의 휴무 연장을 물려받지 않게 한다
            conn.execute(
                "UPDATE closure_extensions SET reverted_at=%s WHERE pass_id=%s AND reverted_at IS NULL",
                (now_kst().isoformat(timespec="seconds"), p["id"]),
            )
    else:
        new_end = (today + timedelta(days=add_days)).isoformat()
        conn.execute(
            "INSERT INTO passes (member_id, title, pass_type, total_count, used_count, weekly_limit, start_date, end_date, status) VALUES (%s, %s, %s, %s, 0, %s, %s, %s, 'ACTIVE')",
            (member_id, title, ptype, add_count, weekly_limit, today.isoformat(), new_end),
        )


@app.route("/api/renewals/<int:renewal_id>/approve", methods=["POST"])
@studio_api(instructor=True)
def approve_renewal(renewal_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    studio = g.studio
    r = get_owned(conn, "renewal_requests", renewal_id, studio["id"])
    if not r or r["status"] != "REQUESTED":
        return jsonify({"error": "처리할 재등록 요청을 찾을 수 없어요."}), 404

    apply_pass_extension(conn, studio, r["member_id"], r["pass_title"], r["pass_type"] or "BOTH", r["add_count"], r["weekly_limit"], r["add_days"])

    now_iso = now_kst().isoformat(timespec="seconds")
    conn.execute("UPDATE renewal_requests SET status='APPROVED', confirmed_at=%s, depositor_name='' WHERE id=%s", (now_iso, renewal_id))
    member_row = conn.execute("SELECT * FROM members WHERE id=%s", (r["member_id"],)).fetchone()
    record_payment(conn, studio["id"], r["member_id"], member_row["name"], "RENEWAL", r["pass_title"], int(r["amount"] or 0), r["payment_method"], renewal_request_id=renewal_id)
    conn.commit()
    member_info = row_to_member_dict(conn, conn.execute("SELECT * FROM members WHERE id=%s", (r["member_id"],)).fetchone(), studio)

    return jsonify({
        "ok": True,
        "member": member_info,
    })


@app.route("/api/payments/summary")
@studio_api(instructor=True)
def payments_summary():
    month = request.args.get("month", today_kst().strftime("%Y-%m"))
    if not MONTH_RE.match(month):
        return error_response("월 형식은 YYYY-MM이어야 해요.", 400)
    conn = get_conn()
    studio_id = g.studio["id"]
    paid = {"total": 0, "by_method": dict.fromkeys(PAYMENT_METHODS, 0), "by_kind": dict.fromkeys(("REGISTER", "RENEWAL", "EXTEND", "TRIAL", "REFUND"), 0)}
    for r in conn.execute("SELECT kind, payment_method, amount FROM payments WHERE studio_id = %s AND substr(paid_at, 1, 7) = %s", (studio_id, month)):
        paid["total"] += r["amount"]
        paid["by_method"][r["payment_method"]] += r["amount"]
        paid["by_kind"]["REFUND" if r["kind"].startswith("REFUND") else r["kind"]] += r["amount"]

    items = [{"kind": "RENEWAL", "name": r["name"], "amount": r["amount"]} for r in conn.execute(
        "SELECT m.name, r.amount FROM renewal_requests r JOIN members m ON m.id = r.member_id WHERE r.studio_id = %s AND r.status = 'REQUESTED' AND r.amount > 0 ORDER BY r.requested_at",
        (studio_id,),
    )]
    now = now_kst()
    for t in conn.execute(
        """
        SELECT t.*, c.start_time FROM trial_bookings t JOIN classes c ON c.id = t.class_id
        WHERE t.studio_id = %s AND t.closed_at IS NULL AND t.status IN ('REQUESTED', 'CONFIRMED', 'ATTENDED')
          AND t.payment_status IN ('UNPAID', 'PAID_REPORTED') AND t.price > 0
          AND NOT (t.status IN ('CONFIRMED', 'ATTENDED') AND t.target_date < %s)
        ORDER BY t.requested_at
        """,
        (studio_id, (today_kst() - timedelta(days=TRIAL_KEEP_DAYS)).isoformat()),
    ):
        expires = trial_expires_at(t, t["start_time"])
        if not expires or expires > now:
            items.append({"kind": "TRIAL", "name": t["name"], "amount": t["price"], "payment_status": t["payment_status"]})
    items += [{"kind": "REGISTER", "name": r["name"], "amount": r["amount"], "payment_status": "PAID_REPORTED" if r["register_paid_at"] else "UNPAID"} for r in conn.execute(
        """
        SELECT m.name, m.register_paid_at, p.price AS amount FROM members m JOIN pass_products p ON p.id = m.preferred_product_id
        WHERE m.studio_id = %s AND p.price > 0
          AND COALESCE((SELECT status FROM passes WHERE member_id = m.id ORDER BY id DESC LIMIT 1), 'PENDING') = 'PENDING'
        ORDER BY m.id
        """,
        (studio_id,),
    )]
    cash_receipt_needed = conn.execute("SELECT COUNT(*) AS n FROM payments WHERE studio_id = %s AND cash_receipt_status = 'NEEDED'", (studio_id,)).fetchone()["n"] if g.studio["cash_receipt_enabled"] else 0
    return jsonify({
        "month": month,
        "paid": paid,
        "receivable": {"count": len(items), "total": sum(i["amount"] for i in items), "items": items},
        "cash_receipt_needed": cash_receipt_needed,
    })


@app.route("/api/payments/<int:payment_id>/cash-receipt-issued", methods=["POST"])
@studio_api(instructor=True)
def mark_cash_receipt_issued(payment_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    payment = get_owned(conn, "payments", payment_id, g.studio["id"])
    if not payment:
        return error_response("결제 내역을 찾을 수 없어요.", 404)
    if payment["cash_receipt_status"] != "NEEDED":
        return error_response("발급이 필요한 결제가 아니에요.", 400)
    conn.execute(
        "UPDATE payments SET cash_receipt_status='ISSUED', cash_receipt_issued_at=%s WHERE id=%s",
        (now_kst().isoformat(timespec="seconds"), payment_id),
    )
    conn.commit()
    return jsonify({"ok": True})


@app.route("/api/renewals/<int:renewal_id>/reject", methods=["POST"])
@studio_api(instructor=True)
def reject_renewal(renewal_id):
    data = json_body()
    note = clean_text(data.get("note", ""), TRIAL_NOTE_MAX)
    if note is None:
        return error_response(f"사유는 {TRIAL_NOTE_MAX}자 이하의 한 줄 글로 입력해 주세요.", 400)
    if not note:
        return error_response("반려 사유를 입력해 주세요.", 400)
    refund_needed = data.get("refund_needed", False)
    if type(refund_needed) is not bool:
        return error_response("요청 형식이 올바르지 않아요.", 400)
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    r = get_owned(conn, "renewal_requests", renewal_id, g.studio["id"])
    if not r:
        return jsonify({"error": "처리할 재등록 요청을 찾을 수 없어요."}), 404
    if r["status"] != "REQUESTED":
        return error_response("이미 처리된 요청이에요. 화면을 새로 확인해 주세요.", 409)
    conn.execute(
        "UPDATE renewal_requests SET status='REJECTED', confirmed_at=%s, decision_note=%s, refund_status=%s, depositor_name=%s WHERE id=%s",
        (now_kst().isoformat(timespec="seconds"), note, "NEEDED" if refund_needed else "NONE", r["depositor_name"] if refund_needed else "", renewal_id),
    )
    conn.commit()
    return jsonify({"ok": True})


@app.route("/api/renewals/<int:renewal_id>/refunded", methods=["POST"])
@studio_api(instructor=True)
def mark_renewal_refunded(renewal_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    r = get_owned(conn, "renewal_requests", renewal_id, g.studio["id"])
    if not r:
        return jsonify({"error": "처리할 재등록 요청을 찾을 수 없어요."}), 404
    if r["refund_status"] != "NEEDED":
        return error_response("환불이 필요한 요청이 아니에요.", 409)
    conn.execute("UPDATE renewal_requests SET refund_status='DONE', depositor_name='' WHERE id=%s", (renewal_id,))
    conn.commit()
    return jsonify({"ok": True})


# ---------- 월별 출석 기록 ----------
HISTORY_ITEMS_SQL = {
    "payments": """
        SELECT member_name, kind, product_title, amount, payment_method, paid_at, cash_receipt_status
        FROM payments WHERE studio_id = %s AND substr(paid_at, 1, 7) = %s ORDER BY paid_at DESC, id DESC
    """,
    "trials": """
        SELECT t.id, t.name, t.target_date, c.start_time, c.title AS class_title, t.status, t.payment_status, t.price
        FROM trial_bookings t JOIN classes c ON c.id = t.class_id
        WHERE t.studio_id = %s AND substr(t.target_date, 1, 7) = %s ORDER BY t.target_date DESC, c.start_time DESC, t.id DESC
    """,
    "cancellations": """
        SELECT m.name AS member_name, x.session_date, x.class_title, x.checked_at, x.count_restored, x.cancelled_at
        FROM attendance_cancellations x JOIN members m ON m.id = x.member_id
        WHERE x.studio_id = %s AND substr(x.session_date, 1, 7) = %s ORDER BY x.cancelled_at DESC, x.id DESC
    """,
    "contacts": """
        SELECT m.name AS member_name, l.channel, l.reason, l.sent_at
        FROM contact_logs l JOIN members m ON m.id = l.member_id
        WHERE m.studio_id = %s AND substr(l.sent_at, 1, 7) = %s ORDER BY l.sent_at DESC, l.id DESC
    """,
}


@app.route("/api/history")
@studio_api(instructor=True)
def history():
    month = request.args.get("month", today_kst().strftime("%Y-%m"))
    if not MONTH_RE.match(month):
        return jsonify({"error": "월 형식은 YYYY-MM이어야 해요."}), 400
    kind = request.args.get("kind", "attendance")
    if kind != "attendance":
        if kind not in HISTORY_ITEMS_SQL:
            return error_response("기록 종류는 attendance, payments, trials, contacts, cancellations 중에서 골라 주세요.", 400)
        conn = get_conn()
        items = [dict(r) for r in conn.execute(HISTORY_ITEMS_SQL[kind], (g.studio["id"], month))]
        return jsonify({"month": month, "kind": kind, "items": items})
    status_filter = request.args.get("status", "ALL")
    q = request.args.get("q", "").strip()
    conn = get_conn()
    studio = g.studio

    sql = """
        SELECT l.*, m.name AS member_name, m.phone_last4, c.title AS class_title, c.start_time AS class_start_time
        FROM attendance_logs l
        JOIN members m ON m.id = l.member_id
        LEFT JOIN classes c ON c.id = l.class_id
        WHERE l.studio_id = %s AND l.checked_at LIKE %s
    """
    params = [studio["id"], f"{month}%"]
    if status_filter != "ALL":
        sql += " AND l.check_status = %s"
        params.append(status_filter)
    if q:
        sql += " AND (m.name ILIKE %s OR m.phone_last4 LIKE %s)"
        params.extend([like_contains(q), like_contains(q)])
    sql += " ORDER BY l.checked_at DESC"

    logs = [dict(r) for r in conn.execute(sql, params).fetchall()]
    all_month = conn.execute(
        "SELECT check_status, COUNT(*) AS cnt FROM attendance_logs WHERE studio_id=%s AND checked_at LIKE %s GROUP BY check_status",
        (studio["id"], f"{month}%"),
    ).fetchall()
    counts = {r["check_status"]: r["cnt"] for r in all_month}
    return jsonify({
        "month": month,
        "kpi": {
            "total": sum(counts.values()),
            "normal": counts.get("NORMAL", 0) + counts.get("EXPIRING", 0),
            "overdue": counts.get("OVERDUE_VISIT", 0),
            "makeup": counts.get("MAKEUP_APPROVED", 0),
        },
        "logs": logs,
    })


def parse_recent_date(value):
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        d = date.fromisoformat(value)
    except ValueError:
        return None
    return d if today_kst() - timedelta(days=6) <= d <= today_kst() else None


@app.route("/api/attendance/roster")
@studio_api(instructor=True)
def attendance_roster():
    day = parse_recent_date(request.args.get("date") or today_kst().isoformat())
    if not day:
        return error_response("최근 7일 안의 날짜만 볼 수 있어요.", 400)
    day_iso = day.isoformat()
    conn = get_conn()
    sid = g.studio["id"]
    logs = [dict(r) for r in conn.execute(
        """
        SELECT l.id AS log_id, l.member_id, l.class_id, m.name, m.phone_last4, l.checked_at, l.check_status, l.count_deducted
        FROM attendance_logs l JOIN members m ON m.id = l.member_id
        WHERE l.studio_id = %s AND COALESCE(l.session_date, substr(l.checked_at, 1, 10)) = %s
        ORDER BY l.checked_at, l.id
        """,
        (sid, day_iso),
    ).fetchall()]
    trials = conn.execute(
        "SELECT class_id, name FROM trial_bookings WHERE studio_id = %s AND target_date = %s AND status = 'CONFIRMED' ORDER BY id",
        (sid, day_iso),
    ).fetchall()
    classes = get_classes_on_date(conn, g.studio, day)
    open_ids = {c["id"] for c in classes}
    return jsonify({
        "date": day_iso,
        "classes": [
            {
                "id": c["id"], "title": c["title"], "start_time": c["start_time"],
                "attendees": [x for x in logs if x["class_id"] == c["id"]],
                "trials": [t["name"] for t in trials if t["class_id"] == c["id"]],
            }
            for c in classes
        ],
        "others": [x for x in logs if x["class_id"] not in open_ids],
    })


@app.route("/api/attendance/manual", methods=["POST"])
@studio_api(instructor=True)
def manual_attendance():
    data = json_body()
    day = parse_recent_date(data.get("date"))
    conn = get_conn()
    studio = g.studio
    classes = get_classes_on_date(conn, studio, day) if day else []
    selected_class = next((c for c in classes if is_sql_int(data.get("class_id")) and c["id"] == data["class_id"]), None)
    if not selected_class:
        return error_response("최근 7일 안의 수업만 출석 처리할 수 있어요.", 400)
    lock_for_write(conn, g.studio["id"])
    m = conn.execute("SELECT * FROM members WHERE id = %s AND studio_id = %s", (data.get("member_id") if is_sql_int(data.get("member_id")) else None, studio["id"])).fetchone()
    if not m:
        return error_response("회원을 찾을 수 없어요.", 404)
    p = conn.execute("SELECT * FROM passes WHERE member_id = %s ORDER BY id DESC LIMIT 1", (m["id"],)).fetchone()
    ev = evaluate_member(conn, m, p, studio, day)
    if ev["state"] == "PENDING":
        return error_response("등록 승인 대기 중인 회원이에요. 먼저 등록을 승인해 주세요.", 409)
    if conn.execute(
        "SELECT 1 FROM attendance_logs WHERE member_id = %s AND session_date = %s AND class_id = %s",
        (m["id"], day.isoformat(), selected_class["id"]),
    ).fetchone():
        return error_response("이미 출석한 수업이에요.", 409)
    rec = record_attendance(conn, studio, m, p, ev, selected_class, day, now_kst().isoformat(timespec="seconds"), " (운영자 수동 출석)")
    conn.commit()
    return jsonify({"ok": True, "check_status": rec["check_status"], "log_id": rec["log_id"]})


@app.route("/api/attendance/<int:log_id>", methods=["DELETE"])
@studio_api(instructor=True)
def cancel_attendance(log_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    log = get_owned(conn, "attendance_logs", log_id, g.studio["id"])
    if not log:
        return error_response("출석 기록을 찾을 수 없어요.", 404)
    session_date = log["session_date"] or log["checked_at"][:10]
    if not parse_recent_date(session_date):
        return error_response("최근 7일 안의 출석만 취소할 수 있어요.", 400)
    conn.execute("DELETE FROM attendance_logs WHERE id = %s", (log_id,))
    restored = 0
    if log["count_deducted"] and log["pass_id"]:
        counted = conn.execute(
            "SELECT used_count FROM passes WHERE id = %s AND (counted_after_log_id IS NULL OR counted_after_log_id < %s)",
            (log["pass_id"], log_id),
        ).fetchone()
        if counted:
            restored = min(log["count_deducted"], counted["used_count"])
            conn.execute("UPDATE passes SET used_count = used_count - %s WHERE id = %s", (restored, log["pass_id"]))
    conn.execute(
        """
        INSERT INTO attendance_cancellations (studio_id, member_id, class_id, class_title, session_date, checked_at, count_restored, cancelled_at)
        VALUES (%s, %s, %s, COALESCE((SELECT title FROM classes WHERE id = %s), ''), %s, %s, %s, %s)
        """,
        (log["studio_id"], log["member_id"], log["class_id"], log["class_id"], session_date, log["checked_at"], restored, now_kst().isoformat(timespec="seconds")),
    )
    conn.commit()
    return jsonify({"ok": True})


@app.route("/api/attendance/<int:log_id>/makeup", methods=["POST"])
@studio_api(instructor=True)
def approve_makeup(log_id):
    conn = get_conn()
    lock_for_write(conn, g.studio["id"])
    log = get_owned(conn, "attendance_logs", log_id, g.studio["id"])
    if not log:
        return jsonify({"error": "출석 기록을 찾을 수 없어요."}), 404
    if log["check_status"] == "MAKEUP_APPROVED":
        return error_response("이미 보강 인정한 출석이에요.", 409)
    conn.execute(
        "UPDATE attendance_logs SET check_status='MAKEUP_APPROVED', note=note || ' (보강 인정)' WHERE id=%s",
        (log_id,),
    )
    conn.commit()
    return jsonify({"ok": True})


# ---------- 안내 문구 템플릿 관리 ----------
@app.route("/api/templates", methods=["GET", "POST"])
@studio_api(instructor=True)
def templates_endpoint():
    conn = get_conn()
    studio = g.studio
    if request.method == "GET":
        rows = conn.execute("SELECT * FROM message_templates WHERE studio_id=%s ORDER BY id ASC", (studio["id"],)).fetchall()
        return jsonify([dict(r) for r in rows])

    data = json_body()
    title = clean_text(data.get("title", ""), TEMPLATE_TITLE_MAX)
    body = clean_text(data.get("body", ""), TEMPLATE_BODY_MAX, single_line=False)
    tone = data.get("tone", "soft")
    if not title or not body:
        return error_response(TEMPLATE_MESSAGE, 400)
    if tone not in TEMPLATE_TONES:
        return error_response("말투는 부드럽게 또는 담백하게 중에서 골라 주세요.", 400)
    code = f"CUSTOM_{secrets.token_hex(6)}"
    cur = conn.execute(
        "INSERT INTO message_templates (studio_id, code, title, tone, body, is_custom, is_builtin) VALUES (%s, %s, %s, %s, %s, 1, 0) RETURNING id",
        (studio["id"], code, title, tone, body),
    )
    tid = cur.fetchone()["id"]
    conn.commit()
    created = dict(conn.execute("SELECT * FROM message_templates WHERE id=%s", (tid,)).fetchone())
    return jsonify(created), 201


@app.route("/api/templates/<int:tpl_id>", methods=["PUT", "DELETE"])
@studio_api(instructor=True)
def template_detail(tpl_id):
    conn = get_conn()
    tp = get_owned(conn, "message_templates", tpl_id, g.studio["id"])
    if not tp:
        return jsonify({"error": "템플릿을 찾을 수 없어요."}), 404

    if request.method == "DELETE":
        if tp["is_builtin"]:
            return jsonify({"error": "기본 템플릿은 삭제 대신 내용 수정 또는 복원을 이용해 주세요."}), 400
        conn.execute("DELETE FROM message_templates WHERE id=%s", (tpl_id,))
        conn.commit()
        return jsonify({"ok": True})

    data = json_body()
    new_title = clean_text(data["title"], TEMPLATE_TITLE_MAX) if "title" in data else tp["title"]
    new_body = clean_text(data["body"], TEMPLATE_BODY_MAX, single_line=False) if "body" in data else tp["body"]
    if not new_title or not new_body:
        return error_response(TEMPLATE_MESSAGE, 400)
    conn.execute(
        "UPDATE message_templates SET title=%s, body=%s, is_custom=1, updated_at=to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE id=%s",
        (new_title, new_body, tpl_id),
    )
    if tp["code"] == "CARE_OVERDUE":
        col = "msg_plain" if tp["tone"] == "plain" else "msg_soft"
        conn.execute(f"UPDATE studios SET {col}=%s WHERE id=%s", (new_body, tp["studio_id"]))
    conn.commit()
    updated = dict(conn.execute("SELECT * FROM message_templates WHERE id=%s", (tpl_id,)).fetchone())
    return jsonify(updated)


@app.route("/api/templates/<int:tpl_id>/reset", methods=["POST"])
@studio_api(instructor=True)
def reset_template(tpl_id):
    conn = get_conn()
    tp = get_owned(conn, "message_templates", tpl_id, g.studio["id"])
    if not tp:
        return jsonify({"error": "템플릿을 찾을 수 없어요."}), 404
    default_body = get_default_template_body(tp["code"], tp["tone"])
    if not default_body:
        return jsonify({"error": "사용자 추가 템플릿은 기본 문구가 없어요."}), 400
    conn.execute(
        "UPDATE message_templates SET body=%s, is_custom=0, updated_at=to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS') WHERE id=%s",
        (default_body, tpl_id),
    )
    if tp["code"] == "CARE_OVERDUE":
        col = "msg_plain" if tp["tone"] == "plain" else "msg_soft"
        conn.execute(f"UPDATE studios SET {col}=%s WHERE id=%s", (default_body, tp["studio_id"]))
    conn.commit()
    updated = dict(conn.execute("SELECT * FROM message_templates WHERE id=%s", (tpl_id,)).fetchone())
    return jsonify(updated)


@app.route("/api/contact", methods=["POST"])
@studio_api(instructor=True)
def log_contact():
    data = json_body()
    member_id = data.get("member_id")
    channel = data.get("channel", "COPY")
    reason = clean_text(data.get("reason", "EXPIRING"), 30)
    if member_id is not None and not is_sql_int(member_id):
        return error_response("회원 정보가 올바르지 않아요.", 400)
    if channel not in CONTACT_CHANNELS:
        return error_response("연락 방법이 올바르지 않아요.", 400)
    if not reason:
        return error_response("연락 사유는 줄바꿈 없이 1~30자로 보내 주세요.", 400)
    if member_id:
        conn = get_conn()
        if not get_owned(conn, "members", member_id, g.studio["id"]):
            return jsonify({"error": "회원을 찾을 수 없어요."}), 404
        conn.execute(
            "INSERT INTO contact_logs (member_id, channel, reason, sent_at) VALUES (%s, %s, %s, %s)",
            (member_id, channel, reason, now_kst().isoformat(timespec="seconds")),
        )
        conn.commit()
    return jsonify({"ok": True})


@app.route("/api/backup")
@studio_api(instructor=True)
def backup_json():
    conn = get_conn()
    studio = g.studio
    sid = studio["id"]
    payload = {
        "exported_at": now_kst().isoformat(timespec="seconds"),
        "studio": studio_dict(studio),
        "classes": [dict(r) for r in conn.execute("SELECT * FROM classes WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "members": [dict(r) for r in conn.execute("SELECT * FROM members WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "passes": [dict(r) for r in conn.execute("SELECT p.* FROM passes p JOIN members m ON m.id=p.member_id WHERE m.studio_id=%s ORDER BY p.id", (sid,)).fetchall()],
        "trial_bookings": [dict(r) for r in conn.execute("SELECT * FROM trial_bookings WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "renewal_requests": [dict(r) for r in conn.execute("SELECT * FROM renewal_requests WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "attendance_logs": [dict(r) for r in conn.execute("SELECT * FROM attendance_logs WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "attendance_cancellations": [dict(r) for r in conn.execute("SELECT * FROM attendance_cancellations WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "closure_extensions": [dict(r) for r in conn.execute("SELECT * FROM closure_extensions WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "message_templates": [dict(r) for r in conn.execute("SELECT * FROM message_templates WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "pass_products": [dict(r) for r in conn.execute("SELECT * FROM pass_products WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "payments": [dict(r) for r in conn.execute("SELECT * FROM payments WHERE studio_id=%s ORDER BY id", (sid,)).fetchall()],
        "photo_count": conn.execute("SELECT COUNT(*) AS n FROM studio_photos WHERE studio_id=%s", (sid,)).fetchone()["n"],
    }
    return jsonify(payload)


@app.route("/api/reset", methods=["POST"])
@studio_api()
def reset_demo():
    if not g.studio["is_demo"]:
        return jsonify({"error": "데모 스튜디오에서만 사용할 수 있어요."}), 403
    seed_demo_data(force=True)
    return jsonify({"ok": True})


class CallbackSafeRequestHandler(WSGIRequestHandler):
    def log_request(self, *args):
        # 소셜 로그인의 code·state가 개발 서버의 접근 로그에 남지 않게 한다
        if "/callback?" in getattr(self, "path", ""):
            self.path = self.path.partition("?")[0]
        super().log_request(*args)


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000, debug=not IS_PRODUCTION, request_handler=CallbackSafeRequestHandler)

# 고요 스튜디오 (Goyo Studio) MVP v4.1 — 멀티 스튜디오

요가·필라테스·바레 등 **1인 스튜디오 강사를 위한 모바일 웹 우선(Mobile-First) 출결·수업·체험·등록·재등록 관리 서비스** 최종 MVP(v4)에 여러 스튜디오가 각자 가입해 쓰는 멀티 스튜디오(v4.1)를 더한 프로젝트입니다.

## 프로젝트 구조

```text
goyo-studio-mvp-v4/
├── AGENTS.md                  # 목표, 로드맵, Python 컨벤션, Slop 회피·테스트 원칙
├── README.md                  # 실행 가이드, 샘플 테스트 시나리오, API 요약
├── docs/
│   ├── 01_plan_and_goals.md   # 최종 MVP 목표 및 기획안 (배경·전략·범위·KPI)
│   ├── 02_prd_and_flows.md    # 최종 기능 명세서(PRD), 슬롯 출석·송금·체험 판정 로직
│   └── 03_screen_wireframes.md# 모바일 웹(420px) 전체 화면 구성 및 동선
├── db/
│   ├── schema_sqlite.sql      # 새 DB 전용 SQLite 스키마, 항상 최신 모양 (11개 테이블)
│   └── baseline_v1.sql        # 버전 0 DB를 1번 마이그레이션 직전 모양으로 맞추는 고정 파일(고치지 않음)
├── backend/
│   ├── requirements.txt       # Flask
│   ├── smoke.py               # 통합 스모크(임시 DB 사용, `python smoke.py`)
│   ├── database.py            # SQLite 연결 및 초기화
│   ├── seed.py                # 샘플 스튜디오·시간표·회원·체험·재등록·템플릿 시드
│   └── app.py                 # Flask REST API + 정적 프론트엔드 서빙
└── frontend/
    ├── index.html             # 통합 4모드(출석·체험·등록·강사) UI 쉘
    ├── styles.css             # 웰니스 톤 모바일 퍼스트(420px) CSS
    ├── qr.js                  # 의존성 없는 QR 인코더(`qrSvg(text)`, 바이트 모드·오류 정정 M·버전 1~10)
    └── app.js                 # 전체 API 연동, 메시지 탭, 단계별 입력 위자드, 송금 연결, 템플릿 에디터
```

## 빠른 실행 방법 (로컬 개발)

```bash
cd backend
pip install -r requirements.txt
python app.py
```

### 환경 변수
| 변수 | 설명 |
| :--- | :--- |
| `GOYO_SECRET_KEY` | 로그인 세션 서명 키. 없으면 임시 키로 뜨고(재시작 시 로그인 풀림) 경고를 출력합니다. |
| `GOYO_ENV=production` | 세션 쿠키에 `Secure`를 붙이고, `GOYO_SECRET_KEY`가 없으면 기동을 거부합니다. HTTPS 배포용. |

### 진입 URL
- 첫 화면(스튜디오 검색·개설·로그인): `http://localhost:8000/`
- 수강생 QR 출석: `http://localhost:8000/?mode=qr&studio=<스튜디오 코드>`
- **1회 체험 신청:** `http://localhost:8000/?mode=trial&studio=<스튜디오 코드>`
- 신규 회원 등록 카드: `http://localhost:8000/?mode=register&studio=<스튜디오 코드>`
- 강사 관리 대시보드: `http://localhost:8000/?mode=admin&studio=<스튜디오 코드>` (데모가 아니면 코드+비밀번호 로그인)
- 데모 스튜디오(`goyo-jeju`): 로그인 없이 누구나 체험. 매일 처음 요청할 때 샘플 데이터로 다시 채워지므로 실제 개인정보를 넣지 마세요.

### 스키마 변경과 마이그레이션
서버를 띄우면 `init_db()`가 `backend/goyo.db`를 자동으로 최신 모양으로 맞춥니다. 적용한 마이그레이션 번호는 DB의 `PRAGMA user_version`에 저장되고, 현재 번호보다 큰 것만 순서대로 한 번씩 실행합니다. 번호 하나는 한 트랜잭션이라 중간에 실패하면 그 번호는 되돌려지고 서버 시작이 오류로 멈춥니다. SQLite 3.35 이상은 옛 DB에 남은 `overdue_mode` 컬럼을 지울 때만 필요합니다.

- 현재 버전 확인: `sqlite3 backend/goyo.db "PRAGMA user_version"`
- 스키마 파일 `db/schema_sqlite.sql`은 새 DB를 만들 때만 실행하며 버전을 최신 번호로 바로 맞춥니다. 기존 DB는 스키마 파일 없이 마이그레이션만 실행하고, 대기 중인 마이그레이션이 하나라도 있으면 실행 전에 같은 폴더에 `goyo.db.bak-v<현재 버전>-<YYYYMMDD>` 백업을 한 번 만듭니다(이미 있으면 건너뜀). 백업에는 회원 개인정보가 들어 있으니 보정이 잘 됐는지 확인한 뒤 지우세요.
- 1번 마이그레이션은 v4 이후 추가된 컬럼을 옛 DB에 채웁니다: `studios.password_hash`·`is_demo`, 소개 컬럼 6개(`intro_tagline`, `intro_studio`, `intro_instructor`, `link_instagram`, `link_kakao`, `link_map`), `studios.closed_dates`(스튜디오 전체 휴무일 CSV), `classes.one_off_date`(하루만 여는 수업의 날짜). 쓰이지 않던 `studios.overdue_mode`는 `DROP COLUMN`으로 지웁니다(없으면 건너뜀). 이제 `grace_days`가 만료 후 남은 횟수를 이어 주는 유예 일수이며, 넘기면 재등록 승인 때 남은 횟수가 소멸합니다.
- 2번 마이그레이션은 `pass_products`(스튜디오별 수강권 상품) 테이블과 인덱스를 만들고, 상품이 하나도 없는 모든 스튜디오에 기본 상품 5종(10회권·20회권·주 2회·주 3회·매일 자유 1개월)을 넣습니다.
- 구조 도입 이전(버전 0) 기존 DB는 어느 시점 코드로 만들어졌는지 몰라 테이블이 빠져 있을 수 있어, 1번 전에 `db/baseline_v1.sql`을 실행해 빠진 테이블을 채웁니다. 이 파일은 고치지 않습니다.
- DB 버전이 코드가 아는 최신 번호보다 높으면(더 새 코드로 만든 DB) 시작하지 않고 오류를 냅니다.
- 새 테이블·컬럼·인덱스 추가: `db/schema_sqlite.sql`(새 DB용)을 최신 모양으로 고치고, `backend/database.py`의 `MIGRATIONS` 목록 끝에 기존 DB를 같은 모양으로 올리는 함수를 더합니다. 양쪽에 모두 적어야 하며 스모크가 두 결과의 모양(테이블·컬럼·인덱스)을 비교합니다. 모양 비교는 컬럼·PK·FK·인덱스 정의를 보며 CHECK 제약은 잡지 못합니다. 인덱스가 걸린 컬럼을 지울 때는 인덱스를 먼저 지우세요.
- 테이블을 다시 만들어야 하는 변경(타입·제약 변경): 번호별 트랜잭션 밖에서 `PRAGMA foreign_keys = OFF` → `BEGIN IMMEDIATE` → 새 테이블 생성 → 행 복사 → 옛 테이블 삭제와 이름 바꾸기 → 인덱스 다시 만들기 → `PRAGMA foreign_key_check` → `COMMIT` → `PRAGMA foreign_keys = ON` 순으로 합니다. 지금 `init_db()`는 번호마다 트랜잭션을 미리 열기 때문에, 첫 재작성 마이그레이션을 쓸 때 이 경로를 `init_db()`에 추가해야 합니다.
- `goyo-jeju`는 매 시작 시 데모(`is_demo=1`)로 표시됩니다. 데모 스튜디오는 날짜가 바뀌면 샘플 데이터로 다시 만들어지므로, 그 안에 쌓은 데이터를 보존해야 하면 미리 `backend/goyo.db`를 복사해 두세요. 비밀번호를 바꾸면 다른 기기의 로그인은 풀립니다.

### 비밀번호 재설정 (운영자)
```bash
cd backend && python -c "from database import get_conn; from werkzeug.security import generate_password_hash as h; c=get_conn(); c.execute('UPDATE studios SET password_hash=? WHERE code=?', (h('새비밀번호8자이상'), '스튜디오코드')); c.commit()"
```

### 스모크 검증
```bash
cd backend && python smoke.py
```
임시 DB를 쓰므로 `goyo.db`는 건드리지 않습니다. 항목별 PASS/FAIL을 출력하고 실패가 있으면 종료 코드 1을 반환합니다.

## 샘플 테스트 시나리오 (뒤 4자리, 데모 스튜디오 `goyo-jeju` 기준)

| 뒤 4자리 | 이름 | 수강권 유형 | 테스트 포인트 |
| :--- | :--- | :--- | :--- |
| `1234` | 김지은 | `BOTH` (10회권, 잔여 6회) | 데모 시각 `06:50 새벽` + `19:10 저녁` 출석 시 각각 차감(경고 없음), `06:50` 후 `07:55` 재스캔 시 중복 방지, `09:50 연강` 시 수업 선택 버튼 |
| `5678` | 박서연 | `BOTH` (10회권, 잔여 1회) | 만료 임박 → `[재등록 안내 보기]` → 계좌 복사/토스 딥링크 → 입금 확인 요청 |
| `9012` | 김민지 | `BOTH` (8회권, 만료 -7일) | 만료 후 방문(`OVERDUE_VISIT`) → 강사 `[보강 인정]` 또는 `[재등록 승인]` |
| `2468` | 정유진 | `WEEKLY` (주 2회, 이번 주 1회 사용) | 1회 더 찍으면 `2/2회` 정상, 한 번 더 다른 슬롯에 찍으면 한도 초과 확인 표시 |
| `7777` | 한소희 | `PERIOD` (매일 자유 1개월) | 횟수 차감 없이 슬롯별 출석 기록 저장 |
| `3456` | 최하윤 | `BOTH` (`PAUSED` 홀딩 중) | 홀딩 중 방문 시 `OVERDUE_VISIT` 확인 표시 |

## 주요 API 엔드포인트

| 영역 | Method & Path | 설명 |
| :--- | :--- | :--- |
| 스튜디오·인증 | `POST /api/studios`, `GET /api/studios/search?q=`, `GET /api/public/studio`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/password` | 개설·검색·수강생용 공개 정보·로그인(세션 쿠키)·비밀번호 변경 |
| 기본/설정 | `GET/POST /api/studio`, `GET /api/dashboard`, `POST /api/reset` | 스튜디오 설정·온보딩·대시보드 집계(강사 전용), 데모 초기화(데모 한정) |
| 출석 | `POST /api/checkin`, `POST /api/attendance/<id>/class`, `POST /api/attendance/<id>/makeup`, `GET /api/history` | 슬롯 매칭(±30분)·중복 방지·수업 변경·월별 기록 |
| 수업 시간표 | `GET/POST /api/classes`, `PUT/DELETE /api/classes/<id>`, `GET /api/schedule?month=YYYY-MM` | 매일/주 2·3회 반복 수업·휴강 예외일·월간 전개 |
| 회원/등록 | `POST /api/register`, `GET/POST /api/members`, `PUT/DELETE /api/members/<id>`, `POST /api/members/<id>/activate`, `POST /api/members/<id>/extend` | 등록 카드·승인·홀딩·연장 |
| 1회 체험 | `GET /api/trials/slots`, `POST /api/trials`, `POST /api/trials/<id>/paid`·`status`(신청 연락처 필요), `POST /api/trials/<id>/decision`, `POST /api/trials/<id>/refunded`, `POST /api/trials/<id>/convert` | 정원 계산·입금 보고·수락/거절(환불 표기)·환불 완료·본 등록 전환 |
| 소개 페이지 | `GET /api/public/about`, `GET /api/public/photos/<id>`(`?studio=<코드>`), `POST /api/studio/photos`(JPEG 600KB 이하), `DELETE /api/studio/photos/<id>` | 스튜디오·강사 소개와 사진(공개 조회는 로그인 불필요, 올리기·삭제는 강사 전용·데모 제외) |
| 수강권 상품 | `GET /api/public/products` | 활성 상품 목록(로그인 불필요). 강사용 전체 목록은 `GET /api/dashboard`의 `products` |
| 재등록 | `POST /api/renewals`(`product_id`만 받음), `POST /api/renewals/<id>/approve`, `POST /api/renewals/<id>/reject` | 입금 확인 요청·승인(10만 원 이상 현금영수증 배지) |
| 문구 템플릿 | `GET/POST /api/templates`, `PUT/DELETE /api/templates/<id>`, `POST /api/templates/<id>/reset`, `POST /api/contact` | 기본 9종 + 커스텀 템플릿·원복·발송 기록 |

- 모든 `/api/*` 요청은 `X-Studio-Code: <코드>` 헤더로 스튜디오를 지정합니다(개설·검색·로그인·로그아웃 제외). 강사 전용 엔드포인트는 해당 스튜디오 로그인 세션이 없으면 401 `{"error", "code": "AUTH_REQUIRED"}`이며 데모 스튜디오는 로그인 없이 허용됩니다. 다른 스튜디오의 id로 접근하면 404입니다.
- 로그인 없이 부르는 `POST /api/checkin`, `POST /api/attendance/<id>/class`, `POST /api/renewals`는 본문의 `member_id`를 같은 본문의 `phone_last4`가 그 회원과 일치할 때만 받고(불일치 404), 응답의 회원 객체에 전화번호·메모·비상 연락처를 넣지 않습니다. 체험·등록 카드의 연락처는 숫자 9자리 이상이어야 합니다.
- 로그인은 코드+IP 기준 5회 실패 시 5분 잠금(429), 개설은 IP당 시간당 5건(429)이며 프로세스 메모리로 관리합니다.

## 배포 메모 (v5 참고)
- `.app` 도메인은 모든 브라우저에서 HTTPS가 필수입니다. Render/Railway/Cloudflare 등 무료 SSL 지원 플랫폼에 배포하세요.
- `goyo.app`은 이미 기존 서비스에 등록되어 있으므로 `goyostudio.app` 등 대안 도메인 등록이 필요합니다.

# AGENTS.md — 고요 스튜디오(Goyo Studio) MVP v4 개발 가이드

## 1. 프로젝트 목표
요가·필라테스·바레 등 **1인 스튜디오 강사**를 위한 **모바일 웹 우선(420px 기준, 768px 이상 태블릿 반응형) 출결·수업·체험·등록·재등록 관리 서비스**.
- **수강생 앱 설치 ZERO:** QR 스캔만으로 출석 체크, 잔여 횟수/만료일 인지, 재등록 요청까지 완료한다.
- **수업 슬롯당 출석 판정:** 하루에 새벽·아침·오후·저녁 다회 수업이 열릴 때, 중복 방지는 **날짜가 아닌 `(member_id, session_date, class_id)`** 기준으로 처리한다.
- **부드러운 상태 인지:** 만료 후 방문이나 주간 한도 초과 시 차단하지 않고 `OVERDUE_VISIT`으로 기록·안내해 강사의 감정 소모를 줄인다.
- **직접 결제(PG) 없는 송금 연결:** 계좌 복사(기본) + 토스 딥링크(`supertoss://send`, 보조) + 카카오페이 코드송금 URL(선택 입력) + 강사 수락/거절·승인 동선으로 운영한다.
- **무비용 안내 문구 발송:** 알림톡 API 없이 QR 결과 화면(1차 인지) + 상황별 템플릿 기반 `sms:` / Web Share API / 복사(2차 안내)로 처리한다.

## 2. 개발 로드맵
- **v1 (완료):** 3단계 온보딩 위자드, QR 출석(정상/임박/만료 후 방문), 강사 대시보드(할 일/회원/월별 기록/설정)
- **v2 (완료):** 수강생 등록 카드(`?mode=register`), 링크 공유 및 강사 승인(`PENDING` → `ACTIVE`)
- **v3 (완료):** 재등록 가이드 & 입금 확인 요청 → 강사 승인 동선(`renewal_requests`)
- **v4 (현재 — 최종 MVP):**
  - 반복 수업 시간표(`classes`: 매일·주 2회·주 3회·휴강 예외일)
  - 수강권 3종(`BOTH` 횟수권 / `WEEKLY` 주 N회 / `PERIOD` 자유 기간권)
  - 수업 슬롯당 출석 판정(±30분 자동 매칭, 연강 선택 버튼, 수업 전·후 중복 방지, 하루 다회 차감)
  - 1회 체험 신청(`?mode=trial`), 송금 연결(계좌 복사·토스 딥링크·카카오페이 링크), 강사 수락/거절·본 등록 전환
  - 재등록 승인 시 10만 원 이상 현금/계좌이체 현금영수증 발급 리마인드 배지
  - 상황별 안내 문자 템플릿 관리(`message_templates`, 기본 12종 + 커스텀 추가 + 변수 칩 삽입)
- **v4.1 (멀티 스튜디오):** 스튜디오 개설·코드+비밀번호 로그인·이름 검색 선택, 스튜디오별 데이터 격리, `goyo-jeju` 공개 데모 유지
- **v4.2 (태블릿·단계별 입력):** 태블릿(768px+) 강사 화면 왼쪽 메뉴·2열 카드, 강사 입력(스튜디오 만들기·설정·수업 개설·회원 추가)을 한 화면 한 질문 위자드로 전환
- **v4.3 (스튜디오·강사 소개):** 로그인 없이 보는 소개 페이지(`?mode=about`, 소개글·사진·링크·주간 시간표·위치 안내), 강사 설정 탭에서 글·링크·사진 관리
- **v5 (출시 준비):** `goyostudio.kr` 배포(HTTPS로 넘김, 주소는 `goyostudio.kr/<스튜디오 코드>/`), SQLite 유지, 서비스는 docker compose로 띄움(`compose.yaml`), 강사 로그인을 이메일+비밀번호로 전환(개설 때 이메일 필수, 스튜디오 코드는 주소용), 작업 범위와 순서는 `docs/04_launch_readiness.md`
- **v5.2 (DB 전환):** SQLite를 Supabase Postgres로 바꿈(SQLite는 MVP용이었음). 백업·복원은 Supabase 기능을 쓰고, 직접 만든 백업·복원·마이그레이션 코드는 지움. 사진을 Supabase Storage로 옮기는 일과 배포 구성 정리가 이어짐
- **v5.1 (프런트엔드 이전, v5와 함께 진행):** 로고·색·글꼴을 정하고 옛 `frontend/`를 React + Astryx 앱(`web/`)으로 옮김, 모든 화면을 옮긴 뒤 한 번에 전환하고 `frontend/`는 삭제, 작업 범위와 순서는 `docs/05_frontend_astryx.md`

## 3. 기술 스택 및 규칙 (Python 웹앱)
- **Backend:** Flask 3.x + psycopg 3 (`backend/app.py`, `backend/database.py`, `backend/seed.py`)
- **Frontend:** `web/` — Vite + React 19 + TypeScript + Astryx 0.7.36(`goyo` 테마). Flask가 빌드 결과(`web/dist`)를 내준다. 옛 `frontend/`(Vanilla HTML/CSS/JS)는 v5.1 전환에서 지웠고, "빌드 도구 없이 정적 서빙"은 MVP 단계의 규칙이었다. 주소(`/<코드>/<화면>?tab=…`, 옛 `?mode=…&studio=…`도 읽음), 저장 키, API 호출 방식은 `docs/05_frontend_astryx.md` 3장대로 지킨다.
- **DB:** Supabase Postgres. 스키마는 `supabase/migrations/`(16개 테이블), 로컬은 `supabase start`가 띄우는 DB(`127.0.0.1:54322`), 배포는 `GOYO_DATABASE_URL`(Session pooler 주소). 앱 서버만 DB에 접속하고 브라우저는 Supabase에 직접 붙지 않는다(사진만 Storage 공개 주소에서 바로 받는다). 사진은 Storage 공개 버킷 `studio-photos`에 두고(`backend/storage.py`) `studio_photos`에는 경로만 남긴다. 날짜·시각은 ISO 문자열 `TEXT`, 참·거짓은 0/1 정수로 둔다
- **보안/입력 검증:** SQL은 반드시 파라미터 바인딩(`%s`)만 사용. 사용자 입력은 API 단에서 필수값·타입 검증 후 명확한 한국어 오류 메시지 반환. `web/`은 JSX가 이스케이프하므로 `dangerouslySetInnerHTML`을 쓰지 않는다.
- **실행 구조:** docker compose(`compose.yaml`의 `app` 서비스, gunicorn worker 하나. DB는 컨테이너 밖의 Supabase). 요청 제한이 프로세스 메모리에 있으므로 worker나 `app` 서비스 수를 늘리지 않는다. 배포는 `deploy` 프로필(`docker compose --profile deploy up -d --build`)로 HTTPS 프록시(`proxy`, `Caddyfile`)와 매일 정리(`jobs`)를 함께 띄운다. 80·443을 이미 다른 웹 서버가 쓰는 서버에서는 `--profile jobs`로 앱과 매일 작업만 띄우고 그 서버의 Apache가 넘긴다(서버에서 빌드하지 않고 만든 이미지를 보낸다. `ops/apache/goyostudio.kr.conf`, 절차는 `README.md`의 배포). 로컬 개발은 `supabase start` 뒤에 `python app.py`.
- **스키마 변경:** `supabase migration new <이름>`으로 `supabase/migrations/`에 새 파일을 더한다. 이미 있는 마이그레이션 파일은 고치지 않는다. 새 테이블에는 RLS를 켠다. 절차는 `README.md`.

## 4. Slop 회피 규칙 (필수)
- 요청되지 않은 추상화 레이어, 팩토리 패턴, 빈 인터페이스, 과도한 주석, 미사용 유틸 함수를 만들지 않는다.
- 기존 파일의 동작하는 코드를 임의로 리팩터링하거나 포맷을 갈아엎지 않는다.
- 새 의존성 추가 전 Python 표준 라이브러리(`datetime`, `calendar`, `os`)로 해결 가능한지 먼저 확인한다.
- `web/`의 UI는 Astryx 부품과 `goyo` 테마 토큰만 쓴다. 색·간격·모서리를 화면에서 덮어쓰지 않고 테마(`web/src/themes/goyo/`)에서 바꾼다. 라우터·상태 관리·폼·아이콘 패키지는 필요가 확인된 뒤에만 넣는다.

## 5. 테스트 정책 (중복·불필요 테스트 금지)
- 단순 getter/setter, 정적 HTML 렌더링, 프레임워크 기본 동작을 검증하는 중복 단위 테스트를 작성하지 않는다.
- 검증은 **핵심 상태 전이**에만 집중한다:
  1. Python 문법 검증: `python -m py_compile backend/app.py backend/database.py backend/seed.py` 및 통합 스모크 `cd backend && python smoke.py`(로컬 DB가 떠 있어야 한다. 그 서버에 임시 데이터베이스를 만들어 쓰고 지운다)
  2. 통합 스모크 체크: `register → activate → schedule/classes → slot checkin(새벽+저녁 차감, 전후 재스캔 방지, 연강 선택, 주간 한도 초과) → trial(신청→입금보고→수락/거절→본등록 전환) → renewal(요청→승인+10만원 배지) → templates(수정/복원)`
  3. `web/`을 건드렸으면: `cd web && npm run build && npx astryx doctor --built .` (테마 빌드, 타입 검사, 번들, 소스의 Astryx 사용 점검). 프런트 단위 테스트 틀은 들이지 않는다.
- 같은 시나리오를 여러 테스트 파일에 중복 작성하지 않는다.

## 6. 주요 명령어
```bash
# 프런트 빌드 (web/dist가 있어야 python app.py가 화면을 내준다. Node 22)
cd web && npm ci
npm run build && npx astryx doctor --built .
# 로컬 DB (Docker와 Supabase CLI 필요)
cd .. && supabase start
# 서버
cd backend
pip install -r requirements.txt
python app.py
# 문법 검증
python -m py_compile app.py database.py seed.py
# 프런트를 고치는 동안: dev 서버가 /api를 python app.py로 넘긴다
cd ../web && npm run dev
# 컨테이너로 띄우기 (저장소 루트에서, 이미지 빌드가 web/도 빌드한다)
GOYO_DATABASE_URL=postgresql://postgres:postgres@host.docker.internal:54322/postgres docker compose up -d --build
```

## 7. Kimi 개발 위임 및 품질 통제 프로토콜
### 1. 위임 기준 및 컨텍스트 전달 (토큰·시간 절약)
- **위임 대상:** 3개 이상 파일 수정, 신규 기능 구현, 복합 버그 디버깅은 Kimi에 위임한다. (단일 파일의 20줄 이하 단순 수정 및 UI 미세 조정은 메인이 직접 처리)
- **복붙 금지 (Zero Copy-Paste):** 위임 프롬프트에 소스 코드 전문이나 긴 로그를 절대 붙여넣지 않는다. 오직 **대상 파일 경로, 요구사항(5줄 이내), 검증 명령어**만 전달하여 Kimi가 직접 파일을 읽고 탐색하게 한다.
- **결과 보고:** Kimi는 작업 완료 후 수정된 파일 경로 목록, 변경 요약(3줄 이내), 테스트 통과 여부만 간결히 보고한다.
### 2. AI 슬롭(Slop) 및 과잉 엔지니어링 방지
- **최소 변경 원칙 (Diff 최소화):** 요청받은 기능 구현에 직접 필요한 코드만 작성한다. 요청하지 않은 주변 코드 리팩토링, 포맷팅 변경, 불필요한 파일 분리를 금지한다.
- **추상화 및 방어 코드 제한:** 단 한 번만 쓰이는 헬퍼 함수, 미래를 대비한 과도한 인터페이스/팩토리 패턴, 발생 불가능한 상황에 대한 중복 `try-catch` 및 null 체크를 작성하지 않는다.
- **불필요한 주석 금지:** 코드로 읽히는 자명한 동작에 대한 설명 주석(`// 유저 정보를 가져온다` 등), `// TODO`, 변경 이력 주석을 남기지 않는다. (복잡한 비즈니스 로직의 '이유(Why)'만 예외 허용)
### 3. 테스트 케이스 작성 통제 (핵심만 검증)
- **양보다 질 (최대 3~5개 제한):** 신규 기능당 핵심 비즈니스 로직과 주요 엣지 케이스를 검증하는 **핵심 테스트 3~5개 이내**로만 작성한다.
- **무의미한 테스트 금지:** 프레임워크/라이브러리 기본 동작, 단순 Getter/Setter, 타입 체크만으로 보장되는 케이스, 내부 구현 디테일에 강결합된 과도한 Mocking 테스트를 작성하지 않는다.
- **기존 테스트 우선:** 새 테스트 파일을 무분별하게 생성하지 말고, 기존 관련 테스트 스위트에 통합하여 실행 시간을 최소화한다.
### 4. 최종 검수 (메인 Claude 역할)
- Kimi의 작업이 끝나면 메인은 반드시 `git diff`를 확인하여 **요구사항 외 변경(Slop)이나 과도한 테스트**가 포함되었는지 검수하고, 불필요한 코드를 정리한 뒤 사용자에게 최종 보고한다.

## 8. 리뷰 후 머지 (필수)
- **모든 작업은 리뷰를 거친 뒤에만 `main`에 머지한다.** 코드·설정·문서 변경 모두 해당하고 예외는 없다. `main`에 직접 커밋하거나 푸시하지 않는다.
- 변경은 브랜치에서 만들어 PR로 올리고, 리뷰 판정을 PR 코멘트로 남긴 뒤에 머지한다. 지적이 0건이어도 판정을 남긴다.
- 리뷰는 저자와 다른 패스가 한다. 구현한 에이전트가 같은 컨텍스트에서 자기 변경을 승인하지 않는다. 7장 4절의 최종 검수는 이 리뷰를 대신하지 않는다.
- 판정에는 리뷰한 커밋을 적는다. 판정 뒤에 커밋이 더해지면 그 커밋도 판정을 받은 뒤에 머지한다.
- 판정이 "머지 불가"이거나 게이트(개인정보·비밀값, 공개 API 계약, DB 스키마를 건드린 변경에 따로 붙이는 전담 점검)가 차단을 냈으면 머지하지 않는다. 고친 뒤 조치 코멘트를 새로 달고 다시 판정을 받는다. 게이트에 해당하는 변경은 게이트 판정도 받아야 머지하고, 게이트의 "확인 불가"는 통과가 아니다.
- CI(문법 검증과 스모크)가 통과하지 않은 PR은 리뷰 판정이 있어도 머지하지 않는다.

<!-- ASTRYX:START -->
Astryx v0.7.36 · 180 components
CLI: run every command as `npx astryx <cmd>` (shown below as `astryx ...`).

SETUP (once, in app entry e.g. main.tsx) — without these, components render unstyled:
  import "@astryxdesign/core/reset.css";
  import "@astryxdesign/core/astryx.css";
  reset.css makes the page follow the OS light/dark setting. Existing app whose own colors don't follow it (no light-dark() or prefers-color-scheme): add :where(html:not([data-theme])) { color-scheme: light } after the imports, plus .dark { color-scheme: dark } if it puts .dark on <html>. A <Theme> doesn't change the app's own colors.

WORKFLOW — start every page from a template, never from scratch:
1. `astryx build "<idea>"` — names the template to scaffold from and the parts it lacks.
2. `astryx template <name> <path>` — scaffold it; keep its frame, gap and padding; replace the content.
3. `astryx component <Name>` to read props before using one; `astryx template <Block>` prints a block example to read for a part it lacks. Astryx names differ from other libraries: buttons, badges, tokens and tabs take their text in `label` (Text, Heading and Link take children), booleans start with `is` or `has` (`isOpen`, `isDisabled`), and every input takes `value` and `onChange`.
Changing an existing page? Keep it: skip step 2 and add components inside its sections; read a block example when it helps.
Before you deliver a build, run `astryx doctor --built <dir>`; don't deliver it if it fails.
When asked to share a page as one file, run `astryx experimental export <page.tsx>`: the file opens anywhere and its controls work; `--reverse` gets the source back.

RULES:
- No <div> — components handle all layout and spacing.
- Read `astryx docs layout` before changing a template's frame.
- Dense data = rows (Table, List/Item), not Card-wrapped lists. Badge = counts only.
- Style with component props first, then tokens (var(--color-*|--spacing-*|--radius-*)). No raw hex/px. No StyleX/Tailwind compiler here — don't use xstyle/utility classes directly. Some templates use StyleX and need a compiler plugin; see `astryx docs styling-overview`.
- Palettes and custom colors go through the theme, never :root overrides; so does a denser or roomier app, never gap and padding changes page by page. A change to one kind of part (the sidebar, its selected item, the gaps in a form) is a theme change too, not props on one page. Run `astryx theme add <slug>` to import; in code, extend an imported theme to customize it; `theme eject <slug>` only forks source. See `astryx docs theme`.
- SELF-CHECK: re-read the file; replace any raw <div>/<span>, imported .css/@apply, or hardcoded #hex/px with the component or a token.

`astryx help` lists every command. Key ones beyond the workflow:
  search "<query>"   find any component / hook / doc / template
  discover <words>   integrations you could add
  docs <topic>       getting-started, principles, tokens, theme … (`astryx docs` lists all)
  docs cli           commands and API reference
  docs authoring     build an integration package, and every field it holds
  upgrade --from <old version> --apply   run after a dependency bump
To remove this block, run `astryx init --remove-agents`, which removes it from the agent files at the project root and in the folder you run it in; from any other file it leaves, delete everything from ASTRYX:START to ASTRYX:END.
<!-- ASTRYX:END -->

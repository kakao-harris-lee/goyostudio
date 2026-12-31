# 고요 스튜디오 (Goyo Studio) MVP v4.1 — 멀티 스튜디오

요가·필라테스·바레 등 **1인 스튜디오 강사를 위한 모바일 웹 우선(Mobile-First) 출결·수업·체험·등록·재등록 관리 서비스** 최종 MVP(v4)에 여러 스튜디오가 각자 가입해 쓰는 멀티 스튜디오(v4.1)를 더한 프로젝트입니다.

## 프로젝트 구조

```text
goyo-studio-mvp-v4/
├── AGENTS.md                  # 목표, 로드맵, Python 컨벤션, Slop 회피·테스트 원칙
├── README.md                  # 실행 가이드, 샘플 테스트 시나리오, API 요약
├── Dockerfile                 # 앱 이미지(프런트 빌드 단계 + gunicorn, worker 1개 + 스레드)
├── compose.yaml               # `docker compose up` 구성(앱 1개, DB 볼륨), `deploy` 프로필은 프록시·매일 작업 추가
├── Caddyfile                  # 배포용 HTTPS 프록시 설정
├── .dockerignore              # 이미지 빌드에서 뺄 파일
├── .env.example               # compose 환경 변수 예시
├── docs/
│   ├── 01_plan_and_goals.md   # 최종 MVP 목표 및 기획안 (배경·전략·범위·KPI)
│   ├── 02_prd_and_flows.md    # 최종 기능 명세서(PRD), 슬롯 출석·송금·체험 판정 로직
│   └── 03_screen_wireframes.md# 모바일 웹(420px) 전체 화면 구성 및 동선
├── db/
│   ├── schema_sqlite.sql      # 새 DB 전용 SQLite 스키마, 항상 최신 모양 (16개 테이블)
│   └── migrations/            # 기존 DB를 올리는 번호 붙은 SQL(`NNNN_이름.sql`, 0001은 동결)
├── backend/
│   ├── requirements.txt       # Flask, gunicorn, Authlib, requests
│   ├── smoke.py               # 통합 스모크(임시 DB 사용, `python smoke.py`)
│   ├── database.py            # SQLite 연결, 초기화, 마이그레이션
│   ├── seed.py                # 샘플 스튜디오·시간표·회원·체험·재등록·템플릿 시드
│   └── app.py                 # Flask REST API + 빌드된 프런트(`web/dist`) 서빙
└── web/                       # 프런트: Vite + React 19 + TypeScript + Astryx (`goyo` 테마)
    ├── package.json           # `npm run dev`, `npm run build`
    ├── public/                # 파비콘, 앱 아이콘
    └── src/
        ├── App.tsx            # 주소(`/<코드>/<화면>?tab=…`)에 따라 화면을 고름
        ├── student/           # 출석·체험·등록·소개·내 수강권 화면
        ├── instructor/        # 강사 화면(할 일·시간표·회원·메시지·기록·설정)과 단계별 입력 위자드
        ├── lib/               # API 호출, 주소·저장 키, QR 인코더, 문구 템플릿
        └── themes/goyo/       # 색·글꼴·모서리(테마). 화면에서 덮어쓰지 않고 여기서 바꿈
```

## 빠른 실행 방법 (로컬 개발)

서버는 빌드된 프런트(`web/dist`)를 내줍니다. 처음 받은 저장소에서는 프런트를 먼저 빌드합니다(Node 22). 빌드하지 않으면 `/`가 "화면이 아직 빌드되지 않았어요"라고 답합니다. 백엔드는 Python 3.11 이상이 필요합니다(마이그레이션이 쓰는 `set_authorizer(None)`).

```bash
cd web && npm ci && npm run build
cd ../backend
pip install -r requirements.txt
python app.py                       # http://localhost:8000/
```

프런트를 고치는 동안에는 `python app.py`를 띄워 둔 채 `cd web && npm run dev`를 씁니다. dev 서버가 `/api`를 8000 포트로 넘깁니다.

### Docker Compose로 실행

```bash
docker compose up -d --build        # http://localhost:8000/
docker compose exec app python manage.py list
docker compose down                 # DB 볼륨은 남음
```
- 이미지 빌드가 프런트(`web/`)도 함께 빌드합니다. Node를 따로 설치하지 않아도 되고, 최종 이미지에는 빌드 결과(`web/dist`)만 들어갑니다.
- 환경 변수를 바꾸려면 `.env.example`을 `.env`로 복사해 채웁니다. `.env`가 없어도 개발 모드로 뜹니다.
- 포트는 기본으로 이 컴퓨터(`127.0.0.1:8000`)에만 열립니다. 바꾸려면 `GOYO_PUBLISH`를 씁니다. 이 포트는 밖에 열지 마세요. 비밀번호와 로그인 쿠키, 회원 정보가 암호화 없이 오가고, 프록시를 거치지 않은 요청은 접속 IP를 꾸밀 수 있습니다. 밖에 여는 방법은 아래 「배포」입니다.
- DB는 named volume `data`(실제 이름은 `<프로젝트 이름>_data`)의 `/data/goyo.db`에 있습니다.
- 스키마가 바뀐 이미지를 띄우면 시작할 때 자동으로 마이그레이션합니다(「스키마를 바꿀 때」). `docker compose down -v`는 볼륨을 지워 **DB와 볼륨 안의 백업이 모두 사라집니다.**
- HTTPS 프록시와 매일 백업·정리는 `deploy` 프로필에만 있습니다.

### 환경 변수
| 변수 | 설명 |
| :--- | :--- |
| `GOYO_SECRET_KEY` | 로그인 세션 서명 키. 없으면 임시 키로 뜨고(재시작 시 로그인 풀림) 경고를 출력합니다. |
| `GOYO_ENV=production` | compose에서는 `GOYO_DOMAIN`이 있으면 비워도 적용됩니다. 세션 쿠키에 `Secure`를 붙이고, `GOYO_SECRET_KEY`나 `https://`로 시작하는 `GOYO_BASE_URL`이 없으면 기동을 거부합니다. HTTPS 배포용. |
| `GOYO_INSECURE_HTTP=1` | 인증서를 받기 전에만 씁니다. `GOYO_ENV=production`에서 `GOYO_BASE_URL`이 `http://`여도 뜨게 하고, 그때는 쿠키에 `Secure`를 붙이지 않습니다(비밀번호와 로그인 쿠키가 암호화 없이 오갑니다). 기동할 때 경고를 출력하고, 소셜 로그인 키가 함께 있으면 기동을 거부합니다. 대표 주소가 `https://`면 아무 효과가 없습니다. 운영 모드 밖에서 켜거나 `GOYO_DOMAIN`과 함께 `http://` 대표 주소를 넣으면 기동을 거부합니다. 인증서를 붙이면 지웁니다. |
| `GOYO_DB_PATH` | SQLite DB 파일 경로. 없으면 `backend/goyo.db`, 컨테이너에서는 `/data/goyo.db`. |
| `GOYO_PUBLISH` | compose 전용. 호스트에 여는 주소:포트(기본 `127.0.0.1:8000`). |
| `GOYO_DOMAIN` | compose `deploy` 전용. 프록시가 인증서를 받는 도메인(호스트 이름만). `app`에도 넘기며, 값이 있는데 `GOYO_ENV=production`이 아니면 앱이 기동을 거부합니다. |
| `GOYO_PROXY_HOPS` | 앱이 `X-Forwarded-For`를 믿는 앞단 프록시 수(0~2, 그 밖의 값은 기동 거부). 비우면 직접 실행할 때는 0, compose에서는 `GOYO_DOMAIN`이 있을 때 1, 없을 때 0입니다. 1 이상은 `GOYO_ENV=production`이어야 뜹니다. `deploy` 구성은 프록시가 하나라 2를 쓰지 않습니다. |
| `GOYO_JOBS_AT` | 매일 작업 시각, 한국 시각 `HH:MM`(기본 `04:30`). 형식이 틀리면 `jobs`가 오류를 남기고 종료를 되풀이합니다. |
| `GOYO_JOBS_PING_URL` | 선택. 그날 작업이 모두 성공하면 GET 한 번(`https://`만). 넘김(3xx)은 따라가지 않습니다. |
| `GOYO_BASE_URL` | 대표 주소(예: `https://goyostudio.kr`. `deploy` 구성에서는 `www` 없이 적습니다. `www`를 넣으면 프록시와 앱이 서로 넘깁니다). 설정하면 호스트가 다른 GET/HEAD 요청(`/api/` 제외)을 301로 넘기고 QR·공유 링크와 미리보기 태그에 이 주소를 씁니다. `http(s)://호스트[:포트]`만 받고(호스트는 영문·숫자·하이픈·점이며 IPv6 주소는 받지 않음. 경로·쿼리·사용자 정보가 있으면 기동 거부) 기본 포트는 뗍니다. 운영이 아닐 때 비우면 접속한 주소를 씁니다. |
| `GOYO_KAKAO_CLIENT_ID`·`GOYO_KAKAO_CLIENT_SECRET` | 카카오 로그인 키. ID와 SECRET이 둘 다 있는 제공자만 켜지고, 하나만 있거나 키가 있는데 Authlib이 없으면 기동을 거부합니다(네이버·구글도 같음). 카카오 콘솔의 클라이언트 시크릿을 켜야 합니다. |
| `GOYO_NAVER_CLIENT_ID`·`GOYO_NAVER_CLIENT_SECRET` | 네이버 로그인 키. |
| `GOYO_GOOGLE_CLIENT_ID`·`GOYO_GOOGLE_CLIENT_SECRET` | 구글 로그인 키. |
| `GOYO_IMAGE` | compose 전용. `app`·`jobs`가 쓸 이미지 이름(예: `goyostudio-app:3070b08`). 비우면 그 자리에서 빌드한 `<프로젝트 이름>-app`입니다. 다른 곳에서 만든 이미지를 서버에 실어 쓸 때 채웁니다. |

제공자 콘솔에는 돌아올 주소(Redirect URI)로 `https://<도메인>/api/auth/social/kakao/callback`, `.../naver/callback`, `.../google/callback`을 등록합니다. `GOYO_BASE_URL`이 있으면 그 주소로, 없으면 접속한 주소로 만듭니다. 돌아온 주소에는 일회용 `code`·`state`가 실리므로 앞단 프록시에 접근 로그를 켜면 `/api/auth/social/*/callback`의 쿼리를 남기지 않게 설정합니다.

콘솔에 앱을 등록할 때 넣는 값은 세 제공자가 같습니다: 앱(서비스) 이름 `고요 스튜디오`, 회사(제공자) 이름 `몬딱 솔루션`, 서비스 주소 `https://goyostudio.kr`, 이용약관 `https://goyostudio.kr/terms`, 개인정보 처리방침 `https://goyostudio.kr/privacy`, 문의 `https://goyostudio.kr/support`. 동의 항목(제공 정보)은 이메일 말고는 켜지 않습니다. 이메일은 개설 화면의 입력 칸을 미리 채우는 데만 쓰므로 받지 못해도 로그인됩니다.

- **카카오**(2026-12-24 공식 문서 확인): 카카오 로그인 사용 설정을 켜고(꺼져 있으면 `KOE004`), 앱 > 플랫폼 키 > REST API 키에서 리다이렉트 URI를 등록하고(요청 값과 완전히 같아야 하며 다르면 `KOE006`) 클라이언트 시크릿이 켜져 있는지 확인합니다. 이메일을 필수 동의로 받으려면 비즈 앱 전환(사업자등록번호 등록)이 필요합니다. 이메일 없이 시작하고, 필요해지면 전환합니다.
- **구글**(2026-12-24 공식 문서 확인): OAuth 동의 화면에 앱 이름·사용자 지원 이메일·개발자 연락처를 넣습니다. 승인된 도메인(`goyostudio.kr`)을 먼저 등록한 뒤 홈페이지·개인정보처리방침·서비스 약관 링크를 넣고 게시 상태를 프로덕션으로 바꿉니다. 요청 범위가 `openid email`뿐이라 민감 범위 인증은 필요 없고, 동의 화면에 앱 이름과 로고를 보이려면 브랜드 인증(도메인 소유 확인, 홈페이지와 동의 화면의 처리방침 링크가 같을 것)을 받습니다. 6개월 동안 쓰지 않은 클라이언트는 자동으로 삭제됩니다.
- **네이버:** 서비스 URL과 Callback URL을 등록하고 제공 정보는 이메일만 고릅니다. 일반 사용자에게 열 때의 검수 절차와 제출물은 공식 문서에서 확인하지 못했습니다(2026-12-24, 문서 페이지가 열리지 않음). 등록할 때 콘솔의 안내를 따릅니다.

### 배포
서버 한 대에서 HTTPS 프록시(Caddy), 앱, 매일 작업을 함께 띄웁니다.

Docker Engine 28 이상을 권장합니다. 그 전 버전은 `127.0.0.1`에 연 포트가 같은 네트워크의 다른 장비에서 닿을 수 있다고 알려져 있습니다.

1. `goyostudio.kr`과 `www.goyostudio.kr`의 A 레코드를 서버 IP로 둡니다. 서버의 80·443(TCP, UDP 443은 HTTP/3용)을 엽니다. 이 구성에서는 AAAA 레코드를 만들지 않습니다(IPv6 접속자가 모두 같은 IP로 보일 수 있습니다).
2. `.env.example`을 `.env`로 복사해 `GOYO_ENV=production`, `GOYO_SECRET_KEY`, `GOYO_BASE_URL=https://goyostudio.kr`(`www` 없이), `GOYO_DOMAIN=goyostudio.kr`을 채웁니다. `GOYO_PUBLISH`는 비워 둡니다.
3. `docker compose --profile deploy up -d --build`. 인증서는 Caddy가 받아 `caddy_data` 볼륨에 둡니다.
4. 확인합니다.
   - `docker compose --profile deploy ps`에서 `app`·`jobs`가 healthy, `proxy`가 running
   - `curl -sI https://goyostudio.kr/api/health`에 `strict-transport-security`와 `cache-control: no-store`
   - `curl -sI http://goyostudio.kr/`이 `https://`로 넘김
   - 브라우저에서 강사로 로그인한 뒤 개발자 도구의 쿠키 목록에서 `session`에 `Secure`가 붙어 있음
   - 접속 IP: PC에서 `for i in $(seq 31); do curl -s -o /dev/null -w '%{http_code}\n' 'https://goyostudio.kr/api/studios/search?q=ab'; done`의 마지막이 429일 때, 다른 회선의 휴대폰(와이파이 끔)에서는 스튜디오 검색이 돼야 합니다. 휴대폰도 막히면 앱이 접속자 IP를 못 보는 것입니다.

- 프록시는 접근 로그를 남기지 않고, 오류 로그에서 요청 정보를 빼고 `error` 항목의 IPv4 주소를 가립니다. 로그 문구(`msg`)는 거르지 못하고, 주소 가림은 실서버의 로그에서 아직 확인하지 못했습니다. 컨테이너 로그는 서비스마다 10MB 파일 3개까지만 남습니다.
- 접속 IP는 `app`의 포트가 서버 자신에만 열려 있다는 전제에서 믿을 수 있습니다. 프록시를 거치지 않는 요청은 `X-Forwarded-For`를 꾸밀 수 있습니다.
- Cloudflare를 쓰면 DNS 전용(프록시 끔)으로 둡니다. Cloudflare 프록시를 켜면 이 구성 그대로는 접속자 IP가 아니라 Cloudflare 주소로 요청 제한이 묶입니다.
- 업그레이드는 새 코드를 받아 3번을 다시 실행합니다. 전에 뜨던 설정이 거절될 수 있습니다: `GOYO_DOMAIN`이 있는데 `GOYO_ENV`가 `production`이 아닌 값이거나 `GOYO_BASE_URL`이 IPv6 리터럴이면 앱이 시작하지 않습니다. `Caddyfile`이 바뀌었으면 `docker compose --profile deploy restart proxy`도 실행합니다. 되돌리기와 복원은 「스키마를 바꿀 때」·「백업·복원」을 따르되, 시작 전에 `docker compose --profile deploy stop jobs`로 매일 작업도 멈추고 끝나면 `docker compose --profile deploy up -d`로 올립니다.
- 내릴 때는 `docker compose --profile deploy down`입니다.

#### 80·443을 이미 쓰는 웹 서버(Apache) 뒤에 띄우기
다른 서비스와 서버를 함께 쓰면 `proxy`(Caddy)가 80·443을 열 수 없습니다. 이때는 앱과 매일 작업만 띄우고(`--profile jobs`), 그 서버의 Apache가 [`ops/apache/goyostudio.kr.conf`](ops/apache/goyostudio.kr.conf)로 HTTPS를 받아 `127.0.0.1:8000`에 넘깁니다. 인증서는 Caddy처럼 자동으로 받지 않으므로 운영자가 받아 서버에 두고 만료 전에 갱신합니다. 서버 주소와 계정은 이 저장소에 적지 않습니다.

1. 이미지는 서버에서 빌드하지 않습니다(다른 서비스와 메모리를 함께 씁니다). 빌드할 수 있는 곳에서 태그를 붙여 만들어 보냅니다.
   ```bash
   TAG=$(git rev-parse --short HEAD)
   docker build -t goyostudio-app:$TAG .
   docker save goyostudio-app:$TAG | gzip -c | ssh <서버> docker load
   ```
2. 서버에 저장소를 받고 그 커밋으로 맞춘 뒤 `.env`를 만듭니다(`chmod 600`): `GOYO_ENV=production`, `GOYO_SECRET_KEY`(`openssl rand -hex 32`), `GOYO_BASE_URL=https://goyostudio.kr`, `GOYO_PROXY_HOPS=1`, `GOYO_IMAGE=goyostudio-app:<TAG>`. `GOYO_DOMAIN`, `GOYO_PUBLISH`, `GOYO_INSECURE_HTTP`는 비웁니다. `ss -ltn`으로 `127.0.0.1:8000`이 비어 있는지 먼저 봅니다. 쓰는 중이면 `GOYO_PUBLISH`와 Apache 파일의 포트를 함께 바꿉니다.
3. `docker compose --profile jobs up -d --no-build --wait`. `app`·`jobs`가 healthy이고 `curl -s http://127.0.0.1:8000/api/health`가 답하는지 봅니다. 메모리 상한은 `app` 256MB, `jobs` 128MB입니다(`mem_limit`. Docker는 스왑을 같은 크기만큼 더 허용합니다). 쓰던 DB를 옮겨 붙였다면 아래 「매일 작업」의 순서대로 `jobs`를 올리기 전에 백업이 성공하는지 먼저 확인합니다.
4. `goyostudio.kr`과 `www.goyostudio.kr`의 A 레코드를 서버 IP로 둡니다. AAAA 레코드는 만들지 않습니다.
5. `goyostudio.kr`과 `www.goyostudio.kr`을 함께 담은 인증서를 받아 root로 서버에 둡니다. Apache 파일이 읽는 이름은 발급 번호가 없는 아래 두 개입니다(갱신하면 같은 이름으로 덮어씁니다. 디렉터리가 다르면 Apache 파일의 경로를 함께 바꿉니다). 짝을 먼저 확인하고 그다음에 설치합니다.
   ```bash
   # 인증서와 키의 짝: 오류 없이 두 값이 같을 때만 아래로 갑니다(둘 다 e3b0c442…면 파일을 읽지 못한 것)
   openssl x509 -noout -pubkey -in <체인을 포함한 인증서> | openssl sha256
   openssl pkey -pubout -in <개인키> | openssl sha256
   [ -d /etc/gogetssl ] || sudo install -d -m 755 -o root -g root /etc/gogetssl
   sudo install -m 644 -o root -g root <체인을 포함한 인증서> /etc/gogetssl/goyostudio.kr.all.crt.pem
   sudo install -m 600 -o root -g root <개인키> /etc/gogetssl/goyostudio.kr.key.pem
   # 인증서 갱신의 파일 검증에 쓸 전용 디렉터리(root만 씁니다)
   sudo install -d -m 755 -o root -g root /var/www/goyostudio.kr /var/www/goyostudio.kr/.well-known /var/www/goyostudio.kr/.well-known/pki-validation
   # 모든 단계가 root 소유이고 그룹·기타 쓰기(w)가 없어야 합니다
   namei -l /var/www/goyostudio.kr/.well-known/pki-validation
   ```
   - 짝은 `configtest`가 봐 주지 않습니다. 짝이 맞지 않는 파일이 놓인 채 reload되면 Apache가 내려가 같은 서버의 다른 도메인까지 끊깁니다. 직접 reload하지 않아도 logrotate가 매일 reload합니다.
   - 파일로 도메인을 검증하는 인증서의 검증 파일은, 이 가상호스트를 켠 뒤(갱신)에는 `sudo install -m 644 <검증 파일> /var/www/goyostudio.kr/.well-known/pki-validation/`으로 둡니다. Apache 파일의 80 블록이 `/.well-known/`을 HTTPS로 넘기지 않고 이 디렉터리에서 HTTP로 직접 내줍니다. 켜기 전(첫 발급)에는 서버의 기본 사이트가 응답하므로 그 사이트의 웹 루트 아래 `.well-known/pki-validation/`에 둡니다. HTTP로 먼저 연 파일(아래)을 쓰는 동안에는 그 파일의 `Alias`가 가리키는 `/var/www/html/.well-known/pki-validation/`에 둡니다. 어느 쪽이든 발급이 끝나면 거기 둔 검증 파일을 지웁니다. 전용 디렉터리를 root만 쓰게 두는 것은, 거기에 쓸 수 있는 계정이 이 도메인의 인증서를 받을 수 있기 때문입니다.
   - 이 가상호스트를 끄면(`sudo a2dissite goyostudio.kr` 뒤 reload) 이 도메인의 요청을 서버의 기본 사이트가 받습니다. HTTP에서는 화면 대신 그 사이트의 페이지가 나오고 `/api/…`는 404입니다. HTTPS에서는 인증서 이름이 맞지 않아 브라우저가 막고, HSTS를 받은 방문자는 경고를 넘길 수도 없습니다. `/.well-known/`도 다시 그 사이트의 웹 루트에서 나갑니다. 이 파일의 `CustomLog /dev/null`도 함께 꺼지므로 그동안의 요청(접속 주소와 쿼리)은 그 사이트의 접근 로그에 남을 수 있습니다. 문제가 생겨 내려야 할 때만 끄고 오래 꺼 두지 않습니다. DNS에 발급처가 안내하는 CAA 레코드를 두면 다른 발급처는 이 도메인의 인증서를 내주지 않습니다(같은 발급처의 파일 검증까지 막지는 못합니다).
   - 개인키와 그것이 든 압축 파일은 옮긴 뒤 서버의 홈 디렉터리에서 지우고, 내려받은 PC의 사본도 정리합니다. 다음 갱신부터는 서버에서 키와 CSR을 만들어 CSR만 발급처에 내면 개인키가 서버 밖을 오가지 않습니다. 새 키는 인증서가 나올 때까지 다른 이름(`next`)으로 둡니다. 아래 세 묶음은 며칠에 걸쳐 따로 실행하고 한 번에 붙여 넣지 않습니다. 둘째 묶음을 인증서가 나오기 전에 실행하면 지금 쓰는 키가 새 키로 바뀌어 짝이 어긋납니다.

     (1) 키와 CSR 만들기. 한 번만 실행합니다. 다시 실행하면 새 키를 묻지 않고 덮어써, 나올 인증서와 짝이 맞지 않게 됩니다.
     ```bash
     sudo sh -c 'umask 077 && openssl req -new -newkey rsa:2048 -nodes -subj "/CN=goyostudio.kr" -addext "subjectAltName=DNS:goyostudio.kr,DNS:www.goyostudio.kr" -keyout /etc/gogetssl/goyostudio.kr.next.key.pem -out /etc/gogetssl/goyostudio.kr.next.csr'
     sudo cat /etc/gogetssl/goyostudio.kr.next.csr   # 발급처에는 이 내용만 냅니다
     ```
     (2) 인증서가 나온 뒤. 위처럼 새 인증서와 `next` 키의 짝을 먼저 확인하고(키를 root만 읽으므로 `sudo openssl pkey …`), 맞으면 두 파일을 이어서 설치합니다.
     ```bash
     sudo install -m 644 -o root -g root <체인을 포함한 새 인증서> /etc/gogetssl/goyostudio.kr.all.crt.pem &&
     sudo install -m 600 -o root -g root /etc/gogetssl/goyostudio.kr.next.key.pem /etc/gogetssl/goyostudio.kr.key.pem &&
     sudo apache2ctl configtest && sudo systemctl reload apache2
     ```
     앞 줄이 실패하면 뒤 줄은 실행되지 않습니다. 인증서만 바뀌고 키 설치에서 멈췄다면 매일 도는 reload 전에 키를 마저 설치합니다.
     (3) HTTPS 응답을 확인한 뒤(6번의 `curl --resolve …`) `next` 파일을 지웁니다.
     ```bash
     sudo rm /etc/gogetssl/goyostudio.kr.next.key.pem /etc/gogetssl/goyostudio.kr.next.csr
     ```
6. root로 Apache에 가상호스트를 더합니다(모듈 `ssl`, `headers`, `proxy_http`가 켜져 있어야 합니다). `restart`가 아니라 `reload`입니다(같은 Apache의 다른 도메인이 끊기지 않게). 먼저 서버 전체 설정을 봅니다. 첫 `grep`에 결과가 있으면 접근 로그가 따로 남거나(`GlobalLog`, `SecAuditLog`) 앱이 보는 접속 IP를 꾸밀 수 있으므로(`RemoteIPHeader`), 이 도메인을 그 설정에서 빼기 전에는 열지 않습니다. 둘째 `grep`에 `/etc/apache2/` 밖을 가리키는 줄이 있으면 그 경로도 첫 `grep`으로 봅니다.
   ```bash
   grep -RniE '^[[:space:]]*(GlobalLog|RemoteIPHeader|SecAuditLog)' /etc/apache2/ /etc/modsecurity/
   grep -RhiE '^[[:space:]]*Include' /etc/apache2/apache2.conf /etc/apache2/*-enabled/ | sort -u
   sudo install -m 644 -o root -g root ops/apache/goyostudio.kr.conf /etc/apache2/sites-available/
   sudo a2ensite goyostudio.kr
   sudo apache2ctl configtest && sudo systemctl reload apache2
   curl -s --resolve goyostudio.kr:443:127.0.0.1 https://goyostudio.kr/api/health   # 인증서 검증을 통과해야 답이 옵니다
   sudo apache2ctl -S | grep -E 'default server|goyostudio'
   ```
   마지막 명령에서 `*:80`과 `*:443`의 default server가 전과 같아야 합니다. 기본 가상호스트는 `sites-enabled`의 사전순 첫 파일이라, 이 파일이 맨 앞이 되면 모르는 Host의 요청까지 앱이 받습니다. 그때는 기본 가상호스트를 따로 켜거나 이 파일을 뒤로 둡니다.
7. 확인합니다.
   - `curl -sI https://goyostudio.kr/api/health`가 200이고 `strict-transport-security`와 `cache-control: no-store`
   - `curl -sI`로 본 `http://goyostudio.kr/`, `http://www.goyostudio.kr/`, `https://www.goyostudio.kr/`이 모두 `https://goyostudio.kr/`로 301
   - 브라우저에서 강사로 로그인한 뒤 개발자 도구의 쿠키 목록에서 `session`에 `Secure`가 붙어 있음. 붙어 있지 않으면 `.env`가 아직 `http://` 주소입니다
   - 접속 IP: 위 `deploy` 구성 4번의 접속 IP 확인과 같은 방법. 꾸민 헤더도 봅니다: `for i in $(seq 31); do curl -s -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: 203.0.113.$i" 'https://goyostudio.kr/api/studios/search?q=ab'; done`의 마지막이 429여야 합니다

- 인증서는 자동으로 갱신되지 않습니다. 만료일은 `openssl x509 -enddate -noout -in /etc/gogetssl/goyostudio.kr.all.crt.pem`으로 봅니다. 만료 전에 새로 받아 5번대로 짝을 확인한 뒤 두 파일을 덮어쓰고 `sudo apache2ctl configtest && sudo systemctl reload apache2`를 실행합니다. 만료되면 HSTS 때문에 방문자가 브라우저 경고를 넘겨 들어올 수도 없습니다.
- `www`는 앱으로 넘기지 않고 Apache가 `https://goyostudio.kr`로 넘깁니다. TLS는 1.2 이상만 받습니다.
- Apache의 접근 로그는 남기지 않고(`CustomLog /dev/null`), 오류 로그(`goyostudio.kr-error.log`)는 접속 주소 칸을 뺀 형식으로 남으며 서버의 logrotate 설정만큼 보관됩니다(Ubuntu 기본값은 매일 한 번, 14개).

인증서를 받기 전에 HTTP로 먼저 열어야 하면 `.env`에 `GOYO_BASE_URL=http://goyostudio.kr`과 `GOYO_INSECURE_HTTP=1`을 넣고, Apache에는 80에서 앱으로 넘기던 파일(`git show 76c55a2:ops/apache/goyostudio.kr.conf`)을 씁니다. 그동안에는 운영자가 확인하는 용도로만 쓰고 실제 스튜디오를 받지 않습니다.
- 비밀번호, 로그인 쿠키, 수강생 정보가 암호화 없이 오갑니다. 화면 위쪽의 안내가 이를 알립니다(처리방침 6절).
- 누구나 스튜디오를 만들 수 있는 것은 그대로이고 막는 것은 화면의 경고뿐입니다. 그래서 HTTPS 전에는 운영자가 만든 것이 아닌 스튜디오를 승인(`manage.py approve`)하지 않습니다. 승인이 막는 것은 등록 카드와 체험 신청뿐이라, 승인 전 스튜디오에서도 강사가 회원을 직접 추가할 수 있습니다. 낯선 스튜디오가 생겼는지 `manage.py list`로 보고 `manage.py delete-studio`로 지웁니다. 데모 스튜디오는 처음부터 승인 상태라 이 기간에도 등록 카드와 체험 신청을 받습니다.
- 브라우저는 HTTP 페이지에서 클립보드 복사와 공유를 막습니다. 계좌 복사·문구 복사·공유 버튼은 오류를 알리고 동작하지 않습니다.
- 소셜 로그인 키를 넣으면 앱이 기동을 거부합니다. 콘솔에 등록하는 주소도 `https://`가 된 뒤에 넣습니다.
- QR과 공유 링크가 `http://` 주소로 만들어집니다. 인쇄할 QR은 HTTPS로 바꾼 뒤에 만듭니다.
- HTTPS로 바꿀 때는 5~6번으로 Apache를 먼저 바꾸고, `.env`에서 `GOYO_BASE_URL=https://goyostudio.kr`로 바꾸고 `GOYO_INSECURE_HTTP`를 지우고 `GOYO_SECRET_KEY`를 새로 만든 뒤(HTTP 기간의 로그인이 모두 끊깁니다) 3번을 다시 실행합니다. HTTP 기간에 만든 스튜디오는 지우거나 비밀번호를 바꾸고, 그때 만든 QR과 공유 링크는 `https://`로 다시 만듭니다.

업그레이드는 새 태그의 이미지를 보내고 `.env`의 `GOYO_IMAGE`를 바꾼 뒤 3번을 다시 실행합니다. 내릴 때는 `docker compose --profile jobs down`입니다.

#### GitHub Actions로 배포하기
위 두 구성 가운데 하나로 서버에 한 번 직접 띄운 뒤의 업그레이드를 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)이 대신합니다. 사람이 Actions 화면에서 실행할 때만 돌고, 푸시나 머지로는 돌지 않습니다. GitHub 러너에서 이미지를 만들어 뜨는지 확인하고, SSH로 서버에 실은 뒤 [`ops/deploy.sh`](ops/deploy.sh)가 서버의 저장소를 그 커밋으로 맞추고 `.env`의 `GOYO_IMAGE`를 바꿔 `docker compose --profile <프로필> up -d --no-build --wait`를 실행합니다. 마지막으로 `https://goyostudio.kr/api/health`를 확인합니다.

**GitHub에 넣을 값.** Settings > Environments에서 `production` 환경을 만들고 그 환경의 Secret으로 넣습니다(저장소가 공개라 서버 주소와 계정도 Secret입니다). 환경에는 Required reviewers(본인)와 Deployment branches `main`만을 걸어 둡니다.

| Secret | 값 |
| :--- | :--- |
| `DEPLOY_SSH_KEY` | 배포 전용으로 새로 만든 개인키 전체(`ssh-keygen -t ed25519 -N '' -f goyo-deploy`의 `goyo-deploy` 내용). 평소 쓰는 키를 넣지 않습니다 |
| `DEPLOY_KNOWN_HOSTS` | 서버의 호스트 키. `ssh-keyscan -p <포트> <서버>`의 출력을, 서버에서 `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`로 본 지문과 맞춰 본 뒤 넣습니다 |
| `DEPLOY_HOST` | 서버 주소. `ssh-keyscan`에 적은 것과 글자 그대로 같아야 합니다(포트가 22가 아니면 `ssh-keyscan` 출력의 첫 칸이 `[주소]:포트` 꼴인 것이 정상입니다) |
| `DEPLOY_USER` | 배포 계정 이름 |
| `DEPLOY_PATH` | 서버의 저장소 폴더 절대 경로(`.env`가 있는, 지금 서비스를 띄운 그 폴더) |
| `DEPLOY_PORT` | 선택. SSH 포트(비우면 22) |

`deploy` 프로필(Caddy)로 띄운 서버라면 환경 변수(Variables)에 `DEPLOY_PROFILE=deploy`를 넣습니다. 비우면 `jobs`(Apache 뒤)입니다. 서버와 다른 프로필을 넣으면 Caddy가 내려가지는 않지만(`up`은 다른 서비스를 지우지 않습니다) `deploy`를 Apache 서버에 넣으면 `proxy`가 80·443을 열지 못해 실패로 끝납니다. `Caddyfile`이 바뀐 배포에서 `proxy`를 다시 띄우는 것은 `deploy`일 때뿐입니다.

**서버에 필요한 것.**
- 배포 계정: `docker` 그룹에 속하고(사실상 root 권한이므로 이 용도로만 씁니다) `DEPLOY_PATH` 폴더와 `.env`를 쓸 수 있어야 합니다. `~/.ssh/authorized_keys`에 위 키의 공개키(`goyo-deploy.pub`)를 넣습니다.
- SSH 포트가 GitHub 러너에서 닿아야 합니다. 러너의 IP는 고정이 아니라, SSH를 특정 IP에만 열어 둔 서버에서는 이 워크플로를 쓸 수 없습니다.
- `DEPLOY_PATH`는 이 저장소를 받은 폴더이고(`origin`이 GitHub, 고친 파일 없음) 그 폴더에서 `app`이 이미 떠 있어야 합니다. 폴더 이름이 compose 프로젝트 이름이라, 다른 폴더를 적으면 빈 DB 볼륨이 생기므로 스크립트가 거절합니다.
- 서버에서 `github.com`으로 나가는 접속(`git fetch`)이 돼야 합니다.

**실행.** Actions > 배포 > Run workflow에서 브랜치는 `main` 그대로 두고, 배포할 커밋(`main`이나 SHA)과 확인 칸에 `goyostudio.kr`을 적습니다. `main`에 머지된 커밋만 받습니다.

**되돌리기.**
- 새 `app`이 3분 안에 healthy가 되지 않으면 스크립트가 직전 커밋과 직전 이미지로 스스로 되돌리고 실패로 끝납니다. 이번 배포가 `db/migrations`에 파일을 더했으면 되돌리지 않고 멈추고(아래), 같은 이미지를 다시 배포하다 실패한 때도 되돌릴 곳이 없어 그대로 멈춥니다. 되돌리지 않은 때에는 서버의 `.env`와 커밋이 새 것으로 남습니다.
- `app`은 새 이미지로 떴는데 `jobs`가 healthy가 아니면(「매일 작업」의 unhealthy) 되돌리지 않고 실패로만 끝납니다. 서버에서 `jobs`를 고칩니다.
- 실행을 중간에 취소하거나 시간이 넘으면 서버의 `.env`와 커밋이 바뀐 채 남을 수 있습니다. 서버에서 `docker compose --profile <프로필> ps`로 상태를 보고 다시 실행합니다.
- 뜬 뒤에 되돌리려면 같은 워크플로를 이전 커밋의 SHA로 다시 실행합니다. 서버에는 배포 직전까지 돌던 이미지 하나가 남아 있으므로, GitHub를 쓸 수 없을 때는 서버에서 `git checkout --detach <이전 커밋>` 뒤 `.env`의 `GOYO_IMAGE`를 이전 태그로 바꾸고 `docker compose --profile <프로필> up -d --no-build --wait`를 실행합니다.
- 그 사이에 스키마가 올라갔으면(`db/migrations`에 새 번호) 옛 이미지는 뜨지 않습니다. 이때는 「스키마를 바꿀 때」의 복원 절차를 서버에서 직접 따릅니다. 워크플로는 DB를 복원하지 않습니다.
- 이 배포 자체를 끄려면 `production` 환경의 Secret을 지우고 서버의 `authorized_keys`에서 공개키를 뺍니다.

**매일 작업(`jobs`)** 은 `GOYO_JOBS_AT`에 `/data/backups`로 백업(최근 14개, 매일 한 번 성공하는 동안 14일치)하고 `purge`를 실행합니다. 그날 백업 파일이 이미 있고 온전하면(직접 실행한 것 포함) 백업은 건너뜁니다. 비었거나 손상됐거나 열 수 없는 파일이면 새로 뜨고, 그 파일은 지우지 않으며 이름을 `jobs` 로그에 남깁니다. `purge`가 실패하면 10분 간격으로 3번 더 시도합니다. 그 시각에 꺼져 있었으면 같은 날 다시 켜질 때 실행합니다. 백업이 실패한 날에도 `purge`는 실행되고, `purge`는 체험일부터 1년 지난 체험 신청을 되돌릴 수 없게 지우므로 `jobs`를 처음 올리기 전에 `manage.py backup`이 성공하는지 확인합니다. 백업은 서버 안에만 생기므로 **사본을 서버 밖으로 옮기는 것은 운영자 몫**입니다(「백업·복원」의 `docker compose cp`).

`jobs`가 unhealthy면 마지막 성공이 26시간을 넘었거나, 첫 실행 예정 시각이 지나도록 한 번도 성공하지 못했거나, 성공 시각이 지금보다 미래인 것입니다. `docker compose --profile deploy logs jobs`에서 `매일 작업 …: 백업 …, 정리 …` 줄과 그 위의 오류를 보고(디스크 여유, DB를 오래 잡고 있는 연결) 고친 뒤 `docker compose --profile deploy restart jobs`를 실행합니다. 재시작해도 `GOYO_JOBS_AT` 전에는 돌지 않습니다. 바로 백업하려면 `docker compose --profile deploy exec jobs python manage.py backup /data/backups`를 실행합니다(unhealthy는 다음 매일 작업이 성공해야 풀립니다). unhealthy가 알림을 보내지는 않으므로 `GOYO_JOBS_PING_URL`에 핑이 끊기면 알려 주는 감시 서비스를 걸어 둡니다.

### 진입 URL
- 첫 화면(운영자의 입구: 개설·로그인·데모, 로그인한 운영자는 관리 화면으로): `http://localhost:8000/` (`/index.html`은 쿼리를 그대로 두고 `/`로 301)
- 수강생 QR 출석: `http://localhost:8000/<스튜디오 코드>/`
- **1회 체험 신청:** `http://localhost:8000/<스튜디오 코드>/trial`
- 신규 회원 등록 카드: `http://localhost:8000/<스튜디오 코드>/register`
- 이용약관·개인정보 처리방침·문의: `http://localhost:8000/terms`, `http://localhost:8000/privacy`, `http://localhost:8000/support` (스튜디오 코드 없이 열립니다. 대문자나 끝 슬래시가 붙은 주소는 301로 넘깁니다. 문의 화면은 운영자 이메일을 안내할 뿐 문의를 서버에 저장하지 않습니다)
- 강사 관리 대시보드: `http://localhost:8000/<스튜디오 코드>/admin` (데모가 아니면 이메일+비밀번호 로그인)
- 데모 스튜디오(`goyo-jeju`): 로그인 없이 누구나 체험. 소개 화면에도 `noindex`가 붙습니다. 매일 처음 요청할 때 샘플 데이터로 다시 채워지므로 실제 개인정보를 넣지 마세요.

### 스키마를 바꿀 때
1. `db/schema_sqlite.sql`(새 DB가 쓰는 최신 모양)을 고칩니다.
2. 같은 변경을 다음 번호의 `db/migrations/NNNN_이름.sql`로 더합니다. 번호는 `0001`부터 빠짐없이 이어져야 하고(어긋나면 시작 거부), 가장 큰 번호가 현재 버전(`PRAGMA user_version`)입니다. 이미 있는 마이그레이션 파일은 고치지 않습니다.
3. 새 파일의 SHA-256을 `backend/smoke.py`의 `MIGRATION_HASHES`에 더합니다(`shasum -a 256 db/migrations/NNNN_이름.sql`). 목록에 없는 파일이나 내용이 바뀐 옛 파일이 있으면 스모크가 실패합니다.
4. `cd backend && python smoke.py`가 두 경로로 만든 DB의 모양이 같은지 확인합니다. 테이블·인덱스·트리거·뷰의 SQL과 열 순서를 비교하므로, `ALTER TABLE ... ADD COLUMN`으로 더한 열은 `schema_sqlite.sql`에서도 그 테이블의 마지막 열로 적습니다.

- 마이그레이션 파일에 `BEGIN`·`COMMIT`·`END`·`ROLLBACK`·`SAVEPOINT`·`RELEASE`·`ROLLBACK TO`나 `PRAGMA user_version = ...`을 쓰면 거부하고 전부 되돌립니다(`CREATE TRIGGER ... BEGIN ... END`는 됩니다). 파일은 `;`로 끝나야 하고(뒤에 주석은 됩니다), 닫히지 않은 주석이 있거나 빈 파일이면 실행하지 않습니다. 파일 하나를 한 트랜잭션으로 실행하고, `foreign_keys`를 끈 채 적용한 뒤 `PRAGMA foreign_key_check`가 비어 있어야 커밋합니다.
- SQLite의 `ALTER TABLE`로 안 되는 변경(제약·타입 변경 등)은 테이블을 다시 만듭니다.
  1. 그 테이블에 딸린 인덱스·트리거와, 그 테이블을 읽는 뷰의 정의를 적어 둡니다. 뷰는 먼저 `DROP VIEW` 합니다.
  2. 새 정의로 `<테이블>_new`를 만들고 `INSERT INTO <테이블>_new (...) SELECT ... FROM <테이블>`로 옮깁니다.
  3. `AUTOINCREMENT` 테이블은 지운 행의 번호가 다시 쓰이지 않게 `DROP` 전에 `sqlite_sequence` 값을 옮깁니다(`t`를 테이블 이름으로 바꿉니다).
     ```sql
     INSERT INTO sqlite_sequence(name,seq) SELECT 't_new',0 WHERE NOT EXISTS(SELECT 1 FROM sqlite_sequence WHERE name='t_new');
     UPDATE sqlite_sequence SET seq=(SELECT seq FROM sqlite_sequence WHERE name='t') WHERE name='t_new';
     ```
  4. `DROP TABLE <테이블>` → `ALTER TABLE <테이블>_new RENAME TO <테이블>`
  5. 인덱스·트리거·뷰를 다시 만듭니다.
- 서버는 시작할 때 옛 버전 DB를 발견하면 `<DB 경로>.pre-migration-v<N>.<YYYYmmdd-HHMMSS>`(한국 시각)에 백업한 뒤 차례로 적용합니다. `N`은 올리기 직전 버전이고, 한 번의 시작에서 뜨는 사본은 그 시작 직전 버전 하나입니다. 올릴 때마다 새로 뜨되, 같은 `N`의 가장 최근 사본과 내용이 같으면 새로 뜨지 않고 그 사본을 씁니다(실패해 재시작이 반복돼도 늘지 않습니다). 실패한 번호의 변경은 자동으로 되돌리고, 번호와 백업 경로를 알리며 시작을 멈춥니다. 그 앞 번호까지는 적용된 채 남습니다.
- 적용 전 백업에는 개인정보·비밀번호 해시·신고 사유가 들어 있고 `purge`·`delete-studio`가 지우지 않습니다. 자동으로 지우지 않으므로 새 버전이 정상인 것을 확인하면 지웁니다.
- DB 버전이 코드보다 높으면(옛 코드로 되돌린 경우) 시작하지 않습니다. 번호 붙은 마이그레이션을 넣기 전에 만든 DB도 열 수 없으니 `backend/goyo.db`를 지우고 다시 시작합니다.

이미지를 옛 버전으로 되돌릴 때는 적용 전 백업(`/data/goyo.db.pre-migration-v<N>.<시각>`, `N`은 올리기 직전 버전. `/data/backups` 안이 아닙니다) 가운데 **`N`이 되돌아갈 이미지의 버전 이하인 사본 중 가장 최근 것**을 **옛 이미지로** 복원합니다. 이미지의 버전은 그 커밋의 `db/migrations`에서 가장 큰 번호입니다. 여러 단계를 올리다 중간에서 실패하면(예: 0002 성공, 0003 실패) 재시작 때 중간 버전(`v2`)의 사본이 더 생깁니다. 되돌아갈 이미지보다 높은 버전의 사본은 옛 이미지가 「파일 버전(…)은 이 코드(…)로 복원할 수 없어요」로 거절합니다. 옛 이미지는 필요하면 자기 버전까지 올립니다. 새 코드로 복원하면 곧바로 다시 올라갑니다. 적용 전 백업을 뜬 뒤에 쌓인 데이터는 사라지고, 그 뒤에 지운 것(삭제한 회원·스튜디오, 정리한 기록, 끊은 소셜 연결)과 바꾸기 전 비밀번호는 되살아납니다. 복원한 뒤 `manage.py purge`를 실행하고 그 사이의 삭제와 비밀번호 재설정을 다시 합니다. 버전 2 이미지로 되돌리면 0003이 더한 동의 기록도 사라지고, 옛 `purge`는 되살아난 1년 지난 체험 신청을 지우지 않습니다.

1. `docker compose stop app`
2. 이미지를 옛 버전으로 바꿉니다(옛 커밋을 받아 `docker compose build app`).
3. `docker compose run --rm app python manage.py restore /data/goyo.db.pre-migration-v<N>.<시각> --yes` (파일 이름은 `docker compose run --rm app ls /data`로 확인합니다)
4. `docker compose start app`이 아니라 `docker compose up -d app`으로 띄웁니다(새 이미지의 컨테이너가 남아 있으면 `start`는 그것을 다시 켭니다).

지금까지의 스키마·동작 변경 내역입니다.

- 홀딩 기간 보정·연락처 공개를 위해 `passes.paused_at`, `studios.phone_public`, `studios.hold_guide`가 추가됐습니다.
- 체험 정리를 위해 `trial_bookings.closed_at`이 추가됐습니다(`classes.capacity`는 의미만 체험 자리 수로 바뀌고 컬럼은 그대로). 수업 삭제는 진행 중인 체험 신청(`REQUESTED`/`CONFIRMED`/환불 필요)이 있으면 409이고, 로그인 없는 체험 응답은 `REJECTED`일 때만 `decision_note`를 싣습니다.
- 비상 연락처를 관계와 번호로 나누기 위해 `members.emergency_relation`이 추가됐고, `emergency_contact`에는 `0`으로 시작하는 9~11자리 번호만 숫자로 저장합니다(등록 카드의 `emergency_relation`은 줄바꿈 없는 20자 이하, 둘 다 비워 둘 수 있음). `emergency_contact`도 `NOT NULL DEFAULT ''`로 맞췄습니다.
- 재등록 반려 안내를 위해 `renewal_requests.decision_note`(반려 사유)와 `refund_status`(`NONE`·`NEEDED`·`DONE`)가 추가됐습니다. 반려는 `REQUESTED`일 때만 되고 이미 처리된 요청은 409이며, 환불 완료는 `NEEDED`만 바꿉니다. 수강생 응답의 반려 안내는 14일 동안, 환불이 필요한 동안은 계속 보입니다.
- 수강권 취소·복원을 위해 `passes.status`에 `CANCELLED`, `passes.cancelled_at`·`status_before_cancel`·`cancel_refund_payment_id`, `payments.kind`에 `REFUND`·`REFUND_REVERSAL`이 추가됐습니다. 취소된 수강권은 출석을 차감 없이 확인 필요로 남기고, 재등록 승인·연장은 취소 전 횟수·기간을 잇지 않고 오늘부터 새로 시작합니다(그 뒤 복원 불가). 복원은 만료일을 늘리지 않고 환불 줄을 더하기로 상쇄합니다.
- 동의 기록을 위해 `0003_consent.sql`이 `members`·`trial_bookings`에 `health_agreed`(건강 정보 선택 동의), `agreed_at`, `legal_version`을, `studios`에 `terms_agreed_at`, `legal_version`을 더했습니다(옛 행과 데모·시드는 빈 값). `POST /api/studios`는 `terms_agreed: true`가 필수입니다(불리언 `true`가 아니면 400, `social: true`일 때도 같음). `POST /api/register`·`POST /api/trials`는 `health_agreed`(선택, 기본 `false`, 불리언이 아니면 400)를 받고, `memo`가 비어 있지 않은데 `health_agreed`가 `true`가 아니면 400입니다(공백뿐인 메모는 빈 값). 강사의 `POST /api/members`·`PUT /api/members/<id>`에는 이 검사가 없습니다. `POST /api/trials/<id>/convert`는 체험의 동의 기록을 회원에게 옮기고, 결제 상태가 입금 보고·환불 필요이면 409입니다(이전에는 API로 부르면 전환됐습니다). 강사의 `DELETE /api/trials/<id>`가 새로 생겼습니다(조건은 아래 API 표). 새 열은 강사 응답의 `studio` 객체(`terms_agreed_at`·`legal_version`), 강사용 회원 객체(`health_agreed`), 강사용 체험 객체(대시보드의 `trial_bookings`와 강사 처리 응답의 `booking`: `health_agreed`·`agreed_at`·`legal_version`), 백업 JSON에만 실리고 로그인 없는 응답에는 없습니다. 약관 판(`LEGAL_VERSION`)은 `web/src/legal/documents.ts`와 `backend/app.py`가 같아야 하고 스모크가 확인합니다. 이 변경부터 `manage.py purge`가 체험일부터 1년 지난 체험 신청을 상태와 관계없이 지우고(되돌릴 수 없음, 결제 줄은 자기 1년 규칙), `DELETE /api/members/<id>`는 그 회원으로 이어진 체험 신청도 지웁니다. 배포 전에 열어 둔 옛 화면은 새로 고치기 전까지 개설과 메모를 적은 등록·체험 신청이 400입니다.
- 소셜 로그인을 위해 `studio_social_links`(제공자 이름과 고유 ID만 저장, `0002_social_links.sql`) 테이블이 추가됐습니다. 토큰·프로필·이메일은 저장하지 않고, 스튜디오를 지우면 함께 지워집니다.
- 스튜디오 소유권 확인을 위해 `studios.status`(`PENDING`·`VERIFIED`·`SUSPENDED`, 기본 `PENDING`), `owner_phone`, `verify_channel`이 추가됐습니다. 새 스튜디오는 운영자가 승인하기 전까지 이름 검색에 나오지 않고, 수강생 화면에 계좌·송금 버튼이 닫히며, 로그인 없는 등록 카드 제출(`POST /api/register`)과 체험 신청(`POST /api/trials`)이 403으로 거절됩니다(이미 있는 회원·신청의 출석·조회·입금 보고는 그대로)(강사는 설정·수업·회원 입력을 미리 할 수 있음). 데모 스튜디오는 `VERIFIED`입니다. `POST /api/studios`는 `owner_phone`(휴대폰)을 필수로, `verify_channels`(`https://` 링크 배열, 링크마다 300자 이하, 최대 6개)를 선택으로 받아 `studios.verify_channel`에 줄바꿈으로 구분해 저장합니다.
- 강사 로그인이 이메일+비밀번호로 바뀌면서 `studios.owner_email`(로그인 아이디, 소문자로 저장, 이메일 하나에 스튜디오 하나)이 추가됐습니다. `POST /api/studios`는 `owner_email`을 필수로 받고(형식이 틀리면 400, 이미 쓰인 이메일이면 409), `POST /api/auth/login`은 `code` 대신 `email`을 받습니다. 스튜디오 코드는 주소·QR에만 쓰입니다. 이메일로 메일을 보내지는 않으며, 개설 때 잘못 넣은 이메일은 운영자가 `manage.py set-email`로 고칩니다.
- 신고를 위해 `studio_reports`(스튜디오 FK `ON DELETE CASCADE`, 사유, 접수 시각)가 추가됐습니다. 신고자 정보는 받지도 저장하지도 않으며 강사용 응답·대시보드·백업 JSON에는 실리지 않고 `python manage.py reports`로만 봅니다.
- 신고 보유 기간을 위해 `studio_reports.handled_at`(처리 시각, 비어 있으면 미처리)이 추가됐습니다. 신고 사유는 처리한 뒤 90일 또는 접수한 뒤 1년 가운데 먼저 오는 때에 지워지고, 스튜디오당 하루 10건까지만 받습니다(넘으면 429).
- 출석 취소 이력을 위해 `attendance_cancellations`(회원·스튜디오 FK `ON DELETE CASCADE`, 날짜·수업명·원래 체크 시각·되돌린 횟수·취소 시각)가 추가됐습니다. 강사가 출석을 취소하면 이력이 남고 `GET /api/history?kind=cancellations&month=YYYY-MM`과 백업 JSON에 실립니다. `POST /api/trials/<id>/decision`은 확정 전 신청의 `ATTENDED`·`NO_SHOW`를 409로, 보강 인정은 이미 인정한 출석을 409로 거절합니다. 로그인은 접속 주소별로 10분에 30번까지입니다(넘으면 429, 「요청 제한」 참고).
- `goyo-jeju`는 매 시작 시 데모(`is_demo=1`)로 표시됩니다. 데모 스튜디오는 날짜가 바뀌면 샘플 데이터로 다시 만들어지므로, 그 안에 쌓은 데이터를 보존해야 하면 미리 `python manage.py backup <폴더>`로 백업해 두세요. 비밀번호를 바꾸면 다른 기기의 로그인은 풀립니다. 운영(`GOYO_ENV=production`)에서는 데모 스튜디오의 강사 화면에서 글이나 사진을 바꾸는 요청이 403으로 거절됩니다. 승인·출석 같은 버튼 동작, 휴무일·휴강일 추가와 삭제(`POST /api/studio/closures`·`DELETE /api/studio/closures/<date>`, `closed_dates`만 보내는 `POST /api/studio`, `is_active`·`allow_trial`·`closed_dates`만 보내는 `PUT /api/classes/<id>`), 이름·연락처·메모가 저장된 값 그대로인 회원 수정은 됩니다. 수강생 쪽 등록 카드의 메모·비상 연락처 관계·번호와 체험 신청의 메모는 받되 빈 값으로 저장하고, 이름·연락처·입금자명은 저장합니다.

### 요청 제한 (로그인 없는 경로)
접속 IP(`client_ip()`) 기준입니다. 로그인(`POST /api/auth/login`)과 소셜 로그인 `callback`을 뺀 경로는 강사 로그인이 된 요청을 세지 않습니다. 한도를 넘으면 429를 돌려줍니다(`callback`은 화면 이동이라 넘깁니다).

| 경로 | 세는 것 | 한도 | 창 |
|---|---|---|---|
| `POST /api/checkin`, `/api/pass/lookup`, `/api/renewals`, `/api/register`(같은 연락처 409), `/api/attendance/<id>/class`, `/api/trials/<id>/paid`·`status`·`cancel`, `/api/trials/lookup` | 같은 IP + 스튜디오의 본인 확인 실패(없는 번호·번호 불일치, 성공은 세지 않음, 형식 오류 400도 제외) | 10번 | 10분 안에 10번 실패하면 이후 10분 동안 위 경로 전부 거절(맞는 번호도) |
| `POST /api/trials` | 같은 IP + 스튜디오의 저장된 체험 신청 | 10건 | 1시간 |
| `POST /api/register` | 같은 IP + 스튜디오의 저장된 등록 카드 | 20건 | 1시간 |
| `POST /api/renewals` | 같은 IP + 스튜디오의 저장된 재등록 요청 | 20건 | 1시간 |
| `GET /api/studios/search` | 같은 IP의 요청 | 30번 | 1분 |
| `POST /api/public/report` | 같은 IP + 스튜디오의 저장된 신고 | 3건 | 1시간 |
| `GET /api/auth/social/<provider>/callback` | 같은 IP의 요청(강사 로그인 여부와 무관). 넘으면 429 대신 `/?social=failed`로 넘김 | 20번 | 10분 |
| `POST /api/auth/login` | 같은 IP의 로그인 시도(성공도 셈). 로그인하려는 스튜디오의 유효한 기기 쿠키가 있는 요청은 IP 대신 그 기기 쿠키별로 따로 셈 | 30번 | 10분 |

프로세스 메모리 방식이라 서버를 재시작하면 초기화되고, 프로세스를 여러 개 띄우면 프로세스마다 따로 셉니다.

### 운영자 명령
강사가 개설 때 남긴 휴대폰과 공개 채널(없을 수 있음)로 본인임을 확인한 뒤 실행합니다. 관리 화면은 없습니다. 요청은 문의 화면(`/support`)에 적힌 이메일로 들어옵니다. 처리방침이 문의 메일을 답변 뒤 1년까지만 둔다고 약속하고 자동으로 지워지지 않으므로, 1년이 지난 메일은 메일함에서 직접 지웁니다.
```bash
cd backend
python manage.py list [--status PENDING|VERIFIED|SUSPENDED]   # 코드·이름·상태·로그인 이메일·강사 휴대폰·공개 채널(없으면 -)·개설일
python manage.py approve <코드>          # VERIFIED로 승인(정지된 스튜디오 복구도 같은 명령)
python manage.py suspend <코드>          # SUSPENDED로 공개 중지
python manage.py reset-password <코드>   # 임시 비밀번호를 한 번 출력하고, 기존 로그인은 모두 풀리며 소셜 계정 연결도 모두 끊김
python manage.py set-email <코드> <이메일>  # 로그인 이메일을 바꿈(개설 때 잘못 넣은 경우). 다른 스튜디오가 쓰는 이메일은 거절
python manage.py reports [<코드>]        # 기한 지난 신고를 먼저 지우고, 접수 시각·스튜디오 코드·처리 여부(처리 날짜 또는 미처리)·사유(최근 순)
python manage.py resolve-reports <코드>  # 실행 시점의 그 스튜디오 미처리 신고 전부에 처리 시각을 찍고 건수를 출력(`reports`로 읽은 직후에 실행)
python manage.py purge-reports           # 처리 90일 또는 접수 1년이 지난 신고를 지우고 건수를 출력(매일 실행용)
python manage.py purge                   # 매일 정리: 1년 지난 결제·출석 취소 이력 삭제, 90일 방치된 입금자명 비움, 기한 지난 신고 삭제, 체험일부터 1년 지난 체험 신청 삭제(되돌릴 수 없음). 건수만 출력
python manage.py delete-studio <코드> [--yes]  # 스튜디오와 그 데이터 전부 삭제. --yes 없이는 지울 건수만 표시. 되돌릴 수 없음, 데모는 거절
python manage.py backup <폴더> [--keep N]  # <폴더>/goyo-YYYYmmdd-HHMMSS.db(한국 시각)를 만들고 최근 N개(기본 14)만 남김
python manage.py restore <파일> [--yes]    # 백업 파일로 DB를 덮어씀. 서버를 멈춘 뒤 실행. --yes 없이는 덮어쓸 대상만 표시
python manage.py daily [--check]         # 켜 둔 채 매일 backup·purge(compose의 jobs 서비스), --check는 최근 성공 확인
```
없는 코드는 오류 메시지와 종료 코드 1이고, 데모 스튜디오는 `suspend`·`reset-password`를 거절합니다. 임시 비밀번호는 안전한 경로로 강사에게 전하고 설정 탭에서 바꾸게 안내하세요.

### 백업·복원
- `deploy` 프로필의 `jobs`가 매일 `/data/backups`에 백업합니다(「배포」). 그 밖의 실행 방식에서는 직접 걸어야 합니다.
- DB는 WAL 모드라 DB 파일 옆에 `-wal`·`-shm` 파일이 생깁니다. DB 파일 하나만 복사하면 최근 내용이 빠질 수 있으니 `backup` 명령을 씁니다. 서버를 켠 채 실행할 수 있습니다.
- `backup`은 사본을 `PRAGMA integrity_check`로 확인하고(실패하면 지우고 종료 코드 1) 권한 0600으로 남깁니다. DB 파일이 없거나 고요 스튜디오 DB가 아니면 아무것도 만들지 않고 종료 코드 1입니다.
- `restore`는 파일이 온전한 고요 스튜디오 DB이고 버전이 1 이상 현재 버전 이하인지 확인한 뒤, 지금 DB를 `<DB 경로>.before-restore`에 남기고(다음 복원 때 덮어씀) 덮어씁니다. 복원이 정상인 것을 확인하면 이 사본을 지웁니다(늦어도 14일 안). 다른 프로세스가 DB를 쓰는 중이면 덮어쓰지 않습니다. 옛 버전 파일은 이어서 마이그레이션하고, 그 마이그레이션이 실패하면 DB를 복원 전으로 되돌리고 이번 시도에서 생긴 `.pre-migration` 사본을 지웁니다.
- 복원하면 백업 뒤에 지운 기록, 삭제한 스튜디오, 바꾸기 전의 비밀번호가 되살아납니다. 복원한 뒤 `python manage.py purge`를 실행하고, 그 사이에 한 삭제와 비밀번호 재설정을 다시 합니다.
- WAL 모드는 네트워크 파일시스템에서 쓸 수 없으므로 DB는 로컬 디스크(볼륨)에 둡니다.
- `purge`·`delete-studio`가 「지웠지만 WAL 파일을 비우지 못했어요」를 내고 종료 코드 1로 끝나면 삭제는 반영됐지만 지운 값이 `-wal` 파일에 남아 있습니다. 서버가 한가할 때 `python manage.py purge`를 다시 실행합니다(삭제한 스튜디오는 `delete-studio`를 다시 실행해도 WAL을 비우지 않습니다).
- 지금 DB가 손상돼 `restore`가 실패하면 서버를 멈추고 `goyo.db`·`goyo.db-wal`·`goyo.db-shm`을 다른 곳으로 옮긴 뒤 다시 실행합니다.
- 백업 파일과 `.before-restore`·`.pre-migration-v<N>.<시각>` 사본에는 회원 정보뿐 아니라 비밀번호 해시, 신고 사유, 연결된 소셜 계정의 고유 ID가 그대로 들어 있습니다. 삭제한 스튜디오·정리한 기록도 그 전의 사본에는 남습니다. 개인정보 처리방침이 이 사본들과 서버 밖으로 옮긴 백업 사본을 14일 안에 지운다고 약속하므로, 확인을 마친 사본은 바로 지우고 밖으로 옮긴 사본도 14일이 지나면 지웁니다.
- `--keep`은 그 폴더의 `goyo-YYYYmmdd-HHMMSS.db` 파일만 지웁니다. 다른 곳으로 옮긴 사본, 그리고 백업이나 마이그레이션 도중 강제 종료되면 DB나 백업 폴더 옆에 남을 수 있는 `*.tmp*`(옆의 `-journal`·`-wal`·`-shm` 포함)는 운영자가 확인 뒤 지워야 합니다. 저장소 폴더 안에는 두지 않습니다.

Docker Compose에서는 다음과 같이 합니다.
```bash
docker compose exec app python manage.py backup /data/backups
docker compose cp app:/data/backups ~/goyo-backups    # 볼륨 밖, 저장소 밖에도 보관

docker compose stop app
docker compose run --rm app python manage.py restore /data/backups/goyo-YYYYmmdd-HHMMSS.db --yes
docker compose start app
```
밖에 둔 파일을 다시 넣어 복원할 때는 `docker compose cp <파일> app:/data/backups/` 뒤에 `docker compose exec -u root app chown goyo /data/backups/<파일 이름>`을 실행하고 서버를 멈춥니다.

### 스모크 검증
```bash
cd backend && python smoke.py
```
임시 DB를 쓰므로 `goyo.db`는 건드리지 않습니다. 항목별 PASS/FAIL을 출력하고 실패가 있으면 종료 코드 1을 반환합니다.

`main`에 올라가는 커밋과 모든 PR에서 GitHub Actions(`.github/workflows/ci.yml`)가 Python 문법 검증과 이 스모크, 그리고 `web/`의 빌드(테마 빌드, 타입 검사, 번들)와 `astryx doctor` 점검을 돌립니다. 또 Docker 이미지를 빌드해 컨테이너가 새 프런트를 내주는지 확인합니다.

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
| 스튜디오·인증 | `POST /api/studios`, `GET /api/studios/search?q=`, `GET /api/public/studio`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `GET /api/auth/session`(세션의 스튜디오 코드·이름, 로그인하지 않았으면 `null`), `POST /api/auth/password`, `POST /api/public/report` | 개설·검색·수강생용 공개 정보·로그인(세션 쿠키)·비밀번호 변경·스튜디오 신고 |
| 소셜 로그인 | `GET /api/auth/social`, `GET /api/auth/social/<provider>/start?intent=login\|link`, `GET /api/auth/social/<provider>/callback`, `POST /api/auth/social/<provider>/link`, `DELETE /api/auth/social/<provider>`, `GET/DELETE /api/auth/social/pending` | `provider`는 `kakao`·`naver`·`google`. 연결(`link`, 본문 `password`)·끊기는 강사 전용(데모 403)이고 연결 허가와 개설 대기 신원은 10분입니다. 제공자의 고유 ID로만 로그인시키며 이메일로 연결하지 않습니다. `POST /api/studios`에 `"social": true`를 보내면 대기 신원을 새 스튜디오에 연결합니다(비밀번호는 필수). `social`은 불리언만 받고(아니면 400), 대기 신원이 만료됐으면 400 `SOCIAL_EXPIRED`, 그 계정이 다른 스튜디오에 연결돼 있으면 409 `SOCIAL_TAKEN`입니다. 진행 중인 흐름은 브라우저마다 하나라 나중에 시작한 것만 이어집니다. 비밀번호를 바꾸거나 재설정하면 연결이 모두 끊깁니다. `callback`은 `?social=linked\|taken\|signup\|cancelled\|failed`가 붙은 화면이나 강사 화면으로 넘깁니다 |
| 기본/설정 | `GET/POST /api/studio`, `GET /api/dashboard`, `POST /api/reset` | 스튜디오 설정(`phone_public` 연락처 공개, `cash_receipt_enabled` 현금영수증 발급 관리(불리언, 기본 사용. 미사용이면 새 결제를 발급 대상으로 잡지 않고 할 일·미발급 건수를 비운다), `hold_guide` 홀딩 규칙 300자 포함, 입력 규칙은 아래)·온보딩·대시보드 집계(강사 전용), 데모 초기화(데모 한정) |
| 출석 | `POST /api/checkin`, `POST /api/attendance/<id>/class`, `POST /api/attendance/<id>/makeup`, `GET /api/attendance/roster?date=`, `POST /api/attendance/manual`, `DELETE /api/attendance/<id>`, `GET /api/history?month=&kind=`(`kind`는 `attendance`(기본)·`payments`·`trials`·`contacts`·`cancellations`이고 나머지는 `{month, kind, items}`로 주며 모르는 값은 400, 체험 줄에는 연락처·메모·입금자명·거절 사유를 싣지 않음) | 슬롯 매칭(±30분)·중복 방지·수업 변경·월별 기록. 이미 인정한 출석의 보강 인정은 409. 출석은 `member_id`+`phone_last4`가 맞을 때만 받고(`member_id` 없으면 400, 불일치 404), 같은 뒤 4자리 회원은 `/api/pass/lookup` 후보에서 고릅니다(출석 화면은 `include_trials: true`로 불러 오늘 확정된 체험자도 `kind: "trial"` 후보로 받고, 그 후보는 `POST /api/checkin/trial`(`trial_id`+`phone_last4`)로 출석합니다. 오늘 날짜의 `CONFIRMED` 신청만 `ATTENDED`로 바뀌고 이미 출석했으면 200, 확정 전이면 409, 그 밖은 404이며 회원 수강권·출석 기록은 건드리지 않습니다). 수업별 명단·강사 수동 출석·출석 취소(강사 로그인, 오늘 포함 최근 7일만, 취소하면 차감 복원) |
| 수업 시간표 | `GET/POST /api/classes`, `PUT/DELETE /api/classes/<id>`, `GET /api/schedule?month=YYYY-MM` | 매일/주 2·3회 반복 수업·휴강 예외일·월간 전개. 수정(`PUT`)은 보낸 필드만 바꾸고, 수업 시간(10~600분)·정원(1~1000)·체험비(0~1000만 원)가 숫자가 아니거나 범위 밖이면 만들기와 같이 400입니다. `PUT`의 `closed_dates`는 실제 `YYYY-MM-DD` 날짜를 쉼표로 이은 문자열이 아니면 400이고 아무것도 저장하지 않습니다. 만들기(`POST /api/classes`)는 잘못된 날짜를 버리고 나머지만 저장합니다. 앞으로의 날짜에 `REQUESTED`/`CONFIRMED` 체험 신청이 있으면 `start_time`·`weekdays`를 바꾸는 요청은 409(이름·휴강일 등 다른 필드는 저장) |
| 회원/등록 | `POST /api/register`(`product_id` 선택, 가격이 있으면 응답에 `payment_guide`, 같은 연락처의 회원이나 대기 카드가 있으면 409이고 본인 확인 실패로 셈), `POST /api/register/<id>/paid`(번호+연락처 본인 확인, 입금자명 기록), `GET/POST /api/members`, `PUT/DELETE /api/members/<id>`, `POST /api/members/<id>/pass/cancel`(`refund_amount` 0~9,999,999, 0보다 크면 `payment_method` 필수)·`pass/restore`(취소한 수강권만, 이용 중·만료·홀딩만 취소되고 나머지는 409), `POST /api/members/<id>/activate`, `POST /api/members/<id>/extend` | 회원 추가(`POST`)는 휴대폰 번호(아래 입력 규칙), `end_date`는 오늘 기준 5년 이내, 횟수권이면 선택 `remaining_count`(0~총 횟수)를 받습니다. 수정(`PUT`)은 이름 비움·휴대폰 번호가 아니면 400이고, 승인된 회원의 가장 최근 수강권에 `end_date`(시작일 이상 오늘+5년 이하)와 횟수권의 `remaining_count`(0~총 횟수, `used_count`로 환산)를 보낼 수 있으며(승인 대기 회원은 409), 하나라도 400이면 아무것도 저장하지 않습니다. 등록 카드·승인·홀딩(`pass_status`는 `ACTIVE`/`PAUSED`만, 해제하면 쉰 날수만큼 `end_date` 연장하고 응답에 `held_days`)·연장(`activate`·`extend`는 `product_id`+`payment_method` 필수, `payments`에 한 줄 기록) |
| 1회 체험 | `GET /api/trials/slots`, `POST /api/trials`, `POST /api/trials/<id>/paid`·`status`·`cancel`(신청 연락처 필요, 취소는 `REQUESTED`/`CONFIRMED`이고 수업 시작 전일 때만이며 입금한 건은 `REFUND_NEEDED`로 남음), `POST /api/trials/<id>/close`(`ATTENDED` 완료 건을 할 일 목록에서 내림, 상태는 그대로), `POST /api/trials/lookup`(연락처로 가장 최근 신청 조회, 수업일이 14일보다 오래된 건 제외), `POST /api/trials/<id>/decision`, `POST /api/trials/<id>/refunded`, `POST /api/trials/<id>/convert`, `DELETE /api/trials/<id>` | 정원 계산·입금 보고·수락/거절(환불 표기, 확정 전 신청의 `ATTENDED`·`NO_SHOW`는 409)·환불 완료·본 등록 전환(같은 연락처의 회원이 있으면 409). 로그인 없는 응답의 `booking`은 `id`·수업·날짜·시각·이름·상태·결제 상태·`expires_at`만 담고 연락처·메모·입금자명은 뺍니다. 강사가 대기 회원을 승인(`/api/members/<id>/activate`)할 때 같은 연락처의 `ATTENDED` 체험이 `CONVERTED`로 이어집니다(등록 카드 제출만으로는 바뀌지 않음). 입금 확인 요청이 없는 유료 신청은 신청 24시간 뒤 또는 수업 시작 중 이른 쪽에 `EXPIRED`로 바뀌어 자리를 비웁니다(별도 스케줄러 없이 위 경로를 부를 때 처리, 응답 `booking.expires_at`). 신청은 자리 목록과 같은 범위(오늘부터 14일)의 운영일이고 시작 전인 수업만 받으며 어긋나면 400. `memo`는 `health_agreed: true`일 때만 받습니다. 강사의 `DELETE /api/trials/<id>`는 끝난 신청만 지우고(대기·확정이거나 입금 보고·환불 필요인 건은 409, 다만 확정이고 체험일이 어제 이전이며 입금 보고·환불 필요가 아닌 건은 지울 수 있음, 없는 번호·다른 스튜디오는 404) 결제 줄은 남깁니다. 수업 삭제의 409 기준에는 이 예외가 없어, 지난 확정 건이 남은 수업은 그 신청을 먼저 지워야 합니다. `convert`는 결제 상태가 입금 보고·환불 필요이면 409입니다(입금 확인이나 환불을 먼저 마침). `GET /api/history?kind=trials`의 항목에 `id`가 실립니다 |
| 휴무일과 만료일 연장 | `GET /api/studio/closures/preview?date=`, `POST /api/studio/closures`(`date`, `extend`), `DELETE /api/studio/closures/<date>`(`?revert=1`) | 스튜디오 휴무일을 넣으며 그날 유효한 이용 중 수강권의 만료일을 하루 늘린다(홀딩·승인 대기·취소·남은 횟수 없는 횟수권 제외, 그날 수업이 없거나 30일 넘게 지난 날은 늘리지 않음, 같은 날은 한 번만). 지울 때 `revert=1`이면 그 뒤 만료일이 바뀌지 않은 수강권만 하루 되돌리고 나머지는 `skipped`로 이름을 알려 준다(강사 전용) |
| 소개 페이지 | `GET /api/public/about`, `GET /api/public/photos/<id>`(`?studio=<코드>`), `POST /api/studio/photos`(JPEG 600KB 이하, 로고 `kind=LOGO`는 PNG도, 응답의 `photos.logo`), `DELETE /api/studio/photos/<id>` | 스튜디오·강사 소개, 사진, 활성 수강권·요금 `products`(공개 조회는 로그인 불필요, 올리기·삭제는 강사 전용·데모 제외) |
| 내 수강권 | `POST /api/pass/lookup`(`/<코드>/pass`) | 로그인 없음. 뒤 4자리로 후보 이름만, `member_id`까지 오면 수강권·상태·재등록 대기. 응답은 화면에 쓰는 값만 싣는다(연락처·메모·입금자명 없음). 차감·기록 없음 |
| 수강권 상품 | `GET /api/public/products` | 활성 상품 목록(로그인 불필요). 강사용 전체 목록은 `GET /api/dashboard`의 `products` |
| 수강권 관리 | `POST /api/products`, `PUT /api/products/<id>`, `DELETE /api/products/<id>` | 강사 전용. 이름 1~20자(스튜디오 안에서 유일)·유형·횟수/주당 횟수·기간 1~730일·가격 1,000~10,000,000원, 스튜디오당 20개까지. 삭제해도 접수된 재등록 요청은 복사된 값으로 승인됨 |
| 결제·현금영수증 | `GET /api/payments/summary?month=YYYY-MM`(받은 돈 합계·수단별·종류별과 지금 확인 대기 중인 금액, 환불은 음수), `POST /api/payments/<id>/cash-receipt-issued` | 강사 전용. 승인·전환·체험비가 `payments`에 남고, 10만 원 이상 계좌이체·현금은 발급 완료 전까지 `GET /api/dashboard`의 `cash_receipts`에 나옴 |
| 재등록 | `POST /api/renewals`(`product_id`만 받음), `POST /api/renewals/<id>/approve`, `POST /api/renewals/<id>/reject`(`note` 필수, `refund_needed` 불리언), `POST /api/renewals/<id>/refunded` | 입금 확인 요청·승인(10만 원 이상 현금영수증 배지)·반려와 환불 완료 |
| 문구 템플릿 | `GET/POST /api/templates`, `PUT/DELETE /api/templates/<id>`, `POST /api/templates/<id>/reset`, `POST /api/contact` | 기본 12종(등록 승인 `REGISTER_DONE`·재등록 반려 `RENEWAL_REJECT` 포함) + 커스텀 템플릿·원복·발송 기록 |

- 모든 `/api/*` 요청은 `X-Studio-Code: <코드>` 헤더로 스튜디오를 지정합니다(개설·검색·로그인·로그아웃과 소셜 로그인의 목록·`start`·`callback`·`pending` 제외). 강사 전용 엔드포인트는 해당 스튜디오 로그인 세션이 없으면 401 `{"error", "code": "AUTH_REQUIRED"}`이며 데모 스튜디오는 로그인 없이 허용됩니다. 다른 스튜디오의 id로 접근하면 404입니다.
- 로그인 없이 부르는 `POST /api/checkin`, `POST /api/attendance/<id>/class`, `POST /api/renewals`는 본문의 `member_id`를 같은 본문의 `phone_last4`가 그 회원과 일치할 때만 받고(불일치 404), 응답의 회원 객체에 전화번호·메모·비상 연락처를 넣지 않습니다. 
- 입력 규칙: 회원·등록 카드·체험 신청의 연락처는 휴대폰 번호(`+82 10-…`도 받음)만 받아 숫자만 저장하고(`01012345678`), 중복·본인 확인 비교도 같은 형식으로 합니다. 보이지 않는 서식 문자(제로 너비 공백·방향 제어 등, 결합 이모지용 U+200D만 제외)는 거절하지 않고 저장 전에 지웁니다. 이름·입금자명은 줄바꿈 없이 1~30자, 메모는 300자, 등록 카드의 비상 연락처의 관계는 20자 이하, 번호는 전화번호(숫자 9~11자리, 유선 포함, 빈 값 허용)이며 넘거나 틀리면 자르지 않고 400과 어느 항목이 틀렸는지 알려 줍니다. `class_id`는 정수 또는 `null`, `class_id_explicit`는 불리언만 받습니다. 등록 카드 연락처에 글자가 섞이면(숫자·공백·`()+.-` 외) 400입니다. 스튜디오 개설에서 강사 호칭을 빈 값으로 보내면 400이고(안 보내면 `원장님`), 안내 문구(`msg_soft`·`msg_plain`)는 빈 값으로 저장할 수 없습니다. 본문이 JSON 객체가 아니거나 없는 경로·허용하지 않는 메서드·서버 오류는 `/api/` 아래에서 모두 `{"error": "한국어 메시지"}` JSON입니다. 형식 오류 400은 본인 확인 실패로 세지 않습니다.
- 강사 입력 규칙(`POST /api/studio`·`/api/studios`, 보내지 않은 항목은 그대로 두고 틀리면 저장 없이 400): 스튜디오 이름 1~60자, 강사 호칭 1~30자(빈 값 불가), 종목 60자, 위치·주차·복장 안내 500자, 연장 기준 안내 300자, 은행 20자, 예금주 30자, 안내 문구(`msg_soft`·`msg_plain`) 1~1000자. 대표 연락처는 `0`으로 시작하는 9~11자리(`+82`는 국내 형식으로)로 숫자만, 계좌번호는 7~16자리로 숫자만 저장하며 비워 둘 수 있습니다. 카카오페이 링크는 비우거나 `https://qr.kakaopay.com/`·`https://link.kakaopay.com/`으로 시작해야 합니다. 임박 기준 일수 0~60, 임박 기준 횟수 0~50, 유예 일수 0~365는 정수만 받고, 토스 버튼·연락처 공개는 불리언만, 휴무일은 `YYYY-MM-DD`를 쉼표로 이어 보냅니다(틀린 항목이 있으면 400). 수업명 1~40자, 템플릿 제목 1~40자·본문 1~1000자·말투 `soft`/`plain`, 연락 기록 `channel`은 `SMS`/`SHARE`/`COPY`, `month`는 실제 `YYYY-MM`입니다.
- 로그인은 이메일 기준 5회 실패 시 5분 잠금(429, IP를 바꿔도 같음)이며, 비밀번호가 맞은 브라우저는 기기 쿠키(`goyo_dev_<스튜디오 id>`, 180일, 비밀번호가 바뀌면 무효)로 자기만의 카운터를 써서 이메일을 아는 다른 사람의 실패에 막히지 않습니다. 또한 계좌 변경·비밀번호 변경의 현재 비밀번호 실패도 같은 횟수에 더해지며 잠긴 동안 두 경로도 429입니다. 송금 받는 곳(은행·계좌·예금주·계좌 안내·카카오페이 링크)이 바뀌는 `POST /api/studio`는 본문의 `current_password`가 없거나 틀리면 403 `PASSWORD_REQUIRED`이고 계좌번호가 있으면 예금주가 필수입니다. 개설은 IP당 시간당 5건(429, 이메일 중복으로 거절된 시도도 셈)이며 프로세스 메모리로 관리합니다.

## 배포 메모 (v5 참고)
- 도메인은 `goyostudio.kr`입니다. 스튜디오 주소는 `https://goyostudio.kr/<스튜디오 코드>/` 형태입니다(`docs/04_launch_readiness.md` 3.6). 예전 `/?mode=…&studio=…` 주소도 열리며 앱이 새 주소로 바꿉니다.
- `.kr`은 브라우저가 HTTPS를 강제하지 않으므로 배포할 때 HTTP 요청을 HTTPS로 넘기도록 설정합니다.

# 05. 프런트엔드 이전: 브랜드 정의와 Astryx

2026-12-23 결정. 지금의 `frontend/`(빌드 없는 HTML·CSS·JS)를 React + Astryx 앱으로 옮기고, 그 과정에서 로고·색·글꼴을 정한다. "빌드 도구 없이 정적 서빙"은 MVP 단계의 규칙이었고 이 작업부터 적용하지 않는다.

출시 시기는 급하지 않다(한 달 안이면 된다). 그래서 화면을 나눠 출시하지 않고 전부 옮긴 뒤 한 번에 바꾼다. 옮기는 동안 `main`의 서비스는 지금 프런트를 그대로 쓴다.

**지금 상태(2026-12-23):** 모든 화면을 옮겼고 전환(M4)의 코드가 들어갔다. Flask는 `web/dist`를 내주고 `frontend/`는 지웠다. 아래에서 "지금"이라고 적은 `frontend/`의 설명은 옮기기 전의 기록이다. 이미지 빌드와 컨테이너가 새 앱을 내주는지는 CI의 `image` 작업이 확인한다. 아직 하지 못한 것은 6장의 실기기 확인이다.

## 0. 결정한 것

| 항목 | 결정 |
|---|---|
| 브랜드 방향 | 지금의 차분한 세이지 톤을 다듬는다. 새 색을 더하지 않는다. |
| UI 라이브러리 | Astryx 0.7.36 (`@astryxdesign/core`, `theme-neutral`, `cli`). 세 패키지 버전을 똑같이 고정한다. |
| 앱 위치 | 저장소의 `web/` (Vite + React 19 + TypeScript). 의존성은 `web/package.json`에 두고 홈 폴더 설치본에 기대지 않는다. |
| 스타일 | Astryx의 Plain CSS 경로. StyleX 컴파일러와 Tailwind는 쓰지 않는다. 모양은 `goyo` 테마에서 바꾸고 화면마다 덮어쓰지 않는다. |
| 주소 | `/<코드>/<화면>`(화면: 없으면 출석, `trial`, `register`, `about`, `pass`, `admin`; 강사 탭은 `?tab=…`). 2026-12-23에 이 형태로 바꿨다(`docs/04_launch_readiness.md` 3.6). 옛 `/?mode=…&studio=…&tab=…`도 읽어서 새 주소로 바꿔 준다. |
| 라우터 | 라이브러리를 넣지 않는다. 쿼리를 읽고 쓰는 훅 하나로 처리하고, 화면 전환은 `pushState`로 남겨 뒤로 가기가 되게 한다. |
| QR | `frontend/qr.js`의 인코더를 모듈로 옮겨 그대로 쓴다. 새 의존성을 넣지 않는다. |
| 백엔드 | API는 바꾸지 않는다. 바뀌는 것은 Flask가 내주는 정적 폴더뿐이다. |
| 전환 | 모든 화면을 옮긴 뒤 한 번에 한다(M4). 그 전까지 Flask는 `frontend/`를 내준다. 전환 뒤에는 `web/dist`를 내주고 `frontend/`는 없다. |

## 1. 브랜드

시안은 브랜드 보드에 있다(로고 후보 3개, 색, 글꼴, 부품, 화면 두 장).

로고는 **A안 수면**으로 정했다(2026-12-23). 원 안의 아래쪽이 잔잔한 물처럼 차 있는 모양이다. 도형은 sage-600 한 색이고, 로고 글자 "고요"는 본문 글자색, "스튜디오"는 보조 글자색이다. 화면의 머리줄에는 도형과 "고요"를 가로 한 줄로 놓는다(`web/src/assets/logo-goyo.svg`). "스튜디오"까지 있는 가로형 로고와 글자만 있는 로고, 앱 아이콘의 원본은 `docs/brand/`에 둔다(`logo-lockup.svg`, `logo-wordmark.svg`, `app-icon.svg`). 화면 밖에서 쓸 때(인쇄물, 소개 자료) 여기서 가져간다. 기준 도형은 `viewBox="0 0 64 64"`에서 반지름 26·선 굵기 4의 원과 `M7.26 40 A26 26 0 0 0 56.74 40 Z`로 채운 아랫부분이다. 앱 아이콘은 sage-600 바탕의 둥근 사각형에 흰 도형을 얹는다.

### 색

세이지 한 가지 색의 열 단계와 상태색 네 쌍만 쓴다.

| 이름 | 값 | 쓰임 |
|---|---|---|
| sage-50 … 900 | `#f1f5f3` `#e2eae6` `#c7d5ce` `#a2b7ad` `#7d978b` `#5f7a6e` `#4c655a` `#3d5148` `#2e3d37` `#212c27` | 600이 기본(버튼·링크). 500은 지금 쓰는 색 |
| 바탕 / 카드 / 선 | `#f6f7f5` / `#ffffff` / `#e3e6e2` | |
| 글자 / 보조 글자 | `#1f2422` / `#5f6863` | 보조 글자도 바탕 위 대비 4.5 이상 |
| 정상 | `#1f6f43` on `#e7f4ec` | 출석 완료 |
| 임박 | `#8a5a00` on `#fff6e0` | 만료 임박, 남은 횟수 적음 |
| 만료 후 방문 | `#b42318` on `#fdecec` | `OVERDUE_VISIT`. 차단이 아니라 안내다 |
| 안내 | `#255a7c` on `#eef4f8` | |

- 기본색을 500에서 600으로 올린 까닭: 흰 글자와의 대비가 4.7에서 6.3으로 올라간다.
- 상태는 색만으로 알리지 않는다. 언제나 글자가 같이 붙는다.
- 다크 모드는 만들지 않는다(`mode="light"` 고정).

### 글꼴

- **Pretendard**: 화면의 모든 글자. 저장소에 실어 직접 내준다(SIL OFL). 외부 CDN에서 받지 않는다.
- **고운바탕**: 로고 글자 "고요"에만 쓴다(Bold). 글꼴 파일은 싣지 않고 윤곽선 SVG로 굳혀 넣는다. 아랫줄 "스튜디오"는 Pretendard Medium을 자간 0.28em으로 놓고 같이 윤곽선으로 굳힌다. 소개 페이지 제목은 Pretendard 그대로다. 고운바탕을 웹폰트로 실으면 QR로 들어오는 화면의 무게가 늘기 때문이다.
- 본문 17px(지금 16px), 보조 15px, 제목 28px, 소제목 20px. 숫자는 고정폭(`tabular-nums`).

### 모양

- 간격은 4의 배수. 카드 모서리 16, 버튼·입력 모서리 14.
- 그림자 대신 얇은 선으로 나눈다.
- 누르는 곳은 높이 44 이상, 주요 버튼은 52.
- 한 화면에 주요 버튼 하나.

이 값들은 `web/src/themes/goyo/goyoTheme.ts`의 `defineTheme`에 `tokens`로 직접 적는다(`extends: neutralTheme`). 세이지 열 단계 가운데 테마에는 부품이 실제로 쓰는 단계만 넣고, 나머지는 쓸 곳이 생길 때 더한다.

## 2. 구조

```
web/
  package.json, package-lock.json, vite.config.ts, tsconfig.json, index.html
  src/
    main.tsx            globals.css를 첫 줄에서 import (레이어 순서)
    globals.css         reset.css, astryx.css, Pretendard
    astryx-themes.ts    `astryx theme add goyo`가 만든다. 손으로 고치지 않는다
    themes/goyo/        goyoTheme.ts, goyoTheme.doc.mjs
    lib/                api.ts, route.ts, storage.ts, format.ts, qr.ts, templates.ts
    student/            출석, 체험, 등록, 소개, 내 수강권
    instructor/         할 일, 시간표, 회원, 메시지, 기록, 설정
    shared/             로고, 송금 안내, 위저드 엔진, 신고 푸터
```

- **개발:** `web/`에서 `npm run dev`. Vite가 `/api`를 Flask 개발 서버로 넘긴다.
- **빌드:** `npm run build` → `web/dist`. 테마 빌드(`astryx theme build`)가 먼저 돈다.
- **서빙(M4부터):** Flask의 정적 폴더를 `web/dist`로 바꾼다. `/`는 `index.html`을 내준다. 해시가 붙은 `/assets/*`는 1년 캐시(`immutable`), `index.html`과 그 밖의 파일은 매번 확인(`no-cache`)한다. `web/dist`가 없으면 `/`는 빌드하라는 안내와 함께 503을 낸다.
- **컨테이너(M4):** `Dockerfile`에 node 빌드 단계를 더하고 `web/dist`만 최종 이미지로 복사한다. 최종 이미지에 node는 없다. worker 한 개 규칙은 그대로다.
- **CI:** `web/`에서 `npm ci`, `npm run build`(테마 빌드와 `tsc --noEmit` 포함), 생성 파일이 커밋된 것과 같은지 확인, `astryx doctor`, `astryx doctor --built .`. 지금의 문법 검증과 스모크는 그대로 돈다.

## 3. 지켜야 하는 것

옮기면서 바뀌면 안 되는 동작이다. 화면마다 리뷰에서 확인한다.

1. **주소:** `mode` 값 `qr|trial|register|about|pass|admin`, 모르는 값은 `qr`. `tab` 값 `care|schedule|members|message|history|settings`. `studio`가 없으면 홈(로그인한 운영자가 직접 열면 관리 화면). `/terms`·`/privacy`·`/support`(이용약관·개인정보 처리방침·문의)는 스튜디오 코드 없이 열리고 앱의 화면 전환 밖에서 그린다. 대문자나 끝 슬래시가 붙은 주소는 `/terms`·`/privacy`·`/support`로 301. 화면 안의 약관 링크는 새 탭으로 연다.
2. **요청:** 스튜디오가 정해지면 모든 API 요청에 `X-Studio-Code`를 붙인다. `401 AUTH_REQUIRED`면 로그인 화면으로 간다. 400은 해당 입력 아래에, 그 밖의 오류는 토스트로 보인다.
3. **저장 키:** `goyo_recent_studios`, `goyo_trial:<코드>`, `goyo_register:<코드>`, `goyo_last_member:<코드>`, `goyo_qr_opened:<코드>`. 이름과 값의 모양을 바꾸지 않는다. 소셜 계정 연결 중에는 `sessionStorage`에 `goyo_social_linking`(제공자 이름)을 잠깐 둔다. 이미 방문한 수강생의 상태가 이어져야 한다.
4. **데모:** `goyo-jeju`는 강사 인증 없이 들어가고, 배너를 띄우고, 출석 요청에 `debug_time`을 붙일 수 있다.
5. **입력 검사:** 위저드 단계마다 있던 검사(이메일, 스튜디오 코드, 휴대폰 번호, 숫자 범위)를 그대로 옮긴다. 서버 검사가 기준이고 프런트 검사는 그보다 느슨해지지 않는다.
6. **중복 방지:** 승인·출석·환불 같은 버튼은 응답이 올 때까지 다시 눌리지 않는다.
7. **밖으로 나가는 링크:** `sms:`, `tel:`, `supertoss://send`, 카카오페이 주소, Web Share, 클립보드 복사, 인쇄(`window.print()`).
8. **사진:** 올리기 전에 브라우저에서 줄인다(스튜디오 사진은 긴 변 1024px JPEG). 서버 본문 제한은 2MB다.
9. **이스케이프:** 지금은 `esc()`가 한다. React에서는 JSX가 하므로 `dangerouslySetInnerHTML`을 쓰지 않는다. QR SVG만 예외이고, 그 입력은 우리가 만든 링크뿐이다.
10. **부가 정보 숨기기:** 운영자 화면의 부가 정보와 설명은 이름이나 제목 옆 ⓘ(`web/src/instructor/DetailTip.tsx`)에 둔다. 버튼을 누르기 전에 봐야 하는 금액, 회원과 다른 입금자명, 기한, 상태, 통증·주의 메모, 되돌리기 어려운 결과는 숨기지 않는다.

옛 키 정리: 옛 `init()`은 스튜디오 코드 없는 키(`goyo_last_member`, `goyo_trial`)를 지웠다. 멀티 스튜디오(v4.1) 이전 형식의 키이고 이름과 전화 뒤 4자리가 남아 있을 수 있어, 새 앱도 시작할 때 이 두 키를 지운다(`web/src/main.tsx`). 이 두 키는 지금 `…:<코드>` 형식으로만 쓴다(`goyo_recent_studios`는 원래 코드가 붙지 않으며 지우지 않는다). 홈이 운영자의 입구가 되면서(2026-12-29) 마지막 스튜디오로 가는 자동 이동을 없앴고, 쓰지 않는 `goyo_last_studio`도 함께 지운다.

## 4. 화면 대응

| 옮기기 전 (`frontend/app.js`) | 새 화면 | 주로 쓰는 Astryx 부품 |
|---|---|---|
| `renderHomeView` | 홈: 운영자의 입구(개설·로그인·데모), 수강생용 스튜디오 찾기 대화상자 | `Button`, `List`/`Item`, `Dialog`, `TextInput` |
| `renderLoginView` | 강사 로그인 | `FormLayout`, `TextInput`, `Button` |
| `renderQrView` | 출석 | 숫자 키패드(`Button` 격자), `SelectableCard`, `Banner` |
| `renderPassView`, `renderRenewalSection` | 내 수강권, 재등록 | `Card`, `ProgressBar`, `Token`, `RadioList` |
| `renderTrialView` | 체험 신청 | `SelectableCard`, `FormLayout`, `CheckboxInput` |
| `renderRegisterView` | 수강 등록 | `FormLayout`, `RadioList`, `CheckboxList` |
| `renderAboutView` | 스튜디오 소개 | `AspectRatio`, `List`, `Button` |
| `renderPaymentButtons` | 송금 안내 | `Card`, `Button` |
| `renderCareTab` 외 | 할 일 | `List`/`Item`, `Banner`, `AlertDialog` |
| `renderScheduleTab` | 시간표 | `List`, `Switch`, `DateInput` |
| `renderMembersTab` | 회원 | `List`/`Item`, `Token`, `SegmentedControl`, `BottomSheet` |
| `renderMessageTab` | 메시지 | `CheckboxList`, `Selector`, `TextArea` |
| `historyTabHtml` | 기록 | `TabList`, `Table`, `MetadataList` |
| `renderSettingsTab` 외 | 설정 | `Section`, `FormLayout`, `Switch` |
| `openFlow`, `buildFlow`, `flowHtml` | 한 화면 한 질문 위저드 | `form-wizard` 템플릿, `Stepper`, `BottomSheet` |
| `renderModal` | 대화상자 | `Dialog`, `AlertDialog`, `BottomSheet` |
| `toast()` | 토스트 | `useToast` |
| `confirm()` 12곳 | 확인 대화상자 | `AlertDialog` |

- 강사 화면의 틀은 `AppShell`이다. 768px 이상은 왼쪽 메뉴(`SideNav`), 그보다 좁으면 아래 탭이다. Astryx에 아래 탭 부품은 없으므로 `Layout`의 `footer`에 `TabList`를 넣어 만든다.
- 아래 탭은 다섯 개로 줄이고 설정은 머리줄 오른쪽으로 옮긴다. `?tab=settings` 주소는 그대로 동작한다.
- 도움말(`?tab=help`)은 설정과 같은 자리(좁으면 머리줄, 넓으면 왼쪽 메뉴 맨 아래)에서 열고, 보던 탭의 설명부터 보여 준다. 버튼 이름이나 동작을 바꾸면 `web/src/instructor/helpContent.ts`의 설명도 함께 고친다.
- 수강생 화면은 한 열이다. 설계 기준은 지금처럼 420px 모바일이고, 넓은 화면에서도 열의 폭은 640을 넘지 않는다.
- 부품의 속성은 쓰기 전에 `npx astryx component <이름>`으로 읽는다. 속성을 짐작해서 쓰지 않는다.

## 5. 순서

단계마다 브랜치와 PR을 따로 만들고 `AGENTS.md` 8장대로 리뷰를 받는다. API 호출부를 옮기는 PR에는 계약 점검을, 로그인·세션·저장소를 다루는 PR에는 개인정보 점검을 붙인다.

| 단계 | 내용 | 끝난 것으로 보는 조건 |
|---|---|---|
| M0 뼈대 | `web/` 만들기, 의존성 설치, `goyo` 테마, 한국어 문구, 틀(수강생·강사), `lib/api`·`route`·`storage`, CI, `AGENTS.md` 3·4·5·6장 고치기 | `npm run build`와 `astryx doctor --built .` 통과. 버튼이 세이지색으로 보이고 padding이 0이 아니다. 기존 스모크 134건 그대로 통과 |
| M1 브랜드 | 로고 확정본 SVG, 파비콘·앱 아이콘, 테마 값 조정, 공통 부품(송금 안내, 상태 표시, 신고 푸터) | 브랜드 보드와 화면의 색·글꼴·모서리가 같다 |
| M2 수강생 | 홈, 출석, 내 수강권·재등록, 체험, 등록, 소개 | 3장의 항목을 화면마다 확인. 데모 스튜디오에서 출석→재등록 요청까지 된다 |
| M3 강사 | 로그인, 스튜디오 만들기, 할 일, 시간표, 회원, 메시지, 기록, 설정, 위저드 4종 | 스모크가 다루는 흐름을 화면에서 끝까지 해 본다 |
| M4 전환 | Flask 정적 폴더 변경, `Dockerfile` 빌드 단계, `frontend/` 삭제, README·문서 정리 | `docker compose up --build` 뒤 `/`가 새 앱. 실기기 확인(아래 6장) |

### M0에서 뒤로 넘긴 것

M0의 틀에는 아직 없고, 해당 화면을 만드는 단계에서 넣는다.

| 넣을 단계 | 내용 |
|---|---|
| M2 | 스튜디오를 고를 때 소개글이 없으면 출석 화면으로 보내는 분기 |
| M2 | 데모 배너 |
| M2 | 스튜디오 조회에 실패했을 때 방문 기록에 홈이 두 번 쌓이는 것 |
| M3 | 401 `AUTH_REQUIRED`를 받으면 로그인 화면으로 이동 |
| M3 | 홈의 "스튜디오 만들기", "강사 로그인" |
| M3 | 수강생 화면 머리줄의 "강사" 버튼(로그인했거나 데모일 때만 보인다) |
| M3 | 강사 화면을 벗어났다 돌아올 때 마지막으로 보던 탭 기억하기 |
| M3 | 모든 강사 탭 위에 붙는 스튜디오 상태 안내(`STUDIO_STATUS_NOTES`) |
| M3 | 강사 화면의 오류 안내를 둘로 나누기: 화면 코드를 받지 못한 경우와 화면 안에서 난 오류. 안내 화면에 홈으로 가는 길 두기 |

## 6. 위험과 확인할 것

1. **오래된 브라우저에서는 고요 테마가 빠진다.** 빌드된 테마는 색·크기·글꼴을 `@scope` 안에 넣는다. `light-dark()`는 Vite가 빌드할 때 풀어 주므로(결과물에 0번) 제약이 아니고, `@scope`는 그대로 남는다(결과물에 5곳). `@scope`를 모르는 브라우저는 그 블록을 통째로 버린다. 해당하는 것은 iOS 17.3 이하(아이폰 8·X는 iOS 16에서 멈춘다)와 Chromium 117 이하 엔진이다. 갤럭시의 기본 브라우저(삼성 인터넷)가 어느 버전부터 되는지는 확인하지 못했다.
   - M0에서 잰 것(최신 Chrome에서 `@scope` 블록만 지운 흉내): 화면은 무너지지 않고 눌러서 동작한다. 다만 Astryx 기본 모양이 된다. 주요 버튼이 파랑(`rgb(0,100,224)`)에 높이 36, 본문 14px 시스템 글꼴, 탭 높이 32다. 글자 대비는 4.5 이상을 지킨다.
   - 곧 "쓸 수는 있지만 고요의 모양이 아니고 누르는 곳이 작다"가 이 브라우저들의 결과다. 수강생은 처음 보는 기기로 QR을 찍으므로 수강생 화면에서 가장 아프다.
   - 실제 구형 기기로는 확인하지 못했다. M2에서 출석 키패드가 생기면 같은 흉내로 다시 재고, M4에서 실기기로 본다.
2. **첫 화면 무게.** M0의 홈 화면 기준으로 JS가 gzip 280KB(강사 틀을 따로 불러오게 나눈 뒤), CSS가 gzip 70KB다. CSS는 부품을 가리지 않는 파일 하나다. JS는 `react-dom`이 약 5분의 1이고 3분의 2가 `@astryxdesign/core`다. 트리셰이킹은 되지만(부품이 `Button` 하나면 gzip 132KB) 부품 하나에도 공용 코드(레이어, 메시지 형식)가 따라와 바닥값이 높다. 글꼴은 쓰는 글자 조각만 받는다.
   - 해시가 붙은 파일은 M4에서 오래 캐시하게 내준다. 두 번째 방문부터는 다시 받지 않는다.
   - M2에서 다시 잰 값: 수강생 화면을 모두 넣은 뒤 출석 화면의 첫 전송은 JS gzip 308KB, CSS gzip 72KB다. 체험·등록·소개는 들어갈 때 따로 받는다(체험은 공용 코드까지 약 50KB, 등록은 약 6KB).
   - M3 첫 덩어리(로그인·스튜디오 만들기·시간표) 뒤에 잰 값: 첫 묶음 JS는 gzip 315KB다(M2 마지막 커밋에서 다시 재면 306KB. 위의 308KB는 M2 도중에 잰 값이다). 화면이 뜬 직후 받는 공용 조각(토스트 등)까지 더하면 350KB(M2 끝 342KB), CSS는 72KB다.
     - 늘어난 것 가운데 새 모듈은 Astryx의 날짜 계산(`utils/plainDate.js`와 그 문구)이다. 첫 묶음의 `InternationalizationProvider`가 이미 이 모듈을 쓰고 있어, 강사 화면의 날짜 입력이 더 쓰는 함수까지 첫 묶음에 담긴다. 날짜·시간 입력 부품 자체는 들어 있지 않다.
     - 머리줄 로고 글자(약 2.5KB)는 따로 받지 않고 첫 묶음에 함께 담긴다.
     - 강사 화면은 들어갈 때 따로 받는다: 화면 묶음 26KB, 위저드(날짜·시간 입력 포함) 81KB.
   - 중급 안드로이드 기기에서 QR을 찍은 뒤 화면이 뜰 때까지의 시간은 아직 재지 못했다. M4의 실기기 확인에서 본다.
3. **팝오버 위치.** iOS 26, Chrome 125보다 오래된 브라우저에서는 드롭다운·날짜 팝오버가 누른 자리 옆에 뜨지 않는다. 수강생 화면에는 그런 부품을 쓰지 않는다(`RadioList`, `SelectableCard`, 네이티브 날짜 입력).
4. **카카오톡·인스타그램 안의 브라우저.** 확인된 것이 없다. M4에서 실기기로 본다.
5. **`astryx.css`와 우리 CSS의 순서.** 레이어 밖의 CSS는 부품 스타일을 이긴다. `frontend/styles.css`를 가져오지 않는다.
6. **한국어 문구.** `ko-KR` 카탈로그는 710개 중 708개가 있다. 날짜 입력의 기본 안내 문구가 번역되는지는 화면에서 확인한다.

## 7. 하지 않는 것

- 상태 관리 라이브러리, 라우터, 폼 라이브러리, 아이콘 패키지를 미리 넣지 않는다. 필요가 확인된 뒤에 하나씩 넣는다.
- 프런트 단위 테스트 틀을 새로 들이지 않는다. 검증은 타입 검사, 빌드, `astryx doctor`, 기존 통합 스모크, 화면에서 해 보는 확인이다.
- API와 DB를 이 작업에서 바꾸지 않는다. 이메일 로그인·소셜 로그인·주소 형식(`goyostudio.kr/<코드>/`)은 `docs/04_launch_readiness.md`의 일이고, 새 프런트가 자리 잡은 뒤에 그 위에 얹는다.
- 화면의 흐름을 새로 설계하지 않는다. 같은 흐름을 더 간결하게 그린다. 흐름을 바꾸고 싶은 곳은 따로 적어 두고 묻는다.

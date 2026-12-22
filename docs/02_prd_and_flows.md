# 02. 최종 기능 명세서 및 판정 로직 (PRD & Flows)

## 0. 스튜디오 개설 · 로그인 · 선택
- **개설:** 첫 화면에서 누구나 이름·코드·로그인 이메일·비밀번호(8자 이상)로 개설한다(`POST /api/studios`). 이메일 하나에 스튜디오 하나다. 코드는 `^[a-z0-9-]{3,30}$`, 중복·예약어 불가, 개설 후 변경 불가(인쇄된 QR 보호). 기본 안내 문구 템플릿 20개가 생성되고 바로 로그인 상태가 되어 위자드가 열린다.
- **강사 로그인:** 이메일 + 비밀번호, Flask 서명 세션 쿠키. 스튜디오 코드는 주소·QR용이고 로그인에는 쓰지 않는다. 이메일 기준 5회 실패 시 5분 잠금(로그인한 적 있는 브라우저는 기기 쿠키로 따로 센다, `04_launch_readiness.md` 3.4). 비밀번호 분실은 운영자가 재설정한다(README).
- **수강생의 스튜디오 선택:** `?studio=` → 기기에 기억된 마지막 스튜디오 → 첫 화면(이름 검색·최근 방문·데모) 순. 모든 API는 `X-Studio-Code` 헤더로 스튜디오를 구분하고, 수강생 화면은 `GET /api/public/studio`의 공개 정보만 쓴다.
- **화면 권한 구분:** 상단 `[강사]` 탭은 이 스튜디오에 로그인한 강사(데모는 누구나)에게만 보인다. 수강생은 `[출석][체험][등록]`만 보고, 출석 화면 하단의 `강사 로그인`으로 진입한다.
- **QR 생성·표시:** 강사 설정 탭(출석)·시간표 탭(체험)·회원 탭(등록)의 링크 카드에서 브라우저 안에서 QR을 생성한다(외부 서비스 호출 없음). `[크게 보기]` 전체 화면 표시와 `[인쇄]`(포스터만 출력)를 지원한다.
- **데모:** `goyo-jeju`는 로그인 없는 공개 체험용이며 매일 샘플 데이터로 다시 채워진다. 출석 시각 시뮬레이션(`debug_time`)과 초기화는 데모에서만 동작한다.
- **격리:** id로 접근하는 모든 강사 기능은 해당 스튜디오 소유가 아니면 404를 반환한다.

- **소개 페이지:** `/?mode=about&studio=<코드>`는 로그인 없이 보이는 공유용 대표 링크다. 프로필 사진·이름·한 줄 소개·종목 → 스튜디오 사진(최대 5장) → 스튜디오 소개글 → 강사 소개글 → 주간 수업 시간표(체험을 받는 수업만 `체험 가능` 배지·체험비) → 위치·주차·복장 안내(`studio_guide`) → 외부 링크(`https://`만) → `[1회 체험 신청]` 순이며, 비어 있는 구역은 생략하고 체험 가능한 수업이 없으면 "지금은 체험 신청을 받지 않아요"를 보여 준다. 상단 탭에는 없고, 체험·등록 화면 맨 위 `스튜디오 소개 보기`와 출석 화면의 `스튜디오 소개`로 들어온다. 검색·최근 방문은 출석 화면으로 간다.
- **소개 관리(강사 설정 탭):** 링크 카드(QR·미리보기·복사·공유), 글·링크 6개 항목(한 단계 위자드), 프로필 1장·스튜디오 사진 5장(브라우저에서 줄여 JPEG로 업로드: 프로필 640px, 스튜디오 1280px, 600KB 이하). 데모는 글만 고칠 수 있고 사진·링크는 403이다.
- **소개 API:** `GET /api/public/about`, `GET /api/public/photos/<id>?studio=<코드>`(공개), `POST /api/studio/photos`·`DELETE /api/studio/photos/<id>`(강사). 글·링크 저장은 `POST /api/studio`에 `intro_*`·`link_*` 키를 더한다.

## 1. 스튜디오 설정 & 단계별 입력 위자드
- **입력 방식:** 강사 입력(스튜디오 만들기·스튜디오 설정·수업 개설·회원 직접 추가)은 한 화면에 질문 하나인 위자드다. 고르는 입력(선택·예/아니오·칩)은 누르면 바로 다음 단계로, 글자·시간·날짜 직접 입력은 `[다음]`/Enter로 넘어간다. 마지막은 입력 요약이며 줄을 눌러 고친 뒤 저장한다. `✕`로 닫으면 입력 중이던 초안이 남아 같은 흐름을 다시 열 때 이어지지만, 초안은 하나만 유지되므로 다른 입력 흐름을 열면 사라지고 스튜디오 만들기는 닫으면 버린다.
- **설정 수정:** 설정 탭은 항목 목록이고, 항목 하나를 누르면 그 한 단계만 열려 `[저장]`으로 바로 저장한다(코드는 읽기 전용). `처음부터 다시 설정`으로 전체 흐름을 다시 돌 수 있다.
- **태블릿:** 768px 이상에서 강사 화면은 왼쪽 세로 메뉴 + 본문 2열 카드, 수강생·로그인 화면은 520px 폭이다.
- 설정 흐름의 단계: 강사 호칭 → 종목 → 연락처 → 위치·주차·복장 안내 → 은행 → 계좌번호 → 예금주 → 토스 버튼 → 카카오페이 링크 → 재등록 유예 일 → 만료 임박 일 → 잔여 임박 회 → 연장 기준 안내 → 요약(말투 미리보기)
- 저장 항목: 출결 규칙(`remind_days`, `remind_count`, `grace_days`(만료 후 남은 횟수를 이어 주는 유예 일수)) + 송금 정보(`bank_name`, `bank_account`, `bank_holder`, `toss_link_enabled`, `kakaopay_url`) + 연장 기준 문구(`renewal_guide`)

## 2. 반복 수업 시간표 (`classes`)
- 한 달치 날짜를 미리 생성하지 않고 **요일 패턴(`1,2,3,4,5,6` 등 ISO 요일 CSV)** 규칙 1개만 저장한다.
- 필드: `title`, `weekdays`, `start_time(HH:MM)`, `duration_min`, `capacity`, `allow_trial`, `trial_price`, `closed_dates(YYYY-MM-DD CSV)`, `is_active`
- `GET /api/schedule?month=YYYY-MM`: 해당 월의 실제 수업 날짜, 정원, 체험 신청 인원(점유 상태 기준)을 계산해 반환한다.

## 3. 수강권 유형 3종 (`passes`)
| 유형 | `pass_type` | `total_count` | `weekly_limit` | 출석 시 동작 |
| :--- | :--- | :--- | :--- | :--- |
| 횟수권 | `BOTH` | 정수 (예: 10) | `NULL` | 슬롯당 1회 차감, 만료/소진 시 `OVERDUE_VISIT` |
| 주 N회 정기권 | `WEEKLY` | `NULL` | 2 또는 3 등 | 이번 주(월~일) 정상 출석 수 집계, 초과 시 `OVERDUE_VISIT` |
| 매일/자유 기간권 | `PERIOD` | `NULL` | `NULL` | 0회 차감으로 슬롯별 출석 기록, 기간 만료 시 `OVERDUE_VISIT` |

## 4. 수업 슬롯당 출석 판정 로직 (`POST /api/checkin`)
중복 방지 기준은 **날짜가 아닌 `(member_id, session_date, class_id)`**이다.

0. 본인 확인: 뒤 4자리를 누르면 `POST /api/pass/lookup`으로 후보 이름을 받아 한 명을 고른 뒤(기억된 회원이면 바로) `member_id`와 `phone_last4`를 함께 보낸다. `member_id`가 없는 출석은 400(`출석할 회원을 먼저 선택해 주세요.`)이고 아무것도 기록하지 않으며, 불일치는 404로 본인 확인 실패에 센다. 오늘 확정된 체험자도 같은 후보에 "체험"으로 나오며, 고르면 `POST /api/checkin/trial`로 체험을 `ATTENDED`로 바꾼다(회원 차감·출석 기록 없음).
1. 오늘 요일에 해당하고 `closed_dates`에 없는 활성 수업 목록을 불러온다.
2. 현재 시각(또는 데모 시뮬레이션 시각)이 `[start_time - 30분, start_time + duration_min + 30분]` 구간에 포함되는 후보 수업을 찾는다.
3. `class_id`가 명시되지 않은 경우:
   - 후보가 **1개**: 자동 선택 후 즉시 출석 처리.
   - 후보가 **2개 이상**(연강 전환 시간): 차감 보류 후 `NEED_CLASS_SELECTION (OVERLAP)` 반환 → 수강생이 1탭 선택.
   - 후보가 **0개**: 오늘 열린 수업이 있으면 `NEED_CLASS_SELECTION (OUT_OF_WINDOW)` + `[시간표 외/자율 수업]` 선택지 반환.
4. 중복 판정:
   - 매칭된 `class_id`가 있으면 같은 `(member_id, session_date, class_id)` 기록 존재 여부 확인 → 있으면 **차감 0**, `DUPLICATE_SLOT` 반환(수업 전/후 재스캔 방지).
   - `class_id`가 `NULL`이면 최근 5분 내 동일 회원의 `class_id IS NULL` 기록 확인 → 있으면 `DUPLICATE_SLOT`.
5. 다른 수업(예: 새벽 `07:00` + 저녁 `19:00`)이면 **경고 없이 각각 정상 처리**(횟수권은 1회씩 차감).
6. 출석 완료 카드에서 `[다른 수업으로 변경]`(`POST /api/attendance/<id>/class`)을 눌러 사후 보정할 수 있다.

## 5. 1회 체험 신청 → 송금 연결 → 강사 수락/거절 → 전환 (`trial_bookings`)
- 정원 점유 상태: `REQUESTED`, `PAID_REPORTED`(결제 상태), `CONFIRMED`, `ATTENDED` (거절/취소 시 즉시 좌석 반환).
- 흐름:
  1. 수강생이 날짜를 먼저 고르면 그날 열리는 수업 가운데 `allow_trial=1`인 것만 나온다(체험을 받지 않는 수업은 보이지 않고, 체험 수업이 없는 날짜는 날짜 목록에 없다). 수업을 골라 신청 → `status='REQUESTED'`, `payment_status='UNPAID'`, `price` 스냅샷 저장.
  2. 즉시 입금 안내 카드 표시: 체험비 + 계좌 복사 + 토스 딥링크(`toss_link_enabled=1` 시) + 카카오페이 URL(입력 시).
  3. 수강생이 `[입금 완료했어요]` 클릭 → `payment_status='PAID_REPORTED'`, `depositor_name` 저장.
  4. 강사 `[할 일]` 탭:
     - `[수락 · 확정]` → `status='CONFIRMED'`, `payment_status='CONFIRMED'` + `TRIAL_ACCEPT` 문자 1탭 발송.
     - `[거절 / 취소]` → `status='REJECTED'`, 기입금 보고/확정 건은 `payment_status='REFUND_NEEDED'` 자동 전환 + `TRIAL_REJECT` 문자(환불 안내 포함) 발송.
     - `[환불 완료]` → `REFUND_NEEDED` 건만 `payment_status='REFUNDED'`로 전환(`POST /api/trials/<id>/refunded`). 거절 후 뒤늦게 입금 보고가 와도 `REFUND_NEEDED`로 기록.
     - `[출석]` / `[노쇼]` 처리 (`TRIAL_NOSHOW` 문자 연결).
     - `[본 등록 전환]` → `members` + 선택한 `passes` 생성, `status='CONVERTED'`, `converted_member_id` 연결(중복 전환 방지).

## 6. 재등록 가이드 & 현금영수증 리마인드 (`renewal_requests`)
- 만료 임박(`EXPIRING`) 또는 만료 후(`OVERDUE_VISIT`) 출석 결과 카드에 `[재등록 안내 보기]` 노출.
- 수강생이 수강권·결제 수단(`TRANSFER`/`CARD`/`CASH`)·입금자명을 입력해 요청(`REQUESTED`) → 횟수는 즉시 늘어나지 않음.
- 강사가 `[입금 확인 · 연장 승인]` 클릭 시:
  - 만료 전 연장: 기존 `end_date` 기준 `+add_days`
  - 만료 후 연장: 오늘 날짜 기준 `+add_days`
  - `payment_method`가 `TRANSFER`/`CASH`이고 `amount >= 100000`이면 응답에 `cash_receipt_notice: true` 반환 및 UI에 **"10만 원 이상 → 5일 이내 현금영수증 발급 확인"** 배지 표시.

## 7. 상황별 안내 문구 템플릿 (`message_templates`)
- 기본 내장 10종 (`soft` / `plain` 각 2종):
  1. `CARE_OVERDUE` (만료 임박 · 만료 후 방문)
  2. `REGISTER_LINK` (등록 카드 링크 안내)
  3. `TRIAL_ACCEPT` (체험 수락 · 확정)
  4. `TRIAL_REJECT` (체험 거절 · 환불 안내)
  5. `TRIAL_CONVERT` (체험 후 본 등록 전환)
  6. `RENEWAL_DONE` (재등록 승인 완료)
  7. `REGISTER_DONE` (등록 승인 완료)
  8. `CLASS_CLOSED` (휴강 · 시간 변경 공지)
  9. `FAQ_INFO` (위치 · 주차 · 복장 FAQ)
  10. `TRIAL_NOSHOW` (체험 노쇼 · 당일 취소 안내)
- 지원 변수: `{name}`, `{studio}`, `{end_date}`, `{status_label}`, `{remain}`, `{bank_info}`, `{studio_guide}`, `{target_date}`, `{start_time}`, `{class_title}`, `{price}`, `{link}`, `{pass_link}`
- 강사는 변수 칩 탭으로 커서 위치에 변수를 삽입하고, 수정·커스텀 추가·기본 문구 복원(`reset`)·즉시 복사할 수 있다.

- **메시지 보내기(강사 `메시지` 탭):** 템플릿(말투별 기본 10종+커스텀) 선택 → 보낼 내용 수정 → 받는 사람(회원·체험 신청자, 검색·필터) 선택 → 사람별 변수 채운 미리보기에서 `문자`/`카톡 공유`/`복사`. 회원에게 보내면 연락 기록(`contact_logs`, reason `MESSAGE`)이 남고, 한 번에 여러 명에게 보내는 단체 발송은 하지 않는다.
- 값이 없는 변수는 `{토큰}`으로 남기고 경고를 띄운다. 템플릿 관리(편집·복원·삭제·추가)는 같은 탭 아래쪽에 있다.

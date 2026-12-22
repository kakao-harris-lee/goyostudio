# 유스케이스 갭 로드맵 Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** `docs/use_cases.md`의 유스케이스 34개를 현재 구현과 대조해, 아직 없는 것을 `docs/04_launch_readiness.md`의 L1~L5 순서에 끼워 넣을 수 있는 작업 단위로 정리한다.

**Architecture:** 04 문서가 이미 다루는 항목(A·P·T·C·V 번호)은 다시 설계하지 않고 번호로만 가리킨다. 04에 없는 갭은 U1~U19로 번호를 붙이고, 의존하는 04 항목 바로 뒤에 붙는 Task 17개로 묶는다. 새 테이블은 만들지 않고 04의 `pass_products`·`payments`와 컬럼 몇 개 추가로 끝낸다.

**Tech Stack:** Flask 3.x + SQLite3 (`backend/app.py`), Vanilla JS (`frontend/app.js`), 검증은 `backend/smoke.py` 한 곳. 새 의존성 없음(`csv`, `datetime`만 사용).

---

## 0. 읽는 법

- 기준: 커밋 `d5f2e4c` + 작업 트리의 v4.3 미커밋 변경 (2026-12-21 확인).
- 줄 번호는 작성 시점 기준이라 함수 이름을 함께 적었다.
- **04와의 관계:** 04는 "출시 전에 고칠 것"을 동선·보안 기준으로 훑었고, 이 문서는 "유스케이스가 끝까지 이어지는가"를 기준으로 훑었다. 겹치는 곳은 04가 정본이다. 04의 L단계를 진행하다가 이 문서의 Task가 가리키는 지점에 오면 함께 처리한다.
- **Task 형식:** AGENTS.md 7장(위임 프롬프트는 파일 경로·요구사항·검증 명령만)과 5장(스모크는 핵심 상태 전이만)에 맞춰, 각 Task는 파일·요구사항·스모크 항목·확인 순서로 적는다. 판정 규칙이 미묘한 곳에만 코드를 넣었다. 04의 미구현 항목(`pass_products`, `payments`, "내 수강권" 화면)에 얹히는 Task는 그 항목이 만들어진 뒤에야 코드가 정해지므로 계약만 적었다.
- **각 Task의 공통 마무리:**

```bash
cd backend
python -m py_compile app.py database.py seed.py
python smoke.py        # 마지막 줄이 "N PASS / 0 FAIL"이 아니면 끝난 것이 아니다
```

화면만 바뀌는 Task는 스모크 항목을 더하지 않는다. `python app.py`로 띄워 폭 420px과 768px에서 직접 눌러 확인한다.

## 1. 유스케이스별 현황

됨 7 · 부분 20 · 없음 7. "조치"의 A·P·T·C·V·L은 04 문서의 번호, U는 2장의 새 갭이다.

| UC | 상태 | 지금 | 조치 |
| :--- | :--- | :--- | :--- |
| A1 지도 → 체험 | 부분 | 소개(`?mode=about`) → 날짜·수업 선택(잔여 자리) → 송금 안내까지 이어진다. 소개에 수강권 요금이 없고, 미입금 취소 시점 안내가 없다 | U1, U3, T3, T10, C2 |
| A2 시간표만 본다 | 됨 | `public_about()`이 로그인 없이 주간 시간표를 준다 | U2(휴강 표시) |
| A3 요금만 비교 | 없음 | 수강권 가격이 프런트 상수(`RENEWAL_OPTIONS`)이고 소개 페이지에 나오지 않는다 | P1 → U1 |
| A4 문의 | 부분 | 인스타·카카오 채널·지도 링크는 있다. 전화·문자 버튼이 없다 | C2 |
| B1 체험 신청·입금·확정 | 됨 | 신청 직후 화면에 계좌·금액이 남는다(같은 브라우저 한정) | T1 |
| B2 노쇼·취소 | 없음 | 수강생 취소가 없다. 강사는 노쇼 처리만 가능하고 미입금 신청이 자리를 계속 잡는다 | T10, T3 |
| B3 체험 → 등록 | 부분 | 강사의 "본 등록 전환"은 재입력이 없다. 수강생이 등록 카드로 가면 전부 다시 쓴다 | U4, T8 |
| B4 체험만 하고 끝 | 부분 | 전환 안내 템플릿(`TRIAL_CONVERT`)은 있다. 지난 건이 "할 일"에 계속 남는다 | T9, U5 |
| C1 온라인 등록 + 이체 | 부분 | 등록 카드 제출에서 끝난다. 송금 안내가 없고 완료 화면이 초록 "제출 완료"라 등록이 끝난 것처럼 보인다 | P3, P4, U6 |
| C2 현장 등록 | 됨 | 회원 추가 위자드(`openFlow('member')`) | P9(이미 쓴 횟수) |
| C3 등록 카드 | 부분 | 건강 항목은 선택 입력이다. 시작일을 받지 않고 동의 문구가 한 줄이다 | D7, 04 5장 |
| D1 QR 출석 | 부분 | 뒤 4자리 → ±30분 매칭. 일찍 도착·지각·수업 변경(`update_attendance_class()`)은 된다. 뒤 4자리 중복을 구분하지 못한다 | A1, A2 |
| D2 잔여·만료일 조회 | 없음 | 출석(차감)해야만 보인다 | A5 |
| D3 출석 깜빡함 | 없음 | 강사 수동 출석이 없다 | A3, U7 |
| D4 잘못 출석 | 부분 | 수업 변경은 되지만 취소·복원이 없다 | A3 |
| D5 수업 일정 확인 | 부분 | 소개 페이지에 요일별 시간표가 있다. 이번 주 휴강이 표시되지 않는다 | U2 |
| D6 홀딩 요청 | 부분 | 강사의 홀딩 토글뿐이다. 규칙 안내와 요청 수단이 없고 만료일이 늘지 않는다 | P10, U8 |
| E1 재등록 링크 → 재등록 | 부분 | 재등록 요청은 출석 결과 카드 안에서만 열린다. 안내 문구(`CARE_OVERDUE`)에 링크가 없다 | A5, U10 |
| E2 한참 뒤 복귀 | 됨 | 기록이 남고, `approve_renewal()`이 만료일이 지났으면 오늘부터 계산한다 | U11(옛 잔여 합산) |
| E3 잔여 남고 기간 만료 | 없음 | 라벨이 "만료/소진" 하나다. 소멸 기준이 없고 `+연장`은 10회+30일 고정이다 | U11, P8, P9 |
| E4 재등록 안 함 | 없음 | `care_list`가 만료 회원을 기한 없이 담는다 | U12 |
| F1 홀딩 중 출석 | 부분 | 차감 없이 기록되지만 안내 문구가 "기간이 종료되었어요"로 틀리다 | U9 |
| F2 홀딩 종료 | 없음 | 해제해도 만료일이 그대로다 | P10, U8 |
| G1 오늘 할 일 | 됨 | "할 일" 탭에 재등록·체험·만료 임박·오늘 출석 수 | C3 |
| G2 입금 확인·승인 | 부분 | 체험·재등록은 입금자명과 함께 승인한다. 등록 승인은 금액·수단을 남기지 않는다 | P4, P5 |
| G3 시간표 운영 | 부분 | 반복 수업·수업별 휴강일. 수업 수정 화면, 일회성 수업, 스튜디오 전체 휴무일이 없다 | T6, T7, U13 |
| G4 출석 관리 | 부분 | 월별 기록 목록뿐이다. 수업별 명단·수동 출석·취소가 없다 | A3, U14 |
| G5 회원 관리 | 부분 | 검색·직접 등록·홀딩·삭제. 상태 필터와 수강권 취소·복원이 없다 | U15, P8, P9 |
| G6 메시지 발송 | 됨 | 메시지 탭(템플릿·말투·받는 사람 선택·문자/공유/복사) | 04 8장 실기기 확인 |
| G7 기록 확인 | 부분 | 출석 기록만 본다. 결제·체험·메시지 이력, CSV, 월 매출이 없다 | P6, U16, U17 |
| G8 설정 | 부분 | 정보·소개·계좌·QR·비밀번호 변경. 요금제 설정이 없다 | P1 |
| H1 스튜디오 만들기 | 부분 | 개설 위자드 뒤에 빈 "할 일"로 떨어진다 | C3, L3 |
| H2 데모 둘러보기 | 부분 | 데모는 열리지만 "내 스튜디오 만들기"로 넘어가는 버튼이 데모 안에 없다 | U18 |
| H3 강사 로그인 | 됨 | 코드 + 비밀번호 | L3(비밀번호 재설정) |

## 2. 04에 없는 갭 (U1~U19)

| ID | UC | 현상 | 근거 | Task |
| :--- | :--- | :--- | :--- | :--- |
| U1 | A1, A3 | 소개 페이지에 수강권 종류·가격이 없다 | `public_about()` `backend/app.py:520` | 4 |
| U2 | A2, D5 | 주간 시간표가 요일 템플릿만 보여 준다. 이번 주 휴강이 드러나지 않는다 | `public_about()`이 `closed_dates`를 내려 주지 않음 | 5 |
| U3 | A1 예외 | 미입금 신청이 언제 취소되는지 신청자 화면에 없다 | `renderTrialView()`의 "신청 접수 · 입금 대기" | 6 |
| U4 | B3 | 체험 때 남긴 이름·연락처를 등록 카드에서 다시 쓴다 | `renderRegisterView()` `frontend/app.js:902` | 7 |
| U5 | B4 | 체험 후 등록하지 않은 사람이 "할 일"에서 내려가는 기준이 없다 | `dashboard()`의 `trial_rows` | 12 |
| U6 | C1 | 등록 카드 완료 화면이 초록 "제출 완료"다. 등록이 끝난 것으로 읽힌다 | `renderRegisterView()`의 `regSubmitted` | 8 |
| U7 | D3 | 소급 출석을 며칠 전까지 허용할지 기준이 없다 | A3 설계에 없음 | 11 |
| U8 | D6, F2 | 홀딩 규칙이 수강생에게 보이지 않고 요청할 길이 없다 | 수강생 화면 전체 | 9 |
| U9 | F1 | 홀딩 중 출석하면 "기존 기간이 … 종료되었어요"라고 안내한다 | `checkin()` `backend/app.py:1020` | 1 |
| U10 | E1 | 재등록 안내 문구에 링크가 없고, 링크로 바로 여는 화면도 없다 | `CARE_OVERDUE` `backend/seed.py:5`, `fillTpl()`의 `link`는 등록 카드 고정 | 3 |
| U11 | E2, E3 | ① 기간 만료와 횟수 소진의 라벨이 같다 ② 기간이 지난 횟수권을 재등록하면 소멸됐어야 할 옛 잔여가 새 횟수에 더해진다 ③ `grace_days`·`overdue_mode`는 저장만 되고 판정에도 화면에도 쓰이지 않는다 | `evaluate_member()` `backend/app.py:276`, `approve_renewal()`의 `new_total` | 2 |
| U12 | E4 | 만료 회원이 "할 일"에 기한 없이 남는다 | `dashboard()`의 `care_list = overdue + expiring` | 12 |
| U13 | G3 | 일회성 수업과 스튜디오 전체 휴무일이 없다. 휴무일은 수업마다 따로 넣어야 한다 | `classes.weekdays`·`closed_dates`, `get_classes_on_date()` | 14 |
| U14 | G4 | 수업 한 회의 출석자 명단을 볼 수 없다 | `history()`는 월 단위 목록 | 11 |
| U15 | G5 | 회원 탭에 상태 필터가 없고, 수강권 취소(환불)·복원이 없다 | `renderMembersTab()` `frontend/app.js:1334` | 13 |
| U16 | G7 | 결제·체험·메시지 이력을 볼 화면과 CSV 내려받기가 없다. `contact_logs`는 쌓이기만 한다 | `historyTabHtml()`, `backup_json()` | 17 |
| U17 | G7, 점검 6 | 월 매출과 미수금을 볼 곳이 없다 | `payments` 없음(P6) | 16 |
| U18 | H2 | 데모 안에 "내 스튜디오 만들기" 버튼이 없다. 홈으로 돌아가야 한다 | `render()`의 `demoNote` | 15 |
| U19 | 진입 경로 6 | 홈 검색으로 고른 스튜디오가 항상 출석 화면으로 열린다. 처음 온 사람에게는 출석 키패드가 첫 화면이다 | `pickStudio()` `frontend/app.js:314` | 10 |

## 3. 먼저 정할 것

구현 전에 사용자가 정해야 하는 운영 규칙이다. 2026-12-21에 D1~D14 모두 아래 값으로 확정했다.

| ID | 결정 | 확정값 | 쓰는 Task |
| :--- | :--- | :--- | :--- |
| D1 | 기간이 지난 횟수권의 잔여 횟수 | 만료 후 `grace_days`(기본 7일) 안에 재등록하면 이어 주고, 넘기면 소멸한다. `overdue_mode`는 쓰는 곳이 없으니 지운다 | 2 |
| D2 | 소급 출석 범위 | 오늘 포함 최근 7일의 실제 수업 슬롯만 | 11 |
| D3 | 케어 목록에서 내려가는 시점 | 만료 후 30일. "휴면"으로 표시하고 회원 탭 필터에서만 본다 | 12 |
| D4 | 홀딩 중 출석 | 지금처럼 차감 없이 기록하고, 문구만 고친 뒤 강사 "할 일"에 홀딩 해제 버튼을 둔다. 자동 해제는 하지 않는다 | 1 |
| D5 | 재등록 링크의 개인화 | 링크에 회원 정보를 넣지 않는다. `?mode=pass` 공통 링크 + 뒤 4자리 입력(기기에 기억된 회원은 바로 열림). 문자·카톡으로 전달되는 주소에 개인 식별값을 남기지 않기 위해서다 | 3 |
| D6 | 홈 검색으로 들어온 사람의 첫 화면 | 그 기기에 기억된 회원이 있으면 출석, 없으면 소개 | 10 |
| D7 | 등록 카드의 시작일 | 받지 않는다. 강사가 승인하는 날이 시작일이다(지금 동작 유지) | - |
| D8 | 체험 후 미등록자 정리 | 체험일로부터 14일 지나면 "할 일"에서 자동으로 내린다 | 12 |
| D9 | 스튜디오 개설 시 기본 상품 | 지금 화면 상수(`RENEWAL_OPTIONS`)의 종류와 가격을 기본값으로 넣고 강사가 고친다 | P1, 4 |
| D10 | 기존 수강권의 결제 이력 | 과거분은 만들지 않는다. 도입 이후 승인부터 쌓는다 | P6, 16 |
| D11 | 도입 시점에 홀딩 중인 회원 | 홀딩 시작일을 모르므로 P10 도입일부터 센다 | P10, 9 |
| D12 | 연락처 공개 기본값 | 비공개. 강사가 설정에서 켠다 | C2, 9 |
| D13 | 수강권 취소 시 환불 금액 | 강사가 직접 입력한다(0 가능). 자동 계산은 하지 않는다 | 13 |
| D14 | 출시 전 스키마 변경 | 기존 DB를 보존하지 않는다. 스키마 파일만 고치고 DB를 새로 만든다. 마이그레이션은 배포 단계(L4)에 넣는다 | 전체 |

## 4. 단계 배치

| 단계 | 04의 작업 | 이 문서에서 함께 넣을 Task |
| :--- | :--- | :--- |
| L1 데이터가 틀어지는 것 | 시간대, A1~A3, P1·P2, T2·T3·T5, 입력 검사 | **M1:** Task 1, 2 · T3와 함께 Task 6 · A3와 함께 Task 11 |
| L2 끊긴 연결 잇기 | P3~P10, A4~A7, T1·T4·T6~T10, C1~C3 | **M2:** Task 3, 4, 5, 7, 8, 9, 10 · **M3:** Task 12, 13, 14, 15 · **M4:** Task 16, 17 |
| L3 소유권과 계정 | 3.4 | 없음 |
| L4 배포 | 3.5, 3.6, 4장, 5장 | 없음 |

의존 관계:

```
P1(상품) ──► Task 4
P6(결제 이력) ──► Task 13(취소·환불) ──► Task 16 ──► Task 17
A5(내 수강권) ──► Task 3 ──► Task 9 ◄── P10, C2
A3(수동 출석·취소) ──► Task 11
T3(미입금 만료) ──► Task 6      T1·T8 ──► Task 7      P3 ──► Task 8
독립: Task 1, 2, 5, 10, 12, 14, 15
```

---

## M1. 판정 규칙 바로잡기 (L1과 함께)

### Task 1: 홀딩 중 출석 안내 (U9, D4)

**Files:**
- Modify: `backend/app.py` `checkin()` (1020행 부근의 `ev_before["state"] in ("OVERDUE", "PAUSED")` 분기)
- Modify: `backend/app.py` `dashboard()` — 응답에 `paused_visits` 추가
- Modify: `frontend/app.js` `renderCareTab()`
- Test: `backend/smoke.py` `scenario()`

**요구사항:**
1. `PAUSED` 분기를 `OVERDUE`와 나눈다. 차감은 지금처럼 0, `check_status`도 `OVERDUE_VISIT` 그대로 두고 문구만 바꾼다.

```python
    if ev_before["state"] == "PAUSED":
        note = class_prefix + "홀딩 중 방문 (확인 필요)"
        result_state = "OVERDUE_VISIT"
        message = f"지금은 홀딩 중이에요. 다시 다니시려면 {studio['instructor_name']}께 홀딩 해제를 요청해 주세요. (차감 없음)"
    elif ev_before["state"] == "OVERDUE":
        note = class_prefix + f"만료 후 방문 ({ev_before['end_date']} 기준)"
        result_state = "OVERDUE_VISIT"
        message = f"기존 기간이 {ev_before['end_date']} 종료되었어요. 보강/연장은 {studio['instructor_name']}과 확인해 주세요."
```

2. `dashboard()`가 "홀딩 상태이면서 오늘 출석 기록이 있는 회원"을 `paused_visits`로 준다. `renderCareTab()`은 이 회원을 카드로 보여 주고 기존 `toggleHold()`를 부르는 "홀딩 해제" 버튼을 붙인다.

**스모크 (1줄):** 회원을 `PUT /api/members/<id>`로 `PAUSED`로 바꾼 뒤 출석 → 응답 `message`에 "홀딩"이 있고 잔여가 줄지 않는다.

**Step 1:** 스모크 항목을 먼저 넣고 `python smoke.py` → 그 항목만 FAIL인지 확인
**Step 2:** `checkin()` 수정 → `python smoke.py` → PASS
**Step 3:** `dashboard()`·`renderCareTab()` 수정 후 화면 확인
**Step 4:** 커밋 `홀딩 중 출석 안내 문구와 할 일의 홀딩 해제 버튼`

### Task 2: 기간 만료와 잔여 소멸 규칙 (U11, D1)

D1이 정해진 뒤 진행한다. P2(상품 기준 재등록)와 같은 함수를 고치므로 P2 직후에 한다.

**P10과의 관계:** 홀딩을 풀어도 만료일이 늘지 않는 동안(P10 미구현)에는, 홀딩 중에 만료일이 지난 회원이 해제 시점에 이미 유예 기간을 넘겨 남은 횟수가 소멸 대상이 된다. 실제 스튜디오가 쓰기 전에 P10을 넣는다.

**Files:**
- Modify: `backend/app.py` `evaluate_member()` (횟수권 분기, 314~323행), `approve_renewal()` (`new_total` 계산), `studio_endpoint()` (`overdue_mode` 입력 제거)
- Modify: `db/schema_sqlite.sql` — `overdue_mode` 삭제
- Modify: `frontend/app.js` `STUDIO_STEPS` — `grace_days` 단계 추가
- Modify: `README.md` — 스키마 변경 안내
- Test: `backend/smoke.py`

**요구사항:**
1. 횟수권의 `OVERDUE` 라벨을 둘로 나눈다. 기간이 지났고 잔여가 남았으면 `기간 만료 (잔여 N회)`, 잔여가 0이면 `횟수 소진`. `state` 값은 `OVERDUE` 그대로 둔다(프런트 분기가 `state`를 본다).
2. `approve_renewal()`에서 기존이 `BOTH`일 때, 만료일로부터 `grace_days`를 넘겼으면 옛 잔여를 버린다.

```python
            carry = (p["pass_type"] or "BOTH") == "BOTH" and (today - end_d).days <= studio["grace_days"]
            new_total = ((p["total_count"] or 0) if carry else 0) + (r["add_count"] or 0)
            new_used = p["used_count"] if carry else 0
```

3. `grace_days`를 설정 위자드에 "만료 후 며칠까지 남은 횟수를 이어 줄까요?"로 노출한다. 수강생의 출석 결과 카드와 "내 수강권"(A5)에 `M월 D일까지 재등록하면 남은 N회를 이어서 쓸 수 있어요`를 보여 준다.
4. `overdue_mode`를 API 입력·스키마에서 지운다. V8의 허용값 검사 대상에서도 뺀다.

**스모크 (2줄):**
- 만료 후 `grace_days` 안의 재등록 승인 → 잔여 = 옛 잔여 + 추가 횟수
- 만료 후 `grace_days`를 넘긴 재등록 승인 → 잔여 = 추가 횟수

만료일은 스모크에서 DB를 직접 고쳐 과거로 만든다(`database.get_conn()`으로 `UPDATE passes SET end_date=?`). 회원 수정 API가 생기면(P9) 그쪽으로 바꾼다.

**Step 1:** 스모크 2줄 추가 → 둘째 줄이 FAIL(지금은 옛 잔여가 합산됨)
**Step 2:** `approve_renewal()` → PASS
**Step 3:** 라벨·위자드·`overdue_mode` 정리, `py_compile`
**Step 4:** 커밋 `만료 후 유예 기간이 지나면 남은 횟수를 소멸 처리`

---

## M2. 수강생 화면 (L2와 함께)

### Task 3: 재등록 링크가 "내 수강권"으로 바로 열리게 (U10, D5)

A5("내 수강권" 화면) 위에 얹는다. A5가 `?mode=pass`와 조회 API를 만들 때 함께 넣는다.

**Files:**
- Modify: `frontend/app.js` `fillTpl()` (198행), `TPL_VARS` (9행), `getLink()`, `renderCareTab()`의 만료 회원 카드
- Modify: `backend/seed.py` `CARE_OVERDUE` 기본 문구 2종

**요구사항:**
1. 템플릿 변수 `{pass_link}`를 추가한다(`getLink('pass')`). `{link}`는 등록 카드 주소 그대로 둔다. 기존 스튜디오가 고친 템플릿을 깨지 않기 위해서다.
2. `CARE_OVERDUE` 기본 문구 끝에 `{pass_link}` 한 줄을 넣는다. 이미 고친 스튜디오의 문구는 건드리지 않는다(변수 칩으로 직접 넣을 수 있다).
3. `?mode=pass`로 들어오면 기기에 기억된 회원(1탭 출석용 `goyo_last_member`)이 있을 때 바로 열고, 없으면 뒤 4자리만 묻는다. 이름·연락처 입력은 없다.
4. "내 수강권"의 재등록 요청은 출석 결과 카드의 것(`submitRenewalRequest()`)을 그대로 쓴다. 같은 폼을 두 번 만들지 않는다.

**스모크:** 추가하지 않는다. 재등록 요청·승인 전이는 이미 있고, A5가 "차감 없는 조회" 항목을 넣는다.

**확인:** 메시지 탭에서 만료 회원에게 `CARE_OVERDUE`를 골랐을 때 미리보기에 `?mode=pass&studio=…` 주소가 보이고, 그 주소를 시크릿 창에서 열면 뒤 4자리 입력만 나온다.

### Task 4: 소개 페이지 요금표 (U1)

P1(`pass_products`, `GET /api/public/products`) 뒤에 한다.

**Files:**
- Modify: `backend/app.py` `public_about()` — `products` 추가
- Modify: `frontend/app.js` `renderAboutView()` (617행) — 시간표 카드 아래 "수강권 · 요금" 카드
- Test: `backend/smoke.py` (기존 소개 페이지 항목에 조건 하나 추가)

**요구사항:**
1. `public_about()` 응답에 활성 상품의 `title`, `pass_type`, `total_count`, `weekly_limit`, `days`, `price`를 `sort_order` 순으로 넣는다. 소개 페이지는 요청 한 번으로 그려져야 한다.
2. 카드 맨 위에 유형 설명을 한 줄씩 둔다. 그 스튜디오에 있는 유형만 보여 준다.
   - `BOTH`: `횟수권 — 정해진 횟수를 기간 안에 써요`
   - `WEEKLY`: `주 N회권 — 매주 N번까지 나와요`
   - `PERIOD`: `기간권 — 기간 안에 자유롭게 나와요`
3. 상품이 하나도 없으면 카드를 그리지 않는다.
4. 카드 아래 버튼은 지금의 "1회 체험 신청" 하나만 둔다. 등록 버튼을 나란히 두지 않는다(진입 경로 원칙: 첫 화면의 행동은 하나).

**스모크:** 기존 `GET /api/public/about` 항목에 `products`가 목록이고 `price`가 들어 있는지를 조건으로 더한다(새 줄 없음).

### Task 5: 이번 주 휴강 표시 (U2)

독립. 언제든 할 수 있다.

**Files:**
- Modify: `backend/app.py` `public_about()`
- Modify: `frontend/app.js` `renderAboutView()`
- Test: `backend/smoke.py`

**요구사항:**
1. `public_about()`의 수업마다 `closed_this_week`(이번 주 월~일 가운데 휴강인 날짜 목록)를 더한다. 기존 `week_bounds()`와 `classes.closed_dates`로 계산하고, `closed_dates` 전체는 내려 주지 않는다.
2. 시간표의 해당 요일 줄에 `이번 주 휴강` 배지(`b-over`)를 붙인다.
3. 출석 화면 하단의 "스튜디오 소개" 버튼 이름을 "시간표 · 소개"로 바꾼다. 수강생이 시간표를 어디서 보는지(UC-D5)를 버튼 이름으로 답한다.
4. Task 14의 스튜디오 휴무일이 들어오면 같은 필드에 합친다.

**스모크 (1줄):** 이번 주 날짜 하나를 휴강일로 넣은 뒤 `GET /api/public/about` → 그 수업의 `closed_this_week`에 그 날짜가 있다.

### Task 6: 미입금 자동 취소 시점 표시 (U3)

T3(미입금 신청 자동 만료)와 같은 변경에 넣는다.

**Files:**
- Modify: `backend/app.py` `create_trial()`, `trial_status()` — `expires_at`
- Modify: `frontend/app.js` `renderTrialView()` (801행 부근)

**요구사항:**
1. T3가 정한 만료 시각을 `expires_at`으로 내려 준다. 수업 시작이 만료 시각보다 이르면 수업 시작 시각을 쓴다.
2. "신청 접수 · 입금 대기" 카드에 `M월 D일 HH시까지 입금 확인 요청이 없으면 신청이 자동으로 취소돼요`를 넣는다.
3. 자동 취소된 신청은 "거절"과 문구를 구분한다(`입금 확인 요청이 없어 취소됐어요 · 다시 신청할 수 있어요` + 날짜 선택으로 돌아가는 버튼).
4. 날짜를 골랐는데 그날 수업이 모두 마감이면 가장 가까운 자리 있는 날짜를 `M/D(요일)에는 자리가 있어요` 버튼으로 제안한다. `trial_slots()`가 이미 주는 목록에서 고른다.

**스모크:** T3의 "미입금 신청은 만료 후 자리를 차지하지 않는다" 항목이 덮는다. 추가하지 않는다.

### Task 7: 체험 정보를 등록 카드에 미리 채우기 (U4)

T1(연락처로 체험 내역 조회)과 T8(같은 연락처 중복 확인)과 함께 한다.

**Files:**
- Modify: `frontend/app.js` `renderRegisterView()`, `renderTrialView()`
- Modify: `backend/app.py` `self_register()`

**요구사항:**
1. 이 기기에 저장된 체험 신청(`loadStoredTrial()`)이 있으면 등록 카드의 이름·연락처·메모를 채운다. 위에 `체험 때 남기신 정보로 채웠어요`를 한 줄 보여 주고 값은 고칠 수 있게 둔다.
2. 체험 상태가 `ATTENDED`이면 체험 화면에 "이어서 등록 카드 작성" 버튼을 둔다.
3. `self_register()`는 같은 스튜디오·같은 연락처의 `ATTENDED` 체험이 있으면 그 건을 `CONVERTED`로 바꾸고 `converted_member_id`를 잇는다. 강사의 "할 일"에서 같은 사람이 체험과 등록 카드로 두 번 나오지 않게 한다.

**스모크 (1줄):** 체험 출석 처리된 연락처로 등록 카드 제출 → 그 체험의 `status`가 `CONVERTED`이고 `converted_member_id`가 새 회원이다.

### Task 8: 등록 카드 완료 화면의 상태 문구 (U6)

P3(제출 완료 화면에 송금 안내)와 같은 변경에 넣는다.

**Files:**
- Modify: `frontend/app.js` `renderRegisterView()`의 `regSubmitted` 분기 (904행)

**요구사항:**
1. 배지를 초록 `제출 완료`(`b-ok`)에서 `입금 확인 대기`(`b-warn`)로, 제목을 `등록 카드를 받았어요 · 아직 등록 전이에요`로 바꾼다.
2. 3단계를 한 줄로 보여 준다: `① 카드 제출 ✓ → ② 입금 → ③ 강사 확인 후 등록 완료`.
3. 버튼 "출석 화면으로 이동"을 "내 등록 상태 보기"(A5 화면)로 바꾼다. 승인 전에 출석 화면으로 보내면 409("등록 카드 확인 대기 중")를 만난다.

**스모크:** 없음(화면).

### Task 9: 홀딩 규칙 안내와 문의 (U8)

A5, C2(연락처 공개), P10(홀딩 기간 보정) 뒤에 한다. 요청을 저장하는 테이블은 만들지 않는다.

**Files:**
- Modify: `db/schema_sqlite.sql` — `studios.hold_guide TEXT NOT NULL DEFAULT ''`
- Modify: `backend/app.py` `studio_endpoint()`, `public_studio()`
- Modify: `frontend/app.js` `STUDIO_STEPS`, "내 수강권" 화면
- Modify: `README.md`

**요구사항:**
1. 설정 위자드에 "홀딩(일시정지) 규칙을 적어 주세요" 단계(긴 글, 선택 입력, 300자)를 넣는다. 예시 문구를 placeholder로 준다: `수강권 1개당 1회, 최대 2주까지 가능해요. 하루 전까지 알려 주세요.`
2. "내 수강권" 화면에 규칙을 보여 주고, 스튜디오가 연락처를 공개했으면 `sms:` 링크의 "홀딩 문의하기" 버튼을 둔다(문구 미리 채움: `[이름] 홀딩 문의드려요. 기간: `).
3. 홀딩 중이면 `M월 D일부터 홀딩 중 · 해제하면 쉰 날만큼 만료일이 늘어나요`, 해제 후에는 `쉰 N일만큼 만료일이 YYYY-MM-DD로 늘었어요`를 보여 준다. 날짜 계산은 P10이 저장하는 홀딩 시작일을 쓴다.

**스모크:** P10의 "홀딩 해제 시 쉰 날수만큼 만료일이 늘어난다" 항목이 덮는다. 추가하지 않는다.

### Task 10: 홈 검색 진입의 첫 화면 (U19, D6)

독립.

**Files:**
- Modify: `frontend/app.js` `pickStudio()` (314행)

**요구사항:**
1. 고른 스튜디오에 대해 이 기기에 기억된 회원(`goyo_last_member`)이 있으면 `qr`, 없으면 `about`으로 연다. "최근 방문" 칩도 같은 규칙을 탄다.
2. `?mode=…`가 붙은 주소(현장 QR, 강사 링크)로 들어온 경우는 건드리지 않는다. `enterStudio()`를 직접 부르는 다른 호출부는 그대로 둔다.
3. 소개 정보가 비어 있는 스튜디오(소개글·사진·수업이 모두 없음)는 `qr`로 연다. 빈 소개 화면이 첫 화면이 되지 않게 한다.

**스모크:** 없음(화면).

**확인:** 시크릿 창에서 홈 → 데모 스튜디오 검색 → 소개 화면이 열린다. 데모 회원으로 한 번 출석한 뒤 홈에서 다시 고르면 출석 화면이 열린다.

---

## M3. 강사 화면 (L2와 함께)

### Task 11: 수업별 출석 명단과 소급 기준 (U14, U7, D2)

A3(출석 취소·수동 출석 API)와 같은 변경에 넣는다. 명단이 수동 출석·취소 버튼이 놓일 자리다.

**Files:**
- Modify: `backend/app.py` — `GET /api/attendance/roster?date=YYYY-MM-DD` 추가, A3의 수동 출석 API에 날짜 검사
- Modify: `frontend/app.js` `renderCareTab()` — "오늘 수업" 카드
- Test: `backend/smoke.py`

**요구사항:**
1. `roster`는 그 날짜에 열리는 수업(`get_classes_on_date()`)마다 출석자(`id`, 이름, 뒤 4자리, 출석 시각, `check_status`, `log_id`)와 확정된 체험자를 묶어 준다. 수업에 매이지 않은 출석(`class_id IS NULL`)은 "자율/기타" 묶음으로 준다.
2. "할 일" 탭 위쪽에 "오늘 수업" 카드를 둔다. 수업 한 줄 = `07:00 새벽 요가 · 출석 3명`, 누르면 명단이 펼쳐진다. 명단의 각 줄에 "취소"(A3), 수업 줄에 "＋ 출석 추가"(A3, 회원 검색 후 선택)를 둔다.
3. 날짜를 앞뒤로 넘기는 버튼을 두되 오늘 포함 최근 7일까지만 간다(D2).
4. 수동 출석 API는 날짜가 오늘 포함 최근 7일이고, 그 날짜에 그 수업이 실제로 열렸을 때만 받는다. 벗어나면 400 `최근 7일 안의 수업만 출석 처리할 수 있어요.`. `note`에 `강사 수동 출석`을 남긴다.
5. `(member_id, session_date, class_id)` 중복은 QR 출석과 같은 규칙으로 막는다.

**스모크 (2줄):**
- 8일 전 날짜의 수동 출석 → 400이고 기록이 생기지 않는다
- 오늘 수업에 수동 출석 → `roster`의 그 수업에 그 회원이 있다

A3가 넣는 "취소하면 잔여가 복원된다" 항목과 합쳐 출석 관리 전이는 3줄이다.

### Task 12: 할 일에서 내려가는 기준 (U12, U5, D3, D8)

독립. T9(체험 "종료" 처리)와 같은 변경에 넣으면 좋다. 스키마 변경 없음.

**Files:**
- Modify: `backend/app.py` `evaluate_member()`, `dashboard()`
- Modify: `frontend/app.js` `isActiveTrial()` (1036행), `renderMembersTab()`
- Test: `backend/smoke.py`

**요구사항:**
1. `evaluate_member()`가 `OVERDUE`인 회원에게 `dormant`(만료일로부터 30일 초과)를 함께 돌려준다. `state`는 바꾸지 않는다. 30은 `backend/app.py` 상단 상수 `DORMANT_AFTER_DAYS`로 둔다.
2. `dashboard()`의 `care_list`와 `counts.overdue`에서 `dormant` 회원을 뺀다. `counts.dormant`를 더한다.
3. 회원 탭에서 휴면 회원은 배지 `휴면`(`b-muted`)으로 보인다. 재등록이 승인되면 만료일이 미래가 되므로 저절로 돌아온다.
4. 체험 신청은 `ATTENDED`·`NO_SHOW`·`REJECTED` 상태이고 `target_date`로부터 14일이 지났으면 `dashboard()`의 `trial_bookings`에서 뺀다. T9의 수동 "종료"는 그 전에 내리고 싶을 때 쓴다.
5. "할 일" 탭 맨 아래에 `휴면 회원 N명은 회원 탭에서 볼 수 있어요` 한 줄을 둔다. 사라진 이유를 강사가 알 수 있어야 한다.

**스모크 (1줄):** 만료일을 31일 전으로 만든 회원 → `care_list`에 없고 `members`에는 `dormant`로 있다.

### Task 13: 회원 상태 필터와 수강권 취소·복원 (U15)

필터는 독립이라 먼저 해도 된다. 취소·복원은 P6(`payments`) 뒤에 한다.

**Files:**
- Modify: `frontend/app.js` `renderMembersTab()` (1334행), `state`에 `memberFilter`
- Modify: `backend/app.py` — `POST /api/members/<id>/pass/cancel`, `POST /api/members/<id>/pass/restore`, `evaluate_member()`, `checkin()`
- Modify: `db/schema_sqlite.sql` — `passes.status` 주석에 `CANCELLED` 추가(컬럼 변경 없음)
- Test: `backend/smoke.py`

**요구사항:**
1. 검색 칸 아래에 칩 필터를 둔다: `전체 · 이용 중 · 만료 임박 · 만료 · 홀딩 · 승인 대기 · 휴면`. 칩마다 인원수를 붙인다. 메시지 탭의 `setMessageFilter()`와 같은 모양으로 만든다.
2. 수강권 취소는 `passes.status='CANCELLED'`로 바꾸고 직전 상태를 복원용으로 남긴다. 회원과 출석 기록은 지우지 않는다. `payments`에 환불 금액(강사가 입력, 0 가능)을 음수 한 줄로 남긴다.
3. `evaluate_member()`는 `CANCELLED`를 `state: "CANCELLED"`, 라벨 `수강권 취소`로 돌려준다. 출석 시도는 차감 없이 `OVERDUE_VISIT`으로 기록한다.
4. 복원은 직전 상태로 되돌리고 환불 줄을 상쇄하는 줄을 남긴다. 결제 이력은 고치지 않고 더하기만 한다.
5. 회원 카드의 `삭제` 옆에 `수강권 취소`를 둔다. 확인 창에 `회원과 출석 기록은 남아요`를 적는다. `삭제`는 지금처럼 전부 지운다.

**스모크 (1줄):** 취소 → 출석 시 차감 없음 → 복원 → 잔여가 취소 전과 같다.

**구현 전에 정한 것 (2026-12-22 확정):**
- 스키마: 위 Files의 "컬럼 변경 없음"과 달리 `passes`에 취소 직전 상태, 취소 시각, 환불 결제 줄 번호 세 칸을 더한다. 직전 상태로 되돌리고 환불 줄을 상쇄하려면 저장할 곳이 필요하다. 출시 전이라 DB는 새로 만든다(D14).
- 환불 금액이 0이면 `payments`에 줄을 남기지 않는다. 복원 때 상쇄할 줄도 없다.
- 복원 뒤 만료일은 취소 전 값 그대로다. 취소돼 있던 날수만큼 늘리지 않는다.
- 취소된 회원의 재등록 승인·연장은 남은 횟수와 기간을 이어 붙이지 않고 새 수강권으로 시작한다. 그 뒤에는 복원할 수 없다.
- 취소 상태에서는 홀딩 전환과 수강권 수정을 거절한다("복원한 뒤 해 주세요"). 승인 대기 회원은 취소 대상이 아니다.
- 회원 탭 필터에 `수강권 취소` 칩을 더하고, 취소된 회원은 만료 케어 목록에서 뺀다.
- 회원 삭제 확인 창은 환불이 필요한 재등록 반려가 남아 있으면 그 사실을 알린다(P7 검토에서 넘어온 항목).

**구현·검토하며 정한 것 (2026-12-22):**
- 홀딩 중에 취소했다가 복원하면 홀딩 시작일이 그대로다. 나중에 홀딩을 풀 때 취소돼 있던 기간도 쉰 날수로 세어 만료일이 그만큼 늘어난다. 복원은 취소를 없던 일로 되돌리는 동작이기 때문이다(스키마 게이트 권고 3).
- 환불 줄은 원래 결제 줄과 연결하지 않는다. 취소·환불해도 원래 결제의 현금영수증 할 일은 그대로 남고 강사가 직접 정리한다. 환불과 영수증을 잇는 일은 Task 16(월 매출·미수금)에서 다시 본다(스키마 게이트 권고 4).
- 복원 상쇄 줄은 금액이 커도 현금영수증 할 일에 올리지 않는다.
- 환불 줄이 사라진 채 복원하면 오류가 나지만, 앱에서 결제 줄을 지우는 경로는 스튜디오 삭제뿐이라 방어 코드를 두지 않는다(스키마 게이트 권고 1).

### Task 14: 일회성 수업과 스튜디오 휴무일 (U13)

독립. T6(수업 수정 위자드)와 같은 시기에 한다. 스키마가 바뀐다.

**Files:**
- Modify: `db/schema_sqlite.sql` — `classes.one_off_date TEXT`(NULL이면 반복 수업), `studios.closed_dates TEXT NOT NULL DEFAULT ''`
- Modify: `backend/app.py` `get_classes_on_date()` (221행), `classes_endpoint()`, `class_detail()`, `studio_endpoint()`, `public_about()`
- Modify: `frontend/app.js` `CLASS_STEPS`, `renderScheduleTab()`
- Modify: `README.md`
- Test: `backend/smoke.py`

**요구사항:**
1. 판정은 `get_classes_on_date()` 한 곳에서 한다. 출석 매칭·체험 자리·월간 일정이 모두 이 함수를 지난다.
   - 스튜디오 `closed_dates`에 그 날짜가 있으면 빈 목록
   - `one_off_date`가 있는 수업은 그 날짜와 같을 때만 포함하고 `weekdays`는 보지 않는다
2. 수업 개설 위자드 첫 단계에 "매주 반복 / 하루만"을 묻는다. "하루만"이면 요일 단계 대신 날짜 단계가 나온다.
3. 일정 탭 위에 "스튜디오 휴무일" 카드(날짜 추가·삭제)를 둔다. 수업별 휴강일과 같은 모양이다.
4. 휴무일을 넣을 때 그날 진행 중인 체험 신청이 있으면 T7과 같은 방식으로 알려 주고 안내 문자로 잇는다.
5. 지난 일회성 수업은 "개설된 수업" 목록에서 접어 둔다.
6. 날짜 형식 검사는 04 3.7의 날짜 검사 함수를 쓴다.

**스모크 (2줄):**
- 스튜디오 휴무일로 지정한 날 → `GET /api/trials/slots`에 그 날짜가 없다
- 일회성 수업 → 그 달의 `GET /api/schedule`에서 그 날짜에만 나온다

### Task 15: 데모에서 스튜디오 만들기로 (U18)

독립. 20줄 이하 화면 수정이라 메인이 직접 한다.

**Files:**
- Modify: `frontend/app.js` `render()`의 `demoNote` (2373행)

**요구사항:**
1. 데모 안내 박스에 `내 스튜디오 만들기` 버튼을 넣는다. 누르면 `showHome(false)` 뒤 `openFlow('create')`를 부른다.
2. 수강생 화면(출석·체험·등록·소개)의 데모 안내에는 버튼을 넣지 않고 강사 화면(`mode === 'admin'`)에만 둔다.

**스모크:** 없음(화면).

---

## M4. 돈 흐름과 기록 (P6 뒤)

### Task 16: 월 매출과 미수금 (U17)

P5·P6(`payments`, 현금영수증 상태)와 Task 13 뒤에 한다.

**Files:**
- Modify: `backend/app.py` — `GET /api/payments/summary?month=YYYY-MM`
- Modify: `frontend/app.js` `historyTabHtml()` (1401행)
- Test: `backend/smoke.py`

**요구사항:**
1. 응답 구성:
   - `paid`: 그 달 `payments`의 합계, 결제 수단별·종류별(등록/재등록/연장/체험) 소계, 환불은 음수로 합산
   - `receivable`: 승인을 기다리는 금액 = 재등록 요청(`REQUESTED`) + 체험 신청(`REQUESTED`, 미입금·입금 보고 구분) + 등록 카드 대기(P3의 상품 금액). 건수와 합계
   - `cash_receipt_needed`: 현금영수증 미발급 건수
2. 기록 탭 맨 위에 카드 하나: `12월 받은 돈 1,240,000원 · 확인 대기 3건 330,000원`. 누르면 수단별 소계와 대기 목록이 펼쳐지고, 대기 건은 "할 일"의 해당 카드로 이어진다.
3. 월 이동은 기록 탭의 기존 `shiftHistoryMonth()`를 같이 쓴다.
4. 그래프·기간 비교·목표 매출은 만들지 않는다.
5. `month` 형식 검사는 V15의 것을 쓴다.

**스모크 (1줄):** 재등록 승인 2건(이체 22만 원, 카드 15만 원) 뒤 → `paid.total`이 37만 원이고 수단별 소계가 맞다.

### Task 17: 기록 종류 확장과 CSV (U16)

Task 16 뒤에 한다.

**Files:**
- Modify: `backend/app.py` `history()` (1718행) — `kind` 인자, `GET /api/history.csv`
- Modify: `frontend/app.js` `historyTabHtml()`
- Test: `backend/smoke.py`

**요구사항:**
1. `history()`에 `kind`를 받는다: `attendance`(기본, 지금 동작) · `payments` · `trials` · `contacts`. 종류마다 그 달의 목록을 준다. `contacts`는 `contact_logs`를 회원과 조인하고 스튜디오로 거른다(`contact_logs`에는 `studio_id`가 없다).
2. 기록 탭 위에 종류 칩 4개를 둔다. KPI 줄은 출석일 때만 보인다.
3. `GET /api/history.csv?kind=&month=`는 같은 조회를 표준 `csv` 모듈로 내보낸다.
   - UTF-8 BOM을 붙인다(엑셀에서 한글이 깨지지 않게)
   - `Content-Disposition: attachment; filename="goyo-<kind>-<month>.csv"`
   - 머리글은 한국어, 전화번호는 하이픈 넣은 표시 형식
   - `=`, `+`, `-`, `@`로 시작하는 칸은 앞에 `'`를 붙인다. 이름·메모는 수강생이 로그인 없이 넣는 값이라 엑셀 수식으로 실행될 수 있다
4. 설정 탭의 "백업(클립보드 JSON)"은 04 4장의 파일 내려받기 전환을 따른다. 여기서는 건드리지 않는다.

**스모크 (1줄):** `GET /api/history.csv?kind=attendance` → 200, `text/csv`, 첫 줄이 한국어 머리글이고 다른 스튜디오의 회원 이름이 없다.

---

## 5. 하지 않는 것

- 수업 예약·대기(수강생이 수업을 미리 잡는 기능). 유스케이스에 없고, 정원은 체험 자리만 센다(T4).
- 홀딩 요청·출석 요청을 저장하는 테이블. 문자 문의와 강사 처리로 끝낸다(Task 9, 11).
- 재등록 링크의 회원별 토큰(D5).
- 매출 그래프·정산·세금 계산(Task 16).
- 강사의 외부 출강 관리(use_cases.md "범위 밖").
- 알림톡·SMS 발송 API(04 0장 확정).

## 6. 완료 기준

- 1장 표의 "부분"·"없음" 27개가 모두 "됨"이 된다. 04의 L2 완료 기준(체험 → 등록 → 출석 → 재등록이 막다른 화면 없이 이어진다)에 홀딩·휴면·취소 경로가 더해진다.
- use_cases.md "점검 포인트 요약" 6개에 각각 화면으로 답할 수 있다.

| 점검 | 답이 되는 작업 |
| :--- | :--- |
| 1. 진입 경로마다 첫 화면의 행동이 하나 | Task 3, 4, 10 |
| 2. 이름+뒷자리 인증의 오용 범위 | A1, A2, 04 3.2 |
| 3. 입금 대기 상태가 신청자에게 보이는가 | Task 6, 8, A5 |
| 4. 같은 정보를 다시 입력하지 않는가 | Task 3, 7 |
| 5. 예외 규칙이 화면에 미리 적혀 있는가 | Task 2, 6, 9 |
| 6. 월 매출·미수금을 어디서 보는가 | Task 16, 17 |

- 스모크에 더해지는 항목은 13줄이다(Task 1·5·7·12·13·16·17 각 1, Task 2·11·14 각 2, Task 4는 기존 항목에 조건만 추가).

-- 회원 수만큼 되풀이되던 조회(수강권, 재등록 요청, 연락 기록)와 오늘 출석 조회가 표 전체를 훑지 않게 한다
CREATE INDEX idx_passes_member ON passes(member_id, id);
CREATE INDEX idx_renewals_member ON renewal_requests(member_id, id);
CREATE INDEX idx_contact_logs_member ON contact_logs(member_id, id);
CREATE INDEX idx_classes_studio ON classes(studio_id);
-- 출석 날짜는 session_date가 없으면 checked_at의 날짜를 쓴다. 조회가 쓰는 식 그대로 색인한다
CREATE INDEX idx_logs_studio_day ON attendance_logs(studio_id, (COALESCE(session_date, substr(checked_at, 1, 10))));

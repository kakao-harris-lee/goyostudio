-- 스튜디오 주소. 주소 검색(카카오 우편번호 서비스)에서 고른 값이고 addr_detail(층·호수, 60자)만 운영자가 적는다
-- zonecode 우편번호 5자리, road 도로명 주소, jibun 지번 주소, building 건물 이름, sido 시·도, sigungu 시·군·구, bname 법정동·리 이름, bcode 법정동 코드 10자리
ALTER TABLE studios ADD COLUMN addr_zonecode TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_road TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_jibun TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_building TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_sido TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_sigungu TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_bname TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_bcode TEXT NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN addr_detail TEXT NOT NULL DEFAULT '';

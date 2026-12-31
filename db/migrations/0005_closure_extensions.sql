CREATE TABLE closure_extensions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    studio_id       INTEGER NOT NULL,
    closed_date     TEXT NOT NULL,
    pass_id         INTEGER NOT NULL,
    member_id       INTEGER NOT NULL,
    end_date_before TEXT NOT NULL,
    end_date_after  TEXT NOT NULL,
    created_at      TEXT NOT NULL,
    reverted_at     TEXT,
    FOREIGN KEY (studio_id) REFERENCES studios(id) ON DELETE CASCADE,
    FOREIGN KEY (pass_id) REFERENCES passes(id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX idx_closure_extensions_pass ON closure_extensions(pass_id, closed_date) WHERE reverted_at IS NULL;
CREATE INDEX idx_closure_extensions_date ON closure_extensions(studio_id, closed_date);

INSERT OR IGNORE INTO message_templates (studio_id, code, title, tone, body, is_custom, is_builtin)
SELECT id, 'CLASS_CLOSED_EXTENDED', '휴강 · 만료일 연장 안내', 'soft',
       '[{studio}] {name}님, {target_date} 수업은 스튜디오 사정으로 쉬어요. 대신 수강권 만료일을 하루 늘려 {end_date}까지 이용하실 수 있어요. 양해 부탁드려요 :)', 0, 1
FROM studios;

INSERT OR IGNORE INTO message_templates (studio_id, code, title, tone, body, is_custom, is_builtin)
SELECT id, 'CLASS_CLOSED_EXTENDED', '휴강 · 만료일 연장 안내', 'plain',
       '[{studio}] {name}님, {target_date} 휴강 안내드립니다. 수강권 만료일을 하루 연장해 {end_date}까지 이용하실 수 있습니다.', 0, 1
FROM studios;

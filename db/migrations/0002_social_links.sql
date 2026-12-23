CREATE TABLE studio_social_links (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    studio_id    INTEGER NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
    provider     TEXT NOT NULL CHECK (provider IN ('kakao', 'naver', 'google')),
    provider_uid TEXT NOT NULL,
    linked_at    TEXT NOT NULL,
    UNIQUE (provider, provider_uid),
    UNIQUE (studio_id, provider)
);

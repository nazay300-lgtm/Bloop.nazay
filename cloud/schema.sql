CREATE TABLE IF NOT EXISTS users (
 code TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, display TEXT NOT NULL, secret_hash TEXT NOT NULL, last_seen INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS friendships (
 a TEXT NOT NULL REFERENCES users(code), b TEXT NOT NULL REFERENCES users(code), requested_by TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','accepted','declined')), updated INTEGER NOT NULL, PRIMARY KEY(a,b)
);
CREATE INDEX IF NOT EXISTS friendships_b ON friendships(b,state);
CREATE INDEX IF NOT EXISTS friendships_requester ON friendships(requested_by,state);
CREATE TABLE IF NOT EXISTS inbox (
 id TEXT PRIMARY KEY, sender TEXT NOT NULL REFERENCES users(code), recipient TEXT NOT NULL REFERENCES users(code), kind TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS inbox_recipient ON inbox(recipient,expires,created);
CREATE INDEX IF NOT EXISTS inbox_expiry ON inbox(expires);
CREATE TABLE IF NOT EXISTS registration_rate (bucket TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS users_secret ON users(secret_hash);

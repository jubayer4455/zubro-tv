-- Janala community directory (Cloudflare D1 / SQLite)
CREATE TABLE IF NOT EXISTS servers (
  id          TEXT PRIMARY KEY,           -- same id the app computes (serverIdFor)
  url         TEXT NOT NULL UNIQUE,       -- secrets already stripped
  kind        TEXT NOT NULL,
  name        TEXT NOT NULL,
  roots       TEXT,                       -- JSON array of sub-paths
  status      TEXT NOT NULL DEFAULT 'pending',  -- pending | verified | blocked
  created_at  INTEGER NOT NULL,
  verified_at INTEGER,
  submitter   TEXT,                       -- salted hash of IP (never the IP itself)
  reports     INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS servers_status ON servers(status);

-- which ISP (autonomous system) can reach which server — filled by the apps
CREATE TABLE IF NOT EXISTS reach (
  server_id TEXT NOT NULL,
  asn       INTEGER NOT NULL,
  isp       TEXT,
  ok        INTEGER NOT NULL DEFAULT 0,
  fail      INTEGER NOT NULL DEFAULT 0,
  last_ok   INTEGER,
  PRIMARY KEY (server_id, asn)
);

-- distinct people who confirmed a server works (2 needed for "verified")
CREATE TABLE IF NOT EXISTS witness (
  server_id TEXT NOT NULL,
  ip_hash   TEXT NOT NULL,
  PRIMARY KEY (server_id, ip_hash)
);

CREATE TABLE IF NOT EXISTS rate (
  key   TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset INTEGER NOT NULL
);

-- TV ⇄ phone pairing codes (10 minute lifetime)
CREATE TABLE IF NOT EXISTS pairs (
  code    TEXT PRIMARY KEY,
  url     TEXT,
  created INTEGER NOT NULL
);

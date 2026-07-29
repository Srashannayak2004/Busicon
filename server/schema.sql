-- Busicon production schema (PostgreSQL). Timestamps = epoch milliseconds stored as DOUBLE PRECISION
-- (exact for ms values < 2^53; avoids bigint string-parsing differences across pg clients).
-- Money = integer rupees (INR). Converted to paise only at the Razorpay API boundary.

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  email         TEXT UNIQUE NOT NULL,
  phone         TEXT,
  password_hash TEXT NOT NULL,
  roles         TEXT NOT NULL DEFAULT 'client',           -- csv: client,seller,admin
  hue           INTEGER NOT NULL DEFAULT 220,
  status        TEXT NOT NULL DEFAULT 'active',           -- active | suspended
  tos_at        DOUBLE PRECISION,
  created_at    DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS business_profiles (
  user_id                  TEXT PRIMARY KEY REFERENCES users(id),
  headline                 TEXT NOT NULL DEFAULT '',
  bio                      TEXT NOT NULL DEFAULT '',
  industry                 TEXT NOT NULL DEFAULT '',
  years                    INTEGER NOT NULL DEFAULT 0,
  experience_tier          TEXT NOT NULL DEFAULT 'new',    -- new | established
  price                    INTEGER NOT NULL DEFAULT 1000,
  is_free_available        BOOLEAN NOT NULL DEFAULT FALSE,
  availability             TEXT NOT NULL DEFAULT 'available', -- available | away | dnd
  requires_manual_approval BOOLEAN NOT NULL DEFAULT FALSE,
  sla_hours                INTEGER NOT NULL DEFAULT 24,
  max_concurrent           INTEGER NOT NULL DEFAULT 4,
  kyc_status               TEXT NOT NULL DEFAULT 'none',   -- none | pending | verified | rejected
  rating_avg               REAL NOT NULL DEFAULT 0,
  rating_count             INTEGER NOT NULL DEFAULT 0,
  total_sessions           INTEGER NOT NULL DEFAULT 0,
  sla_miss_count           INTEGER NOT NULL DEFAULT 0,
  languages                TEXT NOT NULL DEFAULT 'English',-- csv
  verified                 BOOLEAN NOT NULL DEFAULT FALSE,
  featured                 BOOLEAN NOT NULL DEFAULT FALSE,
  downranked               BOOLEAN NOT NULL DEFAULT FALSE,
  company                  TEXT DEFAULT '',
  joined_at                DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS client_profiles (
  user_id       TEXT PRIMARY KEY REFERENCES users(id),
  business_name TEXT DEFAULT '',
  industry      TEXT DEFAULT '',
  interests     TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS coupons (
  id      TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  code    TEXT NOT NULL,
  pct     INTEGER NOT NULL,
  used    BOOLEAN NOT NULL DEFAULT FALSE,
  note    TEXT DEFAULT ''
);

-- A Razorpay order created but not yet paid/captured.
CREATE TABLE IF NOT EXISTS pending_orders (
  order_id   TEXT PRIMARY KEY,               -- rzp order id (or sim_ id)
  client_id  TEXT NOT NULL,
  seller_id  TEXT NOT NULL,
  gross      INTEGER NOT NULL,               -- payable after discount
  list_price INTEGER NOT NULL,
  discount   INTEGER NOT NULL DEFAULT 0,
  coupon_id  TEXT,
  status     TEXT NOT NULL DEFAULT 'created',-- created | paid | expired
  created_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id             TEXT PRIMARY KEY,
  chat_id        TEXT,
  client_id      TEXT NOT NULL,
  seller_id      TEXT NOT NULL,
  gross          INTEGER NOT NULL,
  discount       INTEGER NOT NULL DEFAULT 0,
  fee            INTEGER NOT NULL,
  net            INTEGER NOT NULL,
  gateway_ref    TEXT,                        -- rzp payment id or sim ref
  rzp_order_id   TEXT,
  mode           TEXT NOT NULL DEFAULT 'simulated', -- razorpay | simulated
  status         TEXT NOT NULL DEFAULT 'held',      -- held | released | refunded
  refund_reason  TEXT,
  rzp_refund_id  TEXT,
  invoice_no     TEXT,
  coupon         TEXT,
  created_at     DOUBLE PRECISION NOT NULL,
  released_at    DOUBLE PRECISION,
  refunded_at    DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS chats (
  id                TEXT PRIMARY KEY,
  tx_id             TEXT,
  client_id         TEXT NOT NULL,
  seller_id         TEXT NOT NULL,
  status            TEXT NOT NULL,             -- pending_approval | awaiting_response | active | completed | refunded | declined | closed
  price             INTEGER NOT NULL DEFAULT 0,
  is_free           BOOLEAN NOT NULL DEFAULT FALSE,
  sla_deadline_at   DOUBLE PRECISION,
  sla_extended      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at        DOUBLE PRECISION NOT NULL,
  first_reply_at    DOUBLE PRECISION,
  escrow_release_at DOUBLE PRECISION,
  completed_at      DOUBLE PRECISION,
  last_msg_at       DOUBLE PRECISION,
  completed_by      TEXT,
  decline_reason    TEXT,
  refund_reason     TEXT
);

CREATE TABLE IF NOT EXISTS messages (
  id        TEXT PRIMARY KEY,
  chat_id   TEXT NOT NULL REFERENCES chats(id),
  sender_id TEXT NOT NULL,
  text      TEXT DEFAULT '',
  sent_at   DOUBLE PRECISION NOT NULL,
  read_at   DOUBLE PRECISION,
  flagged   BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_messages_chat ON messages(chat_id, sent_at);

CREATE TABLE IF NOT EXISTS reviews (
  id          TEXT PRIMARY KEY,
  chat_id     TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  reviewee_id TEXT NOT NULL,
  rating      INTEGER NOT NULL,
  comment     TEXT DEFAULT '',
  created_at  DOUBLE PRECISION NOT NULL,
  flagged     BOOLEAN NOT NULL DEFAULT FALSE,
  hidden      BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON reviews(reviewee_id);

CREATE TABLE IF NOT EXISTS payouts (
  id           TEXT PRIMARY KEY,
  seller_id    TEXT NOT NULL,
  amount       INTEGER NOT NULL,
  method       TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'requested', -- requested | paid | rejected
  requested_at DOUBLE PRECISION NOT NULL,
  processed_at DOUBLE PRECISION,
  bank_ref     TEXT
);

CREATE TABLE IF NOT EXISTS kyc_records (
  user_id      TEXT PRIMARY KEY,
  pan          TEXT,
  gstin        TEXT,
  upi          TEXT,
  status       TEXT NOT NULL DEFAULT 'pending',   -- pending | verified | rejected
  submitted_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,
  icon       TEXT DEFAULT 'bell',
  title      TEXT NOT NULL,
  body       TEXT DEFAULT '',
  link       TEXT,
  created_at DOUBLE PRECISION NOT NULL,
  read       BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);

CREATE TABLE IF NOT EXISTS disputes (
  id          TEXT PRIMARY KEY,
  chat_id     TEXT NOT NULL,
  raised_by   TEXT NOT NULL,
  reason      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open',       -- open | refunded | released
  created_at  DOUBLE PRECISION NOT NULL,
  resolved_at DOUBLE PRECISION
);

CREATE TABLE IF NOT EXISTS flags (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL,                       -- message | review
  ref_id     TEXT,
  chat_id    TEXT,
  reason     TEXT NOT NULL,
  status     TEXT NOT NULL DEFAULT 'open',        -- open | dismissed | removed
  created_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL                              -- JSON string
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id          TEXT PRIMARY KEY,                    -- rzp event id (dedupe)
  event       TEXT NOT NULL,
  received_at DOUBLE PRECISION NOT NULL
);

CREATE TABLE IF NOT EXISTS metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  payload JSONB NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_lower ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  payload JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

CREATE TABLE IF NOT EXISTS comments (
  seq BIGSERIAL PRIMARY KEY,
  thread_key TEXT NOT NULL,
  id TEXT NOT NULL,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  UNIQUE (thread_key, id)
);
CREATE INDEX IF NOT EXISTS idx_comments_thread ON comments (thread_key, seq);

CREATE TABLE IF NOT EXISTS feedback (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL
);

CREATE TABLE IF NOT EXISTS practice_groups (
  slug TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (slug, user_id)
);

CREATE TABLE IF NOT EXISTS practice_attempts (
  slug TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  PRIMARY KEY (slug, user_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_practice_attempts_user ON practice_attempts (user_id, slug);

CREATE TABLE IF NOT EXISTS practice_daily_activity (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0 CHECK (count >= 0),
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS question_categories (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT 'blue',
  visibility TEXT NOT NULL CHECK (visibility IN ('public','private')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_question_categories_slug ON question_categories (slug);

CREATE TABLE IF NOT EXISTS question_category_items (
  category_id TEXT NOT NULL REFERENCES question_categories(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  added_at TEXT NOT NULL,
  PRIMARY KEY (category_id, question_id)
);

CREATE TABLE IF NOT EXISTS memory_decks (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  scope_key TEXT NOT NULL,
  payload JSONB,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, slug, scope_key)
);

CREATE TABLE IF NOT EXISTS issues (
  num BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT 'other',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  pinned INTEGER NOT NULL DEFAULT 0,
  bank_slug TEXT NOT NULL DEFAULT '',
  bank_course TEXT NOT NULL DEFAULT '',
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  closed_by_id TEXT,
  closed_by_name TEXT
);

CREATE TABLE IF NOT EXISTS issue_comments (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  parent_id TEXT,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_issue_comments_issue ON issue_comments (issue_id, seq);

CREATE TABLE IF NOT EXISTS issue_upvotes (
  issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (issue_id, user_id)
);

CREATE TABLE IF NOT EXISTS mock_exam_records (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0 AND score <= 100),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  unanswered_count INTEGER NOT NULL DEFAULT 0 CHECK (unanswered_count >= 0),
  total_count INTEGER NOT NULL DEFAULT 0 CHECK (total_count >= 0),
  gradable_count INTEGER NOT NULL DEFAULT 0 CHECK (gradable_count >= 0),
  duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bank_exam_reports (
  id TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name TEXT NOT NULL,
  verdict TEXT NOT NULL CHECK (verdict IN ('red', 'black')),
  hit_rate INTEGER CHECK (hit_rate IS NULL OR (hit_rate >= 0 AND hit_rate <= 100)),
  semester TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (slug, user_id)
);

CREATE TABLE IF NOT EXISTS question_ai_explanations (
  slug TEXT NOT NULL,
  question_id TEXT NOT NULL,
  explanation TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  PRIMARY KEY (slug, question_id)
);

CREATE TABLE IF NOT EXISTS comment_votes (
  target_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value SMALLINT NOT NULL CHECK (value IN (-1, 1)),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (target_id, user_id)
);

CREATE TABLE IF NOT EXISTS user_notifications (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON user_notifications (recipient_id, seq DESC);

CREATE TABLE IF NOT EXISTS direct_messages (
  seq BIGSERIAL PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  thread_key TEXT NOT NULL,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dm_thread ON direct_messages (thread_key, seq DESC);
CREATE INDEX IF NOT EXISTS idx_dm_recipient_unread ON direct_messages (recipient_id) WHERE read_at IS NULL;

CREATE TABLE IF NOT EXISTS question_favorites (
  slug TEXT NOT NULL,
  question_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY (slug, question_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_question_favorites_slug ON question_favorites (slug, question_id);

CREATE TABLE IF NOT EXISTS student_verifications (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  cumt_email TEXT NOT NULL,
  verified_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_verifications_sid ON student_verifications (LOWER(student_id));
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_verifications_email ON student_verifications (LOWER(cumt_email));

CREATE TABLE IF NOT EXISTS student_verify_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  cumt_email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  consumed_at BIGINT
);

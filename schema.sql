-- Cloudflare D1 数据库表结构：用户账号隔离、学习进度、答题记录（保留历史错题）、笔记
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- 小节学习进度表（每节是否完成）
CREATE TABLE IF NOT EXISTS section_progress (
  user_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  completed INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, section_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 题目答题记录表（每道题独立保存：最近答案、状态、作答次数、曾经答错标记、最近时间）
CREATE TABLE IF NOT EXISTS question_records (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  answered INTEGER NOT NULL DEFAULT 0,
  last_answer TEXT,
  correct_answer TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unanswered',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  ever_wrong INTEGER NOT NULL DEFAULT 0,
  last_answered_at TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, question_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_qr_user_wrong ON question_records(user_id, ever_wrong, status);

-- 用户题目笔记表
CREATE TABLE IF NOT EXISTS user_notes (
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  note_text TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, question_id),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

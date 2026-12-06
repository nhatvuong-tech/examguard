'use strict';

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.EXAM_GUARD_DB || path.join(__dirname, 'exam-guard.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'admin')),
    student_code TEXT UNIQUE,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE COLLATE NOCASE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 1 AND 240),
    is_active INTEGER NOT NULL DEFAULT 1,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    position INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS options (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    label TEXT NOT NULL,
    text TEXT NOT NULL,
    is_correct INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exam_id INTEGER NOT NULL REFERENCES exams(id),
    student_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('in_progress', 'violated', 'locked', 'submitted')),
    started_at TEXT NOT NULL,
    deadline_at TEXT NOT NULL,
    submitted_at TEXT,
    locked_at TEXT,
    last_activity_at TEXT NOT NULL,
    score REAL,
    correct_count INTEGER,
    wrong_count INTEGER,
    unanswered_count INTEGER,
    submission_reason TEXT,
    UNIQUE (exam_id, student_id)
  );

  CREATE TABLE IF NOT EXISTS answers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id),
    option_id INTEGER NOT NULL REFERENCES options(id),
    answered_at TEXT NOT NULL,
    UNIQUE (attempt_id, question_id)
  );

  CREATE TABLE IF NOT EXISTS violations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    type TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    occurred_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attempt_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    event_type TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts(student_id);
  CREATE INDEX IF NOT EXISTS idx_attempts_exam ON attempts(exam_id);
  CREATE INDEX IF NOT EXISTS idx_attempts_status ON attempts(status);
  CREATE INDEX IF NOT EXISTS idx_violations_attempt ON violations(attempt_id);
  CREATE INDEX IF NOT EXISTS idx_answers_attempt ON answers(attempt_id);
`);

const statements = {
  findUserByUsername: db.prepare('SELECT * FROM users WHERE username = ?'),
  findUserById: db.prepare('SELECT * FROM users WHERE id = ?'),
  insertSession: db.prepare(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token = ?'),
  cleanSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
  findExamByCode: db.prepare('SELECT * FROM exams WHERE code = ? COLLATE NOCASE'),
  findAttempt: db.prepare('SELECT * FROM attempts WHERE id = ?'),
  findAttemptForStudentExam: db.prepare(
    'SELECT * FROM attempts WHERE student_id = ? AND exam_id = ?'
  ),
  insertAttempt: db.prepare(`
    INSERT INTO attempts (exam_id, student_id, status, started_at, deadline_at, last_activity_at)
    VALUES (?, ?, 'in_progress', ?, ?, ?)
  `),
  insertEvent: db.prepare(
    'INSERT INTO attempt_events (attempt_id, event_type, message, created_at) VALUES (?, ?, ?, ?)'
  ),
  touchAttempt: db.prepare('UPDATE attempts SET last_activity_at = ? WHERE id = ?'),
  countViolations: db.prepare('SELECT COUNT(*) AS count FROM violations WHERE attempt_id = ?'),
  recentViolation: db.prepare(`
    SELECT * FROM violations
    WHERE attempt_id = ? AND type = ?
    ORDER BY occurred_at DESC LIMIT 1
  `),
  insertViolation: db.prepare(`
    INSERT INTO violations (attempt_id, type, detail, occurred_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `),
  setViolated: db.prepare(`
    UPDATE attempts
    SET status = 'violated', locked_at = ?, last_activity_at = ?
    WHERE id = ? AND status = 'in_progress'
  `),
  setLocked: db.prepare(`
    UPDATE attempts
    SET status = 'locked', submitted_at = ?, locked_at = COALESCE(locked_at, ?),
        score = ?, correct_count = ?, wrong_count = ?, unanswered_count = ?, submission_reason = ?
    WHERE id = ?
  `),
  setSubmitted: db.prepare(`
    UPDATE attempts
    SET status = 'submitted', submitted_at = ?, score = ?, correct_count = ?, wrong_count = ?,
        unanswered_count = ?, submission_reason = ?
    WHERE id = ?
  `),
  upsertAnswer: db.prepare(`
    INSERT INTO answers (attempt_id, question_id, option_id, answered_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (attempt_id, question_id)
    DO UPDATE SET option_id = excluded.option_id, answered_at = excluded.answered_at
  `),
  deleteAnswer: db.prepare('DELETE FROM answers WHERE attempt_id = ? AND question_id = ?'),
};

/** Xóa session hết hạn, gọi định kỳ để bảng không phình to. */
function purgeExpiredSessions() {
  statements.cleanSessions.run(new Date().toISOString());
}

module.exports = {
  db,
  DB_PATH,
  statements,
  purgeExpiredSessions,
};

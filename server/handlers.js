'use strict';

const { db, statements } = require('./db');
const { HttpError, nowIso, roundScore } = require('./http');
const { getActiveAttempt, saveAnswer, finalizeAttempt } = require('./attempts');
const {
  recordVisibilityViolation,
  countViolations,
  recordEvent,
  assertEditable,
} = require('./anti-cheat');
const {
  hashPassword,
  verifyPassword,
  createSessionToken,
  sessionCookie,
  clearSessionCookie,
  getSessionToken,
} = require('./auth');
const { publicUser } = require('./http');
const { SESSION_TTL_MS } = require('./auth');
const { requireAuth, requireAdmin } = require('./guards');
const { getExamByCode, getExamForStudent, cleanText, assert } = require('./domain');

function handleRegister(body) {
  const username = cleanText(body.username, 60);
  const password = String(body.password || '');
  const fullName = cleanText(body.fullName, 100);
  const studentCode = cleanText(body.studentCode, 20);

  assert(username.length >= 3, 400, 'Tên đăng nhập >= 3 ký tự.', 'VALIDATION');
  assert(password.length >= 6, 400, 'Mật khẩu >= 6 ký tự.', 'VALIDATION');
  assert(fullName.length >= 3, 400, 'Họ tên >= 3 ký tự.', 'VALIDATION');

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  assert(!existing, 409, 'Tên đăng nhập đã tồn tại.', 'USER_EXISTS');

  db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, student_code, created_at)
    VALUES (?, ?, ?, 'student', ?, ?)
  `).run(username, hashPassword(password), fullName, studentCode || null, nowIso());

  return { ok: true };
}

  const username = cleanText(body.username, 60);
  const password = String(body.password || '');
  const examCode = cleanText(body.examCode, 40);

  assert(username.length >= 3, 400, 'Tên đăng nhập phải có ít nhất 3 ký tự.', 'VALIDATION');
  assert(password.length >= 6, 400, 'Mật khẩu phải có ít nhất 6 ký tự.', 'VALIDATION');
  assert(examCode.length >= 3, 400, 'Mã bài thi phải có ít nhất 3 ký tự.', 'VALIDATION');

  const user = statements.findUserByUsername.get(username);
  assert(user && verifyPassword(password, user.password_hash), 401,
    'Tên đăng nhập hoặc mật khẩu không đúng.', 'BAD_CREDENTIALS');

  const exam = getExamByCode(examCode);
  assert(exam, 404, 'Mã bài thi không tồn tại.', 'EXAM_NOT_FOUND');
  assert(exam.is_active === 1, 409, 'Bài thi này hiện không mở.', 'EXAM_INACTIVE');

  if (user.role === 'student') {
    const existing = db
      .prepare('SELECT * FROM attempts WHERE student_id = ? AND exam_id = ?')
      .get(user.id, exam.id);
    if (existing && existing.status !== 'in_progress') {
      throw new HttpError(409, 'Bạn đã hoàn thành bài thi này.', 'ATTEMPT_CLOSED');
    }
  }

  const token = createSessionToken();
  statements.insertSession.run(token, user.id, nowIso(), new Date(Date.now() + SESSION_TTL_MS).toISOString());
  res.setHeader('Set-Cookie', sessionCookie(token));
  return { user: publicUser(user), exam: { id: exam.id, code: exam.code, title: exam.title } };
}

function handleLogout(req, res) {
  const token = getSessionToken(req);
  if (token) statements.deleteSession.run(token);
  res.setHeader('Set-Cookie', clearSessionCookie());
  return { ok: true };
}

function handleMe(req) {
  const user = requireAuth(req);
  return { user };
}

function handleStartAttempt(req, res, body) {
  const user = requireAuth(req);
  assert(user.role === 'student', 403, 'Chỉ học sinh mới làm bài thi.', 'FORBIDDEN');

  const examId = Number(body.examId);
  assert(Number.isInteger(examId) && examId > 0, 400, 'Bài thi không hợp lệ.', 'VALIDATION');

  const exam = db.prepare('SELECT * FROM exams WHERE id = ?').get(examId);
  assert(exam && exam.is_active === 1, 404, 'Bài thi không tồn tại hoặc đã bị đóng.', 'EXAM_NOT_FOUND');

  let attempt = getActiveAttempt(examId, user.id);
  const finished = db
    .prepare('SELECT * FROM attempts WHERE student_id = ? AND exam_id = ? AND status != ?')
    .get(user.id, examId, 'in_progress');
  assert(!finished, 409, 'Bạn đã có bài thi kết thúc cho đề này.', 'ATTEMPT_CLOSED');

  let created = false;
  if (!attempt) {
    const startedAt = nowIso();
    const deadlineAt = new Date(Date.now() + exam.duration_minutes * 60_000).toISOString();
    const info = statements.insertAttempt.run(examId, user.id, startedAt, deadlineAt, startedAt);
    attempt = statements.findAttempt.get(Number(info.lastInsertRowid));
    created = true;
    recordEvent(attempt.id, 'start', 'Bắt đầu làm bài thi.');
  }

  return {
    created,
    attempt: serializeAttempt(attempt),
    exam: getExamForStudent(examId),
    savedAnswers: loadSavedAnswers(attempt.id),
    violations: listViolationTimes(attempt.id),
  };
}

function loadSavedAnswers(attemptId) {
  const rows = db
    .prepare('SELECT question_id, option_id FROM answers WHERE attempt_id = ?')
    .all(attemptId);
  const map = {};
  for (const row of rows) map[String(row.question_id)] = row.option_id;
  return map;
}

function listViolationTimes(attemptId) {
  return db
    .prepare('SELECT occurred_at, type, detail FROM violations WHERE attempt_id = ? ORDER BY occurred_at')
    .all(attemptId);
}

function serializeAttempt(attempt) {
  const remaining = Math.max(0, Math.ceil((Date.parse(attempt.deadline_at) - Date.now()) / 1000));
  return {
    id: attempt.id,
    status: attempt.status,
    startedAt: attempt.started_at,
    deadlineAt: attempt.deadline_at,
    remainingSeconds: remaining,
  };
}

function handleSaveAnswer(req, body) {
  const user = requireAuth(req);
  const attemptId = Number(body.attemptId);
  const questionId = Number(body.questionId);
  const optionId = Number(body.optionId);
  assert(
    Number.isInteger(attemptId) && Number.isInteger(questionId) && Number.isInteger(optionId),
    400,
    'Dữ liệu gửi lên không hợp lệ.',
    'VALIDATION'
  );

  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ? AND student_id = ?').get(attemptId, user.id);
  assertEditable(attempt);

  const nowPassed = Date.parse(attempt.deadline_at) < Date.now();
  if (nowPassed) {
    finalizeAttempt(attempt.id, 'student', nowIso());
    throw new HttpError(409, 'Đã hết thời gian làm bài.', 'TIME_UP');
  }

  const ok = saveAnswer(attemptId, questionId, optionId);
  assert(ok, 409, 'Không thể lưu câu trả lời.', 'SAVE_FAILED');
  const count = db.prepare('SELECT COUNT(*) AS count FROM answers WHERE attempt_id = ?').get(attemptId).count;
  return { saved: true, answeredCount: count };
}

function handleSubmit(req, body) {
  const user = requireAuth(req);
  const attemptId = Number(body.attemptId);
  assert(Number.isInteger(attemptId), 400, 'Dữ liệu không hợp lệ.', 'VALIDATION');
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ? AND student_id = ?').get(attemptId, user.id);

  if (attempt && attempt.status === 'in_progress') {
    const result = finalizeAttempt(attempt.id, 'student');
    recordEvent(attempt.id, 'submit', 'Thí sinh nộp bài.');
    return { submitted: true, reason: 'student', result };
  }
  if (attempt && (attempt.status === 'locked' || attempt.status === 'violated' || attempt.status === 'submitted')) {
    return { submitted: true, reason: attempt.submission_reason || 'student', result: readResult(attempt.id) };
  }
  throw new HttpError(404, 'Không tìm thấy bài thi.', 'ATTEMPT_NOT_FOUND');
}

function readResult(attemptId) {
  const attempt = statements.findAttempt.get(attemptId);
  if (!attempt) return null;
  return {
    score: attempt.score ?? 0,
    correct: attempt.correct_count ?? 0,
    wrong: attempt.wrong_count ?? 0,
    unanswered: attempt.unanswered_count ?? 0,
  };
}

function handleReportViolation(req, body) {
  const user = requireAuth(req);
  const attemptId = Number(body.attemptId);
  assert(Number.isInteger(attemptId), 400, 'Dữ liệu không hợp lệ.', 'VALIDATION');

  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ? AND student_id = ?').get(attemptId, user.id);
  assert(attempt, 404, 'Không tìm thấy bài thi.', 'ATTEMPT_NOT_FOUND');

  const outcome = recordVisibilityViolation(attemptId, cleanText(body.detail, 200), body.occurredAt || null);
  return { ...outcome, status: outcome.accepted ? 'locked' : attempt.status, count: countViolations(attemptId) };
}

function handleAttemptState(req, query) {
  const user = requireAuth(req);
  const attemptId = Number(query.get('attemptId'));
  assert(Number.isInteger(attemptId), 400, 'Dữ liệu không hợp lệ.', 'VALIDATION');
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ? AND student_id = ?').get(attemptId, user.id);
  assert(attempt, 404, 'Không tìm thấy bài thi.', 'ATTEMPT_NOT_FOUND');
  return {
    attempt: serializeAttempt(attempt),
    violations: listViolationTimes(attempt.id),
    violationCount: countViolations(attempt.id),
  };
}

function handleMyAttempts(req) {
  const user = requireAuth(req);
  const rows = db.prepare(`
    SELECT a.*, e.title AS exam_title, e.code AS exam_code
    FROM attempts a JOIN exams e ON e.id = a.exam_id
    WHERE a.student_id = ?
    ORDER BY a.started_at DESC
  `).all(user.id);
  return rows.map((row) => ({
    id: row.id,
    examTitle: row.exam_title,
    examCode: row.exam_code,
    status: row.status,
    score: row.score,
    correct: row.correct_count,
    wrong: row.wrong_count,
    startedAt: row.started_at,
    submittedAt: row.submitted_at,
    violationCount: countViolations(row.id),
  }));
}

function handleStudentAttemptDetail(req, attemptId) {
  const user = requireAuth(req);
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ? AND student_id = ?').get(attemptId, user.id);
  assert(attempt, 404, 'Không tìm thấy bài thi.', 'ATTEMPT_NOT_FOUND');
  const exam = db.prepare('SELECT code, title FROM exams WHERE id = ?').get(attempt.exam_id);
  const student = db.prepare('SELECT username, full_name, student_code FROM users WHERE id = ?').get(user.id);
  return {
    attempt: {
      id: attempt.id,
      status: attempt.status,
      startedAt: attempt.started_at,
      deadlineAt: attempt.deadline_at,
      submittedAt: attempt.submitted_at,
      score: attempt.score,
      correct: attempt.correct_count,
      wrong: attempt.wrong_count,
      unanswered: attempt.unanswered_count,
      submissionReason: attempt.submission_reason,
    },
    exam,
    student,
    violations: listViolationTimes(attemptId),
  };
}

function handleAdminOverview() {
  const totals = {
    students: db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'student'").get().count,
    exams: db.prepare('SELECT COUNT(*) AS count FROM exams').get().count,
    attempts: db.prepare('SELECT COUNT(*) AS count FROM attempts').get().count,
    violations: db.prepare('SELECT COUNT(*) AS count FROM violations').get().count,
  };
  const byStatus = {};
  for (const row of db.prepare('SELECT status, COUNT(*) AS count FROM attempts GROUP BY status').all()) {
    byStatus[row.status] = row.count;
  }
  return { totals, byStatus };
}

function handleAdminStudents(req) {
  requireAdmin(req);
  return db.prepare(`
    SELECT u.id, u.username, u.full_name, u.student_code,
      (SELECT COUNT(*) FROM attempts a WHERE a.student_id = u.id) AS attempt_count,
      (SELECT COUNT(*) FROM violations v JOIN attempts a ON a.id = v.attempt_id WHERE a.student_id = u.id) AS violation_count
    FROM users WHERE role = 'student' ORDER BY u.full_name
  `).all();
}

function listAttemptsForAdmin() {
  return db.prepare(`
    SELECT a.id, a.status, a.started_at, a.deadline_at, a.submitted_at, a.score,
      a.correct_count, a.wrong_count, a.unanswered_count, a.submission_reason,
      (SELECT COUNT(*) FROM violations v WHERE v.attempt_id = a.id) AS violation_count,
      e.title AS exam_title, e.code AS exam_code,
      u.full_name AS student_name, u.username AS student_username, u.student_code
    FROM attempts a
    JOIN exams e ON e.id = a.exam_id
    JOIN users u ON u.id = a.student_id
    ORDER BY a.started_at DESC
  `).all();
}

function attemptDetail(attemptId) {
  const attempt = db.prepare('SELECT * FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt) return null;
  const student = db.prepare('SELECT username, full_name, student_code FROM users WHERE id = ?').get(attempt.student_id);
  const exam = db.prepare('SELECT code, title FROM exams WHERE id = ?').get(attempt.exam_id);
  const answers = db.prepare(`
    SELECT q.prompt, o.label, o2.text AS chosen
    FROM answers a
    JOIN questions q ON q.id = a.question_id
    JOIN options o ON o.id = a.option_id
    JOIN options o2 ON o2.id = a.option_id
    WHERE a.attempt_id = ? ORDER BY q.position
  `).all(attemptId);
  return {
    attempt: {
      id: attempt.id,
      status: attempt.status,
      startedAt: attempt.started_at,
      deadlineAt: attempt.deadline_at,
      submittedAt: attempt.submitted_at,
      score: attempt.score,
      correct: attempt.correct_count,
      wrong: attempt.wrong_count,
      submissionReason: attempt.submission_reason,
    },
    student,
    exam,
    violations: listViolationTimes(attemptId),
    events: db.prepare('SELECT event_type, message, created_at FROM attempt_events WHERE attempt_id = ? ORDER BY id').all(attemptId),
    answers,
  };
}

function handleCreateExam(req, body) {
  const admin = requireAdmin(req);
  const code = cleanText(body.code, 20).toUpperCase();
  const title = cleanText(body.title, 120);
  const description = cleanText(body.description, 300);
  const duration = Number(body.durationMinutes);
  const questions = Array.isArray(body.questions) ? body.questions : [];

  assert(code.length >= 3, 400, 'Mã đề phải có ít nhất 3 ký tự.', 'VALIDATION');
  assert(title.length >= 3, 400, 'Tên đề thi phải có ít nhất 3 ký tự.', 'VALIDATION');
  assert(Number.isInteger(duration) && duration >= 1 && duration <= 240, 400,
    'Thời gian thi từ 1 đến 240 phút.', 'VALIDATION');
  assert(questions.length >= 1, 400, 'Cần ít nhất một câu hỏi.', 'VALIDATION');

  questions.forEach((q, index) => {
    const prompt = cleanText(q.prompt, 500);
    assert(prompt.length >= 5, 400, `Câu hỏi ${index + 1} chưa hợp lệ.`, 'VALIDATION');
    const options = Array.isArray(q.options) ? q.options.map((o) => cleanText(o, 200)) : [];
    assert(options.length >= 2 && options.every((o) => o.length >= 1), 400,
      `Câu hỏi ${index + 1} cần ít nhất 2 đáp án.`, 'VALIDATION');
    assert(Number.isInteger(q.correctIndex) && q.correctIndex >= 0 && q.correctIndex < options.length,
      400, `Câu hỏi ${index + 1} chưa chọn đáp án đúng.`, 'VALIDATION');
  });

  assert(!getExamByCode(code), 409, 'Mã đề đã tồn tại.', 'EXAM_EXISTS');

  db.exec('BEGIN IMMEDIATE');
  try {
    const examId = Number(db.prepare(`
      INSERT INTO exams (code, title, description, duration_minutes, is_active, created_by, created_at)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run(code, title, description, duration, admin.id, nowIso()).lastInsertRowid);

    const insertQuestion = db.prepare('INSERT INTO questions (exam_id, prompt, position) VALUES (?, ?, ?)');
    const insertOption = db.prepare('INSERT INTO options (question_id, label, text, is_correct, position) VALUES (?, ?, ?, ?, ?)');
    const labels = ['A', 'B', 'C', 'D'];
    questions.forEach((q, index) => {
      const questionId = Number(insertQuestion.run(examId, cleanText(q.prompt, 500), index + 1).lastInsertRowid);
      q.options.forEach((optionText, optionIndex) => {
        insertOption.run(questionId, labels[optionIndex], optionText, optionIndex === q.correctIndex ? 1 : 0, optionIndex + 1);
      });
    });
    db.exec('COMMIT');
    return { examId, code, title, questionCount: questions.length };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function handleExamList(req) {
  requireAdmin(req);
  return db.prepare(`
    SELECT e.id, e.code, e.title, e.duration_minutes, e.is_active,
      (SELECT COUNT(*) FROM questions q WHERE q.exam_id = e.id) AS question_count,
      (SELECT COUNT(*) FROM attempts a WHERE a.exam_id = e.id) AS attempt_count
    FROM exams e ORDER BY e.created_at DESC
  `).all();
}

module.exports = {
  handleRegister,
  handleLogin, handleLogout, handleMe,
  handleStartAttempt, handleSaveAnswer, handleSubmit,
  handleReportViolation, handleAttemptState, handleMyAttempts,
  handleStudentAttemptDetail,
  handleAdminOverview, handleAdminStudents, handleCreateExam,
  handleExamList, attemptDetail, listAttemptsForAdmin,
  loadSavedAnswers, listViolationTimes, serializeAttempt,
};

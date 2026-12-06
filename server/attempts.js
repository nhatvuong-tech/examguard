'use strict';

const { db } = require('./db');
const { nowIso, roundScore } = require('./http');

/** Lấy attempt của học sinh đang chạy cho một exam. */
function getActiveAttempt(examId, studentId) {
  return db
    .prepare(
      "SELECT * FROM attempts WHERE student_id = ? AND exam_id = ? AND status = 'in_progress'"
    )
    .get(studentId, examId);
}

/** Compute the graded result of an attempt (used for both submit paths). */
function gradeAttempt(attemptId) {
  const answers = db
    .prepare(
      `SELECT a.question_id, a.option_id, o.is_correct
       FROM answers a JOIN options o ON o.id = a.option_id
       WHERE a.attempt_id = ?`
    )
    .all(attemptId);
  const totals = db
    .prepare('SELECT COUNT(*) AS total FROM questions WHERE exam_id = (SELECT exam_id FROM attempts WHERE id = ?)')
    .get(attemptId);
  const total = totals.total;
  const answered = answers.length;
  const correct = answers.filter((a) => a.is_correct === 1).length;
  const wrong = answered - correct;
  const score = total > 0 ? roundScore((correct / total) * 10) : 0;
  return { total, answered, correct, wrong, unanswered: total - answered, score };
}

/** Lưu đáp án một câu hỏi, trả về false nếu attempt không còn 'in_progress'. */
function saveAnswer(attemptId, questionId, optionId) {
  const attempt = db.prepare('SELECT id, exam_id, status FROM attempts WHERE id = ?').get(attemptId);
  if (!attempt || attempt.status !== 'in_progress') return false;
  const question = db
    .prepare('SELECT id FROM questions WHERE id = ? AND exam_id = ?')
    .get(questionId, attempt.exam_id);
  if (!question) return false;
  const option = db
    .prepare('SELECT id FROM options WHERE id = ? AND question_id = ?')
    .get(optionId, questionId);
  if (!option) return false;

  db.prepare(`
    INSERT INTO answers (attempt_id, question_id, option_id, answered_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT (attempt_id, question_id)
    DO UPDATE SET option_id = excluded.option_id, answered_at = excluded.answered_at
  `).run(attemptId, questionId, optionId);

  db.prepare('UPDATE attempts SET last_activity_at = ? WHERE id = ?').run(nowIso(), attemptId);
  return true;
}

/**
 * Chấm điểm và đóng bài: dùng chung cho nộp bài thường và tự động nộp do khóa.
 * reason: 'student' (thí sinh nộp) hoặc 'auto_lock' (bị khóa do vi phạm).
 */
function finalizeAttempt(attemptId, reason, submittedAt = nowIso()) {
  const result = gradeAttempt(attemptId);
  const status = reason === 'auto_lock' ? 'locked' : 'submitted';
  db.prepare(`
    UPDATE attempts
    SET status = ?, submitted_at = ?, score = ?, correct_count = ?, wrong_count = ?,
        unanswered_count = ?, submission_reason = ?
    WHERE id = ?
  `).run(
    status,
    submittedAt,
    result.score,
    result.correct,
    result.wrong,
    result.unanswered,
    reason,
    attemptId
  );
  return { ...result, status };
}

module.exports = {
  getActiveAttempt,
  gradeAttempt,
  saveAnswer,
  finalizeAttempt,
};

'use strict';

const { db, statements } = require('./db');
const { HttpError, nowIso } = require('./http');
const { getActiveAttempt, finalizeAttempt } = require('./attempts');

/**
 * Cơ chế chống ghi nhận vi phạm trùng lặp:
 * - Debounce: trong VIOLATION_DEBOUNCE_MS, nhiều sự kiện hidden chỉ tính một lần.
 * - Cooldown: sau khi ghi nhận, chờ COOLDOWN_MS mới chấp nhận sự kiện kế tiếp.
 */
const VIOLATION_DEBOUNCE_MS = 800;
const VIOLATION_COOLDOWN_MS = 10_000;
const RAPID_CHECK_LIMIT = 5;

const lastRecordedAt = new Map(); // attemptId -> timestamp(ms) của lần ghi nhận gần nhất

/** Ghi sự kiện hệ thống (không phải vi phạm) để phục vụ giám sát. */
function recordEvent(attemptId, eventType, message = '') {
  statements.insertEvent.run(attemptId, eventType, message, nowIso());
}

/** Số lần vi phạm đã ghi nhận của một attempt. */
function countViolations(attemptId) {
  return statements.countViolations.get(attemptId).count;
}

/**
 * Ghi nhận vi phạm Visibility API cho attempt.
 * - Chỉ áp dụng cho attempt đang 'in_progress'.
 * - Debounce + cooldown chống trùng lặp trong cùng thời điểm.
 * - Đánh dấu 'violated' và khóa bài: tự động chấm điểm + nộp ngay (auto lock).
 */
function recordVisibilityViolation(attemptId, detail = '', occurredAtIso = null) {
  const attempt = db
    .prepare('SELECT id, status, locked_at FROM attempts WHERE id = ?')
    .get(attemptId);
  if (!attempt || attempt.status !== 'in_progress') {
    return { accepted: false, reason: 'attempt_not_in_progress' };
  }

  const now = Date.now();
  const lastMs = lastRecordedAt.get(attemptId) || 0;
  if (now - lastMs < VIOLATION_DEBOUNCE_MS) {
    return { accepted: false, reason: 'debounced' };
  }
  const lastViolation = statements.recentViolation.get(attemptId, 'visibility_hidden');
  if (lastViolation && now - Date.parse(lastViolation.occurred_at) < VIOLATION_COOLDOWN_MS) {
    return { accepted: false, reason: 'cooldown' };
  }

  const occurredAt = occurredAtIso || new Date().toISOString();
  const detailText = String(detail || '').slice(0, 300);

  // Ghi vi phạm và khóa bài trong một giao dịch để trạng thái luôn nhất quán.
  db.exec('BEGIN IMMEDIATE');
  try {
    statements.insertViolation.run(attemptId, 'visibility_hidden', detailText, occurredAt, nowIso());
    statements.setViolated.run(nowIso(), nowIso(), attemptId);
    // Khóa bài = chấm điểm + nộp tự động ngay lập tức.
    finalizeAttempt(attemptId, 'auto_lock', occurredAt);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.exec('BEGIN IMMEDIATE');
    try {
      // Nếu lỗi ở bước finalize (hiếm), giữ trạng thái violated để giáo viên xử lý.
      statements.setViolated.run(nowIso(), nowIso(), attemptId);
      db.exec('COMMIT');
    } catch {
      db.exec('ROLLBACK');
    }
    throw error;
  }

  lastRecordedAt.set(attemptId, now);

  recordEvent(attemptId, 'auto_submitted', 'Bài thi bị khóa và tự động nộp do chuyển tab.');

  return { accepted: true, violation: true, occurredAt };
}

/** Kiểm tra xem một attempt bị chặn do đang ở trạng thái khóa. */
function assertEditable(attempt) {
  if (!attempt) throw new HttpError(404, 'Không tìm thấy bài thi.', 'ATTEMPT_NOT_FOUND');
  if (attempt.status !== 'in_progress') {
    throw new HttpError(
      403,
      'Bài thi đã được nộp hoặc bị khóa, không thể tiếp tục chỉnh sửa.',
      'ATTEMPT_NOT_EDITABLE'
    );
  }
  return attempt;
}

module.exports = {
  VIOLATION_DEBOUNCE_MS,
  VIOLATION_COOLDOWN_MS,
  recordEvent,
  countViolations,
  recordVisibilityViolation,
  assertEditable,
};

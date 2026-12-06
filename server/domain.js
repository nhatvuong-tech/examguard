'use strict';

const { db } = require('./db');
const { HttpError } = require('./http');

/** Lấy exam cùng câu hỏi/đáp án theo mã, ném lỗi nếu không tồn tại. */
function getExamByCode(code) {
  const exam = db.prepare('SELECT * FROM exams WHERE code = ? COLLATE NOCASE').get(String(code || '').trim());
  if (!exam) return null;
  return exam;
}

/** Lấy exam kèm câu hỏi (không kèm đáp án đúng) cho học sinh. */
function getExamForStudent(examId) {
  const exam = db.prepare('SELECT id, code, title, description, duration_minutes, is_active FROM exams WHERE id = ?').get(examId);
  if (!exam) return null;
  const questions = db
    .prepare('SELECT id, prompt, position FROM questions WHERE exam_id = ? ORDER BY position')
    .all(examId);
  const optionStmt = db.prepare('SELECT id, label, text FROM options WHERE question_id = ? ORDER BY position');
  for (const question of questions) {
    question.options = optionStmt.all(question.id);
  }
  return { ...exam, questions };
}

/** Chuẩn hóa chuỗi: trim và rút gọn độ dài hợp lý. */
function cleanText(value, maxLength = 500) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function assert(condition, status, message, code) {
  if (!condition) throw new HttpError(status, message, code);
}

/** Làm tròn điểm về một chữ số thập phân. */
function roundScore(value) {
  return Math.round(value * 10) / 10;
}

module.exports = { getExamByCode, getExamForStudent, cleanText, assert, roundScore };

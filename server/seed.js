'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('./auth');

/**
 * Tạo dữ liệu mẫu thật trong SQLite khi cơ sở dữ liệu còn trống.
 * Không seed kết quả thi giả — kết quả chỉ xuất hiện sau khi có lượt thi thật.
 */
function seedDatabase(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (userCount > 0) return false;

  const questionsFile = path.join(__dirname, '..', 'data', 'questions.json');
  const examSeeds = JSON.parse(fs.readFileSync(questionsFile, 'utf8'));
  const now = new Date().toISOString();

  const insertUser = db.prepare(`
    INSERT INTO users (username, password_hash, full_name, role, student_code, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertExam = db.prepare(`
    INSERT INTO exams (code, title, description, duration_minutes, is_active, created_by, created_at)
    VALUES (?, ?, ?, ?, 1, ?, ?)
  `);
  const insertQuestion = db.prepare(
    'INSERT INTO questions (exam_id, prompt, position) VALUES (?, ?, ?)'
  );
  const insertOption = db.prepare(`
    INSERT INTO options (question_id, label, text, is_correct, position)
    VALUES (?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    const adminId = Number(
      insertUser.run('admin', hashPassword('Admin@123'), 'Nguyễn Thu Hà', 'admin', null, now)
        .lastInsertRowid
    );

    const students = [
      ['an.nguyen', 'Nguyễn Minh Anh', 'HS12A01'],
      ['bao.tran', 'Trần Quốc Bảo', 'HS12A02'],
      ['chi.le', 'Lê Bảo Chi', 'HS12A03'],
    ];
    for (const [username, fullName, studentCode] of students) {
      insertUser.run(username, hashPassword('Student@123'), fullName, 'student', studentCode, now);
    }

    const labels = ['A', 'B', 'C', 'D'];
    for (const examSeed of examSeeds) {
      const examId = Number(
        insertExam.run(
          examSeed.code,
          examSeed.title,
          examSeed.description || '',
          examSeed.durationMinutes,
          adminId,
          now
        ).lastInsertRowid
      );

      examSeed.questions.forEach((question, questionIndex) => {
        const questionId = Number(
          insertQuestion.run(examId, question.prompt, questionIndex + 1).lastInsertRowid
        );
        question.options.forEach((optionText, optionIndex) => {
          insertOption.run(
            questionId,
            labels[optionIndex],
            optionText,
            optionIndex === question.correctIndex ? 1 : 0,
            optionIndex + 1
          );
        });
      });
    }

    db.exec('COMMIT');
    return true;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

module.exports = { seedDatabase };

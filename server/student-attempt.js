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

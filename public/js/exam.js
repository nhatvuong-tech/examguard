'use strict';

/** Giao diện làm bài thi và tích hợp chống gian lận */
let currentAttemptId = null;
let currentExam = null;
let savedAnswersMap = {};
let currentQuestionIndex = 0;
let antiCheat = null;
let timerInterval = null;
let remainingSeconds = 0;
let isLockedOrSubmitted = false;

document.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(window.location.search);
  const examId = params.get('examId');
  if (!examId) {
    window.location.href = '/login.html';
    return;
  }

  try {
    const data = await Api.post('/api/exam/start', { examId: Number(examId) });
    if (!data.ok) throw new Error(data.error);

    currentAttemptId = data.attempt.id;
    currentExam = data.exam;
    savedAnswersMap = data.savedAnswers || {};
    remainingSeconds = data.attempt.remainingSeconds;

    if (data.attempt.status !== 'in_progress') {
      // Bài thi đã kết thúc/khóa → chuyển hướng sang trang kết quả
      window.location.href = `/result.html?attemptId=${currentAttemptId}`;
      return;
    }

    renderExamHeader(data.attempt);
    renderQuestionNavigation();
    loadQuestion(0);
    startTimer();

    // Khởi động hệ thống chống gian lận
    antiCheat = new AntiCheatSystem({
      attemptId: currentAttemptId,
      initialViolationCount: data.violations?.length || 0,
      onViolation: (info) => handleLockdown(info),
    });
    antiCheat.start();

    // Thiết lập các nút bấm điều hướng
    document.getElementById('prevBtn').addEventListener('click', () => {
      if (currentQuestionIndex > 0) loadQuestion(currentQuestionIndex - 1);
    });
    document.getElementById('nextBtn').addEventListener('click', () => {
      if (currentQuestionIndex < currentExam.questions.length - 1) loadQuestion(currentQuestionIndex + 1);
    });
    document.getElementById('submitBtn').addEventListener('click', () => {
      confirmSubmitModal();
    });
    document.getElementById('confirmSubmitBtn').addEventListener('click', () => {
      submitExam('student');
    });
    document.getElementById('cancelSubmitBtn').addEventListener('click', () => {
      closeModal('submitModal');
    });

  } catch (err) {
    alert(err.message || 'Không thể bắt đầu bài thi.');
    window.location.href = '/login.html';
  }
});

function renderExamHeader(attempt) {
  document.getElementById('examTitle').textContent = currentExam.title;
  document.getElementById('examDesc').textContent = currentExam.description || '';
  document.getElementById('totalQuestionsBadge').textContent = `${currentExam.questions.length} câu hỏi`;
}

function renderQuestionNavigation() {
  const grid = document.getElementById('questionNavGrid');
  grid.innerHTML = '';
  currentExam.questions.forEach((q, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'q-nav-btn';
    btn.textContent = idx + 1;
    if (savedAnswersMap[q.id] !== undefined) {
      btn.classList.add('answered');
    }
    if (idx === currentQuestionIndex) {
      btn.classList.add('active');
    }
    btn.addEventListener('click', () => loadQuestion(idx));
    grid.appendChild(btn);
  });
  updateProgressBar();
}

function loadQuestion(index) {
  currentQuestionIndex = index;
  const q = currentExam.questions[index];
  const container = document.getElementById('questionContainer');

  const labels = ['A', 'B', 'C', 'D'];
  container.innerHTML = `
    <div class="question-title">Câu ${index + 1}: ${escapeHtml(q.prompt)}</div>
    <div class="options-list">
      ${q.options.map((opt, optIdx) => {
        const isChecked = savedAnswersMap[q.id] === opt.id;
        return `
          <label class="option-item ${isChecked ? 'selected' : ''}">
            <input type="radio" name="q_${q.id}" value="${opt.id}" ${isChecked ? 'checked' : ''} />
            <span><strong>${labels[optIdx]}.</strong> ${escapeHtml(opt.text)}</span>
          </label>
        `;
      }).join('')}
    </div>
  `;

  // Gắn sự kiện chọn đáp án và tự động lưu
  container.querySelectorAll('input[type="radio"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      const optionId = Number(e.target.value);
      savedAnswersMap[q.id] = optionId;
      saveAnswerToServer(q.id, optionId);
      renderQuestionNavigation();
    });
  });

  // Highlight active nav
  document.querySelectorAll('.q-nav-btn').forEach((btn, idx) => {
    btn.classList.toggle('active', idx === index);
  });

  document.getElementById('prevBtn').disabled = index === 0;
  document.getElementById('nextBtn').disabled = index === currentExam.questions.length - 1;
}

async function saveAnswerToServer(questionId, optionId) {
  try {
    await Api.post('/api/exam/answer', {
      attemptId: currentAttemptId,
      questionId,
      optionId,
    });
  } catch (err) {
    console.error('[AUTO_SAVE_ERROR]', err);
  }
}

function updateProgressBar() {
  const total = currentExam.questions.length;
  const answered = Object.keys(savedAnswersMap).length;
  const percent = Math.round((answered / total) * 100);
  document.getElementById('progressBarFill').style.width = `${percent}%`;
  document.getElementById('progressText').textContent = `Đã hoàn thành ${answered}/${total} câu`;
}

function startTimer() {
  const clockEl = document.getElementById('timerClock');
  timerInterval = setInterval(() => {
    if (remainingSeconds <= 0) {
      clearInterval(timerInterval);
      if (!isLockedOrSubmitted) {
        submitExam('student');
      }
      return;
    }
    remainingSeconds--;
    const mins = Math.floor(remainingSeconds / 60);
    const secs = remainingSeconds % 60;
    clockEl.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    if (remainingSeconds < 60) {
      clockEl.style.color = 'var(--danger-color)';
    }
  }, 1000);
}

function confirmSubmitModal() {
  const answered = Object.keys(savedAnswersMap).length;
  const total = currentExam.questions.length;
  document.getElementById('submitModalBody').textContent =
    `Bạn đã trả lời ${answered}/${total} câu hỏi. Bạn có chắc chắn muốn nộp bài ngay bây giờ?`;
  openModal('submitModal');
}

async function submitExam(reason) {
  if (isLockedOrSubmitted) return;
  isLockedOrSubmitted = true;
  if (antiCheat) antiCheat.stop();
  if (timerInterval) clearInterval(timerInterval);

  try {
    const data = await Api.post('/api/exam/submit', { attemptId: currentAttemptId });
    if (data.ok) {
      window.location.href = `/result.html?attemptId=${currentAttemptId}`;
    }
  } catch (err) {
    alert(err.message || 'Không thể nộp bài.');
    isLockedOrSubmitted = false;
  }
}

function handleLockdown(info) {
  if (isLockedOrSubmitted) return;
  isLockedOrSubmitted = true;
  if (timerInterval) clearInterval(timerInterval);

  // Hiển thị cảnh báo vi phạm & tự động khóa bài theo đúng yêu cầu
  const banner = document.getElementById('antiCheatBanner');
  banner.classList.add('active');
  document.getElementById('violationCountText').textContent = info.violationCount;

  // Khóa toàn bộ form thao tác
  document.querySelectorAll('input, button').forEach((el) => {
    if (el.id !== 'viewResultBtn') el.disabled = true;
  });

  openModal('violationModal');
  document.getElementById('viewResultBtn').addEventListener('click', () => {
    window.location.href = `/result.html?attemptId=${currentAttemptId}`;
  });
}

function openModal(id) {
  document.getElementById(id).classList.add('active');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('active');
}

'use strict';

// Trang kết quả: đọc dữ liệu thật từ API, không có dữ liệu giả.

document.addEventListener('DOMContentLoaded', async () => {
  const params = new URLSearchParams(window.location.search);
  const attemptId = Number(params.get('attemptId'));
  if (!Number.isInteger(attemptId) || attemptId <= 0) {
    window.location.href = '/login.html';
    return;
  }

  try {
    const data = await Api.get(`/api/admin/attempts/${attemptId}`);
    if (!data.ok) throw new Error(data.error);
    renderResult(data);
  } catch (err) {
    document.getElementById('resultContent').innerHTML = `
      <div class="panel" style="margin: 2rem auto; max-width: 600px; text-align: center;">
        <div class="panel-title">Không thể tải kết quả</div>
        <p style="color: var(--text-secondary);">${escapeHtml(err.message)}</p>
        <a href="/login.html" class="btn btn-primary" style="margin-top: 1rem;">Về trang đăng nhập</a>
      </div>
    `;
  }
});

function renderResult(data) {
  const { attempt, exam, student, violations } = data;
  document.getElementById('resultExamTitle').textContent = exam.title;
  document.getElementById('resultStudentName').textContent = student.fullName;

  const statusMap = {
    submitted: { label: 'Đã nộp', cls: 'badge-submitted' },
    locked: { label: 'Đã khóa', cls: 'badge-locked' },
    violated: { label: 'Đã vi phạm', cls: 'badge-violated' },
    in_progress: { label: 'Đang thi', cls: 'badge-in_progress' },
  };
  const meta = statusMap[attempt.status] || statusMap.in_progress;
  const statusEl = document.getElementById('resultStatus');
  statusEl.textContent = meta.label;
  statusEl.className = `badge ${meta.cls}`;

  document.getElementById('scoreValue').textContent = attempt.score ?? '0';
  document.getElementById('correctValue').textContent = attempt.correct ?? 0;
  document.getElementById('wrongValue').textContent = attempt.wrong ?? 0;
  document.getElementById('unansweredValue').textContent = attempt.unanswered ?? 0;

  // Thời gian hoàn thành
  const startedAt = new Date(attempt.startedAt);
  const finishedAt = attempt.submittedAt ? new Date(attempt.submittedAt) : new Date();
  const durationSec = Math.max(0, Math.floor((finishedAt - startedAt) / 1000));
  const mins = Math.floor(durationSec / 60);
  const secs = durationSec % 60;
  document.getElementById('durationValue').textContent = `${mins} phút ${secs} giây`;

  // Vi phạm
  const violationCount = violations.length;
  const vCountEl = document.getElementById('violationCountEl');
  vCountEl.textContent = violationCount;
  vCountEl.className = violationCount > 0 ? 'stat-value danger' : 'stat-value';

  const historyEl = document.getElementById('violationHistory');
  if (violations.length > 0) {
    historyEl.innerHTML = violations
      .map((v, index) => `
        <li>
          <strong>Lần ${index + 1}:</strong> ${escapeHtml(v.detail || 'Chuyển tab khi đang làm bài')}
          <div style="font-size: 0.8rem; color: var(--text-muted); margin-top: 2px;">
            ${new Date(v.occurredAt).toLocaleString('vi-VN')}
          </div>
        </li>
      `)
      .join('');
  } else {
    historyEl.innerHTML = '<li>Không ghi nhận vi phạm nào. 🎉</li>';
  }

  // Nếu bài bị khóa, hiển thị thông báo rõ ràng
  if (attempt.status === 'locked' || attempt.status === 'violated') {
    document.getElementById('lockWarning').style.display = 'block';
  }
}

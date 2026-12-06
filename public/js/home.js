'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  const navContainer = document.getElementById('publicExamsList');
  if (!navContainer) return;

  try {
    const data = await Api.get('/api/public/exams');
    if (data.ok && data.exams && data.exams.length > 0) {
      navContainer.innerHTML = data.exams.map((exam) => `
        <div style="background: var(--bg-card); border: 1px solid var(--border-color); border-radius: 12px; padding: 1.5rem; display: flex; justify-content: space-between; align-items: center; gap: 1rem;">
          <div>
            <div style="display: flex; gap: 0.5rem; align-items: center; margin-bottom: 0.35rem;">
              <span class="badge badge-in_progress">${escapeHtml(exam.code)}</span>
              <span style="font-size: 0.85rem; color: var(--text-muted);">⏱️ ${exam.duration_minutes} phút</span>
            </div>
            <h3 style="font-size: 1.1rem; color: var(--text-primary);">${escapeHtml(exam.title)}</h3>
          </div>
          <a href="/login.html?code=${encodeURIComponent(exam.code)}" class="btn btn-primary" style="white-space: nowrap;">Vào thi</a>
        </div>
      `).join('');
    } else {
      navContainer.innerHTML = '<p style="color: var(--text-muted);">Hiện không có bài thi nào đang mở.</p>';
    }
  } catch (err) {
    navContainer.innerHTML = '<p style="color: var(--danger-color);">Không thể tải danh sách bài thi.</p>';
  }
});

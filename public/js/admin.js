'use strict';

document.addEventListener('DOMContentLoaded', async () => {
  // Navigation
  document.querySelectorAll('.admin-nav-item').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.admin-nav-item').forEach(b => b.classList.remove('active'));
      e.target.classList.add('active');
      document.querySelectorAll('.admin-section').forEach(s => s.style.display = 'none');
      document.getElementById('section-' + e.target.dataset.section).style.display = 'block';
      loadSection(e.target.dataset.section);
    });
  });

  loadSection('overview');
});

async function loadSection(section) {
  if (section === 'overview') {
    const data = await Api.get('/api/admin/overview');
    const container = document.getElementById('overviewStats');
    container.innerHTML = `
      <div class="stat-card"><div class="stat-label">Học sinh</div><div class="stat-value">${data.totals.students}</div></div>
      <div class="stat-card"><div class="stat-label">Bài thi</div><div class="stat-value">${data.totals.exams}</div></div>
      <div class="stat-card"><div class="stat-label">Lượt thi</div><div class="stat-value">${data.totals.attempts}</div></div>
      <div class="stat-card"><div class="stat-label">Vi phạm</div><div class="stat-value" style="color:var(--danger-color)">${data.totals.violations}</div></div>
    `;
    const status = document.getElementById('attemptStatusList');
    status.innerHTML = Object.entries(data.byStatus).map(([k, v]) => `
      <div class="badge badge-${k}">${k}: ${v}</div>
    `).join('');
  } else if (section === 'students') {
    const data = await Api.get('/api/admin/students');
    document.getElementById('studentsTableBody').innerHTML = data.students.map(s => `
      <tr><td>${escapeHtml(s.full_name)}</td><td>${escapeHtml(s.username)}</td><td>${escapeHtml(s.student_code || '-')}</td><td>${s.attempt_count}</td><td>${s.violation_count}</td></tr>
    `).join('');
  } else if (section === 'exams') {
    const data = await Api.get('/api/admin/exams');
    document.getElementById('examsTableBody').innerHTML = data.exams.map(e => `
      <tr><td>${escapeHtml(e.code)}</td><td>${escapeHtml(e.title)}</td><td>${e.duration_minutes}p</td><td>${e.question_count}</td><td>${e.attempt_count}</td><td>${e.is_active ? '✅' : '❌'}</td></tr>
    `).join('');
  } else if (section === 'monitoring') {
    const data = await Api.get('/api/admin/attempts');
    document.getElementById('attemptsTableBody').innerHTML = data.attempts.map(a => `
      <tr><td>${escapeHtml(a.student_name)}</td><td>${escapeHtml(a.exam_code)}</td><td><span class="badge badge-${a.status}">${a.status}</span></td><td>${a.score ?? '-'}</td><td>${a.violation_count || 0}</td><td>${a.submitted_at ? new Date(a.submitted_at).toLocaleTimeString() : '-'}</td><td><button class="btn btn-secondary" onclick="viewAttempt(${a.id})">Chi tiết</button></td></tr>
    `).join('');
  }
}

// Cập nhật danh sách vi phạm của admin monitoring
async function loadSection(section) {
  if (section === 'overview') {
    const data = await Api.get('/api/admin/overview');
    const container = document.getElementById('overviewStats');
    container.innerHTML = `
      <div class="stat-card"><div class="stat-label">Học sinh</div><div class="stat-value">${data.totals.students}</div></div>
      <div class="stat-card"><div class="stat-label">Bài thi</div><div class="stat-value">${data.totals.exams}</div></div>
      <div class="stat-card"><div class="stat-label">Lượt thi</div><div class="stat-value">${data.totals.attempts}</div></div>
      <div class="stat-card"><div class="stat-label">Vi phạm</div><div class="stat-value" style="color:var(--danger-color)">${data.totals.violations}</div></div>
    `;
    const status = document.getElementById('attemptStatusList');
    status.innerHTML = Object.entries(data.byStatus).map(([k, v]) => `
      <div class="badge badge-${k}">${k}: ${v}</div>
    `).join('');
  } else if (section === 'students') {
    const data = await Api.get('/api/admin/students');
    document.getElementById('studentsTableBody').innerHTML = data.students.map(s => `
      <tr><td>${escapeHtml(s.full_name)}</td><td>${escapeHtml(s.username)}</td><td>${escapeHtml(s.student_code || '-')}</td><td>${s.attempt_count}</td><td>${s.violation_count}</td></tr>
    `).join('');
  } else if (section === 'exams') {
    const data = await Api.get('/api/admin/exams');
    document.getElementById('examsTableBody').innerHTML = data.exams.map(e => `
      <tr><td>${escapeHtml(e.code)}</td><td>${escapeHtml(e.title)}</td><td>${e.duration_minutes}p</td><td>${e.question_count}</td><td>${e.attempt_count}</td><td>${e.is_active ? '✅' : '❌'}</td></tr>
    `).join('');
  } else if (section === 'monitoring') {
    const data = await Api.get('/api/admin/attempts');
    document.getElementById('attemptsTableBody').innerHTML = data.attempts.map(a => `
      <tr><td>${escapeHtml(a.student_name)}</td><td>${escapeHtml(a.exam_code)}</td><td><span class="badge badge-${a.status}">${a.status}</span></td><td>${a.score ?? '-'}</td><td>${a.violation_count || 0}</td><td>${a.submitted_at ? new Date(a.submitted_at).toLocaleTimeString() : '-'}</td><td><button class="btn btn-secondary" onclick="viewAttempt(${a.id})">Chi tiết</button></td></tr>
    `).join('');
  }
}

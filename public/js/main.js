'use strict';

/** Tiện ích chung cho frontend */
const Api = {
  async request(url, options = {}) {
    try {
      const res = await fetch(url, {
        headers: { 'Content-Type': 'application/json', ...options.headers },
        ...options,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Đã xảy ra lỗi kết nối.');
      }
      return data;
    } catch (err) {
      throw err;
    }
  },

  get(url) {
    return this.request(url, { method: 'GET' });
  },

  post(url, body) {
    return this.request(url, { method: 'POST', body: JSON.stringify(body) });
  },
};

async function checkAuthNav() {
  const userNav = document.getElementById('userNav');
  if (!userNav) return;
  try {
    const data = await Api.get('/api/auth/me');
    if (data.ok && data.user) {
      const u = data.user;
      const roleText = u.role === 'admin' ? 'Giáo viên' : 'Thí sinh';
      userNav.innerHTML = `
        <span style="color: var(--text-secondary); font-size: 0.9rem;">Chào, <strong>${escapeHtml(u.fullName)}</strong> (${roleText})</span>
        ${u.role === 'admin' ? '<a href="/admin.html" class="btn btn-secondary" style="padding: 0.4rem 0.8rem; font-size: 0.85rem;">Quản trị</a>' : ''}
        <a href="/login.html" id="logoutBtn" class="btn btn-secondary" style="padding: 0.4rem 0.8rem; font-size: 0.85rem;">Đăng xuất</a>
      `;
      document.getElementById('logoutBtn')?.addEventListener('click', async (e) => {
        e.preventDefault();
        await Api.post('/api/auth/logout', {});
        window.location.href = '/login.html';
      });
    }
  } catch {
    // Chưa đăng nhập
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

document.addEventListener('DOMContentLoaded', () => {
  checkAuthNav();
});

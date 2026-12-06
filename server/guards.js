'use strict';

const { db, statements, purgeExpiredSessions } = require('./db');

const SESSION_LOOKUP = db.prepare(`
  SELECT u.id, u.username, u.full_name, u.role, u.student_code, s.expires_at
  FROM sessions s
  JOIN users u ON u.id = s.user_id
  WHERE s.token = ? AND s.expires_at > ?
`);

/** Trả về user từ session token, hoặc null nếu phiên không hợp lệ/hết hạn. */
function resolveUser(req) {
  const { getSessionToken } = require('./auth');
  const token = getSessionToken(req);
  if (!token) return null;
  purgeExpiredSessions();
  const row = SESSION_LOOKUP.get(token, new Date().toISOString());
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    studentCode: row.student_code,
  };
}

function requireAuth(req) {
  const user = resolveUser(req);
  if (!user) {
    throw new (require('./http').HttpError)(401, 'Bạn cần đăng nhập để tiếp tục.', 'UNAUTHORIZED');
  }
  return user;
}

function requireAdmin(req) {
  const user = requireAuth(req);
  if (user.role !== 'admin') {
    throw new (require('./http').HttpError)(403, 'Chỉ giáo viên mới có quyền này.', 'FORBIDDEN');
  }
  return user;
}

module.exports = { resolveUser, requireAuth, requireAdmin };

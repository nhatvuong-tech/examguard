'use strict';

const http = require('node:http');
const { URL } = require('node:url');
const { db, statements, purgeExpiredSessions } = require('./db');
const { seedDatabase } = require('./seed');
const { HttpError, sendJson, readJson } = require('./http');
const { serveStatic } = require('./static');
const handlers = require('./handlers');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

// Seed dữ liệu ban đầu
seedDatabase(db);
purgeExpiredSessions();

// Quản lý dọn dẹp session định kỳ 10 phút một lần
setInterval(purgeExpiredSessions, 10 * 60 * 1000).unref();

function route(req, res) {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || HOST}`);
  const { pathname, searchParams } = parsedUrl;
  const method = req.method.toUpperCase();

  // API router
  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, method, pathname, searchParams);
  }

  // Tệp tĩnh
  try {
    serveStatic(req, res, pathname);
  } catch (error) {
    if (error instanceof HttpError) {
      res.writeHead(error.status, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(error.message);
    } else {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Lỗi máy chủ nội bộ.');
    }
  }
}

async function handleApi(req, res, method, pathname, searchParams) {
  try {
    // Auth routes
    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await readJson(req);
      const data = handlers.handleRegister(body);
      return sendJson(res, 201, data);
    }
    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await readJson(req);
      const data = handlers.handleLogin(req, res, body);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const data = handlers.handleLogout(req, res);
      return sendJson(res, 200, data);
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      const data = handlers.handleMe(req);
      return sendJson(res, 200, { ok: true, ...data });
    }

    // Exam runtime routes
    if (method === 'POST' && pathname === '/api/exam/start') {
      const body = await readJson(req);
      const data = handlers.handleStartAttempt(req, res, body);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'POST' && pathname === '/api/exam/answer') {
      const body = await readJson(req);
      const data = handlers.handleSaveAnswer(req, body);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'POST' && pathname === '/api/exam/submit') {
      const body = await readJson(req);
      const data = handlers.handleSubmit(req, body);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'POST' && pathname === '/api/exam/violation') {
      const body = await readJson(req);
      const data = handlers.handleReportViolation(req, body);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/exam/state') {
      const data = handlers.handleAttemptState(req, searchParams);
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/student/attempts') {
      const data = handlers.handleMyAttempts(req);
      return sendJson(res, 200, { ok: true, attempts: data });
    }

    if (method === 'GET' && pathname.startsWith('/api/student/attempts/')) {
      const data = handlers.handleStudentAttemptDetail(req, Number(pathname.split('/')[4]));
      return sendJson(res, 200, { ok: true, ...data });
    }

    // Admin routes
    if (method === 'GET' && pathname === '/api/admin/overview') {
      const data = handlers.handleAdminOverview();
      return sendJson(res, 200, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/admin/students') {
      const data = handlers.handleAdminStudents(req);
      return sendJson(res, 200, { ok: true, students: data });
    }

    if (method === 'GET' && pathname === '/api/admin/exams') {
      const data = handlers.handleExamList(req);
      return sendJson(res, 200, { ok: true, exams: data });
    }

    if (method === 'POST' && pathname === '/api/admin/exams') {
      const body = await readJson(req);
      const data = handlers.handleCreateExam(req, body);
      return sendJson(res, 201, { ok: true, ...data });
    }

    if (method === 'GET' && pathname === '/api/admin/attempts') {
      const { requireAdmin } = require('./guards');
      requireAdmin(req);
      const data = handlers.listAttemptsForAdmin();
      return sendJson(res, 200, { ok: true, attempts: data });
    }

    if (method === 'GET' && pathname.startsWith('/api/admin/attempts/')) {
      const { requireAdmin } = require('./guards');
      requireAdmin(req);
      const id = Number(pathname.split('/')[4]);
      if (!Number.isInteger(id)) throw new HttpError(400, 'ID không hợp lệ.', 'VALIDATION');
      const data = handlers.attemptDetail(id);
      if (!data) throw new HttpError(404, 'Không tìm thấy lượt thi.', 'NOT_FOUND');
      return sendJson(res, 200, { ok: true, ...data });
    }

    // Demo helper endpoint: lấy danh sách đề thi đang mở (cho trang đăng nhập / home)
    if (method === 'GET' && pathname === '/api/public/exams') {
      const rows = db.prepare('SELECT id, code, title, duration_minutes FROM exams WHERE is_active = 1').all();
      return sendJson(res, 200, { ok: true, exams: rows });
    }

    throw new HttpError(404, 'API endpoint không tồn tại.', 'ENDPOINT_NOT_FOUND');
  } catch (error) {
    if (error instanceof HttpError) {
      return sendJson(res, error.status, {
        ok: false,
        error: error.message,
        code: error.code,
      });
    }
    console.error('[SERVER_ERROR]', error);
    return sendJson(res, 500, {
      ok: false,
      error: 'Đã xảy ra lỗi máy chủ.',
      code: 'INTERNAL_ERROR',
    });
  }
}

const server = http.createServer(route);

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`[EXAM GUARD] Server running at http://${HOST}:${PORT}`);
  });
}

module.exports = { server, appDb: db };

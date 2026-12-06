'use strict';

const MAX_BODY = 512 * 1024;

const STATUS_META = {
  in_progress: {
    label: 'Đang thi',
    description: 'Bài thi đang diễn ra và được hệ thống giám sát.',
    tone: 'info',
  },
  violated: {
    label: 'Đã vi phạm',
    description: 'Phát hiện hành vi vi phạm, bài thi đang bị khóa.',
    tone: 'danger',
  },
  locked: {
    label: 'Đã khóa',
    description: 'Bài thi đã bị khóa và tự động nộp do vi phạm quy chế.',
    tone: 'danger',
  },
  submitted: {
    label: 'Đã nộp',
    description: 'Bài thi đã được nộp và ghi nhận kết quả.',
    tone: 'success',
  },
};

const VIOLATION_LABELS = {
  visibility_hidden: 'Chuyển sang tab khác hoặc ẩn trình duyệt',
};

class HttpError extends Error {
  constructor(status, message, code = 'REQUEST_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, 'Dữ liệu gửi lên quá lớn.', 'PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          return reject(new HttpError(400, 'Dữ liệu JSON không hợp lệ.', 'INVALID_JSON'));
        }
        resolve(data);
      } catch {
        reject(new HttpError(400, 'Dữ liệu JSON không hợp lệ.', 'INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    studentCode: row.student_code,
  };
}

function statusMeta(status) {
  return STATUS_META[status] || STATUS_META.in_progress;
}

function nowIso() {
  return new Date().toISOString();
}

function remainingSeconds(deadlineAt) {
  return Math.max(0, Math.ceil((Date.parse(deadlineAt) - Date.now()) / 1000));
}

function formatDuration(seconds) {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const remain = safe % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remain).padStart(2, '0')}`;
}

module.exports = {
  HttpError,
  STATUS_META,
  VIOLATION_LABELS,
  sendJson,
  readJson,
  publicUser,
  statusMeta,
  nowIso,
  remainingSeconds,
  formatDuration,
};

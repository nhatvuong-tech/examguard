'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { HttpError } = require('./http');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

/** Chặn path traversal: đường dẫn sau khi chuẩn phải nằm trong public. */
function resolveStaticPath(urlPath) {
  const clean = decodeURIComponent(urlPath.split('?')[0]);
  const safe = path.normalize(clean).replace(/^(\.\.[/\\])+/, '');
  const full = path.join(PUBLIC_DIR, safe);
  if (!full.startsWith(PUBLIC_DIR + path.sep) && full !== PUBLIC_DIR) {
    throw new HttpError(403, 'Truy cập không hợp lệ.', 'FORBIDDEN_PATH');
  }
  return full;
}

/** Phục vụ file tĩnh từ thư mục public. */
function serveStatic(req, res, urlPath) {
  let filePath = resolveStaticPath(urlPath === '/' ? '/index.html' : urlPath);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Fallback về index.html cho SPA-like navigation (trừ file có đuôi rõ ràng).
    const ext = path.extname(filePath);
    if (ext) throw new HttpError(404, 'Không tìm thấy tài nguyên.', 'NOT_FOUND');
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  const body = fs.readFileSync(filePath);
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

module.exports = { serveStatic };

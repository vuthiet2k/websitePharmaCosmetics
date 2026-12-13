// Mission Control (`haness ui`, ADR-0012): HTTP server local-first (chỉ 127.0.0.1) phục vụ UI tĩnh + API JSON.
// Ghi (approve/reject) cần header X-Haness-Token (token ngẫu nhiên mỗi lần chạy, nhúng vào trang) + Origin cùng gốc.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { routeApi } from './api.mjs';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function send(res, status, body, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(status, {
    'content-type': `${type}; charset=utf-8`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'self'; style-src 'self'; img-src 'self' data:",
  });
  res.end(data);
}

function serveStatic(res, urlPath, token) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    return send(res, 404, { error: 'NOT_FOUND' });
  }
  let body = fs.readFileSync(file, 'utf8');
  if (rel === 'index.html') body = body.replace('{{TOKEN}}', token);
  return send(res, 200, body, TYPES[path.extname(file)] ?? 'text/plain');
}

async function readBody(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 65536) throw Object.assign(new Error('body quá lớn'), { status: 413 });
  }
  return raw ? JSON.parse(raw) : {};
}

/**
 * @param {{root?:string, brainRoot:string, env?:object, port?:number, host?:string}} opts
 * @returns {Promise<{url:string, token:string, close:()=>Promise<void>, server:http.Server}>}
 */
export async function startUi(opts) {
  const token = crypto.randomBytes(16).toString('hex');
  const host = opts.host ?? '127.0.0.1';
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (!url.pathname.startsWith('/api/')) return serveStatic(res, url.pathname, token);
      if (req.method !== 'GET') {
        const origin = req.headers.origin;
        if (req.headers['x-haness-token'] !== token || (origin && origin !== `http://${req.headers.host}`)) {
          return send(res, 403, { error: 'FORBIDDEN', message: 'Thiếu/ sai X-Haness-Token hoặc Origin khác gốc' });
        }
      }
      const body = req.method === 'POST' ? await readBody(req) : null;
      const out = await routeApi({ method: req.method, url, body, ctx: opts });
      return send(res, out.status ?? 200, out.body);
    } catch (err) {
      return send(res, err.status ?? (err.code ? 400 : 500), { error: err.code ?? 'INTERNAL', message: err.message });
    }
  });
  await new Promise((resolve) => server.listen(opts.port ?? 4173, host, resolve));
  const { port } = server.address();
  return {
    url: `http://${host}:${port}`,
    token,
    server,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

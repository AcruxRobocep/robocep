'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');
const store = require('./database');

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const COOKIE_NAME = 'robocep_session';
const SESSION_DAYS = 30;
const MAX_BODY_BYTES = 300 * 1024;

const STATIC_FILES = new Map([
  ['/', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: 'index.html', type: 'text/html; charset=utf-8' }],
  ['/admin.html', { file: 'admin.html', type: 'text/html; charset=utf-8' }],
  ['/style.css', { file: 'style.css', type: 'text/css; charset=utf-8' }],
  ['/admin.css', { file: 'admin.css', type: 'text/css; charset=utf-8' }],
  ['/api.js', { file: 'api.js', type: 'text/javascript; charset=utf-8' }],
  ['/app.js', { file: 'app.js', type: 'text/javascript; charset=utf-8' }],
  ['/admin.js', { file: 'admin.js', type: 'text/javascript; charset=utf-8' }],
  ['/logo.webp', { file: 'logo.webp', type: 'image/webp' }],
]);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data:",
    "style-src 'self'",
    "script-src 'self'",
    "connect-src 'self'",
    "font-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      cookies[key] = part.slice(index + 1).trim();
    }
  }
  return cookies;
}

function sessionToken(req) {
  const cookies = parseCookies(req.headers.cookie);
  return cookies[COOKIE_NAME] || '';
}

function isHttps(req) {
  return Boolean(req.socket.encrypted) || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}

function sessionCookie(req, token, expiresAt) {
  const parts = [
    COOKIE_NAME + '=' + encodeURIComponent(token),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Expires=' + expiresAt.toUTCString(),
  ];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

function clearSessionCookie(req) {
  const parts = [
    COOKIE_NAME + '=',
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
  ];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

function sendJson(res, status, data, headers = {}) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function sendError(res, error) {
  sendJson(res, error.status, { error: error.message }, error.headers);
}

async function readJson(req) {
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY_BYTES) throw new HttpError(413, 'Dados grandes demais para serem enviados.');
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw new HttpError(413, 'Dados grandes demais para serem enviados.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid');
    return parsed;
  } catch {
    throw new HttpError(400, 'Dados inválidos.');
  }
}

function text(value, label, options = {}) {
  const { required = true, min = 0, max = 200 } = options;
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') throw new HttpError(400, 'O campo ' + label + ' é inválido.');
  const result = value.trim();
  if (required && result.length < Math.max(1, min)) {
    throw new HttpError(400, 'Preencha o campo ' + label + '.');
  }
  if (result.length > 0 && result.length < min) {
    throw new HttpError(400, 'O campo ' + label + ' é curto demais.');
  }
  if (result.length > max) {
    throw new HttpError(400, 'O campo ' + label + ' pode ter no máximo ' + max + ' caracteres.');
  }
  return result;
}

function email(value) {
  const result = text(value, 'E-mail', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) throw new HttpError(400, 'Informe um e-mail válido.');
  return result;
}

function password(value) {
  if (typeof value !== 'string' || value.length < 8) {
    throw new HttpError(400, 'A senha precisa ter pelo menos 8 caracteres.');
  }
  if (value.length > 200) throw new HttpError(400, 'A senha é longa demais.');
  return value;
}

function area(value) {
  const result = text(value, 'Área', { max: 30 });
  if (!store.AREAS.includes(result)) throw new HttpError(400, 'Selecione uma área válida.');
  return result;
}

function booleanAdmin(user) {
  return user && user.role === 'admin';
}

function requireUser(req, db) {
  const user = store.findUserBySession(db, sessionToken(req));
  if (!user) throw new HttpError(401, 'Sua sessão expirou. Entre novamente.');
  return user;
}

function requireAdmin(req, db) {
  const user = requireUser(req, db);
  if (!booleanAdmin(user)) throw new HttpError(403, 'Acesso restrito a administradores.');
  return user;
}

function assertSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    throw new HttpError(403, 'Origem da requisição não permitida.');
  }
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
  if (!host || parsed.host !== host) throw new HttpError(403, 'Origem da requisição não permitida.');
}

function validDateTime(value) {
  if (typeof value !== 'string') return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match) return false;
  const [, year, month, day, hour, minute, second = '00'] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  return date.getFullYear() === Number(year) &&
    date.getMonth() === Number(month) - 1 &&
    date.getDate() === Number(day) &&
    date.getHours() === Number(hour) &&
    date.getMinutes() === Number(minute);
}

function timestamp(value) {
  return new Date(value).getTime();
}

function validateCustomFields(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, 'Os campos personalizados são inválidos.');
  const seen = new Set();
  const result = [];
  for (const field of value) {
    if (!field || typeof field !== 'object' || Array.isArray(field)) {
      throw new HttpError(400, 'Os campos personalizados são inválidos.');
    }
    const rawLabel = field.label === undefined || field.label === null ? '' : field.label;
    const rawValue = field.value === undefined || field.value === null ? '' : field.value;
    if (typeof rawLabel !== 'string' || typeof rawValue !== 'string') {
      throw new HttpError(400, 'Os campos personalizados são inválidos.');
    }
    const label = rawLabel.trim();
    const content = rawValue.trim();
    if (!label && !content) continue;
    if (!label) throw new HttpError(400, 'Todo campo personalizado precisa de um título.');
    if (label.length > 100) throw new HttpError(400, 'O título de um campo personalizado pode ter no máximo 100 caracteres.');
    if (content.length > 2000) throw new HttpError(400, 'O conteúdo de um campo personalizado pode ter no máximo 2000 caracteres.');
    const key = label.toLocaleLowerCase('pt-BR');
    if (seen.has(key)) throw new HttpError(400, 'Não repita o título "' + label + '" nos campos personalizados.');
    seen.add(key);
    result.push({ label, value: content });
  }
  return result;
}

function insertUser(db, data) {
  const id = crypto.randomUUID();
  const createdAt = nowIso();
  db.prepare(`
    INSERT INTO users (id, name, email, team, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?, 'user', ?)
  `).run(id, data.name, data.email, data.team, store.hashPassword(data.password), createdAt);
  return store.findUserById(db, id);
}

function issueSession(req, res, db, user) {
  const session = store.createSession(db, user.id, SESSION_DAYS);
  res.setHeader('Set-Cookie', sessionCookie(req, session.token, session.expiresAt));
  return user;
}

function findResource(db, id) {
  return db.prepare(`
    SELECT r.*, c.name AS category_name
    FROM resources r JOIN categories c ON c.id = r.category_id
    WHERE r.id = ?
  `).get(id) || null;
}

function validateResourceInput(db, body, editingId = null) {
  const name = text(body.name, 'Nome do item', { max: 150 });
  const resourceArea = area(body.area);
  const categoryId = text(body.categoryId, 'Categoria', { max: 100 });
  const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
  if (!category) throw new HttpError(400, 'Selecione uma categoria válida.');
  if (category.area !== resourceArea) throw new HttpError(400, 'A categoria selecionada não pertence à área informada.');
  const group = text(body.group, 'Grupo', { required: false, max: 100 });
  const customFields = validateCustomFields(body.customFields);
  const duplicate = db.prepare(`
    SELECT id FROM resources
    WHERE area = ? AND category_id = ? AND name = ? COLLATE NOCASE AND id <> ?
  `).get(resourceArea, categoryId, name, editingId || '');
  if (duplicate) throw new HttpError(409, 'Já existe um item com este nome nesta categoria.');
  return { name, area: resourceArea, categoryId, group, customFields };
}

function ensureFallbackCategory(db, resourceArea) {
  let fallback = db.prepare('SELECT * FROM categories WHERE area = ? AND name = ? COLLATE NOCASE').get(resourceArea, 'Sem categoria');
  if (!fallback) {
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO categories (id, name, area, created_at) VALUES (?, ?, ?, ?)')
      .run(id, 'Sem categoria', resourceArea, nowIso());
    fallback = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
  }
  return fallback;
}

async function handleApi(req, res, db, url) {
  const pathname = url.pathname;
  const method = req.method;
  const json = () => readJson(req);

  if (method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, service: 'robocep' });
    return;
  }

  if (method === 'POST' && pathname === '/api/register') {
    const body = await json();
    const name = text(body.name, 'Nome', { min: 2, max: 100 });
    const userEmail = email(body.email);
    const team = text(body.team, 'Equipe', { required: false, max: 100 });
    const userPassword = password(body.password);
    if (store.findUserByEmail(db, userEmail)) throw new HttpError(409, 'Já existe uma conta com este e-mail.');
    let user;
    try {
      user = insertUser(db, { name, email: userEmail, team, password: userPassword });
    } catch (error) {
      if (String(error && error.message).includes('UNIQUE')) throw new HttpError(409, 'Já existe uma conta com este e-mail.');
      throw error;
    }
    issueSession(req, res, db, user);
    sendJson(res, 201, { user });
    return;
  }

  if (method === 'POST' && pathname === '/api/login') {
    const body = await json();
    const userEmail = email(body.email);
    if (typeof body.password !== 'string' || !body.password) throw new HttpError(400, 'Informe sua senha.');
    const row = store.findUserByEmail(db, userEmail);
    if (!row || !store.verifyPassword(body.password, row.password_hash)) {
      throw new HttpError(401, 'E-mail ou senha inválidos.');
    }
    const user = store.publicUser(row);
    issueSession(req, res, db, user);
    sendJson(res, 200, { user });
    return;
  }

  if (method === 'POST' && pathname === '/api/logout') {
    store.deleteSession(db, sessionToken(req));
    res.setHeader('Set-Cookie', clearSessionCookie(req));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (method === 'GET' && pathname === '/api/me') {
    const user = store.findUserBySession(db, sessionToken(req));
    sendJson(res, 200, { user: user || null });
    return;
  }

  if (method === 'GET' && pathname === '/api/catalog') {
    requireUser(req, db);
    sendJson(res, 200, store.catalogData(db));
    return;
  }

  if (method === 'GET' && pathname === '/api/my-requests') {
    const user = requireUser(req, db);
    const requests = db.prepare('SELECT * FROM requests WHERE user_id = ? ORDER BY created_at DESC, rowid DESC')
      .all(user.id).map(store.serializeRequest);
    sendJson(res, 200, { requests });
    return;
  }

  if (method === 'POST' && pathname === '/api/requests') {
    const user = requireUser(req, db);
    const body = await json();
    const resourceId = text(body.resourceId, 'Item', { max: 100 });
    const resource = findResource(db, resourceId);
    if (!resource) throw new HttpError(404, 'O item escolhido não está mais disponível.');
    const quantity = Number(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) {
      throw new HttpError(400, 'Informe uma quantidade entre 1 e 9999.');
    }
    const purpose = text(body.purpose, 'Finalidade', { min: 1, max: 300 });
    const scheduled = ['Espaço', 'Equipamento'].includes(resource.area);
    let start = '';
    let end = '';
    if (scheduled) {
      start = text(body.start, 'Início', { max: 30 });
      end = text(body.end, 'Término', { max: 30 });
      if (!validDateTime(start)) throw new HttpError(400, 'Informe uma data e hora de início válidas.');
      if (!validDateTime(end)) throw new HttpError(400, 'Informe uma data e hora de término válidas.');
      if (timestamp(end) <= timestamp(start)) throw new HttpError(400, 'O término precisa ser posterior ao início.');
    }
    const request = {
      id: crypto.randomUUID(),
      userId: user.id,
      resourceId: resource.id,
      resourceName: resource.name,
      area: resource.area,
      category: resource.category_name,
      requester: user.name,
      team: user.team,
      email: user.email,
      quantity,
      purpose,
      start,
      end,
      status: 'Pendente',
      createdAt: nowIso(),
      reviewedAt: null,
    };
    db.prepare(`
      INSERT INTO requests (
        id, user_id, resource_id, resource_name, area, category_name, requester, team, email,
        quantity, purpose, starts_at, ends_at, status, created_at, reviewed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      request.id, request.userId, request.resourceId, request.resourceName, request.area, request.category,
      request.requester, request.team, request.email, request.quantity, request.purpose, request.start, request.end,
      request.status, request.createdAt, null
    );
    sendJson(res, 201, { request });
    return;
  }

  if (method === 'GET' && pathname === '/api/requests') {
    requireAdmin(req, db);
    const requests = db.prepare('SELECT * FROM requests ORDER BY created_at DESC, rowid DESC')
      .all().map(store.serializeRequest);
    sendJson(res, 200, { requests });
    return;
  }

  let match = /^\/api\/requests\/([^/]+)$/.exec(pathname);
  if (method === 'PATCH' && match) {
    requireAdmin(req, db);
    const body = await json();
    const requestId = decodeURIComponent(match[1]);
    const existing = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
    if (!existing) throw new HttpError(404, 'Solicitação não encontrada.');
    if (!['Aprovada', 'Recusada'].includes(body.status)) {
      throw new HttpError(400, 'Informe um status válido para a solicitação.');
    }
    const reviewedAt = nowIso();
    db.prepare('UPDATE requests SET status = ?, reviewed_at = ? WHERE id = ?').run(body.status, reviewedAt, requestId);
    const row = db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
    sendJson(res, 200, { request: store.serializeRequest(row) });
    return;
  }

  if (method === 'GET' && pathname === '/api/admin/users') {
    requireAdmin(req, db);
    const users = db.prepare('SELECT * FROM users ORDER BY created_at ASC').all().map(store.publicUser);
    sendJson(res, 200, { users });
    return;
  }

  match = /^\/api\/admin\/users\/([^/]+)$/.exec(pathname);
  if (method === 'PATCH' && match) {
    const admin = requireAdmin(req, db);
    const body = await json();
    const userId = decodeURIComponent(match[1]);
    const target = store.findUserById(db, userId);
    if (!target) throw new HttpError(404, 'Usuário não encontrado.');
    if (!['user', 'admin'].includes(body.role)) throw new HttpError(400, 'Informe uma função válida.');
    if (target.id === admin.id) throw new HttpError(400, 'Você não pode alterar a sua própria função de administrador.');
    if (target.role === 'admin' && body.role === 'user') {
      const admins = Number(db.prepare("SELECT COUNT(*) AS total FROM users WHERE role = 'admin'").get().total);
      if (admins <= 1) throw new HttpError(400, 'É preciso manter pelo menos um administrador.');
    }
    if (target.role !== body.role) {
      db.prepare('UPDATE users SET role = ? WHERE id = ?').run(body.role, target.id);
    }
    sendJson(res, 200, { user: store.findUserById(db, target.id) });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/categories') {
    requireAdmin(req, db);
    const body = await json();
    const name = text(body.name, 'Nome da categoria', { max: 100 });
    const categoryArea = area(body.area);
    if (db.prepare('SELECT 1 FROM categories WHERE area = ? AND name = ? COLLATE NOCASE').get(categoryArea, name)) {
      throw new HttpError(409, 'Já existe uma categoria com este nome nesta área.');
    }
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO categories (id, name, area, created_at) VALUES (?, ?, ?, ?)').run(id, name, categoryArea, nowIso());
    const row = db.prepare('SELECT * FROM categories WHERE id = ?').get(id);
    sendJson(res, 201, { category: store.serializeCategory({ ...row, resource_count: 0 }) });
    return;
  }

  match = /^\/api\/admin\/categories\/([^/]+)$/.exec(pathname);
  if (method === 'DELETE' && match) {
    requireAdmin(req, db);
    const categoryId = decodeURIComponent(match[1]);
    const category = db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId);
    if (!category) throw new HttpError(404, 'Categoria não encontrada.');
    const count = Number(db.prepare('SELECT COUNT(*) AS total FROM resources WHERE category_id = ?').get(categoryId).total);
    if (count > 0 && category.name.toLocaleLowerCase('pt-BR') === 'sem categoria') {
      throw new HttpError(409, 'A categoria "Sem categoria" está em uso. Mova os itens para outra categoria antes de excluí-la.');
    }
    let fallback = null;
    let moved = 0;
    db.exec('BEGIN');
    try {
      if (count > 0) {
        fallback = ensureFallbackCategory(db, category.area);
        db.prepare('UPDATE resources SET category_id = ?, updated_at = ? WHERE category_id = ?')
          .run(fallback.id, nowIso(), categoryId);
        moved = count;
      }
      db.prepare('DELETE FROM categories WHERE id = ?').run(categoryId);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    const fallbackRow = fallback ? store.serializeCategory({ ...db.prepare('SELECT * FROM categories WHERE id = ?').get(fallback.id), resource_count: moved }) : null;
    sendJson(res, 200, { ok: true, moved, fallback: fallbackRow });
    return;
  }

  if (method === 'POST' && pathname === '/api/admin/resources') {
    requireAdmin(req, db);
    const body = await json();
    const data = validateResourceInput(db, body);
    const id = crypto.randomUUID();
    const createdAt = nowIso();
    db.prepare(`
      INSERT INTO resources (id, area, category_id, group_name, name, custom_fields, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, data.area, data.categoryId, data.group, data.name, JSON.stringify(data.customFields), createdAt, createdAt);
    sendJson(res, 201, { resource: store.serializeResource(findResource(db, id)) });
    return;
  }

  match = /^\/api\/admin\/resources\/([^/]+)$/.exec(pathname);
  if (match && (method === 'PUT' || method === 'DELETE')) {
    requireAdmin(req, db);
    const resourceId = decodeURIComponent(match[1]);
    const existing = db.prepare('SELECT * FROM resources WHERE id = ?').get(resourceId);
    if (!existing) throw new HttpError(404, 'Item não encontrado.');
    if (method === 'DELETE') {
      db.prepare('DELETE FROM resources WHERE id = ?').run(resourceId);
      sendJson(res, 200, { ok: true });
      return;
    }
    const body = await json();
    const data = validateResourceInput(db, body, resourceId);
    db.prepare(`
      UPDATE resources
      SET area = ?, category_id = ?, group_name = ?, name = ?, custom_fields = ?, updated_at = ?
      WHERE id = ?
    `).run(data.area, data.categoryId, data.group, data.name, JSON.stringify(data.customFields), nowIso(), resourceId);
    sendJson(res, 200, { resource: store.serializeResource(findResource(db, resourceId)) });
    return;
  }

  throw new HttpError(404, 'Rota não encontrada.');
}

function sendStatic(req, res, pathname) {
  if (pathname === '/admin' || pathname === '/admin/') {
    res.writeHead(302, { ...SECURITY_HEADERS, Location: '/admin.html', 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const entry = STATIC_FILES.get(pathname);
  if (!entry) {
    const body = Buffer.from('Página não encontrada.');
    res.writeHead(404, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  let content;
  try {
    content = fs.readFileSync(path.join(ROOT, entry.file));
  } catch {
    const body = Buffer.from('Arquivo indisponível.');
    res.writeHead(500, {
      ...SECURITY_HEADERS,
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Length': body.length,
      'Cache-Control': 'no-store',
    });
    res.end(body);
    return;
  }
  res.writeHead(200, {
    ...SECURITY_HEADERS,
    'Content-Type': entry.type,
    'Content-Length': content.length,
    'Cache-Control': entry.type.startsWith('image/') ? 'public, max-age=86400' : 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : content);
}

async function handleRequest(req, res, db) {
  try {
    const url = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname.startsWith('/api/')) {
      if (!['GET', 'HEAD'].includes(req.method)) assertSameOrigin(req);
      if (url.pathname !== '/api/health' && req.method === 'OPTIONS') {
        res.writeHead(204, { ...SECURITY_HEADERS, Allow: 'GET, POST, PUT, PATCH, DELETE' });
        res.end();
        return;
      }
      await handleApi(req, res, db, url);
      return;
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw new HttpError(405, 'Método não permitido.');
    sendStatic(req, res, url.pathname);
  } catch (error) {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof HttpError) {
      sendError(res, error);
      return;
    }
    console.error('[ROBOCEP] Erro inesperado:', error);
    sendJson(res, 500, { error: 'Ocorreu um erro interno. Tente novamente.' });
  }
}

function createApp(db) {
  return http.createServer((req, res) => {
    handleRequest(req, res, db).catch(error => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      console.error('[ROBOCEP] Erro inesperado:', error);
      sendJson(res, 500, { error: 'Ocorreu um erro interno. Tente novamente.' });
    });
  });
}

function start(options = {}) {
  const host = options.host || HOST;
  const port = options.port === undefined ? PORT : options.port;
  const db = options.db || store.openDatabase(options.dbPath || process.env.ROBOCEP_DB || undefined);
  const server = createApp(db);
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve({ server, db, host, port: server.address().port });
    });
  });
}

if (require.main === module) {
  start().then(({ server, db, host, port }) => {
    const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
    console.log('');
    console.log('ROBOCEP iniciado com sucesso.');
    console.log('Site:   http://' + shownHost + ':' + port + '/');
    console.log('Admin:  http://' + shownHost + ':' + port + '/admin.html');
    console.log('Conta administradora inicial: ' + store.ADMIN_EMAIL);
    if (!process.env.ADMIN_PASSWORD) {
      console.log('Senha administradora padrão em uso. Para trocar, defina ADMIN_PASSWORD antes de iniciar.');
    }
    console.log('Os dados ficam salvos em: ' + (process.env.ROBOCEP_DB || store.DEFAULT_DB_PATH));
    console.log('Pressione Ctrl+C para encerrar.');
    console.log('');

    let closing = false;
    const shutdown = () => {
      if (closing) return;
      closing = true;
      server.close(() => {
        try { db.close(); } catch {}
        process.exit(0);
      });
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  }).catch(error => {
    console.error('Não foi possível iniciar o ROBOCEP:', error);
    process.exit(1);
  });
}

module.exports = { createApp, start, handleRequest };

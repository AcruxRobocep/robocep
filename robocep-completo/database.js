'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const seedCatalog = require('./catalog');

const AREAS = ['Material', 'Espaço', 'Equipamento', 'Serviços'];
const DEFAULT_DB_PATH = process.env.ROBOCEP_DB || path.join(__dirname, 'data', 'robocep.db');
const ADMIN_EMAIL = 'tomagro@yahoo.com.br';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'robocep15';
const ADMIN_NAME = 'Administração ROBOCEP';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  team TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  area TEXT NOT NULL CHECK (area IN ('Material', 'Espaço', 'Equipamento', 'Serviços')),
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS categories_area_name_unique
  ON categories(area, name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY,
  area TEXT NOT NULL CHECK (area IN ('Material', 'Espaço', 'Equipamento', 'Serviços')),
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  group_name TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL,
  custom_fields TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS resources_category_idx ON resources(category_id);

CREATE TABLE IF NOT EXISTS requests (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  resource_id TEXT REFERENCES resources(id) ON DELETE SET NULL,
  resource_name TEXT NOT NULL,
  area TEXT NOT NULL,
  category_name TEXT NOT NULL DEFAULT '',
  requester TEXT NOT NULL,
  team TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  purpose TEXT NOT NULL,
  starts_at TEXT NOT NULL DEFAULT '',
  ends_at TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Pendente' CHECK (status IN ('Pendente', 'Aprovada', 'Recusada')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT
);

CREATE INDEX IF NOT EXISTS requests_user_idx ON requests(user_id);
CREATE INDEX IF NOT EXISTS requests_status_idx ON requests(status);
CREATE INDEX IF NOT EXISTS requests_created_idx ON requests(created_at);
`;

function nowIso() {
  return new Date().toISOString();
}

function newId() {
  return crypto.randomUUID();
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const cost = 16384;
  const hash = crypto.scryptSync(String(password), salt, 64, { N: cost, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return ['scrypt', cost, 8, 1, salt.toString('hex'), hash.toString('hex')].join('$');
}

function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  try {
    const [, n, r, p, saltHex, hashHex] = parts;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(String(password), Buffer.from(saltHex, 'hex'), expected.length, {
      N: Number(n), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
    });
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function sessionTokenHash(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function parseCustomFields(value) {
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function publicUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    team: row.team,
    role: row.role,
    createdAt: row.created_at,
  };
}

function seedDatabase(db) {
  if (db.prepare("SELECT 1 FROM meta WHERE key = 'seeded'").get()) return;

  db.exec('BEGIN');
  try {
    if (!db.prepare('SELECT 1 FROM users WHERE email = ?').get(ADMIN_EMAIL)) {
      db.prepare(`
        INSERT INTO users (id, name, email, team, password_hash, role, created_at)
        VALUES (?, ?, ?, ?, ?, 'admin', ?)
      `).run(newId(), ADMIN_NAME, ADMIN_EMAIL, 'Coordenação', hashPassword(ADMIN_PASSWORD), nowIso());
    }

    const categoryIds = new Map();
    const insertCategory = db.prepare(`
      INSERT INTO categories (id, name, area, created_at) VALUES (?, ?, ?, ?)
    `);
    const findCategory = db.prepare('SELECT id FROM categories WHERE area = ? AND name = ? COLLATE NOCASE');
    for (const item of seedCatalog) {
      const categoryKey = item.area + '\u0000' + item.category;
      if (categoryIds.has(categoryKey)) continue;
      let category = findCategory.get(item.area, item.category);
      if (!category) {
        const categoryId = newId();
        insertCategory.run(categoryId, item.category, item.area, nowIso());
        category = { id: categoryId };
      }
      categoryIds.set(categoryKey, category.id);
    }

    const insertResource = db.prepare(`
      INSERT INTO resources (id, area, category_id, group_name, name, custom_fields, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, '[]', ?, ?)
    `);
    const createdAt = nowIso();
    seedCatalog.forEach((item, index) => {
      const categoryKey = item.area + '\u0000' + item.category;
      const id = 'resource-' + String(index + 1).padStart(3, '0');
      insertResource.run(id, item.area, categoryIds.get(categoryKey), item.group || '', item.name, createdAt, createdAt);
    });

    db.prepare("INSERT INTO meta (key, value) VALUES ('seeded', ?)").run(nowIso());
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function syncAdminPasswordFromEnvironment(db) {
  if (!process.env.ADMIN_PASSWORD) return;
  const admin = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(ADMIN_EMAIL);
  if (!admin || verifyPassword(process.env.ADMIN_PASSWORD, admin.password_hash)) return;
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(process.env.ADMIN_PASSWORD), admin.id);
}

function openDatabase(dbPath = DEFAULT_DB_PATH) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  seedDatabase(db);
  syncAdminPasswordFromEnvironment(db);
  return db;
}

function createSession(db, userId, days = 30) {
  const token = crypto.randomBytes(32).toString('base64url');
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + days * 24 * 60 * 60 * 1000);
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(createdAt.toISOString());
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(sessionTokenHash(token), userId, expiresAt.toISOString(), createdAt.toISOString());
  return { token, expiresAt };
}

function deleteSession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sessionTokenHash(token));
}

function findUserBySession(db, token) {
  if (!token) return null;
  const row = db.prepare(`
    SELECT u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(sessionTokenHash(token), nowIso());
  return row ? publicUser(row) : null;
}

function findUserByEmail(db, email) {
  return db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(email) || null;
}

function findUserById(db, id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return row ? publicUser(row) : null;
}

function categoryRows(db) {
  return db.prepare(`
    SELECT c.id, c.name, c.area, c.created_at, COUNT(r.id) AS resource_count
    FROM categories c
    LEFT JOIN resources r ON r.category_id = c.id
    GROUP BY c.id
    ORDER BY
      CASE c.area WHEN 'Material' THEN 1 WHEN 'Espaço' THEN 2 WHEN 'Equipamento' THEN 3 WHEN 'Serviços' THEN 4 ELSE 5 END,
      c.name COLLATE NOCASE
  `).all();
}

function resourceRows(db) {
  return db.prepare(`
    SELECT r.*, c.name AS category_name
    FROM resources r
    JOIN categories c ON c.id = r.category_id
    ORDER BY
      CASE r.area WHEN 'Material' THEN 1 WHEN 'Espaço' THEN 2 WHEN 'Equipamento' THEN 3 WHEN 'Serviços' THEN 4 ELSE 5 END,
      c.name COLLATE NOCASE,
      r.name COLLATE NOCASE
  `).all();
}

function serializeCategory(row) {
  return {
    id: row.id,
    name: row.name,
    area: row.area,
    resourceCount: Number(row.resource_count || 0),
    createdAt: row.created_at || null,
  };
}

function serializeResource(row) {
  return {
    id: row.id,
    area: row.area,
    categoryId: row.category_id,
    category: row.category_name || '',
    group: row.group_name || '',
    name: row.name,
    customFields: parseCustomFields(row.custom_fields),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function catalogData(db) {
  return {
    areas: AREAS,
    categories: categoryRows(db).map(serializeCategory),
    resources: resourceRows(db).map(serializeResource),
  };
}

function serializeRequest(row) {
  return {
    id: row.id,
    userId: row.user_id,
    resourceId: row.resource_id,
    resourceName: row.resource_name,
    area: row.area,
    category: row.category_name || '',
    requester: row.requester,
    team: row.team || '',
    email: row.email,
    quantity: Number(row.quantity),
    purpose: row.purpose,
    start: row.starts_at || '',
    end: row.ends_at || '',
    status: row.status,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at || null,
  };
}

module.exports = {
  AREAS,
  DEFAULT_DB_PATH,
  ADMIN_EMAIL,
  openDatabase,
  hashPassword,
  verifyPassword,
  publicUser,
  parseCustomFields,
  createSession,
  deleteSession,
  findUserBySession,
  findUserByEmail,
  findUserById,
  categoryRows,
  resourceRows,
  serializeCategory,
  serializeResource,
  serializeRequest,
  catalogData,
};

'use strict';

const { createClient } = require('@supabase/supabase-js');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://seu-projeto.supabase.co';
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || '';

// Cliente do Supabase para uso do lado do servidor (com service role)
let supabaseService = null;
if (SUPABASE_SERVICE_KEY) {
  supabaseService = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

// Cliente do Supabase para uso do lado do cliente (com anon key)
let supabaseClient = null;
if (SUPABASE_ANON_KEY) {
  supabaseClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
}

// Função para criar hash de senha (usando pbkdf2 para compatibilidade)
function hashPassword(password) {
  const crypto = require('crypto');
  return crypto.pbkdf2Sync(
    password,
    process.env.PBKDF2_SALT || 'robocep_salt_2024',
    100000,
    64,
    'sha512'
  ).toString('hex');
}

// Função para verificar senha
function verifyPassword(password, storedHash) {
  const crypto = require('crypto');
  const computedHash = crypto.pbkdf2Sync(
    password,
    process.env.PBKDF2_SALT || 'robocep_salt_2024',
    100000,
    64,
    'sha512'
  ).toString('hex');
  return computedHash === storedHash;
}

// Função para criar token de sessão
function createSessionToken() {
  const crypto = require('crypto');
  return crypto.randomBytes(32).toString('base64url');
}

// Função para gerar hash de token de sessão
function hashSessionToken(token) {
  const crypto = require('crypto');
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Função para verificar token de sessão
function verifySessionToken(token, storedHash) {
  const crypto = require('crypto');
  const computedHash = crypto.createHash('sha256').update(token).digest('hex');
  return computedHash === storedHash;
}

// Função para gerar ID único
function newId() {
  const crypto = require('crypto');
  return crypto.randomUUID();
}

// Função para obter data ISO atual
function nowIso() {
  return new Date().toISOString();
}

// Função para formatar data/hora
function formatDateTime(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Função para normalizar texto (lowercase e acentos)
function normalize(text) {
  return String(text || '').toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .trim();
}

module.exports = {
  supabaseService,
  supabaseClient,
  hashPassword,
  verifyPassword,
  createSessionToken,
  hashSessionToken,
  verifySessionToken,
  newId,
  nowIso,
  formatDateTime,
  normalize,
  SUPABASE_URL,
  SUPABASE_SERVICE_KEY,
  SUPABASE_ANON_KEY,
};

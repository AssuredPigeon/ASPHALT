'use strict';

const jwt    = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

// ── Haversine (metros entre dos coords) ──────────────────────────────────────
function haversineDistance(lat1, lon1, lat2, lon2) {
  const R   = 6371000;
  const toR = (v) => (v * Math.PI) / 180;
  const dLat = toR(lat2 - lat1);
  const dLon = toR(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ── SEC-01 / SEC-02: Verificación de JWT ─────────────────────────────────────
function verifyJWT(token) {
  // Lanza TokenExpiredError o JsonWebTokenError según el caso
  return jwt.verify(token, process.env.JWT_SECRET);
}

// ── SEC-03: Sanitización de inputs contra SQL Injection ──────────────────────
function sanitizeInput(input) {
  if (typeof input !== 'string') return input;
  return input
    .replace(/'/g, "''")          // escapar comillas simples
    .replace(/;/g, '')            // eliminar punto y coma
    .replace(/--/g, '')           // eliminar comentarios SQL
    .replace(/\/\*/g, '')         // eliminar apertura de bloque
    .replace(/\*\//g, '');        // eliminar cierre de bloque
}

// ── SEC-04 / SEC-10: Anonimización de coordenadas (±50 m aprox.) ─────────────
function anonymizeCoords(coords) {
  // 1 grado lat ≈ 111 000 m  →  50 m ≈ 0.000450°
  // 1 grado lon ≈ 111 320·cos(lat) m  ≈ 94 000 m en TJ (~32°N) → 50 m ≈ 0.000532°
  const latOffset = (Math.random() - 0.5) * 0.0009;   // ±~50 m en latitud
  const lonOffset = (Math.random() - 0.5) * 0.00106;  // ±~50 m en longitud (TJ)
  return {
    lat: coords.lat + latOffset,
    lon: coords.lon + lonOffset,
  };
}

// ── SEC-05 / SEC-09: Rate limiter en memoria ─────────────────────────────────
const _rateLimitStore = new Map();   // { ip → { count, startTime } }

function rateLimiter(ip, limit = 30, windowMs = 60000) {
  const now    = Date.now();
  const record = _rateLimitStore.get(ip) || { count: 0, startTime: now };

  if (now - record.startTime > windowMs) {
    // Ventana expirada → reiniciar
    record.count     = 1;
    record.startTime = now;
  } else {
    record.count += 1;
  }

  _rateLimitStore.set(ip, record);

  if (record.count > limit) {
    return { allowed: false, status: 429 };
  }
  return { allowed: true };
}

/** Elimina el registro de una IP (útil en pruebas para reset limpio) */
function resetRateLimit(ip) {
  _rateLimitStore.delete(ip);
}

/** Devuelve el store interno (para manipular tiempo en pruebas) */
function getRateLimitStore() {
  return _rateLimitStore;
}

// ── SEC-06: Hash bcrypt ───────────────────────────────────────────────────────
async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

// ── SEC-08: Cifrado AES-256-CBC para datos en reposo ────────────────────────
function encryptAtRest(data) {
  const rawKey = process.env.ENCRYPTION_KEY || 'vialix_default_key_32_chars!!!!';
  const key    = crypto.createHash('sha256').update(rawKey).digest();   // 32 bytes
  const iv     = crypto.randomBytes(16);

  const cipher    = crypto.createCipheriv('aes-256-cbc', key, iv);
  let   encrypted = cipher.update(JSON.stringify(data), 'utf8', 'hex');
  encrypted      += cipher.final('hex');

  return iv.toString('hex') + ':' + encrypted;
}

module.exports = {
  haversineDistance,
  verifyJWT,
  sanitizeInput,
  anonymizeCoords,
  rateLimiter,
  resetRateLimit,
  getRateLimitStore,
  hashPassword,
  encryptAtRest,
};

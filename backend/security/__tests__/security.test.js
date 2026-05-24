'use strict';
/**
 * Vialix — Plan de Pruebas Unitarias v2.0
 * Módulo: Seguridad
 * Archivo: security/__tests__/security.test.js
 * Framework: Jest + Supertest (SEC-07)
 * Equipo: Contreras · Sandoval · Tornero — UABC 6to Semestre
 *
 * 10 pruebas | 6 CRÍTICAS · 3 ALTAS · 1 MEDIA
 */

// ── Variables de entorno ──────────────────────────────────────────────────────
process.env.JWT_SECRET    = 'test_secret_vialix_2026';
process.env.JWT_EXPIRES   = '1h';
process.env.ENCRYPTION_KEY = 'vialix_test_key_32_chars!!!!!!!';

// ── Mock de la base de datos (necesario para SEC-07 que prueba el endpoint) ──
jest.mock('../../db', () => ({ query: jest.fn() }));

const jwt    = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const {
  verifyJWT,
  sanitizeInput,
  anonymizeCoords,
  rateLimiter,
  resetRateLimit,
  getRateLimitStore,
  hashPassword,
  encryptAtRest,
  haversineDistance,
} = require('../../utils/security');

// ── Fixtures ──────────────────────────────────────────────────────────────────
const BASE        = { lat: 32.3653,  lon: -117.0613 };
const BORDER_ZONE = { lat: 32.5213,  lon: -117.0462 };

const MOCK_TOKEN_EXPIRED = jwt.sign(
  { id_usuario: 1, email: 'user@test.com' },
  'test_secret_vialix_2026',
  { expiresIn: -3600 },   // ya expiró hace 1 h
);

beforeEach(() => {
  const db = require('../../db');
  db.query.mockReset();
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-01 [CRÍTICA] verifyJWT() — Token expirado lanza TokenExpiredError
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-01 | verifyJWT() — Token expirado', () => {
  test('[CRÍTICA] Token con exp en el pasado lanza error con name TokenExpiredError', () => {
    // jwt.verify lanza: { name: 'TokenExpiredError', message: 'jwt expired' }
    // .toThrow(string) comprueba el MESSAGE; usamos el nombre de clase directamente.
    let caughtError;
    try {
      verifyJWT(MOCK_TOKEN_EXPIRED);
    } catch (err) {
      caughtError = err;
    }
    expect(caughtError).toBeDefined();
    expect(caughtError.name).toBe('TokenExpiredError');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-02 [CRÍTICA] verifyJWT() — Firma alterada lanza JsonWebTokenError
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-02 | verifyJWT() — Token con firma inválida (tampering)', () => {
  test('[CRÍTICA] Token manipulado es rechazado con error de firma', () => {
    const validToken = jwt.sign({ id: 1 }, 'test_secret_vialix_2026', { expiresIn: '1h' });
    const parts      = validToken.split('.');
    // Alterar la firma manteniendo header y payload intactos
    const tampered   = `${parts[0]}.${parts[1]}.XXXXXXXXXXXXXXXXXXXXXXXX`;

    expect(() => verifyJWT(tampered)).toThrow();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-03 [CRÍTICA] sanitizeInput() — SQL Injection neutralizado
// ─────────────────────────────────────────────────────────────────────────────
describe("SEC-03 | sanitizeInput() — SQL Injection clásico neutralizado", () => {
  test("[CRÍTICA] Input con ' OR '1'='1 es saneado antes de llegar a la query", () => {
    const malicious = "' OR '1'='1";
    const output    = sanitizeInput(malicious);

    // El output NO debe contener la secuencia de inyección original
    expect(output).not.toBe(malicious);
    // No debe quedar ; ni -- sin escapar
    expect(output).not.toMatch(/;/);
    expect(output).not.toMatch(/--/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-04 [CRÍTICA] anonymizeCoords() — BASE difuminadas 0–80 m
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-04 | anonymizeCoords() — Coordenadas BASE anonimizadas', () => {
  test('[CRÍTICA] Coordenadas exactas difuminadas entre 0 y 80 m', () => {
    const anon      = anonymizeCoords(BASE);
    const distancia = haversineDistance(BASE.lat, BASE.lon, anon.lat, anon.lon);

    expect(distancia).toBeGreaterThanOrEqual(0);
    expect(distancia).toBeLessThanOrEqual(80);
    // Las coordenadas deben ser distintas al original
    expect(anon.lat).not.toBe(BASE.lat);
    expect(anon.lon).not.toBe(BASE.lon);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-05 [CRÍTICA] rateLimiter() — Request #31 devuelve 429
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-05 | rateLimiter() — Más de 30 req/min por IP devuelve 429', () => {
  test('[CRÍTICA] El request #31 desde la misma IP recibe status 429', () => {
    const testIP = '203.0.113.10';
    resetRateLimit(testIP);

    let lastResult;
    for (let i = 0; i < 31; i++) {
      lastResult = rateLimiter(testIP);
    }

    expect(lastResult.allowed).toBe(false);
    expect(lastResult.status).toBe(429);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-06 [CRÍTICA] hashPassword() — Hash bcrypt, no plaintext
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-06 | hashPassword() — Contraseña almacenada como hash bcrypt', () => {
  test('[CRÍTICA] La contraseña no se guarda en plaintext y el hash es verificable', async () => {
    const password = 'MyPass123';
    const stored   = await hashPassword(password);

    // El hash es diferente al texto plano
    expect(stored).not.toBe(password);
    // El hash comienza con $2b$ (bcrypt)
    expect(stored).toMatch(/^\$2[ab]\$/);
    // bcrypt.compareSync devuelve true
    expect(bcrypt.compareSync(password, stored)).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-07 [ALTA] refreshToken — Token de un solo uso: segundo uso devuelve 401
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-07 | /auth/refresh — Refresh token de un solo uso', () => {
  test('[ALTA] El mismo refresh token no puede usarse dos veces', async () => {
    const request       = require('supertest');
    const app           = require('../../app');
    const db            = require('../../db');
    const futureDate    = new Date(Date.now() + 86_400_000); // +24 h
    const refreshToken  = 'vialix_refresh_single_use_abc123';

    // ── 1ra llamada: token válido ──
    db.query
      // SELECT refresh_tokens WHERE revoked = FALSE
      .mockResolvedValueOnce({
        rows: [{ token: refreshToken, id_usuario: 1, expires_at: futureDate, revoked: false }],
      })
      // UPDATE SET revoked = TRUE (rotación)
      .mockResolvedValueOnce({ rows: [] })
      // SELECT usuario
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 1, email: 'u@test.com', nombre: 'Test', nivel: 1, puntos: 0 }],
      });

    const res1 = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken });

    expect(res1.status).toBe(200);
    expect(res1.body.accessToken).toBeDefined();

    // ── 2da llamada: token ya revocado → 0 filas ──
    db.query.mockResolvedValueOnce({ rows: [] });  // no encontrado (revocado)

    const res2 = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken });

    // Debe ser rechazado (401 según spec, ruta devuelve 401 'Token ya usado')
    expect(res2.status).toBe(401);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-08 [ALTA] encryptAtRest() — Campo cifrado, no legible como lat/lon
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-08 | encryptAtRest() — Datos de ubicación cifrados en DB', () => {
  test('[ALTA] El campo cifrado no expone las coordenadas en texto plano', () => {
    const location  = { lat: BASE.lat, lon: BASE.lon };
    const encrypted = encryptAtRest(location);

    // El string cifrado no contiene las coords legibles
    expect(encrypted).not.toContain(String(BASE.lat));
    expect(encrypted).not.toContain(String(BASE.lon));
    // Formato "iv_hex:ciphertext_hex"
    expect(encrypted).toMatch(/^[a-f0-9]{32}:/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-09 [ALTA] rateLimiter() — Reset correcto después de la ventana de 1 min
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-09 | rateLimiter() — Rate limit se resetea al pasar 1 minuto', () => {
  test('[ALTA] Tras expirar la ventana de tiempo, el siguiente request es permitido', () => {
    const testIP = '10.10.10.99';
    resetRateLimit(testIP);

    // Llenar hasta el límite (30 requests)
    for (let i = 0; i < 30; i++) rateLimiter(testIP);

    // Verificar que el #31 está bloqueado
    expect(rateLimiter(testIP).allowed).toBe(false);

    // Simular que pasaron 61 segundos retrocediendo startTime en el store
    const store  = getRateLimitStore();
    const record = store.get(testIP);
    if (record) {
      record.startTime = Date.now() - 61_000;  // ventana expirada
      store.set(testIP, record);
    }

    // Después de expirar la ventana debe estar permitido
    const resultado = rateLimiter(testIP);
    expect(resultado.allowed).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// SEC-10 [MEDIA] anonymizeCoords() — Zona fronteriza TJ-SD igualmente protegida
// ─────────────────────────────────────────────────────────────────────────────
describe('SEC-10 | anonymizeCoords() — Coordenadas en BORDER_ZONE anonimizadas', () => {
  test('[MEDIA] Coordenadas en zona TJ-SD son difuminadas entre 0 y 80 m', () => {
    const anon      = anonymizeCoords(BORDER_ZONE);
    const distancia = haversineDistance(
      BORDER_ZONE.lat, BORDER_ZONE.lon,
      anon.lat,        anon.lon,
    );

    expect(distancia).toBeGreaterThanOrEqual(0);
    expect(distancia).toBeLessThanOrEqual(80);
  });
});

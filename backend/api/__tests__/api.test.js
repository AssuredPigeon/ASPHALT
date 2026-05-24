'use strict';
/**
 * Vialix — Plan de Pruebas Unitarias v2.0
 * Módulo: API REST
 * Archivo: api/__tests__/api.test.js
 * Framework: Jest + Supertest
 * Equipo: Contreras · Sandoval · Tornero — UABC 6to Semestre
 *
 * 13 pruebas | 6 CRÍTICAS · 5 ALTAS · 2 MEDIAS
 * La base de datos se mockea completamente; no se requiere conexión real.
 */

// ── Variables de entorno antes de cargar la app ───────────────────────────────
process.env.JWT_SECRET    = 'test_secret_vialix_2026';
process.env.JWT_EXPIRES   = '1h';
process.env.ENCRYPTION_KEY = 'vialix_test_key_32_chars!!!!!!!';

// ── Mock de la base de datos (hoisting automático de Jest) ────────────────────
jest.mock('../../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const jwt     = require('jsonwebtoken');
const db      = require('../../db');
const app     = require('../../app');

// ── Fixtures ──────────────────────────────────────────────────────────────────
const BASE = { lat: 32.3653, lon: -117.0613 };

const MOCK_TOKEN_VALID = jwt.sign(
  { id_usuario: 1, email: 'user@test.com', rol: 'conductor' },
  'test_secret_vialix_2026',
  { expiresIn: '1h' },
);

const MOCK_EVENT_VALID = {
  latitud   : BASE.lat,
  longitud  : BASE.lon,
  id_tipo   : 1,
  clase     : 'bache',
  confianza : 0.75,
};

const MOCK_EVENT_LOW_CF = { ...MOCK_EVENT_VALID, confianza: 0.65 };

// ── Reset de mocks entre pruebas ──────────────────────────────────────────────
beforeEach(() => jest.clearAllMocks());

// ─────────────────────────────────────────────────────────────────────────────
// API-01 [CRÍTICA] POST /auth/register — Registro correcto → 201 + JWT
// ─────────────────────────────────────────────────────────────────────────────
describe('API-01 | POST /auth/register — Registro correcto', () => {
  test('[CRÍTICA] Devuelve 201 y un token JWT válido', async () => {
    db.query
      // 1) Verificar que el email no existe
      .mockResolvedValueOnce({ rows: [] })
      // 2) INSERT RETURNING nuevo usuario
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 99, email: 'user@test.com', nombre: 'Test', nivel: 1, puntos: 0 }],
      });

    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'user@test.com', password: 'Str0ngPass!' });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeDefined();
    // Token debe ser un JWT verificable
    const decoded = jwt.verify(res.body.token, 'test_secret_vialix_2026');
    expect(decoded).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-02 [CRÍTICA] POST /auth/login — Credenciales incorrectas → 401 genérico
// ─────────────────────────────────────────────────────────────────────────────
describe('API-02 | POST /auth/login — Credenciales incorrectas', () => {
  test('[CRÍTICA] Devuelve 401 sin revelar si el email existe en el sistema', async () => {
    // Simular usuario no encontrado
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'x@x.com', password: 'wrong' });

    expect(res.status).toBe(401);
    // El mensaje NO debe revelar si el email existe o no
    expect(res.body.message).not.toMatch(/email incorrecto/i);
    expect(res.body.message).not.toMatch(/usuario no encontrado/i);
    expect(res.body.message.toLowerCase()).toMatch(/credenciales|inválid/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-03 [CRÍTICA] POST /api/anomalias — Sin token → 401 Unauthorized
// ─────────────────────────────────────────────────────────────────────────────
describe('API-03 | POST /api/anomalias — Sin token de autorización', () => {
  test('[CRÍTICA] Crear evento sin header Authorization devuelve 401', async () => {
    const res = await request(app)
      .post('/api/anomalias')
      .send(MOCK_EVENT_VALID);

    expect(res.status).toBe(401);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-04 [CRÍTICA] POST /api/anomalias — Evento válido con token → 201 + ID
// ─────────────────────────────────────────────────────────────────────────────
describe('API-04 | POST /api/anomalias — Evento válido con token', () => {
  test('[CRÍTICA] Crea el bache y devuelve 201 con id_anomalia definido', async () => {
    db.query
      // 1) Duplicado mismo usuario (< 5 m, < 5 s)
      .mockResolvedValueOnce({ rows: [] })
      // 2) Duplicado por proximidad (10 m)
      .mockResolvedValueOnce({ rows: [] })
      // 3) Calle más cercana
      .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] })
      // 4) INSERT anomalia RETURNING
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 42, latitud: BASE.lat, longitud: BASE.lon, estado: 'reportado' }],
      })
      // 5) INSERT historial
      .mockResolvedValueOnce({ rows: [] })
      // 6) estadísticas usuario
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`)
      .send(MOCK_EVENT_VALID);

    expect(res.status).toBe(201);
    expect(res.body.anomalia).toBeDefined();
    expect(res.body.anomalia.id_anomalia).toBeDefined();
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-05 [CRÍTICA] GET /api/anomalias/nearby — Solo eventos dentro del radio
// ─────────────────────────────────────────────────────────────────────────────
describe('API-05 | GET /api/anomalias/nearby — Radio de 500 m', () => {
  test('[CRÍTICA] Cada evento devuelto tiene distancia_metros ≤ 500', async () => {
    const eventosCercanos = [
      { id_anomalia: 1, latitud: 32.3655, longitud: -117.0614, distancia_metros: 30 },
      { id_anomalia: 2, latitud: 32.3660, longitud: -117.0620, distancia_metros: 200 },
    ];
    db.query.mockResolvedValueOnce({ rows: eventosCercanos });

    const res = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`)
      .query({ lat: BASE.lat, lng: BASE.lon, radio: 500 });

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.anomalias)).toBe(true);
    res.body.anomalias.forEach((evento) => {
      expect(evento.distancia_metros).toBeLessThanOrEqual(500);
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-06 [CRÍTICA] POST /api/anomalias/:id/validate — < 3 usuarios → estado NO confirmado
// ─────────────────────────────────────────────────────────────────────────────
describe('API-06 | POST /api/anomalias/:id/validate — Consenso < 3 usuarios', () => {
  test('[CRÍTICA] Con solo 2 validaciones el estado permanece como reportado', async () => {
    db.query
      // 1) Obtener anomalía
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 45 }],
      })
      // 2) ¿Ya validó este usuario?
      .mockResolvedValueOnce({ rows: [] })
      // 3) UPDATE confianza
      .mockResolvedValueOnce({ rows: [] })
      // 4) INSERT historial
      .mockResolvedValueOnce({ rows: [] })
      // 5) COUNT validaciones (solo 2 → no confirma)
      .mockResolvedValueOnce({ rows: [{ total: '2' }] });

    const res = await request(app)
      .post('/api/anomalias/5/validate')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`);

    expect(res.status).toBe(200);
    expect(res.body.validaciones).toBeLessThan(3);
    expect(res.body.estado).not.toBe('confirmado');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-07 [ALTA] POST /api/anomalias — Confidence < 0.7 → 422
// ─────────────────────────────────────────────────────────────────────────────
describe('API-07 | POST /api/anomalias — Confidence insuficiente', () => {
  test('[ALTA] Evento con confianza 0.65 es rechazado con status 422', async () => {
    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`)
      .send(MOCK_EVENT_LOW_CF);

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/confianza|confidence/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-08 [ALTA] POST /auth/register — Email inválido → 422
// ─────────────────────────────────────────────────────────────────────────────
describe('API-08 | POST /auth/register — Formato de email inválido', () => {
  test('[ALTA] Email sin @ devuelve 422 con mensaje descriptivo', async () => {
    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'noesvalido', password: 'Str0ngPass!' });

    expect(res.status).toBe(422);
    expect(res.body.message).toMatch(/email/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-09 [ALTA] GET /api/anomalias/nearby — Parámetros faltantes → 400
// ─────────────────────────────────────────────────────────────────────────────
describe('API-09 | GET /api/anomalias/nearby — Sin lat/lng', () => {
  test('[ALTA] Petición sin parámetros de ubicación devuelve 400', async () => {
    const res = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`);
    // Sin query params en absoluto

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/lat|lng/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-10 [ALTA] POST /api/anomalias — Evento duplicado → 409 Conflict
// ─────────────────────────────────────────────────────────────────────────────
describe('API-10 | POST /api/anomalias — Evento duplicado del mismo usuario', () => {
  test('[ALTA] Duplicado (< 5 m, < 5 s, mismo usuario) devuelve 409', async () => {
    // El primer query (duplicado reciente usuario) devuelve un resultado → 409
    db.query.mockResolvedValueOnce({
      rows: [{ id_anomalia: 10 }],
    });

    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`)
      .send(MOCK_EVENT_VALID);

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/duplicado/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-11 [ALTA] POST /api/anomalias/:id/validate — ≥ 3 usuarios → confirmado
// ─────────────────────────────────────────────────────────────────────────────
describe('API-11 | POST /api/anomalias/:id/validate — Consenso ≥ 3 usuarios', () => {
  test('[ALTA] Con 3 validaciones únicas el evento queda confirmado con severidad', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'reportado', confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [] })               // ya validó?
      .mockResolvedValueOnce({ rows: [] })               // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] })               // INSERT historial
      .mockResolvedValueOnce({ rows: [{ total: '3' }] }) // COUNT = 3 → confirmar
      .mockResolvedValueOnce({ rows: [] });              // UPDATE estado = confirmado

    const res = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`);

    expect(res.status).toBe(200);
    expect(res.body.validaciones).toBeGreaterThanOrEqual(3);
    expect(res.body.estado).toBe('confirmado');
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-12 [MEDIA] GET /api/anomalias/nearby — Sin eventos → 200 + []
// ─────────────────────────────────────────────────────────────────────────────
describe('API-12 | GET /api/anomalias/nearby — Zona sin baches', () => {
  test('[MEDIA] Zona sin eventos devuelve 200 con array vacío (no 404)', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`)
      .query({ lat: BASE.lat, lng: BASE.lon, radio: 500 });

    expect(res.status).toBe(200);
    expect(res.body.anomalias).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// API-13 [MEDIA] POST /api/anomalias — JSON malformado → 400
// ─────────────────────────────────────────────────────────────────────────────
describe('API-13 | POST /api/anomalias — JSON malformado', () => {
  test('[MEDIA] Body con JSON inválido devuelve 400 Bad Request', async () => {
    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${MOCK_TOKEN_VALID}`)
      .set('Content-Type', 'application/json')
      .send('{invalid json here');

    expect(res.status).toBe(400);
  });
});

'use strict';
/**
 * Vialix — Pruebas de INTEGRACIÓN v1.0
 * Archivo: backend/integration/__tests__/integration.test.js
 * Framework: Jest + Supertest
 * Equipo: Contreras · Sandoval · Tornero — UABC 6to Semestre
 *
 * ┌──────────────────────────────────────────────────────────────┐
 * │  DIFERENCIA CON PRUEBAS UNITARIAS                          │
 * │  • Las unitarias (api.test.js) prueban cada endpoint solo  │
 * │  • Estas pruebas encadenan VARIOS endpoints en secuencia:  │
 * │    el output de uno es el input del siguiente.             │
 * │  • La DB sigue mockeada, pero el flujo es real.            │
 * └──────────────────────────────────────────────────────────────┘
 *
 * 8 pruebas | 3 CRÍTICAS · 3 ALTAS · 2 MEDIAS
 */

// ── Variables de entorno (antes de cargar cualquier módulo) ───────────────────
process.env.JWT_SECRET     = 'test_secret_vialix_2026';
process.env.JWT_EXPIRES    = '1h';
process.env.ENCRYPTION_KEY = 'vialix_test_key_32_chars!!!!!!!';

// ── Mock de la base de datos ──────────────────────────────────────────────────
jest.mock('../../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const jwt     = require('jsonwebtoken');
const bcrypt  = require('bcryptjs');
const db      = require('../../db');
const app     = require('../../app');

// ── Fixtures compartidos ──────────────────────────────────────────────────────
const BASE         = { lat: 32.3653, lon: -117.0613 };
const BORDER_ZONE  = { lat: 32.5352, lon: -117.0700 }; // Zona fronteriza TJ-SD

const MOCK_EVENT_VALID = {
  latitud  : BASE.lat,
  longitud : BASE.lon,
  id_tipo  : 1,
  confianza: 0.75,
};

// Re-usable helper: retorna un token válido firmado con el secret de prueba
function makeToken(payload = {}) {
  return jwt.sign(
    { id_usuario: 1, email: 'user@test.com', rol: 'conductor', ...payload },
    'test_secret_vialix_2026',
    { expiresIn: '1h' },
  );
}

// ── Reset de mocks entre pruebas ──────────────────────────────────────────────
beforeEach(() => jest.clearAllMocks());

// ═════════════════════════════════════════════════════════════════════════════
// INT-01 [CRÍTICA] Flujo completo: Registro → Login
// Simula un usuario nuevo que se registra y luego inicia sesión.
// Verifica que ambos endpoints devuelven JWT válidos y coherentes.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-01 | Flujo Registro → Login', () => {
  test('[CRÍTICA] Usuario se registra (201+token) y luego inicia sesión (200+accessToken)', async () => {
    // ── PASO 1: Registro ──────────────────────────────────────────────────────
    db.query
      .mockResolvedValueOnce({ rows: [] })  // email no existe
      .mockResolvedValueOnce({              // INSERT usuario RETURNING
        rows: [{ id_usuario: 99, email: 'integ@test.com', nombre: 'Integ', nivel: 1, puntos: 0 }],
      });

    const resRegister = await request(app)
      .post('/auth/register')
      .send({ email: 'integ@test.com', password: 'Str0ngPass!' });

    expect(resRegister.status).toBe(201);
    expect(resRegister.body.token).toBeDefined();

    // Token debe ser verificable
    const decodedRegister = jwt.verify(resRegister.body.token, 'test_secret_vialix_2026');
    expect(decodedRegister.id_usuario).toBe(99);

    // ── PASO 2: Login con las mismas credenciales ─────────────────────────────
    const passwordHash = await bcrypt.hash('Str0ngPass!', 10);

    db.query.mockResolvedValueOnce({
      rows: [{
        id_usuario   : 99,
        email        : 'integ@test.com',
        nombre       : 'Integ',
        password_hash: passwordHash,
        nivel        : 1,
        puntos       : 0,
        fecha_registro: new Date().toISOString(),
        avatar_url   : null,
      }],
    })
    .mockResolvedValueOnce({ rows: [] }); // INSERT refresh_token

    const resLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'integ@test.com', password: 'Str0ngPass!' });

    expect(resLogin.status).toBe(200);
    expect(resLogin.body.accessToken).toBeDefined();
    expect(resLogin.body.refreshToken).toBeDefined();

    // El accessToken del login también debe ser verificable
    const decodedLogin = jwt.verify(resLogin.body.accessToken, 'test_secret_vialix_2026');
    expect(decodedLogin.id_usuario).toBe(99);
    expect(decodedLogin.email).toBe('integ@test.com');
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-02 [CRÍTICA] Flujo: Reporte de bache autenticado → Detalle
// El usuario autentica, crea una anomalía y luego consulta su detalle.
// Verifica que el ID creado en el POST es accesible en el GET.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-02 | Flujo Reporte → Detalle de anomalía', () => {
  test('[CRÍTICA] Crear bache con token → obtener su detalle por ID', async () => {
    const TOKEN = makeToken();
    const ANOMALIA_ID = 42;

    // ── PASO 1: Crear anomalía ────────────────────────────────────────────────
    db.query
      .mockResolvedValueOnce({ rows: [] })  // sin duplicado reciente
      .mockResolvedValueOnce({ rows: [] })  // sin duplicado por proximidad
      .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] }) // calle más cercana
      .mockResolvedValueOnce({              // INSERT anomalia RETURNING
        rows: [{
          id_anomalia: ANOMALIA_ID,
          latitud    : BASE.lat,
          longitud   : BASE.lon,
          estado     : 'reportado',
          confianza  : 45,
          id_tipo    : 1,
        }],
      })
      .mockResolvedValueOnce({ rows: [] })  // INSERT historial
      .mockResolvedValueOnce({ rows: [] }); // estadísticas usuario

    const resCreate = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send(MOCK_EVENT_VALID);

    expect(resCreate.status).toBe(201);
    const idCreado = resCreate.body.anomalia.id_anomalia;
    expect(idCreado).toBe(ANOMALIA_ID);

    // ── PASO 2: Consultar el detalle usando el ID recién creado ───────────────
    db.query
      .mockResolvedValueOnce({              // SELECT anomalia + tipo + calle
        rows: [{
          id_anomalia  : idCreado,
          latitud      : BASE.lat,
          longitud     : BASE.lon,
          estado       : 'reportado',
          tipo_nombre  : 'Bache',
          calle_nombre : 'Blvd. Agua Caliente',
        }],
      })
      .mockResolvedValueOnce({ rows: [] }); // historial vacío

    const resDetail = await request(app)
      .get(`/api/anomalias/${idCreado}`)
      .set('Authorization', `Bearer ${TOKEN}`);

    expect(resDetail.status).toBe(200);
    expect(resDetail.body.anomalia.id_anomalia).toBe(ANOMALIA_ID);
    expect(resDetail.body.historial).toBeDefined();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-03 [CRÍTICA] Flujo de consenso completo: Crear → Validar × 3 → Confirmado
// Simula que 3 usuarios distintos validan la misma anomalía.
// El estado debe pasar de 'reportado' a 'confirmado' tras la 3ª validación.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-03 | Flujo Consenso completo (3 usuarios → confirmado)', () => {
  test('[CRÍTICA] Tras 3 validaciones únicas el estado es confirmado', async () => {
    const TOKEN_A = makeToken({ id_usuario: 1 });
    const TOKEN_B = makeToken({ id_usuario: 2 });
    const TOKEN_C = makeToken({ id_usuario: 3 });
    const ANOMALIA_ID = 7;

    // ── PASO 1: Usuario A crea la anomalía ────────────────────────────────────
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] })
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: ANOMALIA_ID, estado: 'reportado', confianza: 45 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const resCreate = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${TOKEN_A}`)
      .send(MOCK_EVENT_VALID);

    expect(resCreate.status).toBe(201);

    // ── PASO 2: Usuario B valida (1ª validación = 1 total, no confirma) ───────
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: ANOMALIA_ID, estado: 'reportado', confianza: 45 }] })
      .mockResolvedValueOnce({ rows: [] })      // B no ha validado antes
      .mockResolvedValueOnce({ rows: [] })      // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] })      // INSERT historial
      .mockResolvedValueOnce({ rows: [{ total: '1' }] }); // COUNT = 1

    const resVal1 = await request(app)
      .post(`/api/anomalias/${ANOMALIA_ID}/validate`)
      .set('Authorization', `Bearer ${TOKEN_B}`);

    expect(resVal1.status).toBe(200);
    expect(resVal1.body.estado).not.toBe('confirmado'); // con 1 validación, no confirma

    // ── PASO 3: Usuario C valida (2ª validación = 2 total, no confirma) ───────
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: ANOMALIA_ID, estado: 'reportado', confianza: 50 }] })
      .mockResolvedValueOnce({ rows: [] })      // C no ha validado antes
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '2' }] }); // COUNT = 2

    const resVal2 = await request(app)
      .post(`/api/anomalias/${ANOMALIA_ID}/validate`)
      .set('Authorization', `Bearer ${TOKEN_C}`);

    expect(resVal2.status).toBe(200);
    expect(resVal2.body.estado).not.toBe('confirmado'); // con 2 validaciones, no confirma

    // ── PASO 4: Usuario A valida de nuevo → 3 validaciones = CONFIRMADO ───────
    // Nota: el sistema permite que el reportador también valide después
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: ANOMALIA_ID, estado: 'reportado', confianza: 55 }] })
      .mockResolvedValueOnce({ rows: [] })      // A aún no validó (solo creó)
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] }) // COUNT = 3 → ¡confirma!
      .mockResolvedValueOnce({ rows: [] });     // UPDATE estado = 'confirmado'

    const resVal3 = await request(app)
      .post(`/api/anomalias/${ANOMALIA_ID}/validate`)
      .set('Authorization', `Bearer ${TOKEN_A}`);

    expect(resVal3.status).toBe(200);
    expect(resVal3.body.validaciones).toBeGreaterThanOrEqual(3);
    expect(resVal3.body.estado).toBe('confirmado'); // ← diferenciador vs INT-02
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-04 [ALTA] Flujo Refresh Token — Rotación de un solo uso
// El refreshToken obtenido en login solo puede usarse UNA vez.
// El segundo uso debe devolver 401.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-04 | Flujo Refresh Token — Rotación single-use', () => {
  test('[ALTA] 1er uso del refreshToken → nuevo accessToken; 2do uso → 401', async () => {
    const REFRESH_TOKEN = 'mock-refresh-token-abc123';
    const USER_ID = 5;

    // ── PASO 1: Primer uso del refreshToken ───────────────────────────────────
    db.query
      .mockResolvedValueOnce({              // token existe y no está revocado
        rows: [{
          id_refresh: 1,
          id_usuario: USER_ID,
          token      : REFRESH_TOKEN,
          revoked    : false,
          expires_at : new Date(Date.now() + 86400000).toISOString(), // +1 día
        }],
      })
      .mockResolvedValueOnce({ rows: [] })  // UPDATE revoked = TRUE
      .mockResolvedValueOnce({              // SELECT usuario para nuevo token
        rows: [{
          id_usuario: USER_ID,
          email     : 'refresh@test.com',
          nombre    : 'Refresh User',
          nivel     : 1,
          puntos    : 0,
        }],
      });

    const res1 = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: REFRESH_TOKEN });

    expect(res1.status).toBe(200);
    expect(res1.body.accessToken).toBeDefined();
    // El nuevo accessToken debe ser un JWT verificable
    const decoded = jwt.verify(res1.body.accessToken, 'test_secret_vialix_2026');
    expect(decoded.id_usuario).toBe(USER_ID);

    // ── PASO 2: Segundo uso del MISMO refreshToken → revocado → 401 ──────────
    db.query.mockResolvedValueOnce({ rows: [] }); // token ya revocado, no encontrado

    const res2 = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: REFRESH_TOKEN });

    expect(res2.status).toBe(401);
    expect(res2.body.message).toMatch(/usado|inválido/i);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-05 [ALTA] Flujo Logout → Refresh inválido
// Después de hacer logout, el refreshToken queda revocado.
// Intentar usarlo para renovar la sesión debe devolver 401.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-05 | Flujo Logout → Refresh falla', () => {
  test('[ALTA] Después de logout, el refreshToken queda invalidado (401 en /auth/refresh)', async () => {
    const REFRESH_TOKEN = 'mock-logout-token-xyz789';

    // ── PASO 1: Logout con el refreshToken ────────────────────────────────────
    db.query.mockResolvedValueOnce({ rows: [] }); // UPDATE revoked = TRUE

    const resLogout = await request(app)
      .post('/auth/logout')
      .send({ refreshToken: REFRESH_TOKEN });

    expect(resLogout.status).toBe(200);
    expect(resLogout.body.message).toMatch(/logout|exitoso/i);

    // ── PASO 2: Intentar renovar con el token revocado ────────────────────────
    db.query.mockResolvedValueOnce({ rows: [] }); // token no existe (revocado)

    const resRefresh = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: REFRESH_TOKEN });

    expect(resRefresh.status).toBe(401);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-06 [ALTA] Flujo de resolución de anomalía
// Crear → 3 validaciones (confirmado) → resolver → estado 'resuelto'.
// Verifica el ciclo de vida completo de una anomalía.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-06 | Flujo Anomalía: Crear → Confirmar → Resolver', () => {
  test('[ALTA] El estado de la anomalía pasa de reportado → confirmado → resuelto', async () => {
    const TOKEN    = makeToken();
    const ANOM_ID  = 88;

    // ── PASO 1: Crear anomalía (estado inicial: 'reportado') ──────────────────
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 2 }] })
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: ANOM_ID, estado: 'reportado', confianza: 45 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const resCreate = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send(MOCK_EVENT_VALID);

    expect(resCreate.status).toBe(201);
    expect(resCreate.body.anomalia.estado).toBe('reportado');

    // ── PASO 2: 3ª validación (confirma el evento) ────────────────────────────
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: ANOM_ID, estado: 'reportado', confianza: 55 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] })
      .mockResolvedValueOnce({ rows: [] }); // UPDATE estado = confirmado

    const resValidate = await request(app)
      .post(`/api/anomalias/${ANOM_ID}/validate`)
      .set('Authorization', `Bearer ${TOKEN}`);

    expect(resValidate.status).toBe(200);
    expect(resValidate.body.estado).toBe('confirmado');

    // ── PASO 3: Marcar como resuelta ─────────────────────────────────────────
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: ANOM_ID, estado: 'confirmado' }] })
      .mockResolvedValueOnce({ rows: [] })  // UPDATE estado = resuelto
      .mockResolvedValueOnce({ rows: [] }); // INSERT historial resolucion

    const resResolve = await request(app)
      .post(`/api/anomalias/${ANOM_ID}/resolve`)
      .set('Authorization', `Bearer ${TOKEN}`);

    expect(resResolve.status).toBe(200);
    expect(resResolve.body.message).toMatch(/resuel/i);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-07 [MEDIA] Flujo Bulk Insert — Sincronización offline
// Simula un usuario que estuvo sin conexión y sincroniza 3 detecciones.
// Verifica que el endpoint procesa todas y devuelve conteo correcto.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-07 | Flujo Bulk Insert — sincronización offline', () => {
  test('[MEDIA] Enviar 3 detecciones offline devuelve 201 con total_procesadas=3', async () => {
    const TOKEN = makeToken();

    const detecciones = [
      { latitud: BASE.lat + 0.001, longitud: BASE.lon, id_tipo: 1, severidad: 'moderado' },
      { latitud: BASE.lat + 0.002, longitud: BASE.lon, id_tipo: 2, severidad: 'leve' },
      { latitud: BASE.lat + 0.003, longitud: BASE.lon, id_tipo: 1, severidad: 'severo' },
    ];

    // Para cada detección: query duplicado + query calle + INSERT + INSERT historial
    for (let i = 0; i < detecciones.length; i++) {
      db.query
        .mockResolvedValueOnce({ rows: [] })  // sin duplicado
        .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] }) // calle
        .mockResolvedValueOnce({ rows: [{ id_anomalia: 100 + i, estado: 'reportado' }] }) // INSERT
        .mockResolvedValueOnce({ rows: [] }); // historial
    }
    // UPDATE estadísticas usuario final
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/anomalias/bulk')
      .set('Authorization', `Bearer ${TOKEN}`)
      .send({ detecciones });

    expect(res.status).toBe(201);
    expect(res.body.total_procesadas).toBe(3);
    expect(res.body.nuevas).toBeGreaterThanOrEqual(1);
    expect(res.body.errores).toBe(0);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// INT-08 [MEDIA] Flujo /auth/me — Datos del usuario autenticado
// Tras registrarse, el usuario usa su token para consultar su propio perfil.
// El email devuelto debe coincidir con el registrado.
// ═════════════════════════════════════════════════════════════════════════════
describe('INT-08 | Flujo /auth/me — Perfil de usuario autenticado', () => {
  test('[MEDIA] El token obtenido en registro permite acceder al perfil (/auth/me)', async () => {
    // ── PASO 1: Registro ──────────────────────────────────────────────────────
    db.query
      .mockResolvedValueOnce({ rows: [] }) // email no existe
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 77, email: 'me@test.com', nombre: 'Yo Mismo', nivel: 1, puntos: 0 }],
      });

    const resRegister = await request(app)
      .post('/auth/register')
      .send({ email: 'me@test.com', password: 'MyPass123!' });

    expect(resRegister.status).toBe(201);
    const token = resRegister.body.token;

    // ── PASO 2: Usar token para consultar /auth/me ────────────────────────────
    db.query.mockResolvedValueOnce({
      rows: [{
        id_usuario    : 77,
        email         : 'me@test.com',
        nombre        : 'Yo Mismo',
        nivel         : 1,
        puntos        : 0,
        fecha_registro: new Date().toISOString(),
        avatar_url    : null,
      }],
    });

    const resMe = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(resMe.status).toBe(200);
    expect(resMe.body.user).toBeDefined();
    // El email del perfil debe coincidir con el registrado
    expect(resMe.body.user.email).toBe('me@test.com');
    expect(resMe.body.user.id_usuario).toBe(77);
  });
});

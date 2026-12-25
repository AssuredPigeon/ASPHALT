'use strict';

const mockSendMail = jest.fn();
const mockClient = {
  query: jest.fn(),
  release: jest.fn(),
};

jest.mock('../db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
jest.mock('nodemailer', () => ({
  createTransport: jest.fn(() => ({
    sendMail: mockSendMail,
  })),
}));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const app = require('../app');
const db = require('../db');
const { BASE_COORDS, makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
  db.connect.mockReset();
  mockClient.query.mockReset();
  mockClient.release.mockReset();
  db.connect.mockResolvedValue(mockClient);
  mockSendMail.mockReset();
});

describe('Integration Flows (Mocked PostgreSQL, Real Express + Supertest)', () => {
  test('FLOW-01 (adapted): Register -> Login -> /auth/me -> Create Anomaly', async () => {
    const password = 'ExamplePassword123';
    const hash = await bcrypt.hash(password, 10);

    db.query
      // Register
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      // Login
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 7, email: 'ana@example.com', nombre: 'Ana', password_hash: hash, nivel: 1, puntos: 0 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      // GET /auth/me
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 7, email: 'ana@example.com', nombre: 'Ana', nivel: 1, puntos: 0 }],
      });

    // POST /api/anomalias (transactional)
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 88, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // COMMIT

    const regRes = await request(app)
      .post('/auth/register')
      .send({ email: 'ana@example.com', password });
    expect(regRes.status).toBe(200);

    const loginRes = await request(app)
      .post('/auth/login')
      .send({ email: 'ana@example.com', password });
    expect(loginRes.status).toBe(200);
    const { accessToken } = loginRes.body;

    const meRes = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe('ana@example.com');

    const anomRes = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'moderado' });
    expect(anomRes.status).toBe(201);
    expect(anomRes.body.anomalia.id_anomalia).toBe(88);
  });

  test('FLOW-02 (adapted): Create Anomaly -> Detail -> Nearby Query', async () => {
    const token = makeToken({ id_usuario: 5 });

    mockClient.query
      // Create (transactional)
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 3 }] })
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 55, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // COMMIT

    db.query
      // Detail
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 55, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng }] })
      .mockResolvedValueOnce({ rows: [] })
      // Nearby
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 55, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, distancia_metros: 0 }],
      });

    const createRes = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });
    expect(createRes.status).toBe(201);

    const { id_anomalia, latitud, longitud } = createRes.body.anomalia;

    const detailRes = await request(app)
      .get(`/api/anomalias/${id_anomalia}`)
      .set('Authorization', `Bearer ${token}`);
    expect(detailRes.status).toBe(200);

    const nearbyRes = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: latitud, lng: longitud, radio: 100 });
    expect(nearbyRes.status).toBe(200);
    expect(nearbyRes.body.anomalias.map((a) => a.id_anomalia)).toContain(55);
  });

  test('FLOW-03 (recovered): Creator blocked -> 3 distinct validators -> Confirmed -> Resolve', async () => {
    const tokenCreator = jwt.sign({ id_usuario: 9 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokenA = jwt.sign({ id_usuario: 10 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokenB = jwt.sign({ id_usuario: 11 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokenC = jwt.sign({ id_usuario: 12 }, process.env.JWT_SECRET, { expiresIn: '1h' });

    mockClient.query
      // Creator self-validation rejected
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 30 }] })
      .mockResolvedValueOnce({ rows: [{ accion: 'creacion' }] })
      .mockResolvedValueOnce({}) // ROLLBACK
      // Validation 1 (distinct user 10)
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 30 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '1' }] })
      .mockResolvedValueOnce({}) // COMMIT
      // Validation 2 (distinct user 11)
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 35 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '2' }] })
      .mockResolvedValueOnce({}) // COMMIT
      // Validation 3 (distinct user 12) -> Confirm
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 40 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] })
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confirmado
      .mockResolvedValueOnce({}); // COMMIT

    // Resolve
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'confirmado' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const rCreator = await request(app).post('/api/anomalias/5/validate').set('Authorization', `Bearer ${tokenCreator}`);
    expect(rCreator.status).toBe(400);

    const r1 = await request(app).post('/api/anomalias/5/validate').set('Authorization', `Bearer ${tokenA}`);
    expect(r1.status).toBe(200);
    expect(r1.body.estado).toBe('reportado');

    const r2 = await request(app).post('/api/anomalias/5/validate').set('Authorization', `Bearer ${tokenB}`);
    expect(r2.status).toBe(200);
    expect(r2.body.estado).toBe('reportado');

    const r3 = await request(app).post('/api/anomalias/5/validate').set('Authorization', `Bearer ${tokenC}`);
    expect(r3.status).toBe(200);
    expect(r3.body.estado).toBe('confirmado');

    const rResolve = await request(app).post('/api/anomalias/5/resolve').set('Authorization', `Bearer ${tokenA}`);
    expect(rResolve.status).toBe(200);
  });

  test('FLOW-04 (adapted INT-05): Logout revokes refresh token -> subsequent /auth/refresh returns 403', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // atomic UPDATE returns 0 rows
      .mockResolvedValueOnce({}); // ROLLBACK

    const logoutRes = await request(app)
      .post('/auth/logout')
      .send({ refreshToken: 'test-refresh-token' });
    expect(logoutRes.status).toBe(200);

    const refreshRes = await request(app)
      .post('/auth/refresh')
      .send({ refreshToken: 'test-refresh-token' });
    expect(refreshRes.status).toBe(403);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('FLOW-07 (security regression): Complete recovery invalidates prior OTP/tokens, revokes sessions, rejects old password, and enables new password login', async () => {
    const oldPassword = 'OldPassword123';
    const newPassword = 'UpdatedPassword99';
    const state = {
      user: {
        id_usuario: 14,
        email: 'recovery@example.com',
        nombre: 'Recovery Driver',
        password_hash: await bcrypt.hash(oldPassword, 10),
        nivel: 1,
        puntos: 0,
        fecha_registro: '2026-02-10T00:00:00.000Z',
        avatar_url: null,
      },
      passwordResets: [],
      refreshTokens: [],
      failNextRefreshRevoke: false,
    };

    let txSnapshot = null;

    const runSql = async (sql, params = [], inTx = false) => {
      if (sql === 'BEGIN') {
        txSnapshot = {
          user: { ...state.user },
          passwordResets: state.passwordResets.map((r) => ({ ...r })),
          refreshTokens: state.refreshTokens.map((r) => ({ ...r })),
        };
        return { rows: [] };
      }
      if (sql === 'COMMIT') {
        txSnapshot = null;
        return { rows: [] };
      }
      if (sql === 'ROLLBACK') {
        if (txSnapshot) {
          state.user = txSnapshot.user;
          state.passwordResets = txSnapshot.passwordResets;
          state.refreshTokens = txSnapshot.refreshTokens;
          txSnapshot = null;
        }
        return { rows: [] };
      }

      if (/SELECT \* FROM usuarios WHERE LOWER\(email\)/i.test(sql)) {
        return state.user.email.toLowerCase() === params[0] ? { rows: [{ ...state.user }] } : { rows: [] };
      }
      if (/SELECT id_usuario FROM usuarios WHERE LOWER\(email\)/i.test(sql)) {
        return state.user.email.toLowerCase() === params[0]
          ? { rows: [{ id_usuario: state.user.id_usuario }] }
          : { rows: [] };
      }
      if (/SELECT id_usuario, email FROM usuarios WHERE id_usuario/i.test(sql)) {
        return state.user.id_usuario === params[0]
          ? { rows: [{ id_usuario: state.user.id_usuario, email: state.user.email }] }
          : { rows: [] };
      }
      if (/INSERT INTO refresh_tokens/i.test(sql)) {
        state.refreshTokens.push({
          id_usuario: params[0],
          token: params[1],
          expires_at: params[2],
          revoked: false,
        });
        return { rows: [] };
      }
      if (/UPDATE password_resets SET used = TRUE WHERE id_usuario = \$1 AND used = FALSE$/i.test(sql)) {
        state.passwordResets.forEach((r) => {
          if (r.id_usuario === params[0] && !r.used) r.used = true;
        });
        return { rows: [] };
      }
      if (/INSERT INTO password_resets/i.test(sql)) {
        state.passwordResets.push({
          id_usuario: params[0],
          code: params[1],
          expires_at: params[2],
          used: false,
          // Simulate sub-millisecond PostgreSQL microsecond timestamp precision
          created_at: `2026-12-25T04:00:0${state.passwordResets.length}.123456Z`,
          reset_jti: null,
          reset_token_expires_at: null,
        });
        return { rows: [] };
      }
      if (/WITH target AS[\s\S]*UPDATE password_resets pr/i.test(sql)) {
        const [uid, code, jti, maxTtlSeconds] = params;
        const matches = state.passwordResets.filter(
          (r) => r.id_usuario === uid && r.code === code && !r.used
        );
        if (matches.length === 0) return { rows: [] };
        const row = matches[matches.length - 1];
        const remainingSeconds = Math.floor((new Date(row.expires_at).getTime() - Date.now()) / 1000);
        const validOtp = remainingSeconds > 0;
        if (validOtp) {
          const cappedMs = Math.min(
            new Date(row.expires_at).getTime(),
            Date.now() + maxTtlSeconds * 1000
          );
          row.reset_jti = jti;
          row.reset_token_expires_at = new Date(cappedMs);
        }
        return {
          rows: [
            {
              valid_otp: validOtp,
              remaining_seconds: remainingSeconds,
              otp_expires_at: row.expires_at,
            },
          ],
        };
      }
      if (/UPDATE password_resets[\s\S]*reset_jti = \$2/i.test(sql)) {
        const [uid, jti] = params;
        const now = Date.now();
        const row = state.passwordResets.find(
          (r) =>
            r.id_usuario === uid &&
            r.reset_jti === jti &&
            !r.used &&
            new Date(r.expires_at).getTime() > now &&
            r.reset_token_expires_at &&
            new Date(r.reset_token_expires_at).getTime() > now
        );
        if (!row) return { rows: [] };
        row.used = true;
        return { rows: [{ id_usuario: row.id_usuario }] };
      }
      if (/UPDATE usuarios SET password_hash = \$1/i.test(sql)) {
        state.user.password_hash = params[0];
        return { rows: [] };
      }
      if (/UPDATE refresh_tokens SET revoked = TRUE WHERE id_usuario = \$1/i.test(sql)) {
        if (state.failNextRefreshRevoke && inTx) {
          state.failNextRefreshRevoke = false;
          throw new Error('Simulated DB outage during session revocation');
        }
        state.refreshTokens.forEach((rt) => {
          if (rt.id_usuario === params[0] && !rt.revoked) rt.revoked = true;
        });
        return { rows: [] };
      }
      if (/UPDATE refresh_tokens[\s\S]*WHERE token = \$1/i.test(sql)) {
        const now = Date.now();
        const rt = state.refreshTokens.find(
          (r) => r.token === params[0] && !r.revoked && new Date(r.expires_at).getTime() > now
        );
        if (!rt) return { rows: [] };
        rt.revoked = true;
        return { rows: [{ id_usuario: rt.id_usuario }] };
      }
      throw new Error(`Unexpected SQL in stateful FLOW-07: ${sql}`);
    };

    db.query.mockImplementation((sql, params) => runSql(sql, params, false));
    mockClient.query.mockImplementation((sql, params) => runSql(sql, params, true));
    mockSendMail.mockResolvedValue({ messageId: 'msg-flow-7' });

    // 1. Login with original password and obtain active refresh token
    const initialLogin = await request(app)
      .post('/auth/login')
      .send({ email: 'recovery@example.com', password: oldPassword });
    expect(initialLogin.status).toBe(200);
    const preResetRefreshToken = initialLogin.body.refreshToken;

    // 2. Request OTP #1, verify OTP #1 -> gets resetToken1, then request OTP #2 (invalidates OTP #1 + resetToken1)
    expect(
      (await request(app).post('/auth/forgot-password').send({ email: 'recovery@example.com' })).status
    ).toBe(200);
    const otp1 = state.passwordResets[0].code;

    const verify1 = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'recovery@example.com', code: otp1 });
    expect(verify1.status).toBe(200);
    const resetToken1 = verify1.body.resetToken;

    expect(
      (await request(app).post('/auth/forgot-password').send({ email: 'recovery@example.com' })).status
    ).toBe(200);
    const otp2 = state.passwordResets[1].code;

    // Old OTP #1 is now invalid
    expect(
      (await request(app).post('/auth/verify-code').send({ email: 'recovery@example.com', code: otp1 })).status
    ).toBe(400);

    // 3. Verify OTP #2 -> gets resetToken2
    const verify2 = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'recovery@example.com', code: otp2 });
    expect(verify2.status).toBe(200);
    const resetToken2 = verify2.body.resetToken;

    // Old authorization resetToken1 must be rejected
    expect(
      (await request(app).post('/auth/reset-password').send({ resetToken: resetToken1, password: newPassword })).status
    ).toBe(401);

    // 4. Transactional rollback preserves password & active reset authorization if DB fails mid-transaction
    state.failNextRefreshRevoke = true;
    const txFailRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken: resetToken2, password: newPassword });
    expect(txFailRes.status).toBe(500);
    expect(state.passwordResets[1].used).toBe(false);
    expect(await bcrypt.compare(oldPassword, state.user.password_hash)).toBe(true);

    // 5. Retry legitimate reset succeeds cleanly
    const resetRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken: resetToken2, password: newPassword });
    expect(resetRes.status).toBe(200);

    // 6. Replay of resetToken2 fails
    expect(
      (await request(app).post('/auth/reset-password').send({ resetToken: resetToken2, password: newPassword })).status
    ).toBe(401);

    // 7. Pre-reset refresh token was revoked during password reset
    expect(
      (await request(app).post('/auth/refresh').send({ refreshToken: preResetRefreshToken })).status
    ).toBe(403);

    // 8. Old password is rejected and new password logs in cleanly
    const oldLoginRes = await request(app)
      .post('/auth/login')
      .send({ email: 'recovery@example.com', password: oldPassword });
    expect(oldLoginRes.status).toBe(401);

    const newLoginRes = await request(app)
      .post('/auth/login')
      .send({ email: 'recovery@example.com', password: newPassword });
    expect(newLoginRes.status).toBe(200);
    expect(newLoginRes.body.accessToken).toBeDefined();
    expect(newLoginRes.body.refreshToken).toBeDefined();
  });

  test('FLOW-05 (recovered INT-07): Bulk offline sync of 3 detections', async () => {
    const token = makeToken();
    const detecciones = [
      { latitud: BASE_COORDS.lat + 0.001, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'moderado' },
      { latitud: BASE_COORDS.lat + 0.002, longitud: BASE_COORDS.lng, id_tipo: 2, severidad: 'leve' },
      { latitud: BASE_COORDS.lat + 0.003, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'severo' },
    ];

    mockClient.query.mockResolvedValueOnce({}); // BEGIN
    for (let i = 0; i < detecciones.length; i++) {
      mockClient.query
        .mockResolvedValueOnce({}) // SAVEPOINT det_item
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] })
        .mockResolvedValueOnce({ rows: [{ id_anomalia: 100 + i }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({}); // RELEASE SAVEPOINT det_item
    }
    mockClient.query
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_usuario
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/api/anomalias/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({ detecciones });

    expect(res.status).toBe(201);
    expect(res.body.total_procesadas).toBe(3);
    expect(res.body.nuevas).toBe(3);
    expect(res.body.errores).toBe(0);
  });

  test('FLOW-06 (recovered): Failed logins followed by successful login and nearby query', async () => {
    const password = 'ExamplePassword99';
    const hash = await bcrypt.hash(password, 10);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 3, password_hash: hash }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 3, email: 'x@example.com', password_hash: hash }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 1, distancia_metros: 50 }] });

    const fail1 = await request(app).post('/auth/login').send({ email: 'x@example.com', password: 'Wrong' });
    expect(fail1.status).toBe(401);

    const fail2 = await request(app).post('/auth/login').send({ email: 'noone@example.com', password });
    expect(fail2.status).toBe(401);

    const ok = await request(app).post('/auth/login').send({ email: 'x@example.com', password });
    expect(ok.status).toBe(200);

    const nearby = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${ok.body.accessToken}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng, radio: 500 });
    expect(nearby.status).toBe(200);
    expect(nearby.body.anomalias).toHaveLength(1);
  });
});

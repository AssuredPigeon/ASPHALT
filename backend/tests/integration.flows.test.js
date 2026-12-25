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
      })
      // POST /api/anomalias
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 88, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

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

    db.query
      // Create
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 3 }] })
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 55, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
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

  test('FLOW-03 (recovered): 3-user Consensus -> Confirmed -> Resolve', async () => {
    const tokenA = jwt.sign({ id_usuario: 10 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokenB = jwt.sign({ id_usuario: 11 }, process.env.JWT_SECRET, { expiresIn: '1h' });
    const tokenC = jwt.sign({ id_usuario: 12 }, process.env.JWT_SECRET, { expiresIn: '1h' });

    // Validation 1
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 30 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '1' }] });
    // Validation 2
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 35 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '2' }] });
    // Validation 3 -> Confirm
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 40 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] })
      .mockResolvedValueOnce({ rows: [] });
    // Resolve
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'confirmado' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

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

  test('FLOW-07 (security regression): Complete recovery flow issues single-use resetToken, rotates password, and blocks replay', async () => {
    db.query
      // forgot-password
      .mockResolvedValueOnce({ rows: [{ id_usuario: 14 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    mockSendMail.mockResolvedValueOnce({ messageId: 'msg-flow-7' });

    const forgotRes = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'recovery@example.com' });
    expect(forgotRes.status).toBe(200);
    const otpCode = db.query.mock.calls[2][1][1];

    db.query
      // verify-code
      .mockResolvedValueOnce({ rows: [{ id_usuario: 14 }] })
      .mockResolvedValueOnce({
        rows: [{ code: otpCode, expires_at: new Date(Date.now() + 60000).toISOString() }],
      });

    const verifyRes = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'recovery@example.com', code: otpCode });
    expect(verifyRes.status).toBe(200);
    const { resetToken } = verifyRes.body;
    expect(resetToken).toBeDefined();

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN #1
      .mockResolvedValueOnce({ rows: [{ id_usuario: 14 }] })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 14, email: 'recovery@example.com' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}) // COMMIT #1
      .mockResolvedValueOnce({}) // BEGIN #2 (replay)
      .mockResolvedValueOnce({ rows: [] }) // 0 rows updated
      .mockResolvedValueOnce({}); // ROLLBACK #2

    const resetRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, password: 'UpdatedPassword99' });
    expect(resetRes.status).toBe(200);

    const replayRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, password: 'UpdatedPassword99' });
    expect(replayRes.status).toBe(401);
    expect(mockClient.release).toHaveBeenCalledTimes(2);
  });

  test('FLOW-05 (recovered INT-07): Bulk offline sync of 3 detections', async () => {
    const token = makeToken();
    const detecciones = [
      { latitud: BASE_COORDS.lat + 0.001, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'moderado' },
      { latitud: BASE_COORDS.lat + 0.002, longitud: BASE_COORDS.lng, id_tipo: 2, severidad: 'leve' },
      { latitud: BASE_COORDS.lat + 0.003, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'severo' },
    ];

    for (let i = 0; i < detecciones.length; i++) {
      db.query
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id_calle: 1 }] })
        .mockResolvedValueOnce({ rows: [{ id_anomalia: 100 + i }] })
        .mockResolvedValueOnce({ rows: [] });
    }
    db.query.mockResolvedValueOnce({ rows: [] });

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

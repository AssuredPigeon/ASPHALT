'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { BASE_COORDS, makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
});

describe('Alerts & premiumMiddleware (/api/alertas)', () => {
  test('rejects unauthenticated requests with 401 before premiumMiddleware', async () => {
    const res = await request(app).get('/api/alertas/check');
    expect(res.status).toBe(401);
    expect(db.query).not.toHaveBeenCalled();
  });

  test('premiumMiddleware returns 404 when authenticated user does not exist in DB', async () => {
    const token = makeToken({ id_usuario: 999 });
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/alertas/check')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng });

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/usuario no encontrado/i);
  });

  test('premiumMiddleware returns 500 when user level query fails', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query.mockRejectedValueOnce(new Error('DB failure'));

    const res = await request(app)
      .get('/api/alertas/check')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng });

    expect(res.status).toBe(500);
  });

  test('GET /api/alertas/check validates lat and lng query parameters (400)', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query.mockResolvedValueOnce({ rows: [{ nivel: 1 }] });

    const res = await request(app)
      .get('/api/alertas/check')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/lat y lng/i);
  });

  test('GET /api/alertas/check uses 200 m radius for standard users (nivel < 2)', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query
      .mockResolvedValueOnce({ rows: [{ nivel: 1 }] })
      .mockResolvedValueOnce({
        rows: [
          { id_anomalia: 12, tipo_nombre: 'Bache', distancia_metros: 142.6, confianza: 85 },
        ],
      });

    const res = await request(app)
      .get('/api/alertas/check')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng });

    expect(res.status).toBe(200);
    expect(res.body.isPremium).toBe(false);
    expect(res.body.radio_metros).toBe(200);
    expect(db.query.mock.calls[1][1]).toEqual([
      String(BASE_COORDS.lng),
      String(BASE_COORDS.lat),
      200,
    ]);
    expect(res.body.alertas).toEqual([
      {
        id_anomalia: 12,
        tipo: 'Bache',
        distancia: 143,
        mensaje: 'Bache a 143 metros',
        confianza: 85,
      },
    ]);
  });

  test('GET /api/alertas/check uses 500 m radius for premium users (nivel >= 2) and handles empty results', async () => {
    const token = makeToken({ id_usuario: 2 });
    db.query
      .mockResolvedValueOnce({ rows: [{ nivel: 2 }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/alertas/check')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng });

    expect(res.status).toBe(200);
    expect(res.body.isPremium).toBe(true);
    expect(res.body.radio_metros).toBe(500);
    expect(res.body.alertas).toEqual([]);
    expect(db.query.mock.calls[1][1]).toEqual([
      String(BASE_COORDS.lng),
      String(BASE_COORDS.lat),
      500,
    ]);
  });

  test('GET /api/alertas/check returns 500 when spatial query fails', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query
      .mockResolvedValueOnce({ rows: [{ nivel: 1 }] })
      .mockRejectedValueOnce(new Error('PostGIS error'));

    const res = await request(app)
      .get('/api/alertas/check')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng });

    expect(res.status).toBe(500);
  });

  test('POST /api/alertas/log validates required fields (400), logs voice alert (201), and handles 500', async () => {
    const token = makeToken({ id_usuario: 1 });

    db.query.mockResolvedValueOnce({ rows: [{ nivel: 1 }] });
    const bad = await request(app)
      .post('/api/alertas/log')
      .set('Authorization', `Bearer ${token}`)
      .send({ id_anomalia: 12 });
    expect(bad.status).toBe(400);

    db.query
      .mockResolvedValueOnce({ rows: [{ nivel: 2 }] })
      .mockResolvedValueOnce({
        rows: [{ id: 8, id_anomalia: 12, mensaje: 'Bache a 150 metros', distancia_metros: 150 }],
      });

    const ok = await request(app)
      .post('/api/alertas/log')
      .set('Authorization', `Bearer ${token}`)
      .send({ id_anomalia: 12, mensaje: 'Bache a 150 metros', distancia_metros: 150 });
    expect(ok.status).toBe(201);
    expect(ok.body.alerta.id).toBe(8);

    db.query
      .mockResolvedValueOnce({ rows: [{ nivel: 1 }] })
      .mockRejectedValueOnce(new Error('DB failure'));

    const err = await request(app)
      .post('/api/alertas/log')
      .set('Authorization', `Bearer ${token}`)
      .send({ id_anomalia: 12, mensaje: 'Bache a 150 metros', distancia_metros: 150 });
    expect(err.status).toBe(500);
  });
});

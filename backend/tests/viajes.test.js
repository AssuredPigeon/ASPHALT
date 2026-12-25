'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Trips Lifecycle (/api/viajes)', () => {
  test('POST /api/viajes validates id_vehiculo (400), ownership (404), and active trip conflict (400)', async () => {
    const token = makeToken();

    const missing = await request(app)
      .post('/api/viajes')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(missing.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [] });
    const notFound = await request(app)
      .post('/api/viajes')
      .set('Authorization', `Bearer ${token}`)
      .send({ id_vehiculo: 99 });
    expect(notFound.status).toBe(404);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_vehiculo: 3, id_usuario: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id_viaje: 8, fin_timestamp: null }] });
    const conflict = await request(app)
      .post('/api/viajes')
      .set('Authorization', `Bearer ${token}`)
      .send({ id_vehiculo: 3 });
    expect(conflict.status).toBe(400);
    expect(conflict.body.viaje.id_viaje).toBe(8);
  });

  test('POST /api/viajes creates trip and initializes estadisticas_viaje (201)', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [{ id_vehiculo: 3, id_usuario: 1 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_viaje: 12, id_usuario: 1, id_vehiculo: 3 }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/viajes')
      .set('Authorization', `Bearer ${token}`)
      .send({ id_vehiculo: 3 });

    expect(res.status).toBe(201);
    expect(res.body.viaje.id_viaje).toBe(12);
    expect(db.query).toHaveBeenCalledTimes(4);
  });

  test('PUT /api/viajes/:id/end rejects missing/ended trips and finalizes active trip', async () => {
    const token = makeToken();

    db.query.mockResolvedValueOnce({ rows: [] });
    const notFound = await request(app)
      .put('/api/viajes/12/end')
      .set('Authorization', `Bearer ${token}`)
      .send({ distancia_km: 5.2 });
    expect(notFound.status).toBe(404);

    db.query.mockResolvedValueOnce({ rows: [{ id_viaje: 12, fin_timestamp: '2026-02-20T00:00:00Z' }] });
    const alreadyEnded = await request(app)
      .put('/api/viajes/12/end')
      .set('Authorization', `Bearer ${token}`)
      .send({ distancia_km: 5.2 });
    expect(alreadyEnded.status).toBe(400);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_viaje: 12, fin_timestamp: null }] })
      .mockResolvedValueOnce({ rows: [{ id_viaje: 12, distancia_km: 5.2 }] })
      .mockResolvedValueOnce({ rows: [] });

    const ok = await request(app)
      .put('/api/viajes/12/end')
      .set('Authorization', `Bearer ${token}`)
      .send({ distancia_km: 5.2 });
    expect(ok.status).toBe(200);
    expect(ok.body.viaje.distancia_km).toBe(5.2);
  });

  test('GET /api/viajes/active, /, and /:id return expected trip payloads', async () => {
    const token = makeToken();

    db.query.mockResolvedValueOnce({ rows: [] });
    const noActive = await request(app)
      .get('/api/viajes/active')
      .set('Authorization', `Bearer ${token}`);
    expect(noActive.status).toBe(200);
    expect(noActive.body.viaje).toBeNull();

    db.query.mockResolvedValueOnce({ rows: [{ id_viaje: 12, marca: 'Nissan' }] });
    const list = await request(app)
      .get('/api/viajes')
      .set('Authorization', `Bearer ${token}`);
    expect(list.status).toBe(200);
    expect(list.body.viajes).toHaveLength(1);

    db.query.mockResolvedValueOnce({ rows: [] });
    const detailMissing = await request(app)
      .get('/api/viajes/999')
      .set('Authorization', `Bearer ${token}`);
    expect(detailMissing.status).toBe(404);
  });

  test('covers active/detail trip found and 500 DB error branches', async () => {
    const token = makeToken();

    db.query.mockResolvedValueOnce({ rows: [{ id_viaje: 12, marca: 'Nissan', fin_timestamp: null }] });
    const active = await request(app).get('/api/viajes/active').set('Authorization', `Bearer ${token}`);
    expect(active.status).toBe(200);
    expect(active.body.viaje.id_viaje).toBe(12);

    db.query.mockResolvedValueOnce({ rows: [{ id_viaje: 12, marca: 'Nissan', baches_detectados: 2 }] });
    const detail = await request(app).get('/api/viajes/12').set('Authorization', `Bearer ${token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.viaje.baches_detectados).toBe(2);

    for (const reqPromise of [
      request(app).post('/api/viajes').set('Authorization', `Bearer ${token}`).send({ id_vehiculo: 3 }),
      request(app).put('/api/viajes/12/end').set('Authorization', `Bearer ${token}`).send({ distancia_km: 1 }),
      request(app).get('/api/viajes/active').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/viajes').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/viajes/12').set('Authorization', `Bearer ${token}`),
    ]) {
      db.query.mockRejectedValueOnce(new Error('DB failure'));
      expect((await reqPromise).status).toBe(500);
    }
  });
});

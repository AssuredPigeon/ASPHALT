'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { BASE_COORDS, makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
});

describe('POST /api/anomalias (API-03, API-04, deduplication & consensus)', () => {
  test('[API-03] rejects unauthenticated request with 401', async () => {
    const res = await request(app)
      .post('/api/anomalias')
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(res.status).toBe(401);
  });

  test('returns 400 when latitud, longitud, or id_tipo is missing', async () => {
    const token = makeToken();
    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat });

    expect(res.status).toBe(400);
  });

  test('[API-04] creates new anomaly with nearest-street KNN and returns 201', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [] }) // ST_DWithin 10m duplicate check
      .mockResolvedValueOnce({ rows: [{ id_calle: 18 }] }) // KNN <-> nearest street
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 42, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, confianza: 45, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // historial_anomalia
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_viaje
      .mockResolvedValueOnce({ rows: [] }); // estadisticas_usuario

    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({
        latitud: BASE_COORDS.lat,
        longitud: BASE_COORDS.lng,
        id_tipo: 1,
        severidad: 'moderado',
        id_viaje: 7,
      });

    expect(res.status).toBe(201);
    expect(res.body.nueva).toBe(true);
    expect(res.body.anomalia.id_anomalia).toBe(42);
    expect(db.query.mock.calls[0][0]).toMatch(/ST_DWithin/i);
    expect(db.query.mock.calls[1][0]).toMatch(/<->/);
    expect(db.query.mock.calls[2][1]).toEqual([1, 18, 45, BASE_COORDS.lat, BASE_COORDS.lng]);
  });

  test('increments confidence (+5, max 100) and promotes to confirmado on spatial duplicate within 10 m', async () => {
    const token = makeToken({ id_usuario: 3 });
    db.query
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 10, confianza: 98, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] }) // INSERT historial validacion
      .mockResolvedValueOnce({ rows: [{ total: '3' }] }) // COUNT validaciones
      .mockResolvedValueOnce({ rows: [] }); // UPDATE estado = confirmado

    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(res.status).toBe(200);
    expect(res.body.nueva).toBe(false);
    expect(res.body.anomalia.confianza).toBe(100);
  });
});

describe('POST /api/anomalias/bulk', () => {
  test('returns 400 when detecciones array is missing or empty', async () => {
    const token = makeToken();
    const res = await request(app)
      .post('/api/anomalias/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({ detecciones: [] });

    expect(res.status).toBe(400);
  });

  test('processes new, duplicate, and invalid items and returns batch summary (201)', async () => {
    const token = makeToken();
    db.query
      // item 1: new anomaly
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }) // empty calles -> fallback id_calle=1
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 101 }] })
      .mockResolvedValueOnce({ rows: [] })
      // item 2: existing duplicate
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 55, confianza: 40 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      // final batch user stats upsert
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/anomalias/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({
        detecciones: [
          { latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'severo' },
          { latitud: BASE_COORDS.lat + 0.001, longitud: BASE_COORDS.lng, id_tipo: 1 },
          { latitud: BASE_COORDS.lat }, // invalid missing longitud/id_tipo
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.nuevas).toBe(1);
    expect(res.body.validadas).toBe(1);
    expect(res.body.errores).toBe(1);
    expect(res.body.total_procesadas).toBe(3);
    expect(typeof res.body.tiempo_ms).toBe('number');
  });
});

describe('GET /api/anomalias/viewport, /nearby & /:id', () => {
  test('GET /api/anomalias/viewport requires bounding box params (400) and returns anomalies (200)', async () => {
    const token = makeToken();
    const bad = await request(app)
      .get('/api/anomalias/viewport')
      .set('Authorization', `Bearer ${token}`);
    expect(bad.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [{ id_anomalia: 1, tipo_nombre: 'Bache', validaciones: '2' }] });
    const ok = await request(app)
      .get('/api/anomalias/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat_min: 32.5, lat_max: 32.55, lng_min: -117.1, lng_max: -117.0 });

    expect(ok.status).toBe(200);
    expect(ok.body.anomalias).toHaveLength(1);
  });

  test('[API-09] GET /api/anomalias/nearby returns 400 when lat/lng are missing', async () => {
    const token = makeToken();
    const res = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/lat|lng/i);
  });

  test('[API-05] GET /api/anomalias/nearby returns events within 500 m radius', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({
      rows: [
        { id_anomalia: 1, distancia_metros: 30 },
        { id_anomalia: 2, distancia_metros: 200 },
      ],
    });

    const res = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng, radio: 500 });

    expect(res.status).toBe(200);
    expect(res.body.anomalias).toHaveLength(2);
    res.body.anomalias.forEach((evt) => {
      expect(evt.distancia_metros).toBeLessThanOrEqual(500);
    });
  });

  test('[API-12] GET /api/anomalias/nearby returns 200 with empty array when none found', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/anomalias/nearby')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat: BASE_COORDS.lat, lng: BASE_COORDS.lng });

    expect(res.status).toBe(200);
    expect(res.body.anomalias).toEqual([]);
  });

  test('GET /api/anomalias/:id returns 404 when missing and 200 with history when found', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({ rows: [] });

    const notFound = await request(app)
      .get('/api/anomalias/999')
      .set('Authorization', `Bearer ${token}`);
    expect(notFound.status).toBe(404);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, tipo_nombre: 'Bache' }] })
      .mockResolvedValueOnce({ rows: [{ id_historial: 1, accion: 'creacion' }] });

    const ok = await request(app)
      .get('/api/anomalias/5')
      .set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.anomalia.id_anomalia).toBe(5);
    expect(ok.body.historial).toHaveLength(1);
  });
});

describe('Validate, Resolve & Manual Report (API-06, API-11, API-13)', () => {
  test('[API-06] POST /:id/validate keeps estado reportado with < 3 validations', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 45 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '2' }] });

    const res = await request(app)
      .post('/api/anomalias/5/validate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.validaciones).toBe(2);
    expect(res.body.estado).toBe('reportado');
  });

  test('[API-11] POST /:id/validate confirms anomaly at >= 3 validations', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'reportado', confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.validaciones).toBeGreaterThanOrEqual(3);
    expect(res.body.estado).toBe('confirmado');
  });

  test('POST /:id/validate blocks duplicate validation by same user (400)', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'reportado', confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [{ id_historial: 22 }] });

    const res = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/ya validaste/i);
  });

  test('POST /:id/resolve marks anomaly as resuelto', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'confirmado' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/anomalias/7/resolve')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/resuelta/i);
  });

  test('POST /api/anomalias/report creates manual report with confidence 40', async () => {
    const token = makeToken();
    db.query
      .mockResolvedValueOnce({ rows: [{ id_calle: 12 }] })
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 90, origen: 'manual', confianza: 40, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/anomalias/report')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(res.status).toBe(201);
    expect(res.body.anomalia.confianza).toBe(40);
  });

  test('[API-13] malformed JSON body returns 400 Bad Request', async () => {
    const token = makeToken();
    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .set('Content-Type', 'application/json')
      .send('{invalid json');

    expect(res.status).toBe(400);
  });

  test('covers severo/leve confidence mapping, 404 validate/resolve, report 400/fallback, and 500 error branches', async () => {
    const token = makeToken();

    // severo -> confidence 60, empty calles -> id_calle 1
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 200, confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });
    const sevRes = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'severo' });
    expect(sevRes.status).toBe(201);
    expect(db.query.mock.calls[2][1][2]).toBe(60);

    // POST / DB 500
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/api/anomalias').set('Authorization', `Bearer ${token}`).send({ latitud: 32.5, longitud: -117.0, id_tipo: 1 })).status).toBe(500);

    // POST /bulk with id_viaje and DB item failure
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 5 }] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 300 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_viaje update
      .mockRejectedValueOnce(new Error('Item query fail')) // item 2 fails
      .mockResolvedValueOnce({ rows: [] }); // final user stats
    const bulkRes = await request(app)
      .post('/api/anomalias/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({
        id_viaje: 9,
        detecciones: [
          { latitud: 32.5, longitud: -117.0, id_tipo: 1, severidad: 'leve' },
          { latitud: 32.51, longitud: -117.01, id_tipo: 1 },
        ],
      });
    expect(bulkRes.status).toBe(201);
    expect(bulkRes.body.nuevas).toBe(1);
    expect(bulkRes.body.errores).toBe(1);

    // 404 on validate & resolve
    db.query.mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/api/anomalias/999/validate').set('Authorization', `Bearer ${token}`)).status).toBe(404);

    db.query.mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/api/anomalias/999/resolve').set('Authorization', `Bearer ${token}`)).status).toBe(404);

    // report 400 & fallback id_calle=1
    expect((await request(app).post('/api/anomalias/report').set('Authorization', `Bearer ${token}`).send({ latitud: 32.5 })).status).toBe(400);

    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 301, id_calle: 1, confianza: 40 }] })
      .mockResolvedValueOnce({ rows: [] });
    const repOk = await request(app)
      .post('/api/anomalias/report')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: 32.5, longitud: -117.0, id_tipo: 1 });
    expect(repOk.status).toBe(201);

    // 500 errors on viewport, nearby, :id, validate, resolve, report
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/api/anomalias/viewport').set('Authorization', `Bearer ${token}`).query({ lat_min: 1, lat_max: 2, lng_min: 1, lng_max: 2 })).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/api/anomalias/nearby').set('Authorization', `Bearer ${token}`).query({ lat: 32.5, lng: -117.0 })).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/api/anomalias/5').set('Authorization', `Bearer ${token}`)).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/api/anomalias/5/validate').set('Authorization', `Bearer ${token}`)).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/api/anomalias/5/resolve').set('Authorization', `Bearer ${token}`)).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/api/anomalias/report').set('Authorization', `Bearer ${token}`).send({ latitud: 32.5, longitud: -117.0, id_tipo: 1 })).status).toBe(500);
  });
});

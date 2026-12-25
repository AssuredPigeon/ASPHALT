'use strict';

const mockClient = {
  query: jest.fn(),
  release: jest.fn(),
};

jest.mock('../db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { BASE_COORDS, makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
  db.connect.mockReset();
  mockClient.query.mockReset();
  mockClient.release.mockReset();
  db.connect.mockResolvedValue(mockClient);
});

describe('POST /api/anomalias (API-03, API-04, deduplication & consensus)', () => {
  test('[API-03] rejects unauthenticated request with 401', async () => {
    const res = await request(app)
      .post('/api/anomalias')
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(res.status).toBe(401);
  });

  test('returns 400 when latitud, longitud, or id_tipo is missing, non-finite, or out of geographic bounds', async () => {
    const token = makeToken();
    for (const payload of [
      { latitud: BASE_COORDS.lat },
      { latitud: 95, longitud: BASE_COORDS.lng, id_tipo: 1 },
      { latitud: BASE_COORDS.lat, longitud: -185, id_tipo: 1 },
      { latitud: 'not-a-number', longitud: BASE_COORDS.lng, id_tipo: 1 },
      { latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 0 },
    ]) {
      const res = await request(app)
        .post('/api/anomalias')
        .set('Authorization', `Bearer ${token}`)
        .send(payload);
      expect(res.status).toBe(400);
    }
    expect(db.connect).not.toHaveBeenCalled();
  });

  test('accepts valid zero coordinates (0, 0) instead of treating 0 as missing', async () => {
    const token = makeToken();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // duplicate check
      .mockResolvedValueOnce({ rows: [] }) // calle lookup -> fallback 1
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 44, latitud: 0, longitud: 0, confianza: 30, estado: 'reportado' }] })
      .mockResolvedValueOnce({ rows: [] }) // historial_anomalia
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_usuario
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: 0, longitud: 0, id_tipo: 1 });

    expect(res.status).toBe(201);
    expect(res.body.nueva).toBe(true);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('[API-04] creates new anomaly with nearest-street KNN and returns 201', async () => {
    const token = makeToken();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // ST_DWithin 10m duplicate check
      .mockResolvedValueOnce({ rows: [{ id_calle: 18 }] }) // KNN <-> nearest street
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 42, latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, confianza: 45, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // historial_anomalia
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_viaje
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_usuario
      .mockResolvedValueOnce({}); // COMMIT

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
    expect(mockClient.query.mock.calls[1][0]).toMatch(/ST_DWithin/i);
    expect(mockClient.query.mock.calls[2][0]).toMatch(/<->/);
    expect(mockClient.query.mock.calls[3][1]).toEqual([1, 18, 45, BASE_COORDS.lat, BASE_COORDS.lng]);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('increments confidence (+5, max 100) and promotes to confirmado on 3rd distinct non-creator validation', async () => {
    const token = makeToken({ id_usuario: 3 });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id_anomalia: 10, confianza: 98, estado: 'reportado' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // priorParticipation check
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] }) // INSERT historial validacion
      .mockResolvedValueOnce({ rows: [{ total: '3' }] }) // COUNT(DISTINCT id_usuario) excluding creator
      .mockResolvedValueOnce({ rows: [] }) // UPDATE estado = confirmado
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(res.status).toBe(200);
    expect(res.body.nueva).toBe(false);
    expect(res.body.anomalia.confianza).toBe(100);
    expect(res.body.anomalia.estado).toBe('confirmado');
    expect(mockClient.query.mock.calls[5][0]).toMatch(/COUNT\(DISTINCT h\.id_usuario\)/i);
    expect(mockClient.query.mock.calls[5][0]).toMatch(/accion = 'creacion'/i);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('does not increment confidence when creator or repeat validator submits duplicate within 10 m', async () => {
    const creatorToken = makeToken({ id_usuario: 7 });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 10, confianza: 45, estado: 'reportado' }] })
      .mockResolvedValueOnce({ rows: [{ accion: 'creacion' }] })
      .mockResolvedValueOnce({}); // COMMIT

    const creatorRes = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${creatorToken}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(creatorRes.status).toBe(200);
    expect(creatorRes.body.nueva).toBe(false);
    expect(creatorRes.body.anomalia.confianza).toBe(45);
    expect(creatorRes.body.message).toMatch(/propio reporte/i);

    mockClient.query.mockReset();
    mockClient.release.mockReset();

    const validatorToken = makeToken({ id_usuario: 8 });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 10, confianza: 50, estado: 'reportado' }] })
      .mockResolvedValueOnce({ rows: [{ accion: 'validacion' }] })
      .mockResolvedValueOnce({}); // COMMIT

    const repeatRes = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${validatorToken}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1 });

    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.anomalia.confianza).toBe(50);
    expect(repeatRes.body.message).toMatch(/ya validaste/i);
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

  test('processes new, distinct validation (with >=3 promotion), skipped self-report, and invalid items with SAVEPOINT isolation', async () => {
    const token = makeToken({ id_usuario: 4 });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      // item 1: new anomaly
      .mockResolvedValueOnce({}) // SAVEPOINT det_item
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }) // fallback id_calle=1
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 101 }] })
      .mockResolvedValueOnce({ rows: [] }) // historial creacion
      .mockResolvedValueOnce({}) // RELEASE SAVEPOINT
      // item 2: existing duplicate validated by user -> promotes to confirmado at >=3
      .mockResolvedValueOnce({}) // SAVEPOINT det_item
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 55, confianza: 40, estado: 'reportado' }] })
      .mockResolvedValueOnce({ rows: [] }) // no prior participation
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] }) // INSERT historial validacion
      .mockResolvedValueOnce({ rows: [{ total: '3' }] }) // 3 distinct non-creator validators
      .mockResolvedValueOnce({ rows: [] }) // UPDATE estado = confirmado
      .mockResolvedValueOnce({}) // RELEASE SAVEPOINT
      // item 3: existing duplicate already created by this user -> omitidas
      .mockResolvedValueOnce({}) // SAVEPOINT det_item
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 56, confianza: 45, estado: 'reportado' }] })
      .mockResolvedValueOnce({ rows: [{ accion: 'creacion' }] })
      .mockResolvedValueOnce({}) // RELEASE SAVEPOINT
      // final batch user stats upsert (only +1 new)
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/api/anomalias/bulk')
      .set('Authorization', `Bearer ${token}`)
      .send({
        detecciones: [
          { latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'severo' },
          { latitud: BASE_COORDS.lat + 0.001, longitud: BASE_COORDS.lng, id_tipo: 1 },
          { latitud: BASE_COORDS.lat + 0.002, longitud: BASE_COORDS.lng, id_tipo: 1 },
          { latitud: BASE_COORDS.lat }, // invalid missing longitud/id_tipo
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.nuevas).toBe(1);
    expect(res.body.validadas).toBe(1);
    expect(res.body.omitidas).toBe(1);
    expect(res.body.errores).toBe(1);
    expect(res.body.total_procesadas).toBe(4);
    expect(mockClient.query.mock.calls.some((c) => /UPDATE anomalias SET estado = 'confirmado'/i.test(c[0]))).toBe(true);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('isolates failing DB item via ROLLBACK TO SAVEPOINT without discarding earlier valid items', async () => {
    const token = makeToken({ id_usuario: 4 });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({}) // SAVEPOINT #1
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_calle: 5 }] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 300 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_viaje update
      .mockResolvedValueOnce({}) // RELEASE SAVEPOINT #1
      .mockResolvedValueOnce({}) // SAVEPOINT #2
      .mockRejectedValueOnce(new Error('Item query fail'))
      .mockResolvedValueOnce({}) // ROLLBACK TO SAVEPOINT det_item
      .mockResolvedValueOnce({ rows: [] }) // estadisticas_usuario
      .mockResolvedValueOnce({}); // COMMIT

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
    expect(mockClient.query.mock.calls.some((c) => c[0] === 'ROLLBACK TO SAVEPOINT det_item')).toBe(true);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/anomalias/viewport, /nearby & /:id', () => {
  test('GET /api/anomalias/viewport requires numeric bounding box params (400) and returns anomalies (200)', async () => {
    const token = makeToken();
    const bad = await request(app)
      .get('/api/anomalias/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat_min: 'abc', lat_max: 32.55, lng_min: -117.1, lng_max: -117.0 });
    expect(bad.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [{ id_anomalia: 1, tipo_nombre: 'Bache', validaciones: '2' }] });
    const ok = await request(app)
      .get('/api/anomalias/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ lat_min: 32.5, lat_max: 32.55, lng_min: -117.1, lng_max: -117.0 });

    expect(ok.status).toBe(200);
    expect(ok.body.anomalias).toHaveLength(1);
  });

  test('[API-09] GET /api/anomalias/nearby returns 400 when lat/lng are missing or invalid', async () => {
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
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 5, estado: 'reportado', confianza: 45 }] })
      .mockResolvedValueOnce({ rows: [] }) // priorParticipation
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] }) // INSERT validacion
      .mockResolvedValueOnce({ rows: [{ total: '2' }] })
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/api/anomalias/5/validate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.validaciones).toBe(2);
    expect(res.body.estado).toBe('reportado');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('[API-11] POST /:id/validate confirms anomaly at >= 3 distinct non-creator validations', async () => {
    const token = makeToken();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'reportado', confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [] }) // priorParticipation
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confianza
      .mockResolvedValueOnce({ rows: [] }) // INSERT validacion
      .mockResolvedValueOnce({ rows: [{ total: '3' }] })
      .mockResolvedValueOnce({ rows: [] }) // UPDATE confirmed
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.validaciones).toBeGreaterThanOrEqual(3);
    expect(res.body.estado).toBe('confirmado');
  });

  test('POST /:id/validate blocks creator self-validation, duplicate validation by same user, and resolved anomalies (400)', async () => {
    const token = makeToken();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'reportado', confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [{ accion: 'creacion' }] })
      .mockResolvedValueOnce({}); // ROLLBACK

    const selfRes = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${token}`);
    expect(selfRes.status).toBe(400);
    expect(selfRes.body.message).toMatch(/propio reporte/i);

    mockClient.query.mockReset();
    mockClient.release.mockReset();

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'reportado', confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [{ accion: 'validacion' }] })
      .mockResolvedValueOnce({}); // ROLLBACK

    const dupRes = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${token}`);
    expect(dupRes.status).toBe(400);
    expect(dupRes.body.message).toMatch(/ya validaste/i);

    mockClient.query.mockReset();
    mockClient.release.mockReset();

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 7, estado: 'resuelto', confianza: 80 }] })
      .mockResolvedValueOnce({}); // ROLLBACK

    const resolvedRes = await request(app)
      .post('/api/anomalias/7/validate')
      .set('Authorization', `Bearer ${token}`);
    expect(resolvedRes.status).toBe(400);
    expect(resolvedRes.body.message).toMatch(/resuelta/i);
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

  test('covers severo confidence mapping, 404 validate/resolve, report 400/fallback, and rollback/500 error branches', async () => {
    const token = makeToken();

    // severo -> confidence 60, empty calles -> id_calle 1
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 200, confianza: 60 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // COMMIT
    const sevRes = await request(app)
      .post('/api/anomalias')
      .set('Authorization', `Bearer ${token}`)
      .send({ latitud: BASE_COORDS.lat, longitud: BASE_COORDS.lng, id_tipo: 1, severidad: 'severo' });
    expect(sevRes.status).toBe(201);
    expect(mockClient.query.mock.calls[3][1][2]).toBe(60);

    // POST / transaction DB 500 with rollback + release
    mockClient.query.mockReset();
    mockClient.release.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('DB failure'))
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/api/anomalias').set('Authorization', `Bearer ${token}`).send({ latitud: 32.5, longitud: -117.0, id_tipo: 1 })).status).toBe(500);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);

    // POST /bulk outer transaction DB 500 with rollback + release
    mockClient.query.mockReset();
    mockClient.release.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({}) // SAVEPOINT det_item
      .mockResolvedValueOnce({ rows: [] }) // ST_DWithin
      .mockResolvedValueOnce({ rows: [] }) // calles
      .mockResolvedValueOnce({ rows: [{ id_anomalia: 201 }] }) // INSERT anomalias
      .mockResolvedValueOnce({ rows: [] }) // historial
      .mockResolvedValueOnce({}) // RELEASE SAVEPOINT
      .mockRejectedValueOnce(new Error('Bulk TX stats failure')) // outer estadisticas_usuario fails
      .mockResolvedValueOnce({}); // ROLLBACK
    expect(
      (await request(app)
        .post('/api/anomalias/bulk')
        .set('Authorization', `Bearer ${token}`)
        .send({ detecciones: [{ latitud: 32.5, longitud: -117.0, id_tipo: 1 }] })).status
    ).toBe(500);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);

    // 404 on validate & resolve
    mockClient.query.mockReset();
    mockClient.release.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // ROLLBACK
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

    // 500 errors on viewport, nearby, :id, validate (TX rollback), resolve, report
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/api/anomalias/viewport').set('Authorization', `Bearer ${token}`).query({ lat_min: 1, lat_max: 2, lng_min: 1, lng_max: 2 })).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/api/anomalias/nearby').set('Authorization', `Bearer ${token}`).query({ lat: 32.5, lng: -117.0 })).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/api/anomalias/5').set('Authorization', `Bearer ${token}`)).status).toBe(500);

    mockClient.query.mockReset();
    mockClient.release.mockReset();
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('DB failure'))
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/api/anomalias/5/validate').set('Authorization', `Bearer ${token}`)).status).toBe(500);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/api/anomalias/5/resolve').set('Authorization', `Bearer ${token}`)).status).toBe(500);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/api/anomalias/report').set('Authorization', `Bearer ${token}`).send({ latitud: 32.5, longitud: -117.0, id_tipo: 1 })).status).toBe(500);
  });
});

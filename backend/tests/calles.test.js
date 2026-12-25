'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
});

describe('Streets Geospatial Endpoints (/api/calles)', () => {
  test('GET /api/calles/viewport requires authentication (401) and bbox params (400)', async () => {
    const noAuth = await request(app).get('/api/calles/viewport');
    expect(noAuth.status).toBe(401);

    const token = makeToken();
    const missingParams = await request(app)
      .get('/api/calles/viewport')
      .set('Authorization', `Bearer ${token}`);
    expect(missingParams.status).toBe(400);
  });

  test('GET /api/calles/viewport transforms GeoJSON coordinates, filters invalid lines, and applies ST_Simplify', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({
      rows: [
        {
          id_calle: 10,
          calle_nombre: 'Blvd. Agua Caliente',
          indice_calidad: 80,
          fecha_actualizacion: '2026-02-24T00:00:00.000Z',
          geojson: {
            type: 'LineString',
            coordinates: [[-117.02, 32.52], [-117.01, 32.53]],
          },
        },
        {
          id_calle: 11,
          calle_nombre: 'Degenerate',
          indice_calidad: 100,
          fecha_actualizacion: '2026-02-24T00:00:00.000Z',
          geojson: { type: 'LineString', coordinates: [[-117.0, 32.5]] },
        },
      ],
    });

    const res = await request(app)
      .get('/api/calles/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ south: 32.5, north: 32.55, west: -117.05, east: -117.0, simplify: 0.001, limit: 150 });

    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.calles[0]).toEqual({
      id_calle: 10,
      calle_nombre: 'Blvd. Agua Caliente',
      indice_calidad: '80',
      fecha_actualizacion: '2026-02-24T00:00:00.000Z',
      coordinates: [
        { lat: 32.52, lng: -117.02 },
        { lat: 32.53, lng: -117.01 },
      ],
    });
    expect(db.query.mock.calls[0][0]).toMatch(/ST_Simplify/i);
    expect(db.query.mock.calls[0][0]).toMatch(/ST_MakeEnvelope/i);
    expect(db.query.mock.calls[0][0]).toMatch(/LEFT JOIN LATERAL/i);
    expect(db.query.mock.calls[0][0]).toMatch(/ORDER BY ec\.fecha_actualizacion DESC\s+LIMIT 1/i);
    expect(db.query.mock.calls[0][1][4]).toBe(150);
  });

  test('GET /api/calles/viewport validates numeric bbox and normalizes negative/oversized limits', async () => {
    const token = makeToken();

    const invalidBbox = await request(app)
      .get('/api/calles/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ south: 'bad', north: 32.55, west: -117.05, east: -117.0 });
    expect(invalidBbox.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [] });
    await request(app)
      .get('/api/calles/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ south: 32.5, north: 32.55, west: -117.05, east: -117.0, limit: 5000, simplify: 'bad' });
    expect(db.query.mock.calls[0][0]).not.toMatch(/ST_Simplify/i);
    expect(db.query.mock.calls[0][1][4]).toBe(1000);
  });

  test('POST /api/calles/:id/recalcular computes clamped quality score 100 - total * 10', async () => {
    const token = makeToken();

    db.query
      .mockResolvedValueOnce({ rows: [{ total: '3', confianza_promedio: '50' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res3 = await request(app)
      .post('/api/calles/10/recalcular')
      .set('Authorization', `Bearer ${token}`);
    expect(res3.status).toBe(200);
    expect(res3.body).toEqual({ id_calle: 10, indice_calidad: 70, anomalias_activas: 3 });

    db.query
      .mockResolvedValueOnce({ rows: [{ total: '15', confianza_promedio: '60' }] })
      .mockResolvedValueOnce({ rows: [] });

    const res15 = await request(app)
      .post('/api/calles/10/recalcular')
      .set('Authorization', `Bearer ${token}`);
    expect(res15.status).toBe(200);
    expect(res15.body.indice_calidad).toBe(0);
  });

  test('GET /api/calles/ranking/peores sorts streets ascending by quality index', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({
      rows: [
        { id_calle: 1, calle_nombre: 'Buena', indice_calidad: 90 },
        { id_calle: 2, calle_nombre: 'Critica', indice_calidad: 10 },
      ],
    });

    const res = await request(app)
      .get('/api/calles/ranking/peores')
      .set('Authorization', `Bearer ${token}`)
      .query({ limit: 1 });

    expect(res.status).toBe(200);
    expect(res.body.calles).toHaveLength(1);
    expect(res.body.calles[0].id_calle).toBe(2);
  });

  test('GET /api/calles/:id/estado and /:id/superficie handle missing and valid records', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({ rows: [] });
    const noEstado = await request(app)
      .get('/api/calles/99/estado')
      .set('Authorization', `Bearer ${token}`);
    expect(noEstado.status).toBe(200);
    expect(noEstado.body.estado).toBeNull();

    db.query.mockResolvedValueOnce({ rows: [] });
    const noSurface = await request(app)
      .get('/api/calles/99/superficie')
      .set('Authorization', `Bearer ${token}`);
    expect(noSurface.status).toBe(404);
  });

  test('covers non-simplified viewport, valid estado/superficie responses, and 500 error branches', async () => {
    const token = makeToken();

    db.query.mockResolvedValueOnce({ rows: [] });
    const okNoSimplify = await request(app)
      .get('/api/calles/viewport')
      .set('Authorization', `Bearer ${token}`)
      .query({ south: 32.5, north: 32.55, west: -117.05, east: -117.0 });
    expect(okNoSimplify.status).toBe(200);
    expect(db.query.mock.calls[0][0]).not.toMatch(/ST_Simplify/i);

    db.query.mockResolvedValueOnce({ rows: [{ id_calle: 10, indice_calidad: 85, calle_nombre: 'Av. Revolución' }] });
    const okEstado = await request(app).get('/api/calles/10/estado').set('Authorization', `Bearer ${token}`);
    expect(okEstado.status).toBe(200);
    expect(okEstado.body.estado.indice_calidad).toBe(85);

    db.query.mockResolvedValueOnce({ rows: [{ id_calle: 10, nombre: 'Av. Revolución', tipo_superficie: 'Asfalto' }] });
    const okSurface = await request(app).get('/api/calles/10/superficie').set('Authorization', `Bearer ${token}`);
    expect(okSurface.status).toBe(200);
    expect(okSurface.body.calle.tipo_superficie).toBe('Asfalto');

    for (const reqPromise of [
      request(app).get('/api/calles/viewport').set('Authorization', `Bearer ${token}`).query({ south: 1, north: 2, west: 1, east: 2 }),
      request(app).get('/api/calles/10/estado').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/calles/ranking/peores').set('Authorization', `Bearer ${token}`),
      request(app).post('/api/calles/10/recalcular').set('Authorization', `Bearer ${token}`),
      request(app).get('/api/calles/10/superficie').set('Authorization', `Bearer ${token}`),
    ]) {
      db.query.mockRejectedValueOnce(new Error('DB failure'));
      expect((await reqPromise).status).toBe(500);
    }
  });
});

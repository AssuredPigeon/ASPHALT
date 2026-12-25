'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
});

describe('Vehicles CRUD (/api/vehiculos)', () => {
  test('rejects unauthenticated access with 401', async () => {
    const res = await request(app).get('/api/vehiculos');
    expect(res.status).toBe(401);
  });

  test('POST /api/vehiculos validates required fields (400), creates vehicle scoped to user (201), and handles 500', async () => {
    const token = makeToken({ id_usuario: 7 });

    const bad = await request(app)
      .post('/api/vehiculos')
      .set('Authorization', `Bearer ${token}`)
      .send({ marca: 'Nissan', modelo: 'Versa' });
    expect(bad.status).toBe(400);

    db.query.mockResolvedValueOnce({
      rows: [{ id_vehiculo: 3, id_usuario: 7, marca: 'Nissan', modelo: 'Versa', año: 2021, tipo_suspension: 'Independiente' }],
    });

    const ok = await request(app)
      .post('/api/vehiculos')
      .set('Authorization', `Bearer ${token}`)
      .send({ marca: 'Nissan', modelo: 'Versa', año: 2021, tipo_suspension: 'Independiente' });

    expect(ok.status).toBe(201);
    expect(ok.body.vehiculo.id_vehiculo).toBe(3);
    expect(db.query.mock.calls[0][1]).toEqual([7, 'Nissan', 'Versa', 2021, 'Independiente']);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .post('/api/vehiculos')
      .set('Authorization', `Bearer ${token}`)
      .send({ marca: 'Nissan', modelo: 'Versa', año: 2021, tipo_suspension: 'Independiente' });
    expect(err.status).toBe(500);
  });

  test('GET /api/vehiculos lists user vehicles, handles empty list, and handles DB error (500)', async () => {
    const token = makeToken({ id_usuario: 7 });
    db.query.mockResolvedValueOnce({ rows: [{ id_vehiculo: 3, marca: 'Nissan' }] });

    const ok = await request(app)
      .get('/api/vehiculos')
      .set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.vehiculos).toHaveLength(1);
    expect(db.query.mock.calls[0][1]).toEqual([7]);

    db.query.mockResolvedValueOnce({ rows: [] });
    const empty = await request(app)
      .get('/api/vehiculos')
      .set('Authorization', `Bearer ${token}`);
    expect(empty.status).toBe(200);
    expect(empty.body.vehiculos).toEqual([]);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/vehiculos')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });

  test('GET /api/vehiculos/:id enforces ownership (404), returns vehicle (200), and handles 500', async () => {
    const token = makeToken({ id_usuario: 7 });

    db.query.mockResolvedValueOnce({ rows: [] });
    const missing = await request(app)
      .get('/api/vehiculos/99')
      .set('Authorization', `Bearer ${token}`);
    expect(missing.status).toBe(404);
    expect(db.query.mock.calls[0][1]).toEqual(['99', 7]);

    db.query.mockResolvedValueOnce({ rows: [{ id_vehiculo: 3, id_usuario: 7, marca: 'Toyota' }] });
    const ok = await request(app)
      .get('/api/vehiculos/3')
      .set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.vehiculo.marca).toBe('Toyota');

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/vehiculos/3')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });

  test('PUT /api/vehiculos/:id checks ownership (404), updates owned vehicle (200), and handles 500', async () => {
    const token = makeToken({ id_usuario: 7 });

    db.query.mockResolvedValueOnce({ rows: [] });
    const missing = await request(app)
      .put('/api/vehiculos/99')
      .set('Authorization', `Bearer ${token}`)
      .send({ marca: 'Honda', modelo: 'Civic', año: 2022, tipo_suspension: 'MacPherson' });
    expect(missing.status).toBe(404);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_vehiculo: 3, id_usuario: 7 }] })
      .mockResolvedValueOnce({
        rows: [{ id_vehiculo: 3, marca: 'Honda', modelo: 'Civic', año: 2022, tipo_suspension: 'MacPherson' }],
      });

    const ok = await request(app)
      .put('/api/vehiculos/3')
      .set('Authorization', `Bearer ${token}`)
      .send({ marca: 'Honda', modelo: 'Civic', año: 2022, tipo_suspension: 'MacPherson' });
    expect(ok.status).toBe(200);
    expect(ok.body.vehiculo.modelo).toBe('Civic');
    expect(db.query.mock.calls[2][1]).toEqual(['Honda', 'Civic', 2022, 'MacPherson', '3', 7]);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .put('/api/vehiculos/3')
      .set('Authorization', `Bearer ${token}`)
      .send({ marca: 'Honda', modelo: 'Civic', año: 2022, tipo_suspension: 'MacPherson' });
    expect(err.status).toBe(500);
  });

  test('DELETE /api/vehiculos/:id enforces ownership (404), deletes vehicle (200), and handles 500', async () => {
    const token = makeToken({ id_usuario: 7 });

    db.query.mockResolvedValueOnce({ rows: [] });
    const missing = await request(app)
      .delete('/api/vehiculos/99')
      .set('Authorization', `Bearer ${token}`);
    expect(missing.status).toBe(404);

    db.query.mockResolvedValueOnce({ rows: [{ id_vehiculo: 3 }] });
    const ok = await request(app)
      .delete('/api/vehiculos/3')
      .set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.message).toMatch(/eliminado/i);
    expect(db.query.mock.calls[1][1]).toEqual(['3', 7]);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .delete('/api/vehiculos/3')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });
});

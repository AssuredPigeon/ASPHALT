'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
});

describe('Users Routes (/api/users)', () => {
  test('rejects unauthenticated requests to /api/users/profile with 401', async () => {
    const res = await request(app).get('/api/users/profile');
    expect(res.status).toBe(401);
  });

  test('GET /api/users/profile returns 404 when user does not exist', async () => {
    const token = makeToken({ id_usuario: 99 });
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .get('/api/users/profile')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expect(res.body.message).toMatch(/no encontrado/i);
  });

  test('GET /api/users/profile returns profile with default fallback stats when estadisticas_usuario is empty', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 1, email: 'driver@example.com', nombre: 'Demo Driver', username: null, nivel: 1, puntos: 0 }],
      })
      .mockResolvedValueOnce({ rows: [] }) // empty estadisticas_usuario
      .mockResolvedValueOnce({ rows: [{ id_tipo: 1, tipo_nombre: 'Bache', detectadas: 2 }] })
      .mockResolvedValueOnce({ rows: [{ id_vehiculo: 3, marca: 'Nissan', modelo: 'Versa' }] });

    const res = await request(app)
      .get('/api/users/profile')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.user.id_usuario).toBe(1);
    expect(res.body.estadisticas).toEqual({
      total_viajes: 0,
      total_baches: 0,
      total_evitas: 0,
      dinero_ahorrado_estimado: 0,
    });
    expect(res.body.estadisticas_por_tipo).toHaveLength(1);
    expect(res.body.vehiculos).toHaveLength(1);
  });

  test('GET /api/users/profile returns 500 on database error', async () => {
    const token = makeToken();
    db.query.mockRejectedValueOnce(new Error('DB failure'));

    const res = await request(app)
      .get('/api/users/profile')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(500);
  });

  test('PUT /api/users/profile returns 400 when username is already taken by another user', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 2 }] });

    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ username: 'taken_user' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/en uso/i);
    expect(db.query.mock.calls[0][1]).toEqual(['taken_user', 1]);
  });

  test('PUT /api/users/profile updates nombre and avatar_url without username check when username omitted', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query.mockResolvedValueOnce({
      rows: [{ id_usuario: 1, nombre: 'Updated Name', avatar_url: 'https://example.com/avatar.jpg' }],
    });

    const res = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: 'Updated Name', avatar_url: 'https://example.com/avatar.jpg' });

    expect(res.status).toBe(200);
    expect(res.body.user.nombre).toBe('Updated Name');
    expect(db.query).toHaveBeenCalledTimes(1);
  });

  test('PUT /api/users/profile updates when username is available and handles DB errors (500)', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 1, username: 'fresh_user' }] });

    const ok = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ username: 'fresh_user' });
    expect(ok.status).toBe(200);
    expect(ok.body.user.username).toBe('fresh_user');

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .put('/api/users/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ nombre: 'Test' });
    expect(err.status).toBe(500);
  });

  test('GET /api/users/stats returns aggregated metrics with empty fallback and handles DB error (500)', async () => {
    const token = makeToken({ id_usuario: 4 });
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '6' }] })
      .mockResolvedValueOnce({ rows: [{ total: '11' }] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] });

    const res = await request(app)
      .get('/api/users/stats')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.estadisticas.total_viajes).toBe(0);
    expect(res.body.viajes_completados).toBe(6);
    expect(res.body.anomalias_reportadas).toBe(11);
    expect(res.body.validaciones_hechas).toBe(3);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/users/stats')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });

  test('GET /api/users/contributions paginates results, handles empty history, and handles DB error (500)', async () => {
    const token = makeToken({ id_usuario: 4 });
    db.query
      .mockResolvedValueOnce({ rows: [{ id_historial: 10, accion: 'creacion', tipo_nombre: 'Bache' }] })
      .mockResolvedValueOnce({ rows: [{ total: '11' }] });

    const res = await request(app)
      .get('/api/users/contributions')
      .set('Authorization', `Bearer ${token}`)
      .query({ page: 2, limit: 5 });

    expect(res.status).toBe(200);
    expect(res.body.page).toBe(2);
    expect(res.body.total).toBe(11);
    expect(res.body.totalPages).toBe(3);
    expect(db.query.mock.calls[0][1]).toEqual([4, 5, 5]);

    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '12' }] });
    const clamped = await request(app)
      .get('/api/users/contributions')
      .set('Authorization', `Bearer ${token}`)
      .query({ page: -3, limit: 500 });
    expect(clamped.status).toBe(200);
    expect(clamped.body.page).toBe(1);
    expect(clamped.body.totalPages).toBe(1);
    expect(db.query.mock.calls[2][1]).toEqual([4, 100, 0]);

    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ total: '0' }] });

    const empty = await request(app)
      .get('/api/users/contributions')
      .set('Authorization', `Bearer ${token}`)
      .query({ page: 'abc', limit: '-5' });
    expect(empty.status).toBe(200);
    expect(empty.body.page).toBe(1);
    expect(empty.body.contribuciones).toEqual([]);
    expect(empty.body.totalPages).toBe(0);
    expect(db.query.mock.calls[4][1]).toEqual([4, 1, 0]);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/users/contributions')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });
});

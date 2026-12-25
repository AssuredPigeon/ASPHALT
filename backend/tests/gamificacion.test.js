'use strict';

jest.mock('../db', () => ({ query: jest.fn() }));

const request = require('supertest');
const app = require('../app');
const db = require('../db');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
});

describe('Gamification Routes (/api/gamificacion)', () => {
  test('rejects unauthenticated access with 401', async () => {
    const res = await request(app).get('/api/gamificacion/badges');
    expect(res.status).toBe(401);
  });

  test('GET /api/gamificacion/badges returns badges with earned status, handles empty list and 500', async () => {
    const token = makeToken({ id_usuario: 2 });
    db.query.mockResolvedValueOnce({
      rows: [
        { id_logro: 1, nombre: 'Primer Impacto', obtenido: true, fecha_obtenido: '2026-02-20T00:00:00Z' },
        { id_logro: 2, nombre: 'Explorador', obtenido: false, fecha_obtenido: null },
      ],
    });

    const ok = await request(app)
      .get('/api/gamificacion/badges')
      .set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.badges).toHaveLength(2);
    expect(db.query.mock.calls[0][1]).toEqual([2]);

    db.query.mockResolvedValueOnce({ rows: [] });
    const empty = await request(app)
      .get('/api/gamificacion/badges')
      .set('Authorization', `Bearer ${token}`);
    expect(empty.status).toBe(200);
    expect(empty.body.badges).toEqual([]);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/gamificacion/badges')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });

  test('POST /api/gamificacion/check-badges returns empty nuevos_badges when thresholds are not met', async () => {
    const token = makeToken({ id_usuario: 2 });
    db.query
      .mockResolvedValueOnce({ rows: [{ total: '0' }] }) // creacion
      .mockResolvedValueOnce({ rows: [{ total: '0' }] }); // validacion

    const res = await request(app)
      .post('/api/gamificacion/check-badges')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.nuevos_badges).toEqual([]);
    expect(res.body.message).toMatch(/no hay badges nuevos/i);
  });

  test('POST /api/gamificacion/check-badges awards newly earned badges, skips owned ones, and awards points', async () => {
    const token = makeToken({ id_usuario: 2 });
    db.query
      .mockResolvedValueOnce({ rows: [{ total: '12' }] }) // Primer Impacto (>=1) & Explorador (>=10)
      .mockResolvedValueOnce({ rows: [{ total: '10' }] }) // Validador (>=10)
      // Rule 1: Primer Impacto -> already owned
      .mockResolvedValueOnce({ rows: [{ id_logro: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id: 50 }] })
      // Rule 2: Explorador -> newly awarded (+100 points)
      .mockResolvedValueOnce({ rows: [{ id_logro: 2 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] }) // INSERT logros_usuario
      .mockResolvedValueOnce({ rows: [{ puntos: 100 }] })
      .mockResolvedValueOnce({ rows: [] }) // UPDATE usuarios puntos
      // Rule 5: Validador -> not yet seeded in logros table
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/api/gamificacion/check-badges')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.nuevos_badges).toEqual(['Explorador']);
    expect(res.body.message).toMatch(/Explorador/);
  });

  test('POST /api/gamificacion/check-badges handles DB error (500)', async () => {
    const token = makeToken();
    db.query.mockRejectedValueOnce(new Error('DB failure'));

    const res = await request(app)
      .post('/api/gamificacion/check-badges')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(500);
  });

  test('GET /api/gamificacion/ranking returns leaderboard and handles empty/500', async () => {
    const token = makeToken();
    db.query.mockResolvedValueOnce({
      rows: [
        { id_usuario: 1, nombre: 'Top Driver', puntos: 500, total_badges: '4' },
      ],
    });

    const ok = await request(app)
      .get('/api/gamificacion/ranking')
      .set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.ranking).toHaveLength(1);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/gamificacion/ranking')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });

  test('GET /api/gamificacion/points returns points, level, badge count, and rank position', async () => {
    const token = makeToken({ id_usuario: 5 });
    db.query
      .mockResolvedValueOnce({ rows: [{ puntos: 250, nivel: 2 }] })
      .mockResolvedValueOnce({ rows: [{ total: '3' }] })
      .mockResolvedValueOnce({ rows: [{ posicion: '4' }] });

    const ok = await request(app)
      .get('/api/gamificacion/points')
      .set('Authorization', `Bearer ${token}`);

    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      puntos: 250,
      nivel: 2,
      total_badges: 3,
      posicion_ranking: 4,
    });

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    const err = await request(app)
      .get('/api/gamificacion/points')
      .set('Authorization', `Bearer ${token}`);
    expect(err.status).toBe(500);
  });
});

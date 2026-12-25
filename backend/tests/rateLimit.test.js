'use strict';

const request = require('supertest');

describe('Auth & Recovery Rate Limiting', () => {
  const originalFlag = process.env.ENABLE_TEST_RATE_LIMIT;

  afterEach(() => {
    if (originalFlag === undefined) {
      delete process.env.ENABLE_TEST_RATE_LIMIT;
    } else {
      process.env.ENABLE_TEST_RATE_LIMIT = originalFlag;
    }
    jest.resetModules();
  });

  test('throttles excessive /auth/login attempts with 429 when rate limiting is enabled', async () => {
    process.env.ENABLE_TEST_RATE_LIMIT = 'true';

    let isolatedApp;
    let isolatedDb;
    jest.isolateModules(() => {
      jest.doMock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
      isolatedApp = require('../app');
      isolatedDb = require('../db');
    });

    isolatedDb.query.mockResolvedValue({ rows: [] });

    for (let i = 0; i < 20; i++) {
      const res = await request(isolatedApp)
        .post('/auth/login')
        .send({ email: 'driver@example.com', password: 'wrong' });
      expect(res.status).toBe(401);
    }

    const limited = await request(isolatedApp)
      .post('/auth/login')
      .send({ email: 'driver@example.com', password: 'wrong' });

    expect(limited.status).toBe(429);
    expect(limited.body.message).toMatch(/demasiadas solicitudes/i);
  });

  test('throttles excessive /auth/forgot-password recovery attempts with 429 after 10 requests', async () => {
    process.env.ENABLE_TEST_RATE_LIMIT = 'true';

    let isolatedApp;
    let isolatedDb;
    jest.isolateModules(() => {
      jest.doMock('../db', () => ({ query: jest.fn(), connect: jest.fn() }));
      isolatedApp = require('../app');
      isolatedDb = require('../db');
    });

    isolatedDb.query.mockResolvedValue({ rows: [] });

    for (let i = 0; i < 10; i++) {
      const res = await request(isolatedApp)
        .post('/auth/forgot-password')
        .send({ email: 'missing@example.com' });
      expect(res.status).toBe(404);
    }

    const limited = await request(isolatedApp)
      .post('/auth/forgot-password')
      .send({ email: 'missing@example.com' });

    expect(limited.status).toBe(429);
  });
});

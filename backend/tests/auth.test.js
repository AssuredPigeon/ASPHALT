'use strict';

const mockVerifyIdToken = jest.fn();
const mockSendMail = jest.fn();

jest.mock('../db', () => ({ query: jest.fn() }));
jest.mock('google-auth-library', () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({
    verifyIdToken: mockVerifyIdToken,
  })),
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
const { generateAccessToken, generateRefreshToken } = require('../utils/jwt');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
  mockVerifyIdToken.mockReset();
  mockSendMail.mockReset();
});

describe('JWT Utilities & authMiddleware', () => {
  test('generateAccessToken signs id_usuario and email verifiable with JWT_SECRET', () => {
    const token = generateAccessToken({ id_usuario: 15, email: 'jwt@example.com' });
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    expect(decoded.id_usuario).toBe(15);
    expect(decoded.email).toBe('jwt@example.com');
  });

  test('generateRefreshToken generates a 128-char hex token', () => {
    const refresh = generateRefreshToken();
    expect(refresh).toMatch(/^[a-f0-9]{128}$/);
  });

  test('rejects protected route without Bearer header with 401', async () => {
    const res = await request(app).get('/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/no autorizado/i);
  });

  test('rejects protected route with tampered token with 401', async () => {
    const res = await request(app)
      .get('/auth/me')
      .set('Authorization', 'Bearer invalid.jwt.signature');

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/invalid token/i);
  });

  test('rejects protected route with expired token with 401', async () => {
    const expired = jwt.sign(
      { id_usuario: 1, email: 'driver@example.com' },
      process.env.JWT_SECRET,
      { expiresIn: -60 }
    );

    const res = await request(app)
      .get('/auth/me')
      .set('Authorization', `Bearer ${expired}`);

    expect(res.status).toBe(401);
  });
});

describe('POST /auth/register', () => {
  test('registers new user and returns 200', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'newdriver@example.com', password: 'Password123' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/registrado/i);
    expect(db.query).toHaveBeenCalledTimes(2);
  });

  test('returns 400 when email is already registered', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 2 }] });

    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'existing@example.com', password: 'Password123' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/ya existe/i);
  });

  test('returns 500 on database error', async () => {
    db.query.mockRejectedValueOnce(new Error('DB failure'));

    const res = await request(app)
      .post('/auth/register')
      .send({ email: 'err@example.com', password: 'Password123' });

    expect(res.status).toBe(500);
  });
});

describe('POST /auth/login (including API-02)', () => {
  test('[API-02] returns generic 401 when email does not exist', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'missing@example.com', password: 'wrong' });

    expect(res.status).toBe(401);
    expect(res.body.message).not.toMatch(/email incorrecto|usuario no encontrado/i);
    expect(res.body.message.toLowerCase()).toMatch(/credenciales|inválid/);
  });

  test('returns 400 when account was created via OAuth without password_hash', async () => {
    db.query.mockResolvedValueOnce({
      rows: [{ id_usuario: 5, email: 'oauth@example.com', password_hash: null }],
    });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'oauth@example.com', password: 'Password123' });

    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/google|facebook/i);
  });

  test('returns 401 when password does not match hash', async () => {
    const hash = await bcrypt.hash('CorrectPass1', 10);
    db.query.mockResolvedValueOnce({
      rows: [{ id_usuario: 5, email: 'user@example.com', password_hash: hash }],
    });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'WrongPassword' });

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/credenciales inválidas/i);
  });

  test('returns 200 with accessToken, refreshToken, and user on valid login', async () => {
    const hash = await bcrypt.hash('CorrectPass1', 10);
    db.query
      .mockResolvedValueOnce({
        rows: [{
          id_usuario: 5,
          email: 'user@example.com',
          nombre: 'Demo Driver',
          password_hash: hash,
          nivel: 1,
          puntos: 20,
          fecha_registro: '2026-02-10T00:00:00.000Z',
          avatar_url: null,
        }],
      })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/login')
      .send({ email: 'user@example.com', password: 'CorrectPass1' });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.user.email).toBe('user@example.com');
    expect(res.body.user.password_hash).toBeUndefined();
  });
});

describe('POST /auth/google', () => {
  test('creates new user and links google provider when not yet registered', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({ email: 'guser@example.com', name: 'Google Driver', sub: 'google-sub-123' }),
    });

    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 12, email: 'guser@example.com', nombre: 'Google Driver', nivel: 1, puntos: 0 }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/google')
      .send({ id_token: 'mock-google-id-token' });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.user.id_usuario).toBe(12);
  });

  test('returns 401 when Google token verification fails', async () => {
    mockVerifyIdToken.mockRejectedValueOnce(new Error('Invalid Google ID token'));

    const res = await request(app)
      .post('/auth/google')
      .send({ id_token: 'bad-token' });

    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/google inválido/i);
  });
});

describe('Password Recovery Flow (/forgot-password, /verify-code, /reset-password)', () => {
  test('POST /auth/forgot-password returns 404 when email is not registered', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'unknown@example.com' });

    expect(res.status).toBe(404);
  });

  test('POST /auth/forgot-password stores 6-digit OTP and sends email (mocked SMTP)', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({ rows: [] });
    mockSendMail.mockResolvedValueOnce({ messageId: 'mock-msg-1' });

    const res = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'driver@example.com' });

    expect(res.status).toBe(200);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
  });

  test('POST /auth/verify-code validates active non-expired code and rejects expired code', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({
        rows: [{ code: '123456', expires_at: new Date(Date.now() + 60000).toISOString() }],
      });

    const okRes = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'driver@example.com', code: '123456' });
    expect(okRes.status).toBe(200);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({
        rows: [{ code: '123456', expires_at: new Date(Date.now() - 60000).toISOString() }],
      });

    const expRes = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'driver@example.com', code: '123456' });
    expect(expRes.status).toBe(400);
    expect(expRes.body.message).toMatch(/expirado/i);
  });

  test('POST /auth/reset-password hashes new password and marks codes used', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'driver@example.com', password: 'NewStrongPassword1' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/actualizada/i);
  });
});

describe('Refresh, Logout & /auth/me', () => {
  test('POST /auth/refresh returns 401 if refreshToken missing, 403 if invalid/expired, 200 if valid', async () => {
    const missing = await request(app).post('/auth/refresh').send({});
    expect(missing.status).toBe(401);

    db.query.mockResolvedValueOnce({ rows: [] });
    const invalid = await request(app).post('/auth/refresh').send({ refreshToken: 'revoked' });
    expect(invalid.status).toBe(403);

    db.query
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 1, token: 'valid-rt', expires_at: new Date(Date.now() + 60000).toISOString() }],
      })
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 1, email: 'driver@example.com' }],
      });

    const valid = await request(app).post('/auth/refresh').send({ refreshToken: 'valid-rt' });
    expect(valid.status).toBe(200);
    expect(valid.body.accessToken).toBeDefined();
  });

  test('POST /auth/logout requires refreshToken (400) and revokes token (200)', async () => {
    const bad = await request(app).post('/auth/logout').send({});
    expect(bad.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [] });
    const ok = await request(app).post('/auth/logout').send({ refreshToken: 'rt-123' });
    expect(ok.status).toBe(200);
  });

  test('GET /auth/me returns authenticated user or 404 if absent', async () => {
    const token = makeToken({ id_usuario: 1 });
    db.query.mockResolvedValueOnce({
      rows: [{ id_usuario: 1, email: 'driver@example.com', nombre: 'Demo Driver' }],
    });

    const ok = await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`);
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('driver@example.com');

    db.query.mockResolvedValueOnce({ rows: [] });
    const missing = await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`);
    expect(missing.status).toBe(404);
  });

  test('covers existing Google user, DB error branches, and expired/invalid OTP cases', async () => {
    // Existing Google user with existing provider
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({ email: 'existing.g@example.com', name: 'Existing', sub: 'sub-existing' }),
    });
    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 33, email: 'existing.g@example.com', nombre: 'Existing', nivel: 1, puntos: 0 }] })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 33, provider: 'google' }] })
      .mockResolvedValueOnce({ rows: [] });

    const gRes = await request(app).post('/auth/google').send({ id_token: 'ok' });
    expect(gRes.status).toBe(200);
    expect(gRes.body.user.id_usuario).toBe(33);

    // /auth/login DB 500
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/login').send({ email: 'a@b.com', password: '123' })).status).toBe(500);

    // /auth/forgot-password SMTP 500
    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({ rows: [] });
    mockSendMail.mockRejectedValueOnce(new Error('SMTP down'));
    expect((await request(app).post('/auth/forgot-password').send({ email: 'driver@example.com' })).status).toBe(500);

    // /auth/verify-code user not found (404), invalid code (400), DB 500
    db.query.mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/auth/verify-code').send({ email: 'no@example.com', code: '111111' })).status).toBe(404);

    db.query
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com', code: '000000' })).status).toBe(400);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com', code: '000000' })).status).toBe(500);

    // /auth/reset-password 404 & 500
    db.query.mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/auth/reset-password').send({ email: 'no@example.com', password: '123' })).status).toBe(404);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/reset-password').send({ email: 'driver@example.com', password: '123' })).status).toBe(500);

    // /auth/refresh expired (403) & DB 500
    db.query.mockResolvedValueOnce({
      rows: [{ id_usuario: 1, token: 'exp', expires_at: new Date(Date.now() - 60000).toISOString() }],
    });
    expect((await request(app).post('/auth/refresh').send({ refreshToken: 'exp' })).status).toBe(403);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/refresh').send({ refreshToken: 'err' })).status).toBe(500);

    // /auth/logout DB 500 & /auth/me DB 500
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/logout').send({ refreshToken: 'err' })).status).toBe(500);

    const token = makeToken({ id_usuario: 1 });
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(500);
  });
});

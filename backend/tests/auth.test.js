'use strict';

const mockVerifyIdToken = jest.fn();
const mockSendMail = jest.fn();
const mockClient = {
  query: jest.fn(),
  release: jest.fn(),
};

jest.mock('../db', () => ({
  query: jest.fn(),
  connect: jest.fn(),
}));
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
const {
  generateAccessToken,
  generateRefreshToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
} = require('../utils/jwt');
const { makeToken } = require('./helpers/testUtils');

beforeEach(() => {
  db.query.mockReset();
  db.connect.mockReset();
  mockClient.query.mockReset();
  mockClient.release.mockReset();
  db.connect.mockResolvedValue(mockClient);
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

  test('generatePasswordResetToken issues short-lived (<=10m) recovery token without PII or OTP', () => {
    const resetToken = generatePasswordResetToken(42);
    const decoded = verifyPasswordResetToken(resetToken);

    expect(decoded.sub).toBe('42');
    expect(decoded.purpose).toBe('password_reset');
    expect(decoded.jti).toBeDefined();
    expect(decoded.email).toBeUndefined();
    expect(decoded.code).toBeUndefined();
    expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(600);
  });

  test('verifyPasswordResetToken rejects normal access tokens, wrong-purpose payloads, and supports PASSWORD_RESET_SECRET override', () => {
    const accessToken = generateAccessToken({ id_usuario: 42, email: 'jwt@example.com' });
    expect(() => verifyPasswordResetToken(accessToken)).toThrow();

    const wrongPurpose = jwt.sign(
      { sub: '42', jti: 'jti-1', purpose: 'other' },
      process.env.PASSWORD_RESET_SECRET || require('crypto')
        .createHmac('sha256', process.env.JWT_SECRET)
        .update('vialix:password-reset:v1')
        .digest('hex'),
      { expiresIn: '5m' }
    );
    expect(() => verifyPasswordResetToken(wrongPurpose)).toThrow(/invalid password reset token/i);

    const origResetSecret = process.env.PASSWORD_RESET_SECRET;
    const origJwtSecret = process.env.JWT_SECRET;
    try {
      process.env.PASSWORD_RESET_SECRET = 'dedicated-reset-secret';
      const dedicatedToken = generatePasswordResetToken(77);
      expect(verifyPasswordResetToken(dedicatedToken).sub).toBe('77');

      delete process.env.PASSWORD_RESET_SECRET;
      delete process.env.JWT_SECRET;
      expect(() => generatePasswordResetToken(77)).toThrow(/JWT_SECRET is not configured/i);
    } finally {
      if (origResetSecret === undefined) delete process.env.PASSWORD_RESET_SECRET;
      else process.env.PASSWORD_RESET_SECRET = origResetSecret;
      process.env.JWT_SECRET = origJwtSecret;
    }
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
  test('registers new user with normalized email and returns HTTP 200', async () => {
    db.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(app)
      .post('/auth/register')
      .send({ email: '  NewDriver@Example.COM ', password: 'Password123' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/registrado/i);
    expect(db.query).toHaveBeenCalledTimes(2);
    expect(db.query.mock.calls[0][1]).toEqual(['newdriver@example.com']);
    expect(db.query.mock.calls[1][1][0]).toBe('newdriver@example.com');
  });

  test('rejects invalid email format or missing fields with 400', async () => {
    const invalidEmail = await request(app)
      .post('/auth/register')
      .send({ email: 'not-an-email', password: 'Password123' });
    expect(invalidEmail.status).toBe(400);

    const nonString = await request(app)
      .post('/auth/register')
      .send({ email: { bad: true }, password: 'Password123' });
    expect(nonString.status).toBe(400);
  });

  test('rejects weak passwords on register with 400', async () => {
    const shortPass = await request(app)
      .post('/auth/register')
      .send({ email: 'user@example.com', password: 'abc1' });
    expect(shortPass.status).toBe(400);

    const noNumber = await request(app)
      .post('/auth/register')
      .send({ email: 'user@example.com', password: 'OnlyLetters' });
    expect(noNumber.status).toBe(400);

    const noLetter = await request(app)
      .post('/auth/register')
      .send({ email: 'user@example.com', password: '12345678' });
    expect(noLetter.status).toBe(400);

    const withSpaces = await request(app)
      .post('/auth/register')
      .send({ email: 'user@example.com', password: 'Pass word123' });
    expect(withSpaces.status).toBe(400);

    expect(db.query).not.toHaveBeenCalled();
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
  test('returns 400 when email or password is missing or invalid type', async () => {
    const res = await request(app)
      .post('/auth/login')
      .send({ email: '   ', password: '' });
    expect(res.status).toBe(400);
  });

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

  test('allows legacy shorter password for existing accounts on login and normalizes email', async () => {
    const hash = await bcrypt.hash('1234', 10);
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
      .send({ email: ' USER@example.com ', password: '1234' });

    expect(res.status).toBe(200);
    expect(res.body.accessToken).toBeDefined();
    expect(res.body.refreshToken).toBeDefined();
    expect(res.body.user.email).toBe('user@example.com');
    expect(res.body.user.password_hash).toBeUndefined();
    expect(db.query.mock.calls[0][1]).toEqual(['user@example.com']);
  });
});

describe('POST /auth/google', () => {
  test('returns 400 when id_token is missing or empty', async () => {
    const res = await request(app).post('/auth/google').send({});
    expect(res.status).toBe(400);
    expect(mockVerifyIdToken).not.toHaveBeenCalled();
  });

  test('returns 401 when verified Google payload lacks email', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({ name: 'No Email', sub: 'google-sub-no-email' }),
    });

    const res = await request(app)
      .post('/auth/google')
      .send({ id_token: 'token-without-email' });

    expect(res.status).toBe(401);
  });

  test('creates new user and links google provider when not yet registered', async () => {
    mockVerifyIdToken.mockResolvedValueOnce({
      getPayload: () => ({ email: 'GUser@Example.COM', name: 'Google Driver', sub: 'google-sub-123' }),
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
    expect(res.body.token).toBeUndefined();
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
  test('POST /auth/forgot-password returns 400 on invalid email and 404 when unregistered', async () => {
    const bad = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'bad-email' });
    expect(bad.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [] });
    const res = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'unknown@example.com' });

    expect(res.status).toBe(404);
  });

  test('POST /auth/forgot-password atomically invalidates prior unused OTPs, stores 6-digit OTP, and rolls back on DB error', async () => {
    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // UPDATE used = TRUE
      .mockResolvedValueOnce({ rows: [] }) // INSERT password_resets
      .mockResolvedValueOnce({}); // COMMIT
    mockSendMail.mockResolvedValueOnce({ messageId: 'mock-msg-1' });

    const res = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'driver@example.com' });

    expect(res.status).toBe(200);
    expect(mockClient.query.mock.calls.map((c) => c[0])).toEqual([
      'BEGIN',
      expect.stringMatching(/UPDATE password_resets SET used = TRUE/i),
      expect.stringMatching(/INSERT INTO password_resets/i),
      'COMMIT',
    ]);
    const insertedCode = mockClient.query.mock.calls[2][1][1];
    expect(insertedCode).toMatch(/^\d{6}$/);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    expect(mockClient.release).toHaveBeenCalledTimes(1);

    mockClient.query.mockReset();
    mockClient.release.mockReset();
    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('TX write failure'))
      .mockResolvedValueOnce({}); // ROLLBACK

    const txErrRes = await request(app)
      .post('/auth/forgot-password')
      .send({ email: 'driver@example.com' });
    expect(txErrRes.status).toBe(500);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('POST /auth/verify-code binds reset_jti persistently, caps TTL to remaining OTP expiry, and rejects expired OTP', async () => {
    const createdAt = new Date(Date.now() - 13 * 60 * 1000).toISOString();
    const nearExpiry = new Date(Date.now() + 120 * 1000).toISOString(); // 2 min remaining < 10 min max

    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 9, code: '123456', expires_at: nearExpiry, created_at: createdAt }],
      })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] }) // UPDATE password_resets SET reset_jti = $1 ... RETURNING
      .mockResolvedValueOnce({}); // COMMIT

    const okRes = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'driver@example.com', code: '123456' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.resetToken).toBeDefined();

    const decoded = verifyPasswordResetToken(okRes.body.resetToken);
    expect(decoded.sub).toBe('9');
    expect(decoded.purpose).toBe('password_reset');
    expect(decoded.email).toBeUndefined();
    expect(decoded.exp - decoded.iat).toBeLessThanOrEqual(120);

    const bindCall = mockClient.query.mock.calls[2];
    expect(bindCall[0]).toMatch(/SET reset_jti = \$1/i);
    expect(bindCall[1][0]).toBe(decoded.jti);
    expect(new Date(bindCall[1][1]).getTime()).toBeLessThanOrEqual(new Date(nearExpiry).getTime());
    expect(bindCall[1][4]).toBe(createdAt);
    expect(mockClient.release).toHaveBeenCalledTimes(1);

    mockClient.query.mockReset();
    mockClient.release.mockReset();
    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 9, code: '123456', expires_at: new Date(Date.now() - 60000).toISOString() }],
      })
      .mockResolvedValueOnce({}); // ROLLBACK

    const expRes = await request(app)
      .post('/auth/verify-code')
      .send({ email: 'driver@example.com', code: '123456' });
    expect(expRes.status).toBe(400);
    expect(expRes.body.message).toMatch(/expirado/i);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('POST /auth/reset-password rejects missing, invalid, expired, or access-typed resetToken with 401', async () => {
    const missingRes = await request(app)
      .post('/auth/reset-password')
      .send({ email: 'driver@example.com', password: 'NewStrongPassword1' });
    expect(missingRes.status).toBe(401);

    const accessAsReset = generateAccessToken({ id_usuario: 9, email: 'driver@example.com' });
    const wrongPurposeRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken: accessAsReset, password: 'NewStrongPassword1' });
    expect(wrongPurposeRes.status).toBe(401);

    const expiredReset = jwt.sign(
      { sub: '9', jti: 'expired-jti', purpose: 'password_reset' },
      jwt.decode(generatePasswordResetToken(9)) ? process.env.JWT_SECRET : 'x',
      { expiresIn: -10 }
    );
    const expiredRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken: expiredReset, password: 'NewStrongPassword1' });
    expect(expiredRes.status).toBe(401);
    expect(db.connect).not.toHaveBeenCalled();
  });

  test('POST /auth/reset-password atomically consumes bound jti authorization, updates password, and revokes refresh tokens', async () => {
    const resetToken = generatePasswordResetToken(9);
    const decoded = verifyPasswordResetToken(resetToken);
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] }) // UPDATE password_resets ... RETURNING
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9, email: 'driver@example.com' }] }) // SELECT usuarios
      .mockResolvedValueOnce({ rows: [] }) // UPDATE usuarios
      .mockResolvedValueOnce({ rows: [] }) // UPDATE refresh_tokens
      .mockResolvedValueOnce({}); // COMMIT

    const res = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, password: 'NewStrongPassword1' });

    expect(res.status).toBe(200);
    expect(res.body.message).toMatch(/actualizada/i);
    expect(mockClient.query.mock.calls.map((c) => c[0])).toEqual([
      'BEGIN',
      expect.stringMatching(/WHERE id_usuario = \$1[\s\S]*reset_jti = \$2[\s\S]*reset_token_expires_at > NOW\(\)/i),
      expect.stringMatching(/SELECT id_usuario, email FROM usuarios/i),
      expect.stringMatching(/UPDATE usuarios SET password_hash/i),
      expect.stringMatching(/UPDATE refresh_tokens SET revoked = TRUE/i),
      'COMMIT',
    ]);
    expect(mockClient.query.mock.calls[1][1]).toEqual([9, decoded.jti]);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('POST /auth/reset-password handles concurrent reset replay atomically (second attempt rolls back with 401)', async () => {
    const resetToken = generatePasswordResetToken(9);
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN #1
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9, email: 'driver@example.com' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}) // COMMIT #1
      .mockResolvedValueOnce({}) // BEGIN #2 (replay / superseded jti)
      .mockResolvedValueOnce({ rows: [] }) // 0 rows updated
      .mockResolvedValueOnce({}); // ROLLBACK #2

    const first = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, password: 'NewStrongPassword1' });
    const replay = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, password: 'NewStrongPassword1' });

    expect(first.status).toBe(200);
    expect(replay.status).toBe(401);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(2);
  });

  test('POST /auth/reset-password rejects weak password (400) and mismatched optional email (403)', async () => {
    const resetToken = generatePasswordResetToken(9);

    const weakRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, password: 'weak' });
    expect(weakRes.status).toBe(400);

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] }) // UPDATE password_resets
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9, email: 'owner@example.com' }] }) // SELECT usuarios
      .mockResolvedValueOnce({}); // ROLLBACK

    const mismatchRes = await request(app)
      .post('/auth/reset-password')
      .send({ resetToken, email: 'other@example.com', password: 'NewStrongPassword1' });

    expect(mismatchRes.status).toBe(403);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });
});

describe('Refresh Rotation, Logout & /auth/me', () => {
  test('POST /auth/refresh rotates refreshToken atomically in a transaction and returns new accessToken & refreshToken', async () => {
    const missing = await request(app).post('/auth/refresh').send({});
    expect(missing.status).toBe(401);

    // Revoked or expired refreshToken
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // UPDATE RETURNING empty
      .mockResolvedValueOnce({}); // ROLLBACK
    const invalid = await request(app).post('/auth/refresh').send({ refreshToken: 'revoked' });
    expect(invalid.status).toBe(403);
    expect(mockClient.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);

    mockClient.query.mockReset();
    mockClient.release.mockReset();

    // Valid rotation
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_usuario: 1 }] }) // UPDATE refresh_tokens SET revoked = TRUE ... RETURNING
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 1, email: 'driver@example.com', nombre: 'Driver' }],
      })
      .mockResolvedValueOnce({ rows: [] }) // INSERT new refresh_token
      .mockResolvedValueOnce({}); // COMMIT

    const valid = await request(app).post('/auth/refresh').send({ refreshToken: 'valid-rt-1' });
    expect(valid.status).toBe(200);
    expect(valid.body.accessToken).toBeDefined();
    expect(valid.body.refreshToken).toMatch(/^[a-f0-9]{128}$/);
    expect(valid.body.refreshToken).not.toBe('valid-rt-1');
    expect(mockClient.query.mock.calls.map((c) => c[0])).toEqual([
      'BEGIN',
      expect.stringMatching(/UPDATE refresh_tokens\s+SET revoked = TRUE/i),
      expect.stringMatching(/SELECT .* FROM usuarios/i),
      expect.stringMatching(/INSERT INTO refresh_tokens/i),
      'COMMIT',
    ]);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  test('POST /auth/refresh handles concurrent reuse without globally revoking other user sessions and rolls back on failure', async () => {
    // Call 1 succeeds, Call 2 hits 0 rows from atomic UPDATE and rolls back without issuing extra UPDATEs
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN #1
      .mockResolvedValueOnce({ rows: [{ id_usuario: 1 }] })
      .mockResolvedValueOnce({ rows: [{ id_usuario: 1, email: 'driver@example.com' }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}) // COMMIT #1
      .mockResolvedValueOnce({}) // BEGIN #2
      .mockResolvedValueOnce({ rows: [] }) // atomic UPDATE returns empty for replay
      .mockResolvedValueOnce({}); // ROLLBACK #2

    const first = await request(app).post('/auth/refresh').send({ refreshToken: 'rt-shared' });
    const replay = await request(app).post('/auth/refresh').send({ refreshToken: 'rt-shared' });

    expect(first.status).toBe(200);
    expect(replay.status).toBe(403);
    const issuedQueries = mockClient.query.mock.calls.map((c) => c[0]);
    expect(issuedQueries.some((q) => /WHERE id_usuario = \$1/i.test(q) && /UPDATE refresh_tokens/i.test(q))).toBe(false);
    expect(mockClient.release).toHaveBeenCalledTimes(2);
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

  test('covers existing Google user, DB error branches, and transaction rollback 500s', async () => {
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
    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // COMMIT
    mockSendMail.mockRejectedValueOnce(new Error('SMTP down'));
    expect((await request(app).post('/auth/forgot-password').send({ email: 'driver@example.com' })).status).toBe(500);

    mockClient.query.mockReset();
    mockClient.release.mockReset();

    // /auth/verify-code validation 400, user not found (404), invalid code (400), failed bind (400), DB 500
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com' })).status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [] });
    expect((await request(app).post('/auth/verify-code').send({ email: 'no@example.com', code: '111111' })).status).toBe(404);

    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // SELECT returns no OTP
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com', code: '000000' })).status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({
        rows: [{ id_usuario: 9, code: '111111', expires_at: new Date(Date.now() + 60000).toISOString() }],
      })
      .mockResolvedValueOnce({ rows: [] }) // bind update conflicted -> 0 rows
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com', code: '111111' })).status).toBe(400);

    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com', code: '000000' })).status).toBe(500);

    db.query.mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] });
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('TX read error'))
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/auth/verify-code').send({ email: 'driver@example.com', code: '000000' })).status).toBe(500);

    mockClient.query.mockReset();
    mockClient.release.mockReset();

    // /auth/reset-password 404 & transaction DB 500 with rollback + release
    const resetToken = generatePasswordResetToken(9);
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_usuario: 9 }] })
      .mockResolvedValueOnce({ rows: [] }) // user not found
      .mockResolvedValueOnce({}); // ROLLBACK
    expect(
      (await request(app).post('/auth/reset-password').send({ resetToken, password: 'NewStrongPassword1' })).status
    ).toBe(404);

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('DB failure'))
      .mockResolvedValueOnce({}); // ROLLBACK
    expect(
      (await request(app).post('/auth/reset-password').send({ resetToken, password: 'NewStrongPassword1' })).status
    ).toBe(500);
    expect(mockClient.release).toHaveBeenCalledTimes(2);

    // /auth/refresh missing user (403) & transaction DB 500
    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id_usuario: 99 }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/auth/refresh').send({ refreshToken: 'orphan-rt' })).status).toBe(403);

    mockClient.query
      .mockResolvedValueOnce({}) // BEGIN
      .mockRejectedValueOnce(new Error('DB failure'))
      .mockResolvedValueOnce({}); // ROLLBACK
    expect((await request(app).post('/auth/refresh').send({ refreshToken: 'err' })).status).toBe(500);
    expect(mockClient.release).toHaveBeenCalledTimes(4);

    // /auth/logout DB 500 & /auth/me DB 500
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).post('/auth/logout').send({ refreshToken: 'err' })).status).toBe(500);

    const token = makeToken({ id_usuario: 1 });
    db.query.mockRejectedValueOnce(new Error('DB failure'));
    expect((await request(app).get('/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(500);
  });
});

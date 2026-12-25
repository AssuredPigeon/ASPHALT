'use strict';

const jwt = require('jsonwebtoken');
const crypto = require('crypto');

function getPasswordResetSecret() {
  if (process.env.PASSWORD_RESET_SECRET) {
    return process.env.PASSWORD_RESET_SECRET;
  }
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is not configured');
  }
  return crypto
    .createHmac('sha256', process.env.JWT_SECRET)
    .update('vialix:password-reset:v1')
    .digest('hex');
}

function generateAccessToken(user) {
  return jwt.sign(
    {
      id_usuario: user.id_usuario,
      email: user.email,
    },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES,
    }
  );
}

function generateRefreshToken() {
  return crypto.randomBytes(64).toString('hex');
}

/**
 * Generates a short-lived (capped at 10m = 600s max) single-purpose password reset authorization token.
 * Contains no OTP code and no personal email; only subject ID, unique jti, and purpose.
 */
function generatePasswordResetToken(userId, options = {}) {
  const rawTtl =
    typeof options.expiresInSeconds === 'number' && Number.isFinite(options.expiresInSeconds)
      ? Math.floor(options.expiresInSeconds)
      : 600;
  const expiresInSeconds = Math.max(1, Math.min(600, rawTtl));
  const jti =
    typeof options.jti === 'string' && options.jti.trim().length > 0
      ? options.jti.trim()
      : crypto.randomUUID();

  return jwt.sign(
    {
      sub: String(userId),
      jti,
      purpose: 'password_reset',
    },
    getPasswordResetSecret(),
    {
      expiresIn: expiresInSeconds,
    }
  );
}

function verifyPasswordResetToken(token) {
  const decoded = jwt.verify(token, getPasswordResetSecret());
  if (!decoded || decoded.purpose !== 'password_reset' || !decoded.sub || !decoded.jti) {
    const err = new Error('Invalid password reset token');
    err.name = 'JsonWebTokenError';
    throw err;
  }
  return decoded;
}

module.exports = {
  generateAccessToken,
  generateRefreshToken,
  generatePasswordResetToken,
  verifyPasswordResetToken,
};

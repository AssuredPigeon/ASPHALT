'use strict';

const { rateLimit } = require('express-rate-limit');

function createAuthRateLimiter(options = {}) {
  return rateLimit({
    windowMs: options.windowMs ?? 15 * 60 * 1000,
    max: options.max ?? 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: options.skip ?? (() => process.env.NODE_ENV === 'test' && process.env.ENABLE_TEST_RATE_LIMIT !== 'true'),
    message: {
      message: 'Demasiadas solicitudes de autenticación. Intenta de nuevo más tarde.',
    },
  });
}

const authRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });
const recoveryRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, max: 10 });

module.exports = {
  createAuthRateLimiter,
  authRateLimiter,
  recoveryRateLimiter,
};

'use strict';

const jwt = require('jsonwebtoken');

const BASE_COORDS = { lat: 32.5312, lng: -117.0245 };

function makeToken(overrides = {}) {
  return jwt.sign(
    { id_usuario: 1, email: 'driver@example.com', ...overrides },
    process.env.JWT_SECRET,
    { expiresIn: '1h' }
  );
}

module.exports = {
  BASE_COORDS,
  makeToken,
};

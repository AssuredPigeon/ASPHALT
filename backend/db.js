if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config();
}
const { Pool } = require('pg');
const { buildPoolConfig } = require('./utils/dbConfig');

const pool = new Pool(buildPoolConfig(process.env));

module.exports = pool;
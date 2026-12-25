'use strict';

/**
 * Builds pg Pool configuration with secure-by-default TLS settings.
 * Prevents silent certificate-verification bypass in production and
 * removes conflicting `sslmode` query params from DATABASE_URL so the
 * explicit `ssl` object remains authoritative.
 */
function buildPoolConfig(env = process.env) {
  const isProd = env.NODE_ENV === 'production';
  const rawUrl = env.DATABASE_URL;

  if (isProd && env.DATABASE_SSL === 'false') {
    throw new Error('DATABASE_SSL=false is not permitted in production');
  }
  if (isProd && env.DB_SSL_REJECT_UNAUTHORIZED === 'false') {
    throw new Error('DB_SSL_REJECT_UNAUTHORIZED=false is not permitted in production');
  }

  let connectionString = rawUrl;
  if (typeof rawUrl === 'string' && rawUrl.trim().length > 0) {
    try {
      const parsed = new URL(rawUrl);
      parsed.searchParams.delete('sslmode');
      parsed.searchParams.delete('sslrootcert');
      connectionString = parsed.toString();
    } catch (_) {
      connectionString = rawUrl;
    }
  }

  if (env.DATABASE_SSL === 'false') {
    return { connectionString, ssl: false };
  }

  const rejectUnauthorized = isProd
    ? true
    : env.DB_SSL_REJECT_UNAUTHORIZED !== 'false';

  const ssl = { rejectUnauthorized };
  if (env.DATABASE_CA_CERT) {
    ssl.ca = env.DATABASE_CA_CERT.replace(/\\n/g, '\n');
  }

  return { connectionString, ssl };
}

module.exports = { buildPoolConfig };

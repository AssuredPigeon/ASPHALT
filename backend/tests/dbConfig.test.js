'use strict';

const { buildPoolConfig } = require('../utils/dbConfig');

describe('Database Pool SSL Configuration (utils/dbConfig.js)', () => {
  test('enables strict TLS verification by default and strips conflicting sslmode URL params', () => {
    const config = buildPoolConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://user:pass@db.example.com:5432/vialix?sslmode=no-verify&schema=public',
    });

    expect(config.ssl).toEqual({ rejectUnauthorized: true });
    expect(config.connectionString).not.toContain('sslmode=');
    expect(config.connectionString).toContain('schema=public');
  });

  test('supports custom CA certificate via DATABASE_CA_CERT with escaped newlines', () => {
    const config = buildPoolConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://user:pass@db.example.com:5432/vialix',
      DATABASE_CA_CERT: '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----',
    });

    expect(config.ssl).toEqual({
      rejectUnauthorized: true,
      ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----',
    });
  });

  test('allows DATABASE_SSL=false for isolated local databases outside production', () => {
    const config = buildPoolConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/vialix',
      DATABASE_SSL: 'false',
    });

    expect(config.ssl).toBe(false);
  });

  test('forbids disabling TLS or certificate verification in production and preserves unparseable connection strings safely', () => {
    expect(() =>
      buildPoolConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@db.example.com:5432/vialix',
        DATABASE_SSL: 'false',
      })
    ).toThrow(/DATABASE_SSL=false/i);

    expect(() =>
      buildPoolConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgres://user:pass@db.example.com:5432/vialix',
        DB_SSL_REJECT_UNAUTHORIZED: 'false',
      })
    ).toThrow(/DB_SSL_REJECT_UNAUTHORIZED=false/i);

    const fallback = buildPoolConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'not-a-valid-url',
    });
    expect(fallback).toEqual({
      connectionString: 'not-a-valid-url',
      ssl: { rejectUnauthorized: true },
    });
  });
});

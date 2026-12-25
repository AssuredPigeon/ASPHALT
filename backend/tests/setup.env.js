'use strict';

// Test-only fictional environment variables (never reads local .env files)
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_only_jwt_secret_vialix_ci';
process.env.JWT_EXPIRES = '1h';
process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.EMAIL_USER = 'noreply.test@example.com';
process.env.EMAIL_PASS = 'test-only-smtp-placeholder';

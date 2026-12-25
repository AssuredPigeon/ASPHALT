# Testing Architecture & Verification

## 1. Current Testing Status

| Layer | Status | Scope & Notes |
| :--- | :--- | :--- |
| **Backend REST API, Middleware & Auth Coordinator** | **Implemented and verified** | **12 Jest + Supertest suites (`115` tests)** exercising Express `backend/app.js`, persistent `jti`-bound password recovery, atomic refresh rotation, unified anomaly consensus/batch `SAVEPOINT`s, `LEFT JOIN LATERAL` viewport SQL, trip transactions, mobile refresh coordinator state machine, SSL pool configuration, and rate limiting with mocked PostgreSQL (`pg`), Google OAuth, and Nodemailer |
| **Frontend Static Checks (TypeScript, ESLint & Metro)** | **Verified (`0` errors)** | `npx tsc --noEmit` passes with **`0` errors**; `npm run lint` (`expo lint`) passes with **`0` errors** and `18` pre-existing warnings (`14` `react-hooks/exhaustive-deps` and `4` unused-variable declarations left untouched intentionally to preserve runtime behavior); `npx expo export --platform android` bundles `1608` Metro modules cleanly (`vialix_auth_session` verified in Hermes bundle; web SSR static export fails at pre-existing `i18n.ts` Node `window` access on `AsyncStorage`). Full UI component suites (`jest-expo`) remain planned |
| **Live PostgreSQL + PostGIS Integration** | **Planned** | Current backend tests mock `db.query`; real PostGIS spatial engine execution requires a live PostgreSQL+PostGIS container (e.g., Docker Compose) |
| **GitHub Actions CI** | **Configured (`.github/workflows/ci.yml`)** | Automated workflow on `push` (`main`, `Tornero`) and `pull_request` (`main`) running `backend-tests` (`npm run test:coverage -- --ci` with mocked DB/external services), `frontend-checks` (`npx tsc --noEmit` + `npm run lint`), and `openapi-validation` (`@redocly/cli@2.99.0`) on Node.js 22 |

---

## 2. Backend Testing Architecture

To test the Express application without binding a network port or connecting to external services:
1. **`backend/app.js` vs `backend/index.js`:** Express middleware and all 8 mounted route modules are built in `backend/app.js` and exported without calling `app.listen()`. `backend/index.js` only loads `.env` and starts the HTTP server.
2. **Isolated Test Environment (`backend/tests/setup.env.js`):** Sets `NODE_ENV=test` and fictional test-only variables (`JWT_SECRET`, `JWT_EXPIRES`, `GOOGLE_CLIENT_ID`, `EMAIL_USER`, `EMAIL_PASS`) via Jest `setupFiles`. When `NODE_ENV === 'test'`, `backend/app.js` skips `dotenv.config()`, ensuring local `.env` files are never read during tests.
3. **Mock Boundaries:**
   - `backend/db.js` is replaced in route suites with `jest.mock('../db', () => ({ query: jest.fn(), connect: jest.fn() }))` (or `{ query: jest.fn() }` for non-transactional suites), with `mockReset()` executed individually per mock/client in `beforeEach`.
   - `google-auth-library` (`OAuth2Client.verifyIdToken`) and `nodemailer` (`createTransport().sendMail`) are mocked in `backend/tests/auth.test.js` and `backend/tests/integration.flows.test.js`.
   - `backend/tests/rateLimit.test.js` isolates Express module instances with `ENABLE_TEST_RATE_LIMIT=true` to verify `express-rate-limit` `429` throttling without affecting parallel test suites.
   - **Important Geospatial Caveat:** Because `db.query` is mocked, these suites verify real Express routing, middleware, input/status validation, coordinate mapping, quality formulas, and SQL query construction (`ST_DWithin`, `ST_MakeEnvelope`, `ST_Simplify`, `<->`), **not** live PostGIS query execution.

---

## 3. Running Backend Tests

### Dependencies
Dev dependencies in `backend/package.json`:
- `jest` (`^30.5.2`)
- `supertest` (`^7.3.2`)

### Commands
```bash
cd backend
npm ci

# Run all 12 suites (115 tests)
npm test

# Run unit/route suites only (11 suites, 108 tests)
npm run test:unit

# Run mocked multi-step integration flows (1 suite, 7 tests)
npm run test:integration

# Run full suite with terminal coverage report
npm run test:coverage
```

---

## 4. Verified Suite Inventory & Coverage

Verified via `jest --json`, `jest --runInBand --detectOpenHandles`, and parallel `jest --coverage` (all `12` suites, `115` passed, `0` failed, `0` skipped):

| Suite File | Type | Tests | Covered Components |
| :--- | :--- | :---: | :--- |
| `backend/tests/auth.test.js` | Unit / Route | 33 | `utils/jwt.js`, `authMiddleware.js`, `/auth/*` including `reset_jti` persistence, PostgreSQL CTE `verify-code`, capped OTP TTL, concurrent replay rollbacks, atomic `/refresh` rotation |
| `backend/tests/anomalias.test.js` | Unit / Route | 21 | `/api/anomalias` creation, 10 m spatial deduplication, finite `0, 0` & range guards, creator/repeat blocking, distinct non-creator `>= 3` consensus, `/bulk` (`SAVEPOINT` isolation & confirmation), `/viewport`, `/nearby`, `/:id`, `/:id/validate`, `/:id/resolve`, `/report`, malformed JSON `400` |
| `backend/tests/users.test.js` | Unit / Route | 9 | `/api/users/profile` (`GET`/`PUT`), `/stats`, clamped paginated `/contributions` |
| `backend/tests/alertas.test.js` | Unit / Route | 8 | `premiumMiddleware.js`, `/api/alertas/check` (`200 m` standard vs `500 m` `nivel >= 2`), `/log` |
| `backend/tests/gamificacion.test.js` | Unit / Route | 7 | `/api/gamificacion/badges`, `/check-badges` thresholds, `/ranking`, `/points` |
| `backend/tests/integration.flows.test.js` | Integration (Mocked DB) | 7 | Stateful multi-step flows: Register→Login→`/me`→Anomaly; Create→Detail→Nearby; Creator blocked + 3 distinct validators→Confirmed→Resolve; Logout→Refresh fail; Bulk sync (`SAVEPOINT`); Failed login recovery; End-to-end OTP recovery + old-password rejection + new-password login |
| `backend/tests/calles.test.js` | Unit / Route | 7 | `/api/calles/viewport` GeoJSON, `ST_Simplify`, `LEFT JOIN LATERAL` latest quality & clamped limits, `/:id/estado`, `/ranking/peores`, `/:id/recalcular`, `/:id/superficie` |
| `backend/tests/mobileRefreshCoordinator.test.js` | Unit | 6 | `services/authRefreshCoordinator.js` shared promise mutex, transient network/`5xx`/`429` token preservation, definitive `401`/`403` wipe, logout/newer-login epoch races, loop guards |
| `backend/tests/vehiculos.test.js` | Unit / Route | 6 | `/api/vehiculos` CRUD & user ownership checks |
| `backend/tests/viajes.test.js` | Unit / Route | 5 | `/api/viajes` transactional start, active trip conflict, transactional end + `ON CONFLICT` stats upsert, concurrent close guard, list, detail |
| `backend/tests/dbConfig.test.js` | Unit | 4 | `utils/dbConfig.js` TLS defaults, `sslmode` stripping, `DATABASE_CA_CERT`, local/prod guards |
| `backend/tests/rateLimit.test.js` | Integration (Mocked DB) | 2 | `middleware/rateLimitMiddleware.js` throttling (`429`) on `/auth/login` and `/auth/forgot-password` |
| **Total** | **12 Suites** | **115** | **115 passed, 0 failed, 0 skipped** |

### Coverage Scope & Results

`collectCoverageFrom` in `backend/package.json` includes `app.js`, `middleware/**/*.js`, `routes/**/*.js`, and `utils/**/*.js`, and excludes `routes/auth.js` (unmounted legacy file), `index.js` (server `.listen()` wrapper), `db.js` (connection pool constructor), and `scripts/*.js` (CLI utilities).

| File | % Statements | % Branches | % Functions | % Lines |
| :--- | :---: | :---: | :---: | :---: |
| **All files** | **99.88%** | **89.88%** | **100.00%** | **99.88%** |
| `backend/app.js` | 95.83% | 50.00% | 100.00% | 95.83% |
| `backend/middleware/authMiddleware.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/middleware/premiumMiddleware.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/middleware/rateLimitMiddleware.js` | 100.00% | 80.00% | 100.00% | 100.00% |
| `backend/utils/dbConfig.js` | 100.00% | 89.47% | 100.00% | 100.00% |
| `backend/utils/jwt.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/auth.routes.js` | 100.00% | 89.06% | 100.00% | 100.00% |
| `backend/routes/anomalias.routes.js` | 100.00% | 88.98% | 100.00% | 100.00% |
| `backend/routes/viajes.routes.js` | 100.00% | 81.57% | 100.00% | 100.00% |
| `backend/routes/calles.routes.js` | 100.00% | 94.59% | 100.00% | 100.00% |
| `backend/routes/users.routes.js` | 100.00% | 94.44% | 100.00% | 100.00% |
| `backend/routes/vehiculos.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/gamificacion.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/alertas.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |

---

## 5. GitHub Actions CI & Remaining Milestones

- **GitHub Actions CI (`.github/workflows/ci.yml`):** Uses `permissions: contents: read` and Node.js `22` with lockfile-cached `npm ci` across three independent jobs:
  - `backend-tests`: Runs `npm run test:coverage -- --ci` in `backend/` with isolated mocked PostgreSQL/Google/SMTP dependencies.
  - `frontend-checks`: Runs `npm ci`, `npx tsc --noEmit`, and `npm run lint` in the repository root.
  - `openapi-validation`: Runs `npx --yes @redocly/cli@2.99.0 lint docs/openapi.yaml`.
- **Frontend UI Suites (`jest-expo` + `@testing-library/react-native`):** Test `SensorModule` Kalman filtering/thresholds, `AcousticSensor` dB mapping, `StreetQualityLayer`, and map/auth screens.
- **Live PostGIS Integration Tests:** Execute real spatial queries (`ST_DWithin`, `<->`, `ST_MakeEnvelope`, `ST_Simplify`, `LEFT JOIN LATERAL`, `SAVEPOINT`) against an ephemeral `postgis/postgis` container.

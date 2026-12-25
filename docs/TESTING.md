# Testing Architecture & Verification

## 1. Current Testing Status

| Layer | Status | Scope & Notes |
| :--- | :--- | :--- |
| **Backend REST API & Middleware** | **Implemented and verified** | **11 Jest + Supertest suites (`105` tests)** exercising Express `backend/app.js`, auth/recovery security, SSL pool configuration, rate limiting, and middleware with mocked PostgreSQL (`pg`), Google OAuth, and Nodemailer |
| **Mobile Frontend (`jest-expo`)** | **Planned** | Root `package.json` defines `npm run lint` (`expo lint`) only; `app/(tabs)/index.web.tsx` TypeScript error (`TS2739`) remains to be resolved |
| **Live PostgreSQL + PostGIS Integration** | **Planned** | Current backend tests mock `db.query`; real PostGIS spatial engine execution requires a live PostgreSQL+PostGIS container (e.g., Docker Compose) |
| **GitHub Actions CI** | **Planned** | Automated PR pipeline to be added after frontend tests and TypeScript fixes |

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

# Run all 11 suites (105 tests)
npm test

# Run unit/route suites only (10 suites, 98 tests)
npm run test:unit

# Run mocked multi-step integration flows (1 suite, 7 tests)
npm run test:integration

# Run full suite with terminal coverage report
npm run test:coverage
```

---

## 4. Verified Suite Inventory & Coverage

Verified via `jest --json`, `jest --runInBand --detectOpenHandles`, and parallel `jest --coverage` (all `11` suites, `105` passed, `0` failed, `0` skipped):

| Suite File | Type | Tests | Covered Components |
| :--- | :--- | :---: | :--- |
| `backend/tests/auth.test.js` | Unit / Route | 33 | `utils/jwt.js` (access, refresh, `password_reset` JWTs), `authMiddleware.js`, `/auth/register`, `/login`, `/google`, `/forgot-password`, `/verify-code`, `/reset-password` (transactions + replay checks), `/refresh` (atomic rotation), `/logout`, `/me` |
| `backend/tests/anomalias.test.js` | Unit / Route | 18 | `/api/anomalias` creation, 10 m spatial deduplication, `/bulk`, `/viewport`, `/nearby`, `/:id`, `/:id/validate`, `/:id/resolve`, `/report`, malformed JSON `400` |
| `backend/tests/users.test.js` | Unit / Route | 9 | `/api/users/profile` (`GET`/`PUT`), `/stats`, paginated `/contributions` |
| `backend/tests/alertas.test.js` | Unit / Route | 8 | `premiumMiddleware.js`, `/api/alertas/check` (`200 m` standard vs `500 m` `nivel >= 2`), `/log` |
| `backend/tests/gamificacion.test.js` | Unit / Route | 7 | `/api/gamificacion/badges`, `/check-badges` thresholds, `/ranking`, `/points` |
| `backend/tests/integration.flows.test.js` | Integration (Mocked DB) | 7 | Multi-step flows: Register→Login→`/me`→Anomaly; Create→Detail→Nearby; 3-user Consensus→Resolve; Logout→Refresh fail; Bulk sync; Failed login recovery; Full OTP→`resetToken`→Reset→Replay rejected |
| `backend/tests/calles.test.js` | Unit / Route | 6 | `/api/calles/viewport` GeoJSON & `ST_Simplify`, `/:id/estado`, `/ranking/peores`, `/:id/recalcular`, `/:id/superficie` |
| `backend/tests/vehiculos.test.js` | Unit / Route | 6 | `/api/vehiculos` CRUD & user ownership checks |
| `backend/tests/viajes.test.js` | Unit / Route | 5 | `/api/viajes` start, active trip conflict, end, list, detail |
| `backend/tests/dbConfig.test.js` | Unit | 4 | `utils/dbConfig.js` TLS defaults, `sslmode` stripping, `DATABASE_CA_CERT`, local/prod guards |
| `backend/tests/rateLimit.test.js` | Integration (Mocked DB) | 2 | `middleware/rateLimitMiddleware.js` throttling (`429`) on `/auth/login` and `/auth/forgot-password` |
| **Total** | **11 Suites** | **105** | **105 passed, 0 failed, 0 skipped** |

### Coverage Scope & Results

`collectCoverageFrom` in `backend/package.json` includes `app.js`, `middleware/**/*.js`, `routes/**/*.js`, and `utils/**/*.js`, and excludes `routes/auth.js` (unmounted legacy file), `index.js` (server `.listen()` wrapper), `db.js` (connection pool constructor), and `scripts/*.js` (CLI utilities).

| File | % Statements | % Branches | % Functions | % Lines |
| :--- | :---: | :---: | :---: | :---: |
| **All files** | **99.61%** | **92.92%** | **100.00%** | **99.60%** |
| `backend/app.js` | 95.83% | 50.00% | 100.00% | 95.83% |
| `backend/middleware/authMiddleware.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/middleware/premiumMiddleware.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/middleware/rateLimitMiddleware.js` | 100.00% | 80.00% | 100.00% | 100.00% |
| `backend/utils/dbConfig.js` | 100.00% | 89.47% | 100.00% | 100.00% |
| `backend/utils/jwt.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/auth.routes.js` | 100.00% | 88.03% | 100.00% | 100.00% |
| `backend/routes/anomalias.routes.js` | 98.69% | 98.57% | 100.00% | 98.69% |
| `backend/routes/viajes.routes.js` | 100.00% | 93.75% | 100.00% | 100.00% |
| `backend/routes/calles.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/users.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/vehiculos.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/gamificacion.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |
| `backend/routes/alertas.routes.js` | 100.00% | 100.00% | 100.00% | 100.00% |

---

## 5. Next Testing Milestones

- **Frontend Unit & Component Tests (`jest-expo` + `@testing-library/react-native`):** Test `SensorModule` Kalman filtering/thresholds, `AcousticSensor` dB mapping, `StreetQualityLayer`, and map/auth flows after fixing `app/(tabs)/index.web.tsx`.
- **GitHub Actions CI (`.github/workflows/ci.yml`):** Run `backend` Jest suite, OpenAPI lint (`@redocly/cli`), and frontend TypeScript/ESLint/Jest checks on every PR.
- **Live PostGIS Integration Tests:** Execute real spatial queries (`ST_DWithin`, `<->`, `ST_MakeEnvelope`, `ST_Simplify`) against an ephemeral `postgis/postgis` container in Docker/CI.

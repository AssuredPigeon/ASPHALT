# Testing Status & Automation Proposal

## 1. Current Testing Status on This Branch

**No automated test suites are currently committed to the repository (`main` / `Tornero`).**

- `backend/package.json` contains the default npm placeholder:
  ```json
  "test": "echo \"Error: no test specified\" && exit 1"
  ```
- Root `package.json` defines `lint` (`expo lint`) and no `test` script.
- Running TypeScript type-checking (`npx tsc --noEmit`) currently reports 1 error in `app/(tabs)/index.web.tsx` (`TS2739`: `<SensorManager location={location} />` omits required `isDriving` and `onInitiateDriving` props).

---

## 2. Recommended Testing Architecture (Without Production Coupling)

To make the Express backend and React Native client cleanly testable in isolation and ready for CI/CD, the following architecture is recommended on a dedicated technical branch:

### 2.1 Backend Decoupling (`backend/app.js` + `index.js`)
Currently `backend/index.js` both configures Express middleware/routes and immediately calls `app.listen(PORT)`. Separating app construction into `backend/app.js` (exporting `app` without `.listen()`) allows **Supertest** to execute real HTTP assertions against all 42 endpoints without binding a port.

### 2.2 Database Isolation
`backend/db.js` exports a `pg` `Pool` instance. In unit and integration tests, `jest.mock('../db', () => ({ query: jest.fn() }))` lets each test control SQL query results deterministically without requiring a live Supabase or PostgreSQL connection.

### 2.3 Priority Test Matrix

| Layer | Tooling | Target Scenarios |
| :--- | :--- | :--- |
| **API Unit / Route Contracts** | `jest` + `supertest` | Auth validation & `401` handling, JWT verification, `POST /api/anomalias` validation & `10 m` duplicate detection, `POST /:id/validate` (`>= 3` consensus), `GET /api/anomalias/nearby` param validation, `POST /api/calles/:id/recalcular`, malformed JSON `400` handling |
| **Pure Security & Geospatial Utils** | `jest` | Extracted helpers: `verifyJWT`, `hashPassword`, Haversine distance, coordinate anonymization, rate-limiter window resets |
| **Multi-Step API Integration** | `jest` + `supertest` | `Register → Login → Create Anomaly → Query Nearby`; `3-user Validation → Confirmed`; `Login → Refresh → Logout → Rejected Refresh`; `Bulk Offline Sync` |
| **Mobile UI & Sensors** | `jest-expo` + `@testing-library/react-native` | `SensorModule` Kalman baseline & severity thresholds (`0.20G`, `0.45G`, `0.85G`, `> 5 km/h` gate), `AcousticSensor` dB mapping, `StreetQualityLayer` color tiers, `AsphaltMap` mocked rendering |
| **End-to-End (Optional Local/Device)** | Maestro | Onboarding GPS permission, login/register flow, anomaly reporting flow against local server |

---

## 3. Proposed GitHub Actions CI Workflow

Once automated tests and TypeScript fixes are implemented on a feature branch, a lightweight CI workflow (`.github/workflows/ci.yml`) can run on every Pull Request without external database credentials:

1. **Frontend Check Job:** `npm ci` → `npx tsc --noEmit` → `npm run lint` → `npm test` (`jest-expo`).
2. **Backend Test Job:** `cd backend && npm ci` → `npm test` (`jest` with mocked `db.js`).
3. **OpenAPI Spec Validation:** Validate `docs/openapi.yaml` syntax and OpenAPI 3.0.3 schema compliance.

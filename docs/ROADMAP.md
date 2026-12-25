# Technical Backlog & Roadmap

This roadmap tracks verified bugs/inconsistencies found during codebase audit alongside planned engineering milestones.

---

## 1. Immediate Stabilization & Bug Fixes (Isolated Technical PRs)

- [x] **Fix TypeScript Web Error:** Passed `isDriving={false}` and `onInitiateDriving={() => {}}` to `<SensorManager />` in `app/(tabs)/index.web.tsx` (`npx tsc --noEmit` passes with `0` errors).
- [x] **Fix `benchmark-calles.js` Runtime Error:** Removed stray `lis` identifier on line 150 (`benchmark();`).
- [x] **Fix Google OAuth Client Key Mismatch:** Updated `app/(auth)/login.tsx` to destructure `accessToken` (matching `POST /auth/google` response) instead of `token` and added backend missing-token/email guards.
- [x] **Fix `GET /api/calles/viewport` Duplicate Row Risk:** Replaced plain `LEFT JOIN` with `LEFT JOIN LATERAL (... ORDER BY fecha_actualizacion DESC LIMIT 1)` so recalculating street quality never returns duplicate street polylines.
- [x] **Unify Anomaly Consensus Rules:**
  - Enforced distinct non-creator validator consensus (`COUNT(DISTINCT id_usuario)` excluding creators) and blocked creator self-validation / repeat validations in both `POST /api/anomalias` and `POST /:id/validate`.
  - Unified `POST /api/anomalias` and `POST /api/anomalias/bulk` through a shared pipeline with `SAVEPOINT` batch isolation and `>= 3` confirmation promotion.
- [x] **Initialize `estadisticas_usuario` Safely:** Used transactional `ON CONFLICT (id_usuario) DO UPDATE` in `PUT /api/viajes/:id/end` alongside transactional trip start/end locking (`FOR UPDATE`).
- [ ] **Wire Remaining UI Settings & Clean Missing Routes:**
  - Connect `AppSettingsContext.units` (`'mi' | 'km'`) to `DrivingOverlay.tsx` and `TripInfoBar.tsx`.
  - Resolve or remove the missing `/VehicleIconScreen` link in `SettingsScreen.tsx`.
  - Align `VoiceScreen.tsx` TTS preview phrase language with the filtered voice list.
  - Set `AsphaltMap.tsx` `loading` state inside `loadStreets` or remove unused indicator.

---

## 2. Core Functional Integrations (Pending)

- [ ] **Sensor-to-Backend Telemetry Pipeline:** Connect `SensorModule` detections to an offline-capable queue that posts single events (`POST /api/anomalias`) or batches (`POST /api/anomalias/bulk`) with active `id_viaje`.
- [ ] **Driving Mode ↔ Trips API:** Start (`POST /api/viajes`) and finalize (`PUT /api/viajes/:id/end`) trips when Driving Mode starts/stops, plus add Vehicle management UI (`/api/vehiculos`).
- [ ] **Real-Time Proximity Voice Alerts:** Poll `GET /api/alertas/check` during Driving Mode and trigger `expo-speech` warnings respecting `DrivingModeContext.soundMode` and `AppSettingsContext.voiceVolume`, logging via `POST /api/alertas/log`.
- [ ] **Replace Demo Arrays with Live Endpoints:** Wire `Profile.tsx`, `Badges.tsx`, `ReportsHistory.tsx`, and `TripsHistory.tsx` to `/api/gamificacion/badges`, `/api/users/contributions`, and `/api/viajes`.

---

## 3. Reproducibility, Testing & Infrastructure

- [x] **Backend Express Decoupling & Automated Test Suite:** Extracted `backend/app.js` from server startup and added isolated Jest + Supertest suites across all 8 mounted REST modules (`9` suites, `87` tests with mocked PostgreSQL and external services; see [TESTING.md](TESTING.md)).
- [ ] **PostgreSQL + PostGIS Schema & Docker Compose:** Export sanitized `database/schema.sql`, provide `docker-compose.yml` (`postgis/postgis` + Express API) and `.env.example` files for zero-dependency local onboarding and live PostGIS integration testing.
- [x] **GitHub Actions CI:** Configured `.github/workflows/ci.yml` on Node.js 22 with three independent jobs (`backend-tests`, `frontend-checks` TypeScript/ESLint, and `openapi-validation` via `@redocly/cli@2.99.0`) using mocked backend dependencies.
- [ ] **Frontend Component Test Suites (`jest-expo`):** Add React Native Testing Library suites for `SensorModule`, `AcousticSensor`, map layers, and auth screens.
- [x] **Security Hardening:** Configured TLS certificate verification by default (`backend/utils/dbConfig.js` with `DATABASE_CA_CERT` support and explicit local `DATABASE_SSL=false` guard), added configurable `express-rate-limit` on `/auth/*`, enforced email/password validation server-side on `/auth/register` and `/auth/reset-password`, implemented transactional `refreshToken` rotation with resilient Axios `authRefreshCoordinator` (`refreshPromise` mutex, transient-error token preservation, and logout/session-epoch guards), and secured password recovery with `crypto.randomInt` OTP generation + persistent `reset_jti` binding (`database/migrations/001_password_reset_jti.sql`, capped TTL, in-memory client session).
- [ ] **Clean Root `package.json`:** Remove unused server dependencies (`express`, `pg`, `mysql2`, `bcryptjs`, `cors`, `dotenv`) from the Expo frontend `package.json`.

---

## 4. Machine Learning & Advanced Features (Long-Term)

- [ ] **Accelerometer & Acoustic Feature Dataset:** Collect labeled multi-device 3-axis + gyroscope + acoustic windows across vehicle suspension types (`vehiculos.tipo_suspension`).
- [ ] **On-Device / Edge ML Classifier:** Train and benchmark a lightweight classifier (e.g., TensorFlow Lite / ONNX) to distinguish potholes, speed bumps, expansion joints, and harsh braking.
- [ ] **Length-Normalized Street Quality Index:** Weight street quality scores by anomaly severity, confidence, recency, and street segment length.
- [ ] **Safe Route Scoring:** Integrate street quality penalties into route selection (`rutas`).

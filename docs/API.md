# REST API Reference

**Base URL (Local Development):** `http://localhost:3000` (or `EXPO_PUBLIC_API_URL`)  
**Total Mounted Endpoints:** **42** across **8** route modules in `backend/index.js`  
*(Note: `backend/routes/auth.js` contains an additional `GET /me` handler that is **not mounted** in `backend/index.js` and is superseded by `GET /auth/me` in `backend/routes/auth.routes.js`.)*

> **Security Note:** All examples below use fictional emails, coordinates, and placeholder tokens. Protected endpoints require `Authorization: Bearer <accessToken>` verified by `backend/middleware/authMiddleware.js`.

---

## Authentication (`/auth`) — 9 Endpoints

| Method | Path | Auth | Client Integration |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` | Public (Rate limited) | Integrated (`register.tsx`) |
| `POST` | `/auth/login` | Public (Rate limited) | Integrated (`login.tsx`) |
| `POST` | `/auth/google` | Public (Rate limited) | Integrated contract (`login.tsx` expects `accessToken`) |
| `POST` | `/auth/forgot-password` | Public (Rate limited) | Integrated (`recoverPassword.tsx`, `codePassword.tsx`) |
| `POST` | `/auth/verify-code` | Public (Rate limited) | Integrated (`codePassword.tsx`) |
| `POST` | `/auth/reset-password` | Recovery Token (`resetToken`) + Rate limited | Integrated (`resetPassword.tsx`) |
| `POST` | `/auth/refresh` | Public (Refresh Token + Rate limited) | Integrated (`services/api.ts` mutex + rotation) |
| `POST` | `/auth/logout` | Public (Refresh Token) | Integrated (`AuthContext.tsx`) |
| `GET` | `/auth/me` | Bearer JWT | Integrated (`AuthContext.tsx`) |

*(Rate limits: `20` requests per `15 min` on `/register`, `/login`, `/google`, `/refresh`; `10` requests per `15 min` on `/forgot-password`, `/verify-code`, `/reset-password`; exceeding triggers `429 Too Many Requests`.)*

### `POST /auth/register`
Registers a new user with default name `"Usuario"`, trimmed lowercase email, and bcrypt-hashed password (`saltRounds = 10`).
- **Body:** `{ "email": "driver@example.com", "password": "ExamplePass123" }`
- **Validations:** Normalizes email (`trim().toLowerCase()`), validates email format, enforces password policy (`>= 8` chars, at least one letter, at least one digit, no whitespace), and checks if `LOWER(email)` already exists in `usuarios`.
- **Responses:**
  - `200 OK`: `{ "message": "Usuario registrado correctamente" }`
  - `400 Bad Request`: Invalid email/password policy or `{ "message": "El correo ya existe" }`
  - `429 Too Many Requests`: Rate limit exceeded
  - `500 Internal Server Error`: `{ "message": "Error al registrar usuario" }`

### `POST /auth/login`
Authenticates email/password credentials (case-insensitive normalized email lookup, compatible with existing user password hashes) and issues a JWT access token plus a 64-byte hex refresh token (30-day expiry stored in `refresh_tokens`).
- **Body:** `{ "email": "driver@example.com", "password": "ExamplePass123" }`
- **Responses:**
  - `200 OK`:
    ```json
    {
      "accessToken": "<jwt_access_token>",
      "refreshToken": "<hex_refresh_token>",
      "user": {
        "id_usuario": 1,
        "email": "driver@example.com",
        "nombre": "Demo Driver",
        "nivel": 1,
        "puntos": 0,
        "fecha_registro": "2026-02-10T12:00:00.000Z",
        "avatar_url": null
      }
    }
    ```
  - `400 Bad Request`: Missing/invalid request types or `{ "message": "Esta cuenta fue creada con Google o Facebook" }` (when `password_hash` is null)
  - `401 Unauthorized`: `{ "message": "Credenciales inválidas" }`
  - `429 Too Many Requests`: Rate limit exceeded
  - `500 Internal Server Error`: `{ "message": "Error al iniciar sesión" }`

### `POST /auth/google`
Verifies a Google `id_token` via `google-auth-library` (`GOOGLE_CLIENT_ID`), creates or fetches the user by normalized lowercase email, links `usuarios_auth_providers`, and issues JWT + refresh tokens.
- **Body:** `{ "id_token": "<google_id_token>" }`
- **Responses:** `200 OK` (same shape as `/auth/login`), `400 Bad Request` (`"Token de Google requerido"`), `401 Unauthorized` (`{ "message": "Token de Google inválido" }`), `429`.

### `POST /auth/forgot-password`
Inside a PostgreSQL transaction, marks any prior unused OTP rows for the user as `used = TRUE`, generates a cryptographically random 6-digit OTP (`crypto.randomInt`, `100000–999999`, 15-minute expiry in `password_resets`), and sends it via Gmail SMTP (`nodemailer`).
- **Body:** `{ "email": "driver@example.com" }`
- **Responses:** `200 OK` (`{ "message": "Código enviado correctamente" }`), `400` (`"Correo electrónico inválido"`), `404 Not Found` (`{ "message": "Correo no registrado" }`), `429`, `500`.

### `POST /auth/verify-code`
Inside a PostgreSQL transaction, locks and updates the latest unused OTP in `password_resets` via a single PostgreSQL CTE (`WITH target AS (... FOR UPDATE) UPDATE ... WHERE pr.ctid = target.ctid`) so timestamp precision and TTL capping (`min(10 min, remaining OTP expiry)`) stay native to PostgreSQL, persists `reset_jti` and `reset_token_expires_at`, and returns a single-purpose `resetToken` (kept in memory on the mobile client, never stored in URL params).
- **Body:** `{ "email": "driver@example.com", "code": "482910" }`
- **Responses:** `200 OK` (`{ "message": "Código válido", "resetToken": "<recovery_jwt>" }`), `400` (`"Código inválido"` / `"Código expirado"` / missing fields), `404`, `429`, `500`.

### `POST /auth/reset-password`
Verifies the temporary `resetToken` (`purpose: "password_reset"`), enforces the password policy (`>= 8` chars, letter, digit, no spaces), and inside a single PostgreSQL transaction atomically matches and consumes the bound `(id_usuario, reset_jti)` row in `password_resets` (`used = TRUE` while both `expires_at > NOW()` and `reset_token_expires_at > NOW()`), updates `usuarios.password_hash`, and revokes active `refresh_tokens` for that user.
- **Body:** `{ "resetToken": "<recovery_jwt>", "password": "NewPassword123" }` *(optional `email` validated if supplied)*
- **Responses:** `200 OK` (`{ "message": "Contraseña actualizada correctamente" }`), `400` (password policy), `401` (missing, expired, wrong-purpose, superseded, or already-consumed recovery authorization), `403` (mismatched optional `email`), `404`, `429`, `500`.

### `POST /auth/refresh`
Atomically rotates a valid, non-revoked, non-expired `refreshToken` inside a PostgreSQL transaction (`UPDATE ... SET revoked = TRUE ... RETURNING id_usuario` + `INSERT INTO refresh_tokens`) and returns both a fresh `accessToken` and rotated `refreshToken`.
- **Body:** `{ "refreshToken": "<hex_refresh_token>" }`
- **Responses:** `200 OK` (`{ "accessToken": "<new_jwt>", "refreshToken": "<new_hex_refresh_token>" }`), `401` (`"Refresh token requerido"`), `403` (`"Refresh token inválido o expirado"`), `429`, `500`.

### `POST /auth/logout`
Sets `revoked = TRUE` on the matching `refresh_tokens` record.
- **Body:** `{ "refreshToken": "<hex_refresh_token>" }`
- **Responses:** `200 OK` (`{ "message": "Logout exitoso" }`), `400` (`"Refresh token requerido"`), `500`.

### `GET /auth/me`
- **Auth:** Bearer JWT
- **Responses:** `200 OK` (`{ "user": { id_usuario, email, nombre, nivel, puntos, fecha_registro, avatar_url } }`), `401`, `404`, `500`.

---

## Users (`/api/users`) — 4 Endpoints

All endpoints require Bearer JWT (`authMiddleware`).

| Method | Path | Description | Client Integration |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/users/profile` | Profile, `estadisticas_usuario`, `estadisticas_por_tipo`, and `vehiculos` | Backend ready |
| `PUT` | `/api/users/profile` | Update `nombre`, `username` (unique check), and `avatar_url` via `COALESCE` | Integrated (`EditProfile.tsx`) |
| `GET` | `/api/users/stats` | Aggregated stats + counts of completed trips, creations, and validations | Backend ready |
| `GET` | `/api/users/contributions` | Paginated `historial_anomalia` joined with `anomalias` & `tipos_anomalia` (`page >= 1`, `1 <= limit <= 100`, default `20`) | Backend ready |

- **`PUT /api/users/profile` Body:** `{ "nombre": "Demo Driver", "username": "demo_driver", "avatar_url": "https://example.supabase.co/storage/v1/object/public/avatars/1.jpg" }`
- **Errors:** `400` (`"Ese username ya está en uso"`), `401`, `404` (`GET /profile`), `500`.

---

## Vehicles (`/api/vehiculos`) — 5 Endpoints

All endpoints require Bearer JWT and scope queries to `id_usuario = req.user.id_usuario`. **Status:** Implemented in backend, no mobile UI yet.

| Method | Path | Description | Body / Params | Success |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/vehiculos` | Create vehicle | `{ marca, modelo, año, tipo_suspension }` (all required) | `201` `{ vehiculo }` |
| `GET` | `/api/vehiculos` | List user's vehicles | — | `200` `{ vehiculos }` |
| `GET` | `/api/vehiculos/:id` | Get vehicle by ID | Path `id` | `200` `{ vehiculo }` / `404` |
| `PUT` | `/api/vehiculos/:id` | Update vehicle | Path `id`, `{ marca, modelo, año, tipo_suspension }` | `200` `{ vehiculo }` / `404` |
| `DELETE` | `/api/vehiculos/:id` | Delete vehicle | Path `id` | `200` `{ message }` / `404` |

---

## Trips (`/api/viajes`) — 5 Endpoints

All endpoints require Bearer JWT and scope to `req.user.id_usuario`. **Status:** Implemented in backend; mobile `TripsHistory.tsx` currently displays static demo data.

| Method | Path | Description | Details | Success |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/viajes` | Start trip | Requires `id_vehiculo` owned by user; blocks if an active trip (`fin_timestamp IS NULL`) already exists (`400`); creates `estadisticas_viaje` row | `201` `{ viaje }` |
| `PUT` | `/api/viajes/:id/end` | End active trip | Validates `distancia_km >= 0` (default `0`), atomically closes active trip in a transaction (`fin_timestamp IS NULL`), and upserts `estadisticas_usuario.total_viajes` (`ON CONFLICT (id_usuario)`) | `200` `{ viaje }` |
| `GET` | `/api/viajes/active` | Get current active trip | Joins `vehiculos`; returns `{ viaje: null }` if none | `200` `{ viaje }` |
| `GET` | `/api/viajes` | List user trips | Joins `vehiculos` and `estadisticas_viaje`, ordered by `inicio_timestamp DESC` | `200` `{ viajes }` |
| `GET` | `/api/viajes/:id` | Get trip detail | Path `id` | `200` `{ viaje }` / `404` |

---

## Anomalies (`/api/anomalias`) — 8 Endpoints

All endpoints require Bearer JWT. **Status:** Implemented in backend; mobile client does not yet send or fetch anomalies.

### `POST /api/anomalias`
Registers a sensor anomaly or validates an existing one within `10 m` (`ST_DWithin`, same `id_tipo`, `estado != 'resuelto'`).
- **Body:** `{ "latitud": 32.5312, "longitud": -117.0245, "id_tipo": 1, "severidad": "moderado", "id_viaje": 4 }` (finite geographic coordinates including `0` and positive integer `id_tipo` required).
- **Responses:**
  - `201 Created`: New anomaly (`nueva: true`, confidence `60` / `45` / `30`, snapped to nearest street via `<->`).
  - `200 OK`: Existing nearby anomaly validated by a distinct user (`nueva: false`, confidence `+5` up to `100`, auto-promoted to `'confirmado'` at `>= 3` distinct non-creator validators) or skipped (`nueva: false`) if already created/validated by the same user.
  - `400` / `401` / `500`.

### `POST /api/anomalias/bulk`
Batch offline sync endpoint using PostgreSQL `SAVEPOINT` isolation per item and the shared detection/consensus pipeline.
- **Body:** `{ "detecciones": [{ "latitud": 32.5312, "longitud": -117.0245, "id_tipo": 1, "severidad": "severo" }], "id_viaje": 4 }`
- **Responses:** `201 Created`: `{ "message": "Bulk insert completado", "nuevas": 1, "validadas": 0, "omitidas": 0, "errores": 0, "total_procesadas": 1, "tiempo_ms": 42 }`, `400` (empty/missing array), `401`, `500`.

### `GET /api/anomalias/viewport`
- **Query:** `lat_min`, `lat_max`, `lng_min`, `lng_max` (all required numeric → `400` if missing/invalid).
- **Response:** `200 OK` `{ anomalias }` (non-resolved, includes `tipo_nombre` & distinct non-creator `validaciones` count, ordered by `confianza DESC`, `LIMIT 200`).

### `GET /api/anomalias/nearby`
- **Query:** `lat`, `lng` (required valid coordinates → `400`), `radio` (optional, default `200` meters, max `50000`).
- **Response:** `200 OK` `{ anomalias }` (`estado IN ('reportado', 'confirmado')`, includes `distancia_metros`, ordered ascending).

### `GET /api/anomalias/:id`
- **Response:** `200 OK` `{ anomalia, historial }` (anomaly joined with `tipos_anomalia` & `calles`, plus audit rows with `usuario_nombre`), `404` if not found.

### `POST /api/anomalias/:id/validate`
Rejects resolved anomalies, creator self-validation, and duplicate validation by the same user (`400`), increments confidence `+5` (max `100`), inserts `'validacion'`, and sets `estado = 'confirmado'` if distinct non-creator validators reach `>= 3`.
- **Response:** `200 OK` `{ message, confianza, validaciones, estado }`, `400`, `404`, `500`.

### `POST /api/anomalias/:id/resolve`
Sets `estado = 'resuelto'` and logs `'resolucion'` in `historial_anomalia`.
- **Response:** `200 OK` `{ "message": "Anomalía marcada como resuelta" }`, `404`, `500`.

### `POST /api/anomalias/report`
Manual user report (`origen = 'manual'`, fixed initial confidence `40`, snapped to nearest street). *(Note: accepts `descripcion` in body, though it is not persisted in the `INSERT` statement.)*
- **Body:** `{ "latitud": 32.5312, "longitud": -117.0245, "id_tipo": 1, "descripcion": "Optional note" }`
- **Response:** `201 Created` `{ anomalia }`, `400`, `500`.

---

## Streets (`/api/calles`) — 5 Endpoints

All endpoints require Bearer JWT.

| Method | Path | Description | Client Integration |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/calles/viewport` | Latest `estado_calle` (`LEFT JOIN LATERAL`) per street intersecting bbox (`south`, `north`, `west`, `east`, clamped `limit` `1–1000`, `simplify`) as `{ lat, lng }[]` | **Integrated** (`AsphaltMap.tsx`) |
| `GET` | `/api/calles/:id/estado` | Latest `estado_calle` snapshot for street `id` (or `{ estado: null, message }`) | Backend ready |
| `GET` | `/api/calles/ranking/peores` | Worst streets sorted ascending by `indice_calidad` (`?limit=20`) | Backend ready |
| `POST` | `/api/calles/:id/recalcular` | Recalculates `max(0, min(100, 100 - total * 10))` and inserts `estado_calle` row | Backend ready |
| `GET` | `/api/calles/:id/superficie` | Returns street `id_calle`, `nombre`, and `tipo_superficie` name (`404` if missing) | Backend ready |

---

## Gamification (`/api/gamificacion`) — 4 Endpoints

All endpoints require Bearer JWT. **Status:** Implemented in backend; mobile `Badges.tsx` uses static demo data.

| Method | Path | Description | Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/gamificacion/badges` | Lists all rows from `logros` with boolean `obtenido` and `fecha_obtenido` for current user | `200` `{ badges }` |
| `POST` | `/api/gamificacion/check-badges` | Evaluates 6 threshold rules (`Primer Impacto` ≥1, `Explorador` ≥10, `Guardián Vial` ≥100, `Leyenda` ≥500 creations; `Validador` ≥10, `Colaborador` ≥50 validations) and awards points | `200` `{ message, nuevos_badges }` |
| `GET` | `/api/gamificacion/ranking` | Top 50 users ordered by `puntos DESC` with `total_badges` | `200` `{ ranking }` |
| `GET` | `/api/gamificacion/points` | Current user's `puntos`, `nivel`, `total_badges`, and `posicion_ranking` | `200` `{ puntos, nivel, total_badges, posicion_ranking }` |

---

## Alerts (`/api/alertas`) — 2 Endpoints

Protected by both `authMiddleware` and `premiumMiddleware` (queries `usuarios.nivel`; sets `req.isPremium = nivel >= 2`, or returns `404` if user record is missing). **Status:** Implemented in backend; not yet consumed by mobile app.

| Method | Path | Description | Query / Body | Response |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/alertas/check` | Up to 10 `'confirmado'` anomalies (`confianza >= 50`) within `200 m` (standard) or `500 m` (`nivel >= 2`) | `?lat=<num>&lng=<num>` (required) | `200` `{ alertas, radio_metros, isPremium }` |
| `POST` | `/api/alertas/log` | Logs emitted voice alert in `alertas_voz` | `{ id_anomalia, mensaje, distancia_metros }` (all required) | `201` `{ alerta }` |

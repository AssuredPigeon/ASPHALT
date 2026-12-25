# Database Architecture (PostgreSQL + PostGIS)

## Schema Provenance & Transparency

No PostgreSQL DDL migration or `.sql` dump exists inside the GitHub repository or local project backups (only an early MariaDB/MySQL prototype dump, `asphalt_base.sql`, exists outside the repo and does not match the live PostgreSQL queries).

Accordingly, the tables, columns, and spatial operations documented below are **observed from SQL statements in `backend/routes/*.js`, `backend/middleware/*.js`, and `backend/scripts/*.js`**:
- **Directly observed:** Table names, referenced column names, SQL `JOIN` paths, `ON CONFLICT (id_usuario)` target in `estadisticas_usuario`, and the spatial index `idx_calles_geometria` created in `backend/scripts/import-calles.js`.
- **Inferred (pending DDL verification):** Physical `PRIMARY KEY`, `FOREIGN KEY`, `UNIQUE`, `CHECK`, `DEFAULT`, and `NOT NULL` constraints, as well as exact PostgreSQL column data types and B-tree indexes. Observing a `JOIN` between two tables in application SQL indicates a logical relationship, not a confirmed physical foreign-key constraint in PostgreSQL.

---

## Database Engine & Extensions

- **Engine:** PostgreSQL (hosted on Supabase during development).
- **Driver:** `pg` (`Pool` in `backend/db.js`, built via `backend/utils/dbConfig.js` with `DATABASE_URL` and strict TLS certificate verification by default).
- **Required Extension:** **PostGIS** (`CREATE EXTENSION IF NOT EXISTS postgis;`).
- **Spatial Reference System:** WGS 84 (`SRID 4326`), using both `geometry(LineString, 4326)` *(inferred exact subtype from `SRID=4326;LINESTRING(...)` inserts)* for street geometries and `::geography` casts for accurate meter-based distance checks.

---

## Observed Tables, Columns & Inferred Relationships

### 1. Authentication & Users
| Table | Observed Columns (from SQL) | Notes & Inferred Constraints |
| :--- | :--- | :--- |
| `usuarios` | `id_usuario`, `email`, `password_hash`, `nombre`, `username`, `nivel`, `puntos`, `fecha_registro`, `avatar_url` | `id_usuario` *(inferred PK)*; `email` and `username` *(inferred UNIQUE)*; `password_hash` and `avatar_url` nullable; `premiumMiddleware` checks `nivel >= 2` |
| `refresh_tokens` | `token`, `id_usuario`, `expires_at`, `revoked` | `id_usuario` *(logical ref → `usuarios`)*; `revoked` boolean queried with `revoked = FALSE` |
| `password_resets` | `id_usuario`, `code`, `expires_at`, `used`, `created_at` *(+ migration: `reset_jti`, `reset_token_expires_at`)* | `id_usuario` *(logical ref → `usuarios`)*; `used` boolean queried with `used = FALSE`; `reset_jti` and `reset_token_expires_at` proposed via `database/migrations/001_password_reset_jti.sql` |
| `usuarios_auth_providers` | `id_usuario`, `provider`, `provider_user_id` | `id_usuario` *(logical ref → `usuarios`)*; links OAuth `sub` IDs (`provider = 'google'`) |

### 2. Vehicles, Trips & Statistics
| Table | Observed Columns (from SQL) | Notes & Inferred Constraints |
| :--- | :--- | :--- |
| `vehiculos` | `id_vehiculo`, `id_usuario`, `marca`, `modelo`, `año`, `tipo_suspension` | `id_vehiculo` *(inferred PK)*; `id_usuario` *(logical ref → `usuarios`)*; queries scoped by `id_usuario` |
| `viajes` | `id_viaje`, `id_usuario`, `id_vehiculo`, `inicio_timestamp`, `fin_timestamp`, `distancia_km` | `id_viaje` *(inferred PK)*; `id_usuario` *(logical ref → `usuarios`)*, `id_vehiculo` *(logical ref → `vehiculos`, joined in queries)*; active trip defined by `fin_timestamp IS NULL` |
| `estadisticas_viaje` | `id_viaje`, `baches_detectados`, `baches_evitados`, `alertas_emitidas` | `id_viaje` *(logical ref → `viajes`, joined in queries)*; created on `POST /api/viajes` and incremented on anomaly detection |
| `estadisticas_usuario` | `id_usuario`, `total_viajes`, `total_baches`, `total_evitas`, `dinero_ahorrado_estimado` | `ON CONFLICT (id_usuario) DO UPDATE` in `anomalias.routes.js` and `viajes.routes.js` requires a `UNIQUE` or `PRIMARY KEY` index on `id_usuario` in PostgreSQL *(pending verification against real DDL)* |
| `estadisticas_por_tipo` | `id_usuario`, `id_tipo`, plus breakdown columns selected via `et.*` | `id_tipo` *(logical ref → `tipos_anomalia`, joined in `GET /api/users/profile`)* |

### 3. Geospatial Streets & Anomalies
| Table | Observed Columns (from SQL) | Notes & Inferred Constraints |
| :--- | :--- | :--- |
| `tipos_superficie` | `id_tipo`, `nombre` | `id_tipo` *(inferred PK)*; seeded by `seed-tipos-superficie.js`: `Asfalto`, `Concreto`, `Adoquín`, `Terracería`, `Grava`, `Empedrado`, `Desconocido` |
| `calles` | `id_calle`, `nombre`, `tipo_superficie`, `geometria` | `id_calle` *(inferred PK)*; `tipo_superficie` *(logical ref → `tipos_superficie`, joined in queries)*; populated for Tijuana & Tecate via Overpass API (`import-calles.js`) |
| `estado_calle` | `id_calle`, `indice_calidad`, `fecha_actualizacion` | `id_calle` *(logical ref → `calles`, queried via `LEFT JOIN LATERAL ... ORDER BY fecha_actualizacion DESC LIMIT 1`)*; initialized to `100` by `import-calles.js`; appended by `POST /api/calles/:id/recalcular` |
| `tipos_anomalia` | `id_tipo`, `nombre` | `id_tipo` *(inferred PK)*; joined by `anomalias`, `alertas`, and `users` queries |
| `anomalias` | `id_anomalia`, `id_tipo`, `id_calle`, `origen`, `confianza`, `estado`, `latitud`, `longitud`, plus columns returned by `a.*` | `id_anomalia` *(inferred PK)*; `id_tipo` *(logical ref → `tipos_anomalia`)*, `id_calle` *(logical ref → `calles`)*; observed values: `origen` (`'sensor'` \| `'manual'`), `confianza` (`0–100`), `estado` (`'reportado'` \| `'confirmado'` \| `'resuelto'`) |
| `historial_anomalia` | `id_anomalia`, `accion`, `id_usuario`, `fecha` | `id_anomalia` *(logical ref → `anomalias`)*, `id_usuario` *(logical ref → `usuarios`)*; observed `accion` values: `'creacion'`, `'validacion'`, `'resolucion'` |
| `alertas_voz` | `id_anomalia`, `mensaje`, `distancia_metros` | `id_anomalia` *(logical ref → `anomalias`)*; inserted by `POST /api/alertas/log` |

### 4. Gamification
| Table | Observed Columns (from SQL) | Notes & Inferred Constraints |
| :--- | :--- | :--- |
| `logros` | `id_logro`, `nombre`, `descripcion`, `puntos` | `id_logro` *(inferred PK)*; expected names in `check-badges`: `Primer Impacto`, `Explorador`, `Guardián Vial`, `Leyenda`, `Validador`, `Colaborador` |
| `logros_usuario` | `id`, `id_usuario`, `id_logro`, `fecha` | `id` *(inferred PK)*; `id_usuario` and `id_logro` *(logical refs joined in `/badges` and `/ranking`)* |

---

## Verified Index & Geospatial Operations

- **Verified Spatial GiST Index** (explicitly created in `backend/scripts/import-calles.js`):
  ```sql
  CREATE INDEX IF NOT EXISTS idx_calles_geometria
  ON calles USING GIST (geometria);
  ```
- **Other Indexes:** Any B-tree, primary-key, or unique indexes (aside from the conflict target on `estadisticas_usuario(id_usuario)`) are **unverified** without the PostgreSQL DDL.
- **PostGIS Functions Used Across Routes & Scripts:**
  - `ST_MakePoint(lng, lat)` + `ST_SetSRID(..., 4326)` + `::geography`
  - `ST_DWithin(geomA::geography, geomB::geography, meters)` — 10 m anomaly deduplication and 200 m / 500 m proximity alerts
  - `ST_Distance(geomA::geography, geomB::geography)` — exact distance in meters
  - `ORDER BY geometria <-> point` — GiST-accelerated 2D KNN nearest-street lookup
  - `c.geometria && ST_MakeEnvelope(west, south, east, north, 4326)` — GiST bounding-box intersection for map viewports
  - `ST_Simplify(c.geometria, tolerance)` + `ST_AsGeoJSON(...)` — zoom-adaptive polyline simplification
  - `ST_GeomFromEWKT('SRID=4326;LINESTRING(...)')` — Overpass OSM geometry insertion

---

## Reproducibility & Pending Migrations

Because no base PostgreSQL DDL initialization file is currently checked into the repository, database setup today cannot be reproduced automatically from scratch without manually provisioning the tables above (or importing an exported Supabase schema).

### Proposed SQL Migration (`database/migrations/001_password_reset_jti.sql`)

To persistently bind temporary password recovery authorization tokens (`jti`) and capped expiration timestamps (`LEAST(expires_at, NOW() + 10m)`) to the exact verified OTP row without assuming unverified primary-key or foreign-key constraints, apply the following non-destructive migration against PostgreSQL before running the recovery endpoints:

```sql
ALTER TABLE IF EXISTS password_resets
  ADD COLUMN IF NOT EXISTS reset_jti VARCHAR(64),
  ADD COLUMN IF NOT EXISTS reset_token_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_password_resets_user_active_jti
  ON password_resets (id_usuario, reset_jti)
  WHERE used = FALSE;
```

*(Note: this migration is versioned in the repository and has **not** been executed against remote Supabase. Additionally, `POST /auth/verify-code` selects and updates the active row inside a single PostgreSQL `WITH target AS (... FOR UPDATE) UPDATE ... FROM target WHERE pr.ctid = target.ctid` CTE to avoid JavaScript `Date` millisecond truncation of `created_at`; live execution against PostgreSQL remains pending verification.)*

Once tables and the migration exist, populate surface types and OSM streets via:

```bash
node backend/scripts/seed-tipos-superficie.js
node backend/scripts/import-calles.js
```

Adding a sanitized `database/schema.sql` and Docker Compose (`postgis/postgis`) setup is tracked in [ROADMAP.md](ROADMAP.md).

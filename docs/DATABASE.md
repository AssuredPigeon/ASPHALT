# Database Architecture (PostgreSQL + PostGIS)

## Schema Provenance & Transparency

No PostgreSQL DDL migration or `.sql` dump exists inside the GitHub repository or local project backups (only an early MariaDB/MySQL prototype dump, `asphalt_base.sql`, exists outside the repo and does not match the live PostgreSQL queries).

Accordingly, every table, column, and spatial operation documented below is **verified directly from SQL queries in `backend/routes/*.js`, `backend/middleware/*.js`, and `backend/scripts/*.js`**. Column data types and constraints marked *(inferred)* are deduced from their SQL usage and JavaScript parameter types until a structural `pg_dump --schema-only` export is available.

---

## Database Engine & Extensions

- **Engine:** PostgreSQL (hosted on Supabase during development).
- **Driver:** `pg` (`Pool` in `backend/db.js`, using `DATABASE_URL` and `ssl: { rejectUnauthorized: false }`).
- **Required Extension:** **PostGIS** (`CREATE EXTENSION IF NOT EXISTS postgis;`).
- **Spatial Reference System:** WGS 84 (`SRID 4326`), using both `geometry(LineString, 4326)` for street geometries and `::geography` casts for accurate meter-based distance checks.

---

## Verified Tables & Columns

### 1. Authentication & Users
| Table | Verified Columns (from SQL) | Notes / Inferred Types |
| :--- | :--- | :--- |
| `usuarios` | `id_usuario` (PK, serial), `email` (unique), `password_hash` (nullable for OAuth), `nombre`, `username` (unique nullable), `nivel` (int), `puntos` (int), `fecha_registro` (timestamp), `avatar_url` (text nullable) | `premiumMiddleware` checks `nivel >= 2` |
| `refresh_tokens` | `token`, `id_usuario` (FK → `usuarios`), `expires_at` (timestamp), `revoked` (boolean, default `FALSE`) | Used in `/auth/login`, `/auth/google`, `/auth/refresh`, `/auth/logout` |
| `password_resets` | `id_usuario` (FK → `usuarios`), `code` (varchar 6), `expires_at` (timestamp), `used` (boolean, default `FALSE`), `created_at` (timestamp) | Used in `/auth/forgot-password`, `/verify-code`, `/reset-password` |
| `usuarios_auth_providers` | `id_usuario` (FK → `usuarios`), `provider` (`'google'`), `provider_user_id` | Links OAuth `sub` IDs to `usuarios` |

### 2. Vehicles, Trips & Statistics
| Table | Verified Columns (from SQL) | Notes |
| :--- | :--- | :--- |
| `vehiculos` | `id_vehiculo` (PK), `id_usuario` (FK → `usuarios`), `marca`, `modelo`, `año`, `tipo_suspension` | CRUD scoped to `id_usuario` |
| `viajes` | `id_viaje` (PK), `id_usuario` (FK → `usuarios`), `id_vehiculo` (FK → `vehiculos`), `inicio_timestamp`, `fin_timestamp` (nullable), `distancia_km` | Active trip defined by `fin_timestamp IS NULL` |
| `estadisticas_viaje` | `id_viaje` (FK → `viajes`), `baches_detectados`, `baches_evitados`, `alertas_emitidas` | Created on `POST /api/viajes`; incremented on anomaly detection |
| `estadisticas_usuario` | `id_usuario` (PK/unique FK → `usuarios`), `total_viajes`, `total_baches`, `total_evitas`, `dinero_ahorrado_estimado` | Upserted on `POST /api/anomalias` and `/bulk` |
| `estadisticas_por_tipo` | `id_usuario` (FK), `id_tipo` (FK → `tipos_anomalia`), plus breakdown metrics | Queried in `GET /api/users/profile` |

### 3. Geospatial Streets & Anomalies
| Table | Verified Columns (from SQL) | Notes |
| :--- | :--- | :--- |
| `tipos_superficie` | `id_tipo` (PK), `nombre` (unique) | Seeded by `seed-tipos-superficie.js`: `Asfalto`, `Concreto`, `Adoquín`, `Terracería`, `Grava`, `Empedrado`, `Desconocido` |
| `calles` | `id_calle` (PK), `nombre`, `tipo_superficie` (FK → `tipos_superficie`), `geometria` (`geometry(LineString, 4326)`) | Populated for Tijuana & Tecate via Overpass API (`import-calles.js`) |
| `estado_calle` | `id_calle` (FK → `calles`), `indice_calidad` (`0–100`), `fecha_actualizacion` (timestamp) | Initialized to `100` by `import-calles.js`; appended by `POST /api/calles/:id/recalcular` |
| `tipos_anomalia` | `id_tipo` (PK), `nombre` | Referenced by `anomalias`, `alertas`, `users` |
| `anomalias` | `id_anomalia` (PK), `id_tipo` (FK), `id_calle` (FK → `calles`), `origen` (`'sensor'` \| `'manual'`), `confianza` (`0–100`), `estado` (`'reportado'` \| `'confirmado'` \| `'resuelto'`), `latitud`, `longitud`, `fecha_creacion` *(inferred)* | Spatial points constructed via `ST_SetSRID(ST_MakePoint(longitud, latitud), 4326)` |
| `historial_anomalia` | `id_anomalia` (FK), `accion` (`'creacion'` \| `'validacion'` \| `'resolucion'`), `id_usuario` (FK), `fecha` (timestamp) | Audit trail used for consensus (`>= 3` `'validacion'`) and gamification counts |
| `alertas_voz` | `id_anomalia` (FK → `anomalias`), `mensaje`, `distancia_metros` | Inserted by `POST /api/alertas/log` |

### 4. Gamification
| Table | Verified Columns (from SQL) | Notes |
| :--- | :--- | :--- |
| `logros` | `id_logro` (PK), `nombre`, `descripcion`, `puntos` | Expected names in `check-badges`: `Primer Impacto`, `Explorador`, `Guardián Vial`, `Leyenda`, `Validador`, `Colaborador` |
| `logros_usuario` | `id` (PK), `id_usuario` (FK), `id_logro` (FK), `fecha` (timestamp) | Tracks unlocked achievements per user |

---

## Verified Indexes & Geospatial Operations

- **Spatial GiST Index (Explicitly created in `import-calles.js`):**
  ```sql
  CREATE INDEX IF NOT EXISTS idx_calles_geometria
  ON calles USING GIST (geometria);
  ```
- **PostGIS Functions Used Across Routes & Scripts:**
  - `ST_MakePoint(lng, lat)` + `ST_SetSRID(..., 4326)` + `::geography`
  - `ST_DWithin(geomA::geography, geomB::geography, meters)` — 10 m anomaly deduplication and 200 m / 500 m proximity alerts
  - `ST_Distance(geomA::geography, geomB::geography)` — exact distance in meters
  - `ORDER BY geometria <-> point` — GiST-accelerated 2D KNN nearest-street lookup
  - `c.geometria && ST_MakeEnvelope(west, south, east, north, 4326)` — GiST bounding-box intersection for map viewports
  - `ST_Simplify(c.geometria, tolerance)` + `ST_AsGeoJSON(...)` — zoom-adaptive polyline simplification
  - `ST_GeomFromEWKT('SRID=4326;LINESTRING(...)')` — Overpass OSM geometry insertion

---

## Reproducibility Status

Because no PostgreSQL DDL initialization file is currently checked into the repository, database setup today requires:
1. Provisioning a PostgreSQL + PostGIS database.
2. Creating the tables above (or importing an exported Supabase schema).
3. Running the included CLI scripts in order:
   ```bash
   node backend/scripts/seed-tipos-superficie.js
   node backend/scripts/import-calles.js
   ```
Adding a sanitized `database/schema.sql` and Docker Compose (`postgis/postgis`) setup is tracked in [ROADMAP.md](ROADMAP.md).

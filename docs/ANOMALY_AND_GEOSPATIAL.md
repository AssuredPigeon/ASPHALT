# Anomaly Detection & Geospatial Processing

This document provides a technical deep dive into how Vialix acquires smartphone sensor signals, filters road anomalies, prevents geospatial duplicates, tracks detection confidence, computes street quality scores, and renders geographic visualizations.

> **Algorithm Classification:** All algorithms currently implemented in Vialix are **signal-processing filters (1D Kalman baseline)**, **deterministic threshold heuristics**, and **rule-based PostGIS spatial operations**. There is **no trained Machine Learning or Deep Learning model** in the codebase today; ML-based classification remains a planned enhancement in [ROADMAP.md](ROADMAP.md).

---

## 1. Pipeline Integration Overview

| Stage | Implementation Location | Status |
| :--- | :--- | :--- |
| Accelerometer acquisition & 1D Kalman baseline | `components/Sensor/SensorModule.tsx` | **Implemented but not integrated** (UI only) |
| Acoustic dBFS surface classification | `components/Sensor/AcousticSensor.tsx` | **Implemented but not integrated** (UI only) |
| Individual & bulk anomaly ingestion (`POST /api/anomalias`, `/bulk`) | `backend/routes/anomalias.routes.js` | **Implemented but not integrated** (Backend ready) |
| 10 m PostGIS deduplication, KNN street snapping & consensus | `backend/routes/anomalias.routes.js` | **Implemented but not integrated** (Backend ready) |
| Street quality recalculation (`POST /api/calles/:id/recalcular`) | `backend/routes/calles.routes.js` | **Implemented but not integrated** (Backend ready) |
| Proximity voice/alert check (`GET /api/alertas/check`) | `backend/routes/alertas.routes.js` | **Implemented but not integrated** (Backend ready) |
| Street quality heatmap (`GET /api/calles/viewport`) | `calles.routes.js` + `AsphaltMap.tsx` + `StreetQualityLayer.tsx` | **Implemented and integrated** |
| OSM street geometry ingestion (`import-calles.js`) | `backend/scripts/import-calles.js` | **Implemented and integrated** (CLI script) |

---

## 2. Accelerometer Signal Acquisition & 1D Kalman Filter

Implemented in `components/Sensor/SensorModule.tsx`:

### 2.1 Sensor Sampling & GPS Speed Gating
- **Accelerometer rate:** `Accelerometer.setUpdateInterval(100)` → **10 Hz** (`100 ms` per sample).
- **GPS velocity:** Received from `expo-location` (`watchPositionAsync` with `Accuracy.BestForNavigation`, `timeInterval: 1000 ms`, `distanceInterval: 1 m`). Raw speed in $\text{m/s}$ is converted to $\text{km/h}$:
  $$v_{\text{km/h}} = \begin{cases} v_{\text{m/s}} \times 3.6 & \text{if } v_{\text{m/s}} \ge 0 \\ 0 & \text{otherwise} \end{cases}$$
- **Motion gate:** Events are only evaluated when `velocidadRef.current > 5` ($\text{km/h}$) to prevent false positives from handling the phone while parked or stopped at traffic lights. (Note: `SensorModule` stores `severidadRef` and `velocidadRef` via React `useRef` because the accelerometer listener closes over initial state on mount.)

### 2.2 Total Acceleration Magnitude
Because smartphones may be mounted in any orientation, `SensorModule` computes the Euclidean norm (in units of $G$) of the 3-axis vector $(x, y, z)$:

$$a_k = \sqrt{x_k^2 + y_k^2 + z_k^2}$$

At rest or on smooth pavement, $a_k \approx 1.0\text{ G}$ due to Earth's gravity.

### 2.3 1D Kalman Baseline Filter
Instead of subtracting a fixed `1.0 G` constant (which can drift with device calibration bias or sustained road slope), `SensorModule` maintains a slow-adapting scalar Kalman filter (`kalmanBaseline`) initialized at:
- Process noise variance: $Q = 0.005$
- Measurement noise variance: $R = 1.5$
- Initial error covariance: $P_0 = 1.0$
- Initial state estimate: $\hat{X}_0 = 1.0\text{ G}$

At each accelerometer sample $k$ with measurement $z_k = a_k$:

1. **Time Update (Predict):**
   $$P_k^- = P_{k-1} + Q$$
2. **Kalman Gain:**
   $$K_k = \frac{P_k^-}{P_k^- + R}$$
3. **Measurement Update:**
   $$\hat{X}_k = \hat{X}_{k-1} + K_k (z_k - \hat{X}_{k-1})$$
   $$P_k = (1 - K_k) P_k^-$$
4. **Positive Anomaly Residual:**
   $$\Delta_k = \max(0,\; a_k - \hat{X}_k)$$

Because $Q \ll R$ ($0.005$ vs $1.5$), the steady-state Kalman gain stays small ($K \approx 0.056$), meaning $\hat{X}_k$ adapts slowly to gradual bias/slope changes while **ignoring sharp transient spikes** caused by potholes or speed bumps.

### 2.4 Worked Numeric Example
Suppose the baseline is steady at $\hat{X}_{k-1} = 1.02\text{ G}$ with $P_{k-1} = 0.086$, and the vehicle hits a pothole producing $a_k = 1.80\text{ G}$ while traveling at $35\text{ km/h}$:

1. $P_k^- = 0.086 + 0.005 = 0.091$
2. $K_k = \frac{0.091}{0.091 + 1.5} \approx 0.0572$
3. $\hat{X}_k = 1.02 + 0.0572 \times (1.80 - 1.02) \approx 1.0646\text{ G}$
4. $\Delta_k = \max(0,\; 1.80 - 1.0646) = 0.7354\text{ G}$

Since $v > 5\text{ km/h}$ and $0.45 < 0.7354 \le 0.85$, the event is classified as **`Moderado`** (`sensor.pothole`).

### 2.5 Severity Thresholds & Holdoff Timer
| Residual $\Delta_k$ (G) | Severity (`Severidad`) | Translation Key | UI Indicator Color |
| :---: | :--- | :--- | :--- |
| $\Delta_k \le 0.20$ | `Ninguna` | `sensor.scanning` | `textSecondary` (after 1500 ms holdoff) |
| $0.20 < \Delta_k \le 0.45$ | `Leve` | `sensor.irregularity` | `success` (green) |
| $0.45 < \Delta_k \le 0.85$ | `Moderado` | `sensor.pothole` | `warning` (amber/orange) |
| $\Delta_k > 0.85$ | `Severo` | `sensor.critical` | `error` (red) |

When $\Delta_k$ drops back to $\le 0.20\text{ G}$, a `1500 ms` timeout prevents UI flicker before resetting status to `scanning` (`Ninguna`).

---

## 3. Acoustic Surface Classification Heuristic

Implemented in `components/Sensor/AcousticSensor.tsx` (active only when `drivingMode === true`):
- Uses `expo-av` (`Audio.RecordingOptionsPresets.HIGH_QUALITY`) with metering callbacks every `100 ms`.
- Reads `status.metering` (in dBFS, defaulting to `-160` when stopped) and classifies rolling tire/cabin noise with deterministic thresholds:

| Metering Range (dBFS) | Surface Class (`SurfaceKey`) | UI Color |
| :---: | :--- | :--- |
| $\text{dB} \le -80$ | `no_signal` | `textSecondary` |
| $-80 < \text{dB} \le -55$ | `smooth_pavement` | `success` |
| $-55 < \text{dB} \le -35$ | `regular_asphalt` | `primary` |
| $-35 < \text{dB} \le -20$ | `rough_surface` | `warning` |
| $\text{dB} > -20$ | `uneven_terrain` | `error` |

> **Design Note:** `AcousticSensor` currently serves as real-time driver feedback only; its output is not fused mathematically with `SensorModule` or persisted to the backend.

---

## 4. Backend Anomaly Registration, Deduplication & Consensus

Implemented in `backend/routes/anomalias.routes.js` (requires JWT via `authMiddleware`).

### 4.1 Geospatial Deduplication (10-Meter Radius)
When `POST /api/anomalias` receives `{ latitud, longitud, id_tipo, severidad, id_viaje }`, it validates finite geographic coordinates (`-90 <= latitud <= 90`, `-180 <= longitud <= 180`, positive integer `id_tipo`) and queries PostGIS inside a PostgreSQL transaction using `geography` spheroidal meters on SRID 4326 with `FOR UPDATE`:

```sql
SELECT * FROM anomalias
WHERE ST_DWithin(
  ST_SetSRID(ST_MakePoint(longitud, latitud), 4326)::geography,
  ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography,
  10
)
AND id_tipo = $3
AND estado != 'resuelto'
LIMIT 1
FOR UPDATE;
```

- **If a match exists within 10 m** (same `id_tipo`, not `resuelto`):
  - No new row is inserted into `anomalias`.
  - If the same `id_usuario` already created or previously validated that anomaly (`historial_anomalia`), confidence is **not** incremented and no duplicate `'validacion'` row is written.
  - Otherwise, confidence increases: $\text{confianza}_{\text{new}} = \min(\text{confianza}_{\text{old}} + 5,\; 100)$, and an audit row is added to `historial_anomalia` with `accion = 'validacion'`.
  - Consensus counts `COUNT(DISTINCT h.id_usuario)` excluding creators (`NOT EXISTS` with `accion = 'creacion'`); if `total >= 3` and `estado === 'reportado'`, `anomalias.estado` is promoted to `'confirmado'`.
- **If no match exists within 10 m**:
  - A new anomaly row is created with `origen = 'sensor'` and `estado = 'reportado'`.

### 4.2 Confidence Initialization & Lifecycle
| Source / Endpoint | Initial Confidence | Increment Rule | Maximum | Confirmation Rule |
| :--- | :---: | :---: | :---: | :--- |
| `POST /api/anomalias` (`severidad = "severo"`) | `60` | `+5` per distinct validator | `100` | `>= 3` distinct non-creator `'validacion'` rows → `'confirmado'` |
| `POST /api/anomalias` (`severidad = "moderado"`) | `45` | `+5` per distinct validator | `100` | `>= 3` distinct non-creator `'validacion'` rows → `'confirmado'` |
| `POST /api/anomalias` (other / omitted `severidad`) | `30` | `+5` per distinct validator | `100` | `>= 3` distinct non-creator `'validacion'` rows → `'confirmado'` |
| `POST /api/anomalias/report` (manual report) | `40` | `+5` per distinct validator | `100` | `>= 3` distinct non-creator `'validacion'` rows → `'confirmado'` |

### 4.3 Street Snapping (PostGIS KNN)
New detections (via `POST /`, `POST /bulk`, and `POST /report`) are automatically linked to the closest street in `calles` using PostGIS 2D bounding-box KNN distance operator `<->`:

```sql
SELECT id_calle FROM calles
WHERE geometria IS NOT NULL
ORDER BY geometria <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)
LIMIT 1;
```

If `calles` has no geometries loaded, `id_calle` falls back to `1`.

### 4.4 Batch / Offline Sync (`POST /api/anomalias/bulk`)
Accepts `{ detecciones: [...], id_viaje }` inside a PostgreSQL transaction using per-item `SAVEPOINT det_item` isolation so an invalid or failing item does not abort valid items:
1. Validates numeric coordinate ranges and `id_tipo`, counting invalid items in `resultados.errores`.
2. Calls the same shared `processDetectedAnomaly` pipeline (`10 m` `ST_DWithin` check with `FOR UPDATE`, creator/repeat exclusion, `+5` confidence up to `100`, `>= 3` distinct-user promotion to `'confirmado'`).
3. Counts new insertions (`resultados.nuevas`), valid confirmations (`resultados.validadas`), skipped creator/repeat hits (`resultados.omitidas`), and errors (`resultados.errores`).
4. When `resultados.nuevas > 0`, `estadisticas_usuario.total_baches` is incremented once in batch, and the response includes `tiempo_ms`.

---

## 5. Street Quality Index & Proximity Queries

### 5.1 Street Quality Index (`POST /api/calles/:id/recalcular`)
Implemented in `backend/routes/calles.routes.js`:
1. Counts active anomalies linked to `id_calle`:
   $$N_{\text{active}} = \text{COUNT}(*)\text{ from } \texttt{anomalias} \text{ where } \texttt{id\_calle} = id \land \texttt{estado} \ne \text{'resuelto'}$$
2. Computes a clamped linear penalty score in $[0, 100]$:
   $$I_{\text{calidad}} = \max\!\big(0,\; \min(100,\; 100 - 10 \cdot N_{\text{active}})\big)$$
   - `0` active anomalies → `100`
   - `5` active anomalies → `50`
   - `>= 10` active anomalies → `0`
3. Inserts a new snapshot row into `estado_calle (id_calle, indice_calidad)`. (The query also fetches `AVG(confianza)`, though the current formula uses only `total`.)

### 5.2 Proximity Alerts (`GET /api/alertas/check` & `GET /api/anomalias/nearby`)
- **`GET /api/anomalias/nearby`**: Returns `'reportado'` and `'confirmado'` anomalies within `radio` meters (default `200 m`), ordered by `ST_Distance` ascending.
- **`GET /api/alertas/check`**: Protected by `premiumMiddleware` (`nivel >= 2` sets `isPremium = true`). Queries only `'confirmado'` anomalies with `confianza >= 50` within:
  - **`200 m`** for standard users (`nivel < 2`)
  - **`500 m`** for premium users (`nivel >= 2`)
  Returns up to `10` formatted alerts (`"<tipo_nombre> a <distancia> metros"`).

---

## 6. Geographic Visualization & Street Heatmap

The street quality heatmap is **implemented and integrated** end-to-end:

1. **Data Ingestion (`backend/scripts/import-calles.js`):** Queries OSM Overpass API (`way["highway"]["name"]`) for Tijuana and Tecate bounding boxes, maps OSM `surface` tags (`asphalt`, `concrete`, `paving_stones`, `unpaved`, `gravel`, etc.) to `tipos_superficie`, inserts `SRID=4326;LINESTRING(...)` into `calles`, creates an initial `estado_calle` score of `100`, and ensures a `GIST` index (`idx_calles_geometria`).
2. **Adaptive Viewport Streaming (`AsphaltMap.tsx` → `GET /api/calles/viewport`):**
   - If `latitudeDelta > 0.04`, the map clears streets to avoid rendering overload at city-wide zoom.
   - Otherwise, `onRegionChangeComplete` triggers a `300 ms` debounced fetch keyed in an in-memory `Map` cache by `lat.toFixed(3),lon.toFixed(3),delta.toFixed(3)`.
   - Adaptive payload sizing:
     - `latitudeDelta > 0.05`: `simplify = 0.001`, `limit = 150`
     - `latitudeDelta > 0.02`: `simplify = 0.0005`, `limit = 200`
     - Closer zoom: `simplify = 0` (no `ST_Simplify`), `limit = 300`
   - Backend filters bounding boxes using the GiST-accelerated operator `c.geometria && ST_MakeEnvelope(west, south, east, north, 4326)` and serializes geometry via `ST_AsGeoJSON(...)`.
3. **3-Layer Glow Rendering (`StreetQualityLayer.tsx`):** Renders each street segment as three stacked `react-native-maps` `<Polyline>` layers (`outer`, `mid`, `core`) unless `compact` is enabled:

| Quality Tier | Score Range | Core Stroke Color | Visual Meaning |
| :--- | :---: | :--- | :--- |
| **Bueno** | `76–100` | `rgba(50, 220, 90, 0.72–0.82)` | Green |
| **Regular** | `51–75` | `rgba(245, 205, 30, 0.82)` | Yellow |
| **Malo** | `26–50` | `rgba(255, 150, 50, 0.88)` | Orange |
| **Crítico** | `0–25` | `rgba(255, 90, 90, 0.95)` | Red |

---

## 7. Known Technical Limitations in Current Pipeline

- **Orientation & Speed Sensitivity:** Magnitude $\sqrt{x^2+y^2+z^2}$ is orientation-invariant, which is practical for arbitrary mounts, but cannot distinguish vertical potholes from longitudinal braking/acceleration jolts without gyroscope/gravity-axis projection.
- **Disconnection from Persistence:** `SensorModule` and `AcousticSensor` do not emit callbacks or store offline buffers to call `POST /api/anomalias` or `/bulk`.
- **Concurrent Initial-Insert Race:** While `FOR UPDATE` serializes updates on an existing nearby anomaly, PostgreSQL `READ COMMITTED` transactions without a spatial exclusion constraint cannot guarantee by themselves that two simultaneous initial inserts within `10 m` at the same millisecond will not insert two nearby rows.
- **Linear Quality Decay:** $100 - 10 \cdot N_{\text{active}}$ treats all anomaly types and severities equally and drops to `0` at 10 anomalies regardless of street length.

# System Architecture

This document describes the verified runtime architecture, component boundaries, and core execution flows of **Vialix (`ASPHALT`)** based directly on the repository codebase.

---

## 1. High-Level System Architecture

Vialix follows a **3-tier client–server–spatial-database architecture** supplemented by external OpenStreetMap, OAuth, SMTP, and Supabase Storage services. During development and demonstrations, the Express API runs locally on the developer's machine while connecting to a managed PostgreSQL + PostGIS instance on Supabase.

```mermaid
flowchart TB
    subgraph Client["Mobile App (Expo SDK 54 / React Native 0.81 / TypeScript)"]
        Router["Expo Router (app/_layout.tsx)"]
        Contexts["Context Providers (Theme, Auth, DrivingMode, MapSettings, AppSettings)"]
        MapUI["Map & Navigation (AsphaltMap, StreetQualityLayer, DrivingOverlay)"]
        SensorUI["Sensor Pipeline (SensorManager, SensorModule, AcousticSensor)"]
        ProfileUI["Auth & Profile Screens (Login, Register, Profile, EditProfile)"]
        ApiClient["Axios Client (services/api.ts + authStorage.ts)"]
    end

    subgraph External["External APIs & Cloud Services"]
        Nominatim["OSM Nominatim (Search & Reverse Geocode)"]
        OSRM["OSRM Public Router (Driving Polyline)"]
        Overpass["OSM Overpass API (Offline CLI Import)"]
        GoogleOAuth["Google OAuth 2.0"]
        GmailSMTP["Gmail SMTP (Nodemailer OTP)"]
        SupaStorage["Supabase Storage (avatars bucket)"]
    end

    subgraph Server["Backend API (Node.js / Express 5.2.1 - Local Runtime)"]
        ExpressApp["backend/index.js"]
        MW["authMiddleware (JWT) & premiumMiddleware (nivel >= 2)"]
        AuthR["/auth (auth.routes.js)"]
        DataR["/api/* (vehiculos, viajes, anomalias, users, gamificacion, calles, alertas)"]
        CliScripts["CLI Scripts (seed-tipos-superficie, import-calles, benchmark-calles)"]
    end

    subgraph Database["PostgreSQL + PostGIS (Supabase)"]
        PG[("Relational Tables + SRID 4326 LINESTRING Geometries + GiST Index")]
    end

    Router --> Contexts
    Contexts --> MapUI
    Contexts --> SensorUI
    Contexts --> ProfileUI
    ProfileUI -->|"Avatar upload"| SupaStorage
    ProfileUI --> ApiClient
    MapUI --> ApiClient
    MapUI -->|"Place search & road name"| Nominatim
    MapUI -->|"Route geometry"| OSRM
    SensorUI -.->|"Pending integration (currently UI-only)"| ApiClient

    ApiClient -->|"REST JSON + Bearer JWT"| ExpressApp
    ExpressApp --> AuthR
    ExpressApp --> MW --> DataR
    AuthR -->|"Verify id_token"| GoogleOAuth
    AuthR -->|"Send 6-digit code"| GmailSMTP
    AuthR --> PG
    DataR --> PG
    Overpass -->|"Street geometry ingestion"| CliScripts --> PG
```

---

## 2. Mobile, Backend, and Database Communication

This sequence summarizes how live requests flow between the React Native client, Express middleware, and PostgreSQL/PostGIS, distinguishing active integrations from backend-ready paths.

```mermaid
sequenceDiagram
    autonumber
    participant App as Mobile App (Axios)
    participant API as Express 5 Server
    participant MW as authMiddleware
    participant DB as PostgreSQL + PostGIS

    Note over App,DB: Active Integrated Flow — Map Heatmap
    App->>API: GET /api/calles/viewport?south=...&north=...&west=...&east=...
    API->>MW: Verify Bearer JWT
    MW-->>API: req.user = { id_usuario, email }
    API->>DB: SELECT calles + estado_calle WHERE geometria && ST_MakeEnvelope(...)
    DB-->>API: GeoJSON LINESTRING rows
    API-->>App: 200 OK { calles, total }

    Note over App,DB: Active Integrated Flow — Token Refresh on 401
    App->>API: Any protected request with expired accessToken
    API-->>App: 401 Invalid token
    App->>API: POST /auth/refresh { refreshToken }
    API->>DB: SELECT refresh_tokens WHERE token=$1 AND revoked=FALSE
    DB-->>API: Valid non-expired token + user
    API-->>App: 200 OK { accessToken }
    App->>API: Retry original request with new Bearer accessToken

    Note over App,DB: Backend-Ready Flow — Sensor Anomaly Ingestion (Pending Client Wiring)
    App-->>API: POST /api/anomalias { latitud, longitud, id_tipo, severidad, id_viaje }
    API->>DB: ST_DWithin(10m) duplicate check / <-> nearest street / INSERT or UPDATE
    DB-->>API: Created or validated anomaly
    API-->>App: 201 Created or 200 Validated
```

---

## 3. Authentication & Session Lifecycle

Vialix supports email/password registration and login, 6-digit email OTP password recovery, JWT refresh, and backend Google ID token verification.

```mermaid
flowchart TD
    Start(["App Launch (app/_layout.tsx)"]) --> Splash["SplashScreen Animation"]
    Splash --> CheckToken{"accessToken in AsyncStorage?"}
    CheckToken -- No --> LoginScreen["Login / Register / Guest"]
    CheckToken -- Yes --> AuthMe["GET /auth/me via Axios"]
    AuthMe -- "200 OK" --> MainTabs["Main App /(tabs)"]
    AuthMe -- "401 Expired" --> Refresh["Axios Interceptor: POST /auth/refresh"]
    Refresh -- "200 OK (new accessToken)" --> RetryMe["Retry GET /auth/me"] --> MainTabs
    Refresh -- "401/403 Invalid or Expired" --> ClearStorage["removeToken() & redirect /login"] --> LoginScreen

    LoginScreen -->|"Email + Password"| PostLogin["POST /auth/login (bcrypt.compare)"]
    PostLogin -- "200 OK" --> SaveTokens["Save accessToken & refreshToken"] --> MainTabs
    LoginScreen -->|"Guest Mode (No Backend Token)"| MainTabs

    LoginScreen -->|"Forgot Password"| Forgot["POST /auth/forgot-password (6-digit OTP via Gmail)"]
    Forgot --> Verify["POST /auth/verify-code (15-min expiry)"]
    Verify --> Reset["POST /auth/reset-password (bcrypt hash + mark code used)"]
    Reset --> LoginScreen
```

> **Known Experimental Gap:** In `app/(auth)/login.tsx`, the Google Sign-In handler checks `res.data.token`, whereas `POST /auth/google` returns `{ accessToken, refreshToken, user }`.

---

## 4. Trip Lifecycle (`DrivingModeContext` vs `/api/viajes`)

The mobile app implements a complete **Driving Mode UI** (`DrivingModeContext`), while the backend implements persistent **Trip & Vehicle tracking** (`/api/viajes`, `/api/vehiculos`). Currently, these two layers operate independently.

```mermaid
stateDiagram-v2
    [*] --> Idle: HomeScreen (isDriving = false)
    Idle --> SelectingDestination: User taps Start Driving Mode or Directions
    SelectingDestination --> DrivingActive: DrivingDestinationModal.onStart(lat, lon, name)

    state DrivingActive {
        [*] --> RoutingOSRM: Fetch polyline from OSRM
        RoutingOSRM --> TelemetryActive: SensorManager activates SensorModule + AcousticSensor
        TelemetryActive --> TelemetryActive: Update Haversine distance, bearing, ETA (40 km/h)
        TelemetryActive --> CloseOrRouteView: Toggle 3D pitch 75° vs full-route camera
    }

    DrivingActive --> Idle: User taps Stop (stopDriving clears destination)

    note right of DrivingActive
        Implemented but not integrated:
        Backend /api/viajes (POST /, PUT /:id/end, GET /active)
        exists in Express but is not called by DrivingModeContext.
    end note
```

---

## 5. On-Device Sensor Capture & Signal Processing

Both sensors run inside `SensorManager.tsx` when Driving Mode is active (`SensorModule.tsx` also mounts its accelerometer listener on mount in `SensorModule`, gated by `velocidad > 5 km/h`).

```mermaid
flowchart LR
    subgraph Accel["Accelerometer Pipeline (SensorModule.tsx)"]
        A1["Accelerometer @ 100 ms (10 Hz)"] --> A2["Magnitude: sqrt(x^2 + y^2 + z^2)"]
        A2 --> A3["1D Kalman Filter (Q=0.005, R=1.5, X0=1.0G)"]
        A3 --> A4["Positive Delta = max(0, rawForce - baseline)"]
        GPS["GPS Speed (expo-location) * 3.6 km/h"] --> Gate{"speed > 5 km/h?"}
        A4 --> Gate
        Gate -- No --> Hold["Ignore stationary noise"]
        Gate -- Yes --> Thresh{"Delta Thresholds"}
        Thresh -- "> 0.85 G" --> Sev["Severo (critical)"]
        Thresh -- "> 0.45 G" --> Mod["Moderado (pothole)"]
        Thresh -- "> 0.20 G" --> Lev["Leve (irregularity)"]
        Thresh -- "<= 0.20 G" --> Timer["Reset after 1500 ms holdoff"]
    end

    subgraph Acoustic["Acoustic Pipeline (AcousticSensor.tsx)"]
        M1["expo-av Audio Recording @ 100 ms"] --> M2["Read status.metering (dBFS)"]
        M2 --> M3{"dB Classification"}
        M3 -- "<= -80 dB" --> S0["no_signal"]
        M3 -- "-79.9 to -55 dB" --> S1["smooth_pavement"]
        M3 -- "-54.9 to -35 dB" --> S2["regular_asphalt"]
        M3 -- "-34.9 to -20 dB" --> S3["rough_surface"]
        M3 -- "> -20 dB" --> S4["uneven_terrain"]
    end
```

---

## 6. Anomaly Registration & Consensus Flow (`anomalias.routes.js`)

This diagram reflects the exact control flow implemented in `backend/routes/anomalias.routes.js` (`POST /api/anomalias`, `POST /api/anomalias/:id/validate`, `POST /api/anomalias/report`).

```mermaid
flowchart TD
    Req["POST /api/anomalias { latitud, longitud, id_tipo, severidad, id_viaje }"] --> Auth["authMiddleware (JWT)"]
    Auth --> Valid{"latitud, longitud, id_tipo present?"}
    Valid -- No --> E400["400 Bad Request"]
    Valid -- Yes --> SpatialDup["PostGIS: ST_DWithin(10m) AND id_tipo=$3 AND estado != 'resuelto'"]

    SpatialDup -- "Found existing anomaly" --> IncConf["nuevaConfianza = min(confianza + 5, 100)"]
    IncConf --> LogVal["INSERT historial_anomalia (accion = 'validacion')"]
    LogVal --> CountVal["COUNT(*) WHERE accion = 'validacion'"]
    CountVal --> Check3{"total >= 3 AND estado == 'reportado'?"}
    Check3 -- Yes --> Confirm["UPDATE anomalias SET estado = 'confirmado'"] --> R200["200 OK { nueva: false }"]
    Check3 -- No --> R200

    SpatialDup -- "No match within 10m" --> Nearest["PostGIS KNN: ORDER BY geometria <-> point LIMIT 1 (fallback id_calle=1)"]
    Nearest --> InitConf["Initial confidence: severo=60, moderado=45, else=30"]
    InitConf --> InsertAnom["INSERT anomalias (origen='sensor', estado='reportado')"]
    InsertAnom --> LogCreate["INSERT historial_anomalia (accion = 'creacion')"]
    LogCreate --> UpdateStats["Update estadisticas_viaje (if id_viaje) & UPSERT estadisticas_usuario"]
    UpdateStats --> R201["201 Created { nueva: true }"]
```

---

## 7. Geospatial Deduplication & Batch Sync (`POST /api/anomalias/bulk`)

When syncing buffered offline detections, `/api/anomalias/bulk` iterates sequentially over `detecciones[]`. Note how its behavior differs from `POST /` by omitting trip-stat increments on duplicates and omitting the `>= 3` confirmation promotion check.

```mermaid
flowchart TD
    BulkReq["POST /api/anomalias/bulk { detecciones[], id_viaje }"] --> CheckArr{"Non-empty array?"}
    CheckArr -- No --> B400["400 Bad Request"]
    CheckArr -- Yes --> Loop["For each det in detecciones"]
    Loop --> Fields{"latitud, longitud, id_tipo?"}
    Fields -- No --> ErrInc["resultados.errores++"] --> NextItem
    Fields -- Yes --> Dup10["ST_DWithin 10m AND id_tipo AND estado != 'resuelto'"]
    Dup10 -- "Match" --> UpdConf["confianza = min(+5, 100) + INSERT 'validacion'"]
    UpdConf --> ValInc["resultados.validadas++ (no >=3 confirmation check)"] --> NextItem
    Dup10 -- "No match" --> Snap["KNN <-> nearest street + INSERT 'reportado' + INSERT 'creacion'"]
    Snap --> TripUpd["If id_viaje: baches_detectados + 1"]
    TripUpd --> NewInc["resultados.nuevas++"] --> NextItem
    NextItem{"More items?"} -- Yes --> Loop
    NextItem -- No --> UserStats["UPSERT estadisticas_usuario.total_baches += nuevas"]
    UserStats --> B201["201 Created { nuevas, validadas, errores, total_procesadas, tiempo_ms }"]
```

---

## 8. Street Quality Heatmap Pipeline (End-to-End)

```mermaid
flowchart LR
    Overpass["OSM Overpass API (Tijuana & Tecate)"] -->|"backend/scripts/import-calles.js"| StreetsDB[("calles (LINESTRING 4326, GiST) + estado_calle (init 100)")]
    MapPan["User pans/zooms AsphaltMap (heatmapVisible=true)"] --> ZoomCheck{"latitudeDelta <= 0.04?"}
    ZoomCheck -- No --> Clear["Clear rendered polylines (avoid lag)"]
    ZoomCheck -- Yes --> Debounce["300 ms debounce + Region Cache check (lat,lon,delta toFixed(3))"]
    Debounce -- "Cache hit" --> Render
    Debounce -- "Cache miss" --> ViewportAPI["GET /api/calles/viewport?south&north&west&east&limit&simplify"]
    ViewportAPI --> PostGIS["ST_MakeEnvelope + optional ST_Simplify + ST_AsGeoJSON"]
    PostGIS --> ClientMerge["Deduplicate by id_calle in state"] --> Render["StreetQualityLayer.tsx (outer + mid + core Polylines by score tier)"]
```

---

## 9. Database Entity-Relationship Model

The diagram below models the entities and relationships **observed from backend SQL `JOIN`, `INSERT`, and lookup queries** (see [DATABASE.md](DATABASE.md)). Because the original PostgreSQL DDL is not currently versioned in the repository, physical `PRIMARY KEY`, `FOREIGN KEY`, and `UNIQUE` constraints remain inferred from query usage rather than verified directly against schema definitions.

```mermaid
erDiagram
    usuarios ||--o{ refresh_tokens : "issues"
    usuarios ||--o{ password_resets : "requests"
    usuarios ||--o{ usuarios_auth_providers : "links OAuth"
    usuarios ||--o{ vehiculos : "owns"
    usuarios ||--o{ viajes : "drives"
    usuarios ||--o| estadisticas_usuario : "summarizes"
    usuarios ||--o{ estadisticas_por_tipo : "tracks"
    usuarios ||--o{ logros_usuario : "earns"
    usuarios ||--o{ historial_anomalia : "performs"

    vehiculos ||--o{ viajes : "used in"
    viajes ||--o| estadisticas_viaje : "records"

    tipos_superficie ||--o{ calles : "classifies"
    calles ||--o{ estado_calle : "scores"
    calles ||--o{ anomalias : "hosts"

    tipos_anomalia ||--o{ anomalias : "categorizes"
    tipos_anomalia ||--o{ estadisticas_por_tipo : "breaks down"

    anomalias ||--o{ historial_anomalia : "audits"
    anomalias ||--o{ alertas_voz : "logs"

    logros ||--o{ logros_usuario : "awarded as"
```

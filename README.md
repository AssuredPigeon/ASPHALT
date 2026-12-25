# Vialix (`ASPHALT`)

**Collaborative Road Anomaly Detection & Street Quality Intelligence Platform**

[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2054-000020?logo=expo&logoColor=white)](https://expo.dev/)
[![React Native](https://img.shields.io/badge/React%20Native-0.81.5-61DAFB?logo=react&logoColor=black)](https://reactnative.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js & Express](https://img.shields.io/badge/Express-5.2-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![PostgreSQL + PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-336791?logo=postgresql&logoColor=white)](https://postgis.net/)
[![Status](https://img.shields.io/badge/Status-Active%20Prototype-amber)](#development-status)

> *"Roads don't warn you. Vialix does."*

Vialix (originally developed under the repository name **ASPHALT**) is a full-stack mobile and geospatial backend prototype designed to detect road surface anomalies (potholes, speed bumps, and pavement deterioration), deduplicate and validate reports collaboratively through spatial consensus, and visualize real-time street quality on an interactive map.

---

## Table of Contents

- [Problem & Objectives](#problem--objectives)
- [Development Status](#development-status)
- [Key Capabilities](#key-capabilities)
- [Tech Stack](#tech-stack)
- [System Architecture](#system-architecture)
- [Sensor Signal Processing & Geospatial Pipeline](#sensor-signal-processing--geospatial-pipeline)
- [REST API Overview](#rest-api-overview)
- [Database & Geospatial Storage](#database--geospatial-storage)
- [Screenshots](#screenshots)
- [Local Setup](#local-setup)
- [Known Limitations](#known-limitations)
- [Team & Individual Contributions](#team--individual-contributions)
- [Technical Documentation](#technical-documentation)

---

## Problem & Objectives

Urban road deterioration causes vehicle damage, traffic delays, and safety hazards, yet traditional municipal reporting relies on slow manual forms or sporadic visual inspections.

**Project Objectives:**
1. **Passive & Assisted Sensing:** Capture accelerometer and microphone signals on a driver's smartphone to detect bumps and pavement roughness using lightweight on-device signal processing.
2. **Spatial Deduplication & Crowd Consensus:** Prevent duplicate anomaly records within a 10-meter radius in PostgreSQL/PostGIS and promote anomalies from `reportado` to `confirmado` once multiple validations accumulate.
3. **Street-Level Quality Intelligence:** Map anomalies to real OpenStreetMap (OSM) street geometries (`LINESTRING`) and compute a `0–100` street quality index rendered as a color-coded heatmap.
4. **Driver Navigation & Awareness:** Provide a cross-platform mobile map experience with place search, 3D building perspective, OSRM driving routes, bilingual support (`en`/`es`), and dark/light themes.

---

## Development Status

Vialix is an **active engineering prototype** built during a 6th-semester Software Engineering course at UABC. During development and demos, the backend ran **locally** against a remote **Supabase (PostgreSQL + PostGIS)** instance—there is **no permanent public production deployment**, and several backend modules are ready in code while awaiting mobile UI wiring.

| Area | Status | Notes |
| :--- | :--- | :--- |
| Email/Password Auth, JWT Rotation & Password Recovery | **Implemented and integrated** | Express `/auth/*` + Axios interceptor auto-refresh + OTP via Gmail SMTP |
| Interactive Map, Nominatim Search & Recent History | **Implemented and integrated** | Native `react-native-maps`, OSM Nominatim, `AsyncStorage` history |
| Street Quality Heatmap & OSM Street Import | **Implemented and integrated** | Overpass API import → PostGIS `ST_MakeEnvelope`/`ST_Simplify` → 3-layer glow polylines |
| User Profile Editing & Avatar Upload | **Implemented and integrated** | `GET/PUT /api/users/profile` + Supabase Storage `avatars` bucket |
| Driving Mode UI (OSRM Route, 3D Camera, ETA, Bearing) | **Implemented and integrated** | OSRM routing + Haversine distance/bearing (`useImperial` setting pending wiring) |
| On-Device Accelerometer (1D Kalman) & Acoustic Sensor | **Implemented but not integrated** | Live UI telemetry works on device; does not yet POST to `/api/anomalias` or `/api/viajes` |
| Backend Anomaly CRUD, Bulk Sync, Consensus & Alerts | **Implemented but not integrated** | All routes implemented in Express/PostGIS; mobile client does not consume them yet |
| Backend Vehicles, Trips, Street Recalculation & Gamification | **Implemented but not integrated** | Full REST routes exist; mobile screens currently render static preview data |
| Google OAuth Mobile Login | **Experimental** | Backend `POST /auth/google` works; mobile `login.tsx` expects `token` instead of `accessToken` |
| Profile Badges, Reports History & Trips History Screens | **Demo data** | UI screens render hardcoded sample arrays rather than live API responses |
| Automated Test Suite & CI | **Planned** | Repository currently has no automated tests (`npm test` exits 1); local test prototypes are under audit |
| Trained Machine Learning Models & Voice Commands | **Planned** | Current detection is signal processing + threshold heuristics; ML is on the roadmap |

---

## Key Capabilities

- **Geospatial Street Heatmap:** Queries visible bounding boxes from PostGIS with zoom-dependent `ST_Simplify` tolerance and client-side region caching, rendering streets across four quality tiers (`Bueno`, `Regular`, `Malo`, `Crítico`).
- **On-Device Signal Processing:** Reads 3-axis accelerometer data at 10 Hz through a 1D Kalman baseline filter to isolate positive vertical/magnitude spikes above 5 km/h GPS speed, alongside 10 Hz microphone dBFS classification.
- **PostGIS Spatial Engine:** Deduplicates detections within 10 m (`ST_DWithin`), snaps detections to the nearest OSM street (`<->` KNN operator), checks driver proximity alerts (`200 m` standard / `500 m` tier `nivel >= 2`), and recalculates street quality scores.
- **Modular 42-Endpoint REST API:** Covers authentication, vehicles, trips, single & bulk offline anomaly ingestion, street quality, user stats, gamification, and proximity alerts.
- **Bilingual & Theme-Aware Mobile UI:** Full English/Spanish localization (`i18next` + `expo-localization`) and Light/Dark design tokens.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Mobile Frontend** | Expo SDK 54 (`~54.0.33`), React `19.1.0`, React Native `0.81.5`, Expo Router (`~6.0.23`), TypeScript `~5.9.2` (`strict: true`) |
| **Device Sensors & Maps** | `react-native-maps` (`1.20.1`), `expo-location`, `expo-sensors` (Accelerometer), `expo-av` (Audio metering), `expo-speech`, `expo-image-picker` |
| **UI, State & i18n** | React Context API, `react-native-reanimated`, `i18next` / `react-i18next`, `AsyncStorage`, `axios` |
| **Backend API** | Node.js, Express `5.2.1` (CommonJS), `jsonwebtoken`, `bcryptjs`, `google-auth-library`, `nodemailer`, `cors`, `dotenv` |
| **Database & Storage** | PostgreSQL with **PostGIS** (`pg` `8.18.0`), Supabase (Database + Storage bucket `avatars` via `@supabase/supabase-js`) |
| **External Geospatial APIs** | OpenStreetMap Nominatim (search & reverse geocoding), Overpass API (street geometry import), OSRM (driving route polylines) |

---

## System Architecture

```mermaid
flowchart LR
    subgraph Mobile["Mobile Client (Expo / React Native)"]
        UI["Screens & Contexts (Auth, Theme, Driving, Settings)"]
        Sensors["On-Device Sensors (1D Kalman + Acoustic dB)"]
        Map["AsphaltMap + StreetQualityLayer"]
        Axios["Axios Client (JWT + Refresh Interceptor)"]
    end

    subgraph External["External Services"]
        OSM["OSM Nominatim / OSRM"]
        Google["Google OAuth 2.0"]
        Gmail["Gmail SMTP (Nodemailer)"]
        SupaStore["Supabase Storage (avatars)"]
    end

    subgraph Backend["Local Node.js / Express 5 API"]
        AuthMW["authMiddleware & premiumMiddleware"]
        Routes["8 Mounted Route Modules (42 Endpoints)"]
        Scripts["CLI Scripts (seed, import-calles, benchmark)"]
    end

    subgraph DB["PostgreSQL + PostGIS (Supabase)"]
        PG[("Relational Tables & Spatial Geometries")]
    end

    UI --> Axios
    Map -->|"GET /api/calles/viewport"| Axios
    Map -->|"Route & Search"| OSM
    UI -->|"Avatar Upload"| SupaStore
    Sensors -.->|"Not yet wired to API"| Axios

    Axios -->|"HTTP JSON + Bearer JWT"| AuthMW
    AuthMW --> Routes
    Routes -->|"SQL + PostGIS (pg Pool)"| PG
    Routes -->|"Verify ID Token"| Google
    Routes -->|"Send OTP Code"| Gmail
    Scripts -->|"Overpass Import & Benchmarks"| PG
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for all 9 detailed Mermaid diagrams covering auth, trips, sensors, deduplication, heatmap rendering, and database relationships.

---

## Sensor Signal Processing & Geospatial Pipeline

> **Technical Accuracy Note:** Vialix currently uses **1D Kalman baseline filtering, deterministic threshold heuristics, and PostGIS spatial queries**—not a trained Machine Learning model.

1. **Accelerometer Baseline (On-Device):** Samples 3-axis acceleration at `100 ms` (`10 Hz`), computes vector magnitude $a = \sqrt{x^2 + y^2 + z^2}$, tracks slow baseline gravity with a 1D Kalman Filter ($Q = 0.005$, $R = 1.5$), and evaluates positive spikes $\Delta = \max(0, a - \hat{X}_k)$ when GPS speed exceeds `5 km/h` (`Leve > 0.20G`, `Moderado > 0.45G`, `Severo > 0.85G`).
2. **Acoustic Surface Heuristic (On-Device):** Samples microphone `metering` (`dBFS`) every `100 ms` during driving mode and maps noise floor levels into 5 surface classes (`no_signal`, `smooth_pavement`, `regular_asphalt`, `rough_surface`, `uneven_terrain`).
3. **Geospatial Deduplication & Consensus (Backend):** `POST /api/anomalias` checks `ST_DWithin(..., 10)` (10 meters) for an existing non-resolved anomaly of the same `id_tipo`. Duplicates increment `confianza` by `+5` (capped at `100`) and promote `estado` to `confirmado` at `>= 3` validations; new events snap to the nearest street via PostGIS KNN (`<->`).
4. **Street Quality Index:** `POST /api/calles/:id/recalcular` computes $\text{score} = \max(0, \min(100, 100 - 10 \cdot N_{\text{active}}))$.

Full mathematical formulas, worked examples, and pipeline status are documented in [docs/ANOMALY_AND_GEOSPATIAL.md](docs/ANOMALY_AND_GEOSPATIAL.md).

---

## REST API Overview

The Express server mounts **42 endpoints across 8 route modules** (plus 1 unmounted legacy file `backend/routes/auth.js`):

| Prefix | Module | Endpoints | Auth Required | Status vs Mobile Client |
| :--- | :--- | :---: | :--- | :--- |
| `/auth` | `auth.routes.js` | 9 | Public except `GET /me` | Integrated (Google login has response-key bug) |
| `/api/users` | `users.routes.js` | 4 | JWT (`authMiddleware`) | `GET/PUT /profile` integrated; `/stats` & `/contributions` unused |
| `/api/calles` | `calles.routes.js` | 5 | JWT (`authMiddleware`) | `GET /viewport` integrated in heatmap; others unused |
| `/api/anomalias` | `anomalias.routes.js` | 8 | JWT (`authMiddleware`) | Backend ready; mobile client not yet wired |
| `/api/vehiculos` | `vehiculos.routes.js` | 5 | JWT (`authMiddleware`) | Backend ready; no mobile UI |
| `/api/viajes` | `viajes.routes.js` | 5 | JWT (`authMiddleware`) | Backend ready; mobile screen uses demo data |
| `/api/gamificacion` | `gamificacion.routes.js` | 4 | JWT (`authMiddleware`) | Backend ready; mobile screen uses demo data |
| `/api/alertas` | `alertas.routes.js` | 2 | JWT + `premiumMiddleware` | Backend ready; mobile alerts not yet wired |

Full request/response contracts are available in [docs/API.md](docs/API.md) and [docs/openapi.yaml](docs/openapi.yaml).

---

## Database & Geospatial Storage

- **Engine:** PostgreSQL with **PostGIS** (hosted on Supabase during development).
- **Primary Spatial Data:** Overpass API street geometries for **Tijuana** and **Tecate** (Baja California, Mexico) stored as SRID 4326 `LINESTRING` geometries with a `GIST` spatial index (`idx_calles_geometria`).
- **Schema Note:** The repository does not include a versioned PostgreSQL DDL export (`asphalt_base.sql` outside the repository is an early MariaDB/MySQL prototype). [docs/DATABASE.md](docs/DATABASE.md) documents all tables, columns, and spatial operations verified directly from backend SQL queries, explicitly distinguishing inferred types and constraints.

---

## Screenshots

Real application screenshots are reserved under [`docs/assets/screenshots/`](docs/assets/screenshots/) and will be added using sanitized emulator captures (no real user emails, tokens, or private locations):

| Screen | Planned Asset Path | Status |
| :--- | :--- | :--- |
| Sign In & Brand Identity | `docs/assets/screenshots/01-login.png` | Pending capture |
| Main Map & Driving Entry | `docs/assets/screenshots/02-map-home.png` | Pending capture |
| Place Search & Navigation Card | `docs/assets/screenshots/03-search-place.png` | Pending capture |
| Street Quality Heatmap & Legend | `docs/assets/screenshots/04-heatmap.png` | Pending capture |
| 3D Building Perspective | `docs/assets/screenshots/05-map-3d.png` | Pending capture |
| Active Driving Mode & Live Sensors | `docs/assets/screenshots/06-driving-sensors.png` | Pending capture |
| Sidebar, Settings & Theme/Language | `docs/assets/screenshots/07-settings.png` | Pending capture |
| Profile & Edit Profile | `docs/assets/screenshots/08-profile.png` | Pending capture |

---

## Local Setup

Because the backend was operated locally against Supabase during development, running Vialix locally requires Node.js 18+, Expo Go (or Android/iOS simulator), a PostgreSQL + PostGIS database, and environment variables for both root and `backend/`.

See the complete step-by-step guide in [docs/SETUP.md](docs/SETUP.md).

---

## Known Limitations

- **Sensor-to-Backend Gap:** Accelerometer and acoustic detections currently update local UI state only; they are not persisted via `POST /api/anomalias` or `/bulk`, and Driving Mode does not create/finish `/api/viajes` records.
- **TypeScript Web Entry Issue:** `app/(tabs)/index.web.tsx` omits required `SensorManagerProps` (`isDriving`, `onInitiateDriving`), causing `npx tsc --noEmit` to fail.
- **Google OAuth Client Mismatch:** `app/(auth)/login.tsx` checks `res.data.token` while `POST /auth/google` returns `accessToken`.
- **Consensus & Heatmap Edge Cases:** `POST /api/anomalias` counts total validation rows instead of distinct users; `POST /api/anomalias/bulk` does not trigger status transition to `confirmado`; `GET /api/calles/viewport` joins `estado_calle` without filtering for the latest row per street.
- **Demo Screens & Missing Routes:** `Profile`, `Badges`, `ReportsHistory`, and `TripsHistory` display hardcoded sample arrays; `SettingsScreen` links to an unimplemented `/VehicleIconScreen` route.
- **No Automated Tests on Branch:** Both root and `backend/package.json` currently lack automated test suites in GitHub (see [docs/TESTING.md](docs/TESTING.md)).

---

## Team & Individual Contributions

Vialix was built collaboratively by three 6th-semester Software Engineering students at **UABC (Universidad Autónoma de Baja California)**. Provisional attribution below is derived from Git commit history and project records (subject to team confirmation):

| Contributor | Role | Verified Areas in Repository |
| :--- | :--- | :--- |
| **Daniel Tornero Solano** ([@AssuredPigeon](https://github.com/AssuredPigeon)) | Lead Backend & Geospatial Integration | Designed and implemented the 42-endpoint Express REST API across 8 modules; PostgreSQL/PostGIS spatial queries (10 m deduplication, KNN street snapping, `ST_MakeEnvelope`/`ST_Simplify` viewport streaming, proximity alerts); JWT + refresh token + Gmail OTP password recovery + Google OAuth backend; Overpass API street ingestion & spatial benchmark scripts; frontend-backend integration for Auth, `AsphaltMap` heatmap, and `EditProfile` (Supabase Storage + `/api/users/profile`). |
| **Ainy Contreras Mendoza** ([@Ainy04](https://github.com/Ainy04)) | Lead Frontend / UI-UX | Expo Router navigation, SplashScreen, Auth/Settings/Profile/Badges/History UIs, Light/Dark design system (`theme/`), `i18next` EN/ES localization, `AsphaltMap` controls, Nominatim search & recent searches, `StreetQualityLayer` 3-layer heatmap visualization, 3D map view, Driving Mode overlay/ETA/OSRM route UI, and Vialix branding assets. |
| **Andrehí Sashil Sandoval Rivera** ([@Sandovalandrehi](https://github.com/Sandovalandrehi)) | Sensors & Core Logic | Initialized Expo project structure; implemented `SensorModule.tsx` (10 Hz accelerometer pipeline, 1D Kalman baseline filter, speed gating, severity thresholds), `AcousticSensor.tsx` (dBFS surface classification), and `SensorManager.tsx`; removed accidentally committed `.env` files from Git index. |

---

## Technical Documentation

| Document | Description |
| :--- | :--- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture, component responsibilities, and 9 Mermaid diagrams |
| [docs/ANOMALY_AND_GEOSPATIAL.md](docs/ANOMALY_AND_GEOSPATIAL.md) | Kalman filter math, acoustic thresholds, PostGIS queries, consensus & street quality |
| [docs/API.md](docs/API.md) | Complete reference for all 42 mounted REST endpoints |
| [docs/openapi.yaml](docs/openapi.yaml) | OpenAPI 3.0.3 machine-readable API specification |
| [docs/DATABASE.md](docs/DATABASE.md) | PostgreSQL/PostGIS schema reconstructed from backend queries & OSM scripts |
| [docs/MOBILE_APP.md](docs/MOBILE_APP.md) | Mobile screens, Expo Router structure, Contexts, theming, and i18n |
| [docs/SETUP.md](docs/SETUP.md) | Environment setup, database seeding, and local execution guide |
| [docs/TESTING.md](docs/TESTING.md) | Current test status, audit of local test prototypes, and CI testing strategy |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Bug-fix backlog, sensor-backend integration plan, Docker Compose, and ML roadmap |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Branching, commit hygiene, privacy rules, and contribution workflow |

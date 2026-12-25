# Vialix (`ASPHALT`)

**Collaborative Road Anomaly Detection & Street Quality Intelligence Platform**

[![Expo SDK](https://img.shields.io/badge/Expo-SDK%2054-000020?logo=expo&logoColor=white)](https://expo.dev/)
[![React Native](https://img.shields.io/badge/React%20Native-0.81.5-61DAFB?logo=react&logoColor=black)](https://reactnative.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js & Express](https://img.shields.io/badge/Express-5.2-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![PostgreSQL + PostGIS](https://img.shields.io/badge/PostgreSQL-PostGIS-336791?logo=postgresql&logoColor=white)](https://postgis.net/)
[![Status](https://img.shields.io/badge/Status-Active%20Prototype-amber)](#development-status)

> *"Roads don't warn you. Vialix does."*

Vialix (originally developed under the repository name **ASPHALT**) is a full-stack mobile application and geospatial backend prototype for detecting road surface anomalies, deduplicating and validating reports collaboratively, and visualizing street quality on an interactive map.

---

## Table of Contents

- [Problem & Objectives](#problem--objectives)
- [Development Status](#development-status)
- [Key Capabilities](#key-capabilities)
- [Tech Stack](#tech-stack)
- [System Architecture](#system-architecture)
- [REST API & Geospatial Data](#rest-api--geospatial-data)
- [Local Setup](#local-setup)
- [Team & Individual Contributions](#team--individual-contributions)
- [Technical Documentation](#technical-documentation)

---

## Problem & Objectives

Urban pavement deterioration causes vehicle damage and safety risks, while traditional reporting relies on manual forms or sporadic municipal inspections.

Vialix addresses this through four core goals:
1. **On-Device Signal Monitoring:** Process accelerometer and microphone telemetry on the driver's phone to flag bumps and rough surfaces.
2. **Spatial Deduplication & Consensus:** Group nearby detections within `10 m` in PostgreSQL/PostGIS and confirm anomalies after repeated validations.
3. **Street-Level Quality Mapping:** Snap detections to OpenStreetMap (OSM) street geometries (`LINESTRING`) and visualize street quality (`0–100`) as a color-coded heatmap.
4. **Driver Navigation Experience:** Combine place search, 3D map perspective, OSRM route overlays, bilingual UI (`en`/`es`), and Light/Dark themes.

---

## Development Status

Vialix is a collaborative academic prototype featuring a React Native mobile application, an Express REST API with **42 endpoints across 8 modules**, and geospatial data processing powered by **PostgreSQL and PostGIS**. During development and demonstrations, the backend ran locally against a Supabase database with no permanent public production deployment.

| Area | Status | Summary |
| :--- | :--- | :--- |
| **Auth, Profile & Street Heatmap** | **Implemented and integrated** | Email/password JWT auth, refresh flow, OTP password recovery, avatar uploads, OSM place search, OSRM driving UI, and live PostGIS street quality heatmap. |
| **Backend Anomaly, Trip, Vehicle & Alert APIs** | **Implemented but not integrated** | Spatial deduplication, bulk sync, consensus confirmation, proximity alerts, vehicles, trips, and gamification routes exist in Express/PostGIS, awaiting mobile client wiring. |
| **On-Device Sensors (1D Kalman + Acoustic dB)** | **Implemented but not integrated** | Real-time UI telemetry runs during Driving Mode; persistence to the backend API is pending. |
| **Google OAuth Mobile Flow** | **Integrated contract (pending live OAuth E2E)** | Backend ID-token verification and mobile `login.tsx` (`accessToken`) payload contract are aligned. |
| **Profile History & Badges Screens** | **Demo data** | Profile history and badge screens currently display static preview data while backend endpoints are ready. |
| **Backend Automated Tests** | **Implemented and verified** | **12 Jest + Supertest suites (`115` tests)** covering all 8 mounted route modules, `jti`-bound recovery, unified anomaly consensus/batch `SAVEPOINT`s, mobile refresh coordinator state machine, SSL pool configuration, rate limiting, and JWT/tier middleware with mocked database and external services. |
| **Frontend Static Checks & CI** | **Configured and verified** | `npx tsc --noEmit` (`0` errors), `npm run lint` (`0` errors), and `.github/workflows/ci.yml` (Node.js 22 backend mocked tests/coverage, frontend static checks, and OpenAPI validation). |
| **Mobile UI Suites, Schema Export, Live PostGIS & ML** | **Planned** | React Native component tests (`jest-expo`), reproducible PostgreSQL DDL/Docker setup, live PostGIS tests, and ML classification are tracked in the roadmap. |

See [docs/ROADMAP.md](docs/ROADMAP.md) and [docs/TESTING.md](docs/TESTING.md) for specific known limitations, open technical findings, and verified test coverage details.

---

## Key Capabilities

- **Interactive Street Heatmap:** Streams viewport-filtered street polylines from PostGIS with zoom-adaptive `ST_Simplify` geometry compression and 4-tier color coding (`Bueno`, `Regular`, `Malo`, `Crítico`).
- **Signal Processing Telemetry:** Evaluates 10 Hz accelerometer magnitudes through a 1D Kalman baseline filter above `5 km/h` GPS speed alongside 10 Hz acoustic dBFS surface classification. *(Currently uses deterministic signal processing and threshold heuristics—not trained ML models.)*
- **Geospatial Deduplication & Consensus:** Uses PostGIS `ST_DWithin` (`10 m`), nearest-street KNN snapping (`<->`), confidence scoring (`+5` up to `100`), and `>= 3` validation consensus.
- **Modular Backend API:** Provides 42 JWT-protected and public REST routes documented in both Markdown and OpenAPI 3.0.3.
- **Cross-Platform Mobile UI:** Built with Expo Router, Light/Dark design tokens, and runtime English/Spanish localization (`i18next`).

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Mobile Frontend** | Expo SDK 54, React `19.1.0`, React Native `0.81.5`, Expo Router, TypeScript `~5.9` (`strict`) |
| **Sensors & Mapping** | `react-native-maps`, `expo-location`, `expo-sensors`, `expo-av`, `expo-speech`, `expo-image-picker` |
| **State, i18n & HTTP** | React Context API, `react-native-reanimated`, `i18next`, `AsyncStorage`, `axios` |
| **Backend API** | Node.js, Express `5.2.1` (CommonJS), `jsonwebtoken`, `bcryptjs`, `google-auth-library`, `nodemailer` |
| **Database & Storage** | PostgreSQL + **PostGIS** (`pg`), Supabase (Database & `avatars` Storage bucket) |
| **Geospatial Services** | OpenStreetMap Nominatim (search/reverse geocoding), Overpass API (street import), OSRM (routing) |

---

## System Architecture

```mermaid
flowchart LR
    subgraph Mobile["Mobile Client (Expo / React Native)"]
        UI["Screens & Contexts"]
        Sensors["On-Device Sensors (1D Kalman + Acoustic dB)"]
        Map["AsphaltMap + StreetQualityLayer"]
        Axios["Axios Client (JWT + Refresh)"]
    end

    subgraph External["External Services"]
        OSM["OSM Nominatim & OSRM"]
        Google["Google OAuth 2.0"]
        Gmail["Gmail SMTP (OTP)"]
        SupaStore["Supabase Storage (avatars)"]
    end

    subgraph Backend["Local Node.js / Express 5 API"]
        AuthMW["JWT & Tier Middleware"]
        Routes["8 Route Modules (42 Endpoints)"]
        Scripts["OSM Import & Benchmark CLI"]
    end

    subgraph DB["PostgreSQL + PostGIS (Supabase)"]
        PG[("Tables + SRID 4326 Geometries + GiST")]
    end

    UI --> Axios
    Map -->|"GET /api/calles/viewport"| Axios
    Map -->|"Search & Routing"| OSM
    UI -->|"Avatar Upload"| SupaStore
    Sensors -.->|"Pending API wiring"| Axios

    Axios -->|"HTTP JSON + Bearer JWT"| AuthMW
    AuthMW --> Routes
    Routes -->|"SQL + PostGIS"| PG
    Routes -->|"Verify Token"| Google
    Routes -->|"Send OTP"| Gmail
    Scripts -->|"Overpass Import"| PG
```

For sequence diagrams, sensor math, and entity relationships, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/ANOMALY_AND_GEOSPATIAL.md](docs/ANOMALY_AND_GEOSPATIAL.md).

---

## REST API & Geospatial Data

- **API Specification:** All 42 mounted endpoints (`/auth`, `/api/users`, `/api/vehiculos`, `/api/viajes`, `/api/anomalias`, `/api/calles`, `/api/gamificacion`, `/api/alertas`) are documented in [docs/API.md](docs/API.md) and [docs/openapi.yaml](docs/openapi.yaml).
- **Database & Spatial Storage:** Tijuana and Tecate street geometries (`LINESTRING`, SRID 4326) are ingested from OSM Overpass API with a `GIST` index. See [docs/DATABASE.md](docs/DATABASE.md) for the schema reconstructed from backend queries and provenance notes.

---

## Local Setup

See [docs/SETUP.md](docs/SETUP.md) for environment variables, local backend + Expo execution steps, and current database reproducibility caveats.

---

## Team & Individual Contributions

Vialix was developed collaboratively by three 6th-semester Software Engineering students at **UABC (Universidad Autónoma de Baja California)**. Provisional attribution below reflects Git commit history and project records (pending final team confirmation):

- **Daniel Tornero Solano ([@AssuredPigeon](https://github.com/AssuredPigeon)) — Lead Backend & Geospatial Integration:** Designed and implemented the REST API (42 endpoints across 8 modules), PostgreSQL/PostGIS spatial processing, authentication workflows, geospatial data ingestion, and mobile-to-backend integrations for road quality visualization and user profiles.
- **Ainy Contreras Mendoza ([@Ainy04](https://github.com/Ainy04)) — Lead Frontend / UI-UX:** Built the Expo Router navigation, design system (Light/Dark themes), `i18next` localization, map controls, place search, 3D/Driving Mode UI, `StreetQualityLayer` heatmap visualization, and Vialix visual assets.
- **Andrehí Sashil Sandoval Rivera ([@Sandovalandrehi](https://github.com/Sandovalandrehi)) — Sensors & Core Logic:** Initialized the Expo project and implemented the on-device accelerometer pipeline (`SensorModule` with 1D Kalman baseline filter), acoustic surface classifier (`AcousticSensor`), and `SensorManager` panel.

---

## Technical Documentation

| Document | Focus |
| :--- | :--- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System architecture, component boundaries, and 9 Mermaid diagrams |
| [docs/ANOMALY_AND_GEOSPATIAL.md](docs/ANOMALY_AND_GEOSPATIAL.md) | Kalman filter equations, acoustic heuristics, PostGIS queries, consensus & street quality |
| [docs/API.md](docs/API.md) | Endpoint reference for all 42 mounted routes |
| [docs/openapi.yaml](docs/openapi.yaml) | Validated OpenAPI 3.0.3 specification |
| [docs/DATABASE.md](docs/DATABASE.md) | PostgreSQL/PostGIS tables, indexes, and schema provenance |
| [docs/MOBILE_APP.md](docs/MOBILE_APP.md) | Expo Router screens, contexts, theming, and i18n |
| [docs/SETUP.md](docs/SETUP.md) | Local development setup and environment variables |
| [docs/TESTING.md](docs/TESTING.md) | Current test status and CI/testing architecture plan |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Known technical issues, pending integrations, Docker Compose, and ML roadmap |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Branch workflow, coding standards, and privacy checklist |

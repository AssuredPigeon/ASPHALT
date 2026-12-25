# Local Setup & Environment Guide

> **Deployment Note:** During development and demonstrations, Vialix ran **exclusively with the Node.js/Express backend executed locally** connected to a **Supabase PostgreSQL + PostGIS** database. There is no permanent public production deployment.

---

## 1. Prerequisites

- **Node.js** `18+` (verified with `v22.x` locally) and `npm`
- **Expo Go** on Android/iOS or an Android Emulator / iOS Simulator
- **PostgreSQL 15+ with PostGIS** (e.g., Supabase project or local PostgreSQL+PostGIS instance)
- **Supabase Storage bucket** named `avatars` (if testing profile avatar uploads in `EditProfile.tsx`)
- *(Optional)* **Google Cloud OAuth Client IDs** and a **Gmail App Password** (if testing Google login or OTP password recovery)

---

## 2. Environment Variables

Create two `.env` files (never commit them; both are ignored by `.gitignore`):

### A. Mobile App Root (`.env`)
These variables use Expo's `EXPO_PUBLIC_*` prefix and are embedded in the client bundle—do **not** place database passwords, JWT secrets, or Google OAuth client secrets here.

```ini
EXPO_PUBLIC_API_URL=http://YOUR_LOCAL_LAN_IP:3000
EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your_supabase_publishable_anon_key

# Optional — only needed for Google OAuth mobile sign-in
EXPO_PUBLIC_GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID=your-ios-client-id.apps.googleusercontent.com
EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID=your-android-client-id.apps.googleusercontent.com
```

> **Tip for Mobile Devices:** When running Expo Go on a physical phone, `EXPO_PUBLIC_API_URL` must point to your computer's LAN IP (e.g., `http://192.168.1.50:3000`), not `localhost`.

### B. Backend Server (`backend/.env`) — Server-Only Secrets
Keep all items below strictly on the server:

```ini
DATABASE_URL=postgresql://postgres:YOUR_DB_PASSWORD@db.your-project-ref.supabase.co:5432/postgres
PORT=3000
JWT_SECRET=replace_with_a_strong_random_secret
JWT_EXPIRES=1h
# Optional dedicated secret for password recovery tokens (falls back to HMAC-derived key from JWT_SECRET)
# PASSWORD_RESET_SECRET=replace_with_another_random_secret
GOOGLE_CLIENT_ID=your-web-client-id.apps.googleusercontent.com

# PostgreSQL TLS configuration (certificate verification enabled by default for remote hosts)
# DATABASE_CA_CERT="-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"
# For an isolated local PostgreSQL instance without TLS only (disallowed when NODE_ENV=production):
# DATABASE_SSL=false

# Optional — required for POST /auth/forgot-password
EMAIL_USER=noreply.example@gmail.com
EMAIL_PASS=your_gmail_app_password
```

---

## 3. Install Dependencies

```bash
# 1. Install mobile client dependencies (from repository root)
npm install

# 2. Install backend dependencies
cd backend
npm install
```

---

## 4. Database Initialization & Street Seeding

> **Reproducibility Limitation:** A complete from-scratch database installation cannot yet be guaranteed automatically because the original PostgreSQL + PostGIS DDL schema (`CREATE TABLE` / `CREATE EXTENSION` statements) is not currently versioned in this repository. Before running the backend or seeding scripts, you must manually provision the tables and PostGIS extension described in [DATABASE.md](DATABASE.md) (or import a structural schema export) and apply the versioned auth-recovery migration:
>
> ```bash
> psql "$DATABASE_URL" -f database/migrations/001_password_reset_jti.sql
> ```

Once the schema exists and `backend/.env` is configured, seed surface types and import OpenStreetMap street geometries for Tijuana and Tecate.

**Option A — Run from repository root:**
```bash
node backend/scripts/seed-tipos-superficie.js
node backend/scripts/import-calles.js
```

**Option B — Run from inside `backend/`:**
```bash
cd backend
node scripts/seed-tipos-superficie.js
node scripts/import-calles.js
```

*(Note: `backend/scripts/benchmark-calles.js` currently has a trailing `lis` identifier on line 150 that throws a `ReferenceError` at runtime if executed unmodified; see [ROADMAP.md](ROADMAP.md).)*

---

## 5. Run the Application Locally

Start the backend API and the Expo bundler in separate terminals:

```bash
# Terminal 1 — Backend API (listens on 0.0.0.0:3000)
cd backend
npm run dev
```

```bash
# Terminal 2 — Expo Mobile Client (from repository root)
npx expo start
```

Scan the QR code with **Expo Go** or press `a` (Android emulator) / `i` (iOS simulator). Note that `AsphaltMap` targets native Android/iOS (`AsphaltMap.web.tsx` is a placeholder).

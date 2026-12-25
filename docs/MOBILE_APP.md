# Mobile Application Architecture (`Expo / React Native`)

The Vialix mobile client is built with **Expo SDK 54**, **React 19.1**, **React Native 0.81.5**, **Expo Router v6**, and **TypeScript (`strict: true`)**.

---

## 1. Navigation Structure (`app/`)

File-based routing under `app/` configured in `app/_layout.tsx`:

| Route / File | Purpose | Integration Status |
| :--- | :--- | :--- |
| `app/index.tsx` | Initial redirect based on `AuthContext` (`/(tabs)` or `/login`) | **Implemented and integrated** |
| `app/(auth)/login.tsx` | Email/password login, Google OAuth trigger, Guest entry | Email/pass **Integrated**; Google OAuth **Experimental** |
| `app/(auth)/register.tsx` | Account registration | **Implemented and integrated** |
| `app/(auth)/recoverPassword.tsx` | Request 6-digit OTP | **Implemented and integrated** |
| `app/(auth)/codePassword.tsx` | 6-digit OTP input & resend | **Implemented and integrated** |
| `app/(auth)/resetPassword.tsx` | Password validation rules & reset | **Implemented and integrated** |
| `app/(auth)/confirmPassword.tsx` | Password updated confirmation | **Implemented and integrated** |
| `app/(tabs)/index.tsx` | Main native map, search, Driving Mode, live sensor panel | Map & Heatmap **Integrated**; Sensors **UI-only** |
| `app/(tabs)/index.web.tsx` | Web entry wrapper | **Broken TS compile** (missing `SensorManagerProps`) |
| `app/(tabs)/explore.tsx` | Drawer/Menu tab rendering `SidebarMenu` | **Implemented and integrated** |
| `app/Profile.tsx` | User header, earned badges preview, recent reports & trips | User info **Integrated**; lists use **Demo data** |
| `app/EditProfile.tsx` | Name & avatar upload to Supabase Storage `avatars` | Name & avatar **Integrated**; password inputs **UI-only** |
| `app/Badges.tsx` | Full achievement grid | **Demo data** (static `ALL_BADGES` array) |
| `app/ReportsHistory.tsx` | Full anomaly reports list | **Demo data** (static `REPORTS` array) |
| `app/TripsHistory.tsx` | Trip summary & history list | **Demo data** (static `TRIPS` array) |
| `app/SettingsScreen.tsx` | Units (`mi`/`km`), Language, 2D/3D map, Auto-focus, Voice settings | Partially wired; links to missing `/VehicleIconScreen` |
| `app/LanguageScreen.tsx` | Runtime `es`/`en` switcher persisted in `AsyncStorage` | **Implemented and integrated** |
| `app/VoiceScreen.tsx` | Preview system TTS voices via `expo-speech` | **Implemented and integrated** (local device TTS) |

---

## 2. State Management (`context/`)

`app/_layout.tsx` wraps the tree with five React Context providers:

1. **`ThemeProvider` (`theme/ThemeContext.tsx`)**: Light and Dark themes (`theme/light.ts`, `theme/dark.ts`, `theme/tokens.ts`, `theme/typography.ts` with Montserrat fonts).
2. **`AuthProvider` (`context/AuthContext.tsx`)**: Hydrates session via `GET /auth/me` on startup, exposes `login`, `logout`, and `refreshUser`, backed by `utils/authStorage.ts` (`AsyncStorage`).
3. **`DrivingModeProvider` (`context/DrivingModeContext.tsx`)**: Tracks `isDriving`, `destination`, and `soundMode` (`'narration' | 'alerts' | 'mute'`). Also hides the bottom tab bar in `app/(tabs)/_layout.tsx` during active driving.
4. **`MapSettingsProvider` (`context/MapSettingsContext.tsx`)**: Synchronizes `mapView` (`'2d' | '3d'`) between `SettingsScreen` and `AsphaltMap`.
5. **`AppSettingsProvider` (`context/AppSettingsContext.tsx`)**: Persists `units`, `autoFocus`, `voiceVolume`, `muteCalls`, and `selectedVoice` in `@app_settings`.

---

## 3. Maps, Search & Sensors (`components/`)

- **Map (`components/map/`):**
  - `AsphaltMap.tsx` (native) / `AsphaltMap.web.tsx` (web placeholder).
  - Supports GPS tracking (`followUser` paused on `onPanDrag`), 3D native buildings (`pitch: 75`), OSRM driving route polyline, layer switcher (`Heatmap` / `3D View`), and driving pill (`close` vs `route` zoom + sound mode cycle).
  - `StreetQualityLayer.tsx` draws `outer`/`mid`/`core` polylines per street quality tier.
  - `SearchModal.tsx` queries OSM Nominatim with `'User-Agent': 'AsphaltApp/1.0'` and persists up to 8 recent searches in `hooks/useRecentSearches.ts`.
  - `DrivingOverlay.tsx` & `TripInfoBar.tsx` compute real-time Haversine distance, animated bearing arrow (`react-native-reanimated`), reverse-geocoded street name, and ETA (assuming `40 km/h`).
- **Sensors (`components/Sensor/`):**
  - `SensorManager.tsx` toggles between the *"Start Driving Mode"* CTA and the live `SensorModule` + `AcousticSensor` telemetry card.

---

## 4. Internationalization (`i18n.ts`, `locales/`)

- Uses `i18next` + `react-i18next` + `expo-localization`, defaulting to device locale (`es` or `en`, fallback `'es'`) and persisting manual overrides under `appLanguage` in `AsyncStorage`.
- Both `locales/en.json` and `locales/es.json` are aligned with the **Vialix** brand name.

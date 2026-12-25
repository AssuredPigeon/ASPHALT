# Contributing to Vialix (`ASPHALT`)

Thank you for your interest in contributing to **Vialix**. This guide outlines the repository workflow, coding conventions, privacy safeguards, and verification expectations for contributors.

---

## Branching Workflow

- **`main`**: Protected integration branch containing verified team merges. Do not commit directly to `main`.
- **Feature / Documentation Branches**:
  - Documentation updates should stay isolated from functional code changes (for example, on a dedicated docs or contributor branch such as `Tornero` or `docs/<topic>`).
  - Bug fixes and new features (TypeScript fixes, backend test suites, sensor-API wiring) should be proposed on separate feature branches via Pull Requests.

---

## Development Guidelines

### 1. Codebase Separation
- **Mobile Frontend (`app/`, `components/`, `context/`, `services/`, `theme/`, `utils/`)**: Written in TypeScript (`"strict": true`) using Expo SDK 54 and React Native. Run `npx tsc --noEmit` and `npm run lint` before submitting frontend changes.
- **Backend API (`backend/`)**: Written in Node.js CommonJS with Express 5 and `pg` parameterized queries (`$1, $2, ...`). Never concatenate user input into SQL strings.

### 2. Accuracy & Documentation Integrity
- Document only implemented behavior. Clearly distinguish **Implemented and integrated**, **Implemented but not integrated**, **Experimental**, **Demo data**, and **Planned** features.
- Keep `docs/API.md` and `docs/openapi.yaml` synchronized whenever route handlers or request/response contracts change.

### 3. Security & Privacy Rules (Strict)
Never commit or include in Pull Requests, issues, or documentation:
- `.env` or `backend/.env` files.
- PostgreSQL/Supabase `DATABASE_URL` strings, passwords, or service-role keys.
- `JWT_SECRET`, SMTP passwords (`EMAIL_PASS`), or Google OAuth client secrets (`client_secret_*.json`).
- Real JWT tokens, user emails, or personal GPS coordinates/screenshots.
- IDE local metadata (avoid adding new `.idea/` or machine-specific paths).

Always use fictional placeholders (e.g., `driver@example.com`, `your_jwt_secret_here`, Tijuana public landmarks) in examples and fixtures.

---

## Pull Request Checklist

1. Keep PRs focused on a single concern (documentation, bug fix, test suite, or feature).
2. Verify TypeScript (`npx tsc --noEmit`) and ESLint (`npm run lint`) on frontend changes.
3. Verify affected backend endpoints manually or with automated tests once the test suite is merged.
4. Confirm no secrets, local paths, or unverified metrics are included in the diff.

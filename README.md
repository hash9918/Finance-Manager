# FinManager — Offline-First Personal Money Manager PWA

An offline-first, installable Personal Money Manager built with React 18, TypeScript, Dexie.js, Express, MongoDB, and Workbox.

## Architecture

```mermaid
flowchart TD
  UI["React 18 + Tailwind + Framer Motion"] -->|"useLiveQuery (reads)"| Dexie["Dexie.js (IndexedDB)"]
  UI -->|"Single rw transaction"| Repo["Dexie Repositories"]
  Repo -->|"Write record + outbox op"| Dexie
  Sync["Sync Engine (online, visibility, 30s, backoff)"] -->|"POST /api/sync/push (idempotent opId)"| API["Express + Zod + Mongoose API"]
  Sync -->|"GET /api/sync/pull?cursor=serverSeq"| API
  API -->|"Scoped by req.user.id"| Mongo["MongoDB"]
  SW["Workbox Service Worker"] -->|"Precache app shell + Tesseract OCR cache"| UI
```

## Quick Start (Local Development)

1. **Prerequisites**: Node.js `>= 20`, `pnpm >= 9`, and MongoDB (local or Atlas).
2. **Install dependencies**:
   ```bash
   pnpm install
   ```
3. **Configure environment**:
   - Copy `apps/api/.env.example` to `apps/api/.env` and set `MONGODB_URI`, `JWT_ACCESS_SECRET`, and optional `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
   - Optionally copy `apps/web/.env.example` to `apps/web/.env`.
4. **Run dev servers** (Web on `http://localhost:5173`, API on `http://localhost:4000`):
   ```bash
   pnpm dev
   ```
5. **Run all checks**:
   ```bash
   pnpm build
   pnpm typecheck
   pnpm lint
   pnpm test
   ```
6. **Optional: Seed 10,000 transactions for stress testing**:
   ```bash
   pnpm --filter @finmanager/api seed:10k you@example.com 10000
   ```

---

## Manual QA Checklist

### Offline & Sync Flow
- [ ] Sign in online; verify default categories bootstrap into Dexie and status pill shows `Synced`.
- [ ] Switch DevTools Network to **Offline**; verify status pill flips to `Offline`.
- [ ] Add, edit, and delete a transaction while offline; verify instant UI updates and pending count badge incrementing.
- [ ] Switch back to **Online**; verify outbox drains to `0`, `"N entries synced"` toast appears, and MongoDB contains the updated/soft-deleted records.

### Restore & Data Portability Flow
- [ ] Export CSV and JSON while offline; verify files download cleanly.
- [ ] Export Excel (`.xlsx`) and PDF Report while online; verify formatting and category chart.
- [ ] Download an encrypted JSON backup with a passphrase, then upload it in Restore: verify passphrase prompt, dry-run preview counts, and `RESTORE` confirmation guard for Overwrite mode.

### Install Flow (iOS & Android)
- [ ] **Android (Chrome)**: Open production preview (`pnpm --filter @finmanager/web preview`) over HTTPS/localhost; tap **Install** on the install prompt banner and verify standalone launch.
- [ ] **iOS (Safari)**: Tap **How to** on the iOS install banner, follow **Share → Add to Home Screen**, launch from home screen, and verify safe-area padding around the notch and home indicator (`pb-safe`).

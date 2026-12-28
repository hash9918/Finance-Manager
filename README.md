# FinManager — Offline-First Personal Money Manager PWA

An offline-first, installable Personal Money Manager built with React 18, TypeScript, Dexie.js, Express, MongoDB, and Workbox.

## Features

- **Offline-First Sync Engine:** All writes go to Dexie (IndexedDB) + an outbox table in a single transaction. Syncs automatically on app open, `online`, `visibilitychange`, and periodic intervals with batched `POST /api/sync/push` (idempotent by `opId`) and cursor-based `GET /api/sync/pull` (last-write-wins).
- **Overview:** Monthly net balance, Income/Expense sparklines, privacy blur toggle (`₹ ••••••`), 80%+ budget alerts, and a Monthly Spends breakdown (`Asia/Kolkata`) linking to the Calendar.
- **Quick Add & Inline Math:** Supports inline arithmetic (`+`, `-`, `×`, `÷`) for itemizing or splitting costs, receipt OCR scanning (offline-cached Tesseract.js Web Worker), recurring schedules, native mobile numeric keyboard, and an onscreen keypad on tablet/desktop.
- **Calendar & Search (`⌘K`):** Month grid with daily totals, grouped daily ledger with inline Edit/Delete, and a 250ms debounced Search & Filter drawer.
- **Analytics:** Lazy-loaded Recharts visualizations (Category Donut, Income vs Expense, Daily Spending Velocity, Year-over-Year) with `Asia/Kolkata` period presets.
- **Manage (`/manage`):** Unified workspace for **Budgets**, **Categories**, and **Recurring Rules** with a sliding section switcher.
- **Data Portability & Account Controls:**
  - Export **CSV** (UTF-8 BOM), **Excel (`.xlsx`)**, **PDF Report**, and **JSON** (with optional client-side AES-GCM passphrase encryption).
  - Import & restore from **JSON**, **CSV**, or **Excel (`.xlsx`)** with a dry-run preview, Merge/Overwrite modes, Format Guide, and Sample CSV download.
  - **Danger Zone:** Purge all user data (re-seeding defaults) or permanently delete the account.
- **Security:** `bcryptjs` (12 rounds) password hashing, 15-min JWT access + 7-day rotating SHA-256 refresh tokens in HTTP-only cookies, token-family reuse detection, Google OAuth, `SameSite` + `X-Requested-With` CSRF protection, `helmet`, `compression`, rate limiting, and strict `req.user.id` isolation.

## Architecture

```mermaid
flowchart TD
  UI["React 18 + Tailwind + Framer Motion"] -->|"useLiveQuery (reads)"| Dexie["Dexie.js (IndexedDB)"]
  UI -->|"Single rw transaction"| Repo["Dexie Repositories"]
  Repo -->|"Write record + outbox op"| Dexie
  Sync["Sync Engine (online, visibility, 30s, backoff)"] -->|"POST /api/sync/push (batched, idempotent opId)"| Proxy["Vercel Same-Origin Proxy (/api/*)"]
  Sync -->|"GET /api/sync/pull?cursor=serverSeq"| Proxy
  Proxy -->|"First-party HTTP-only cookies"| API["Express + Zod + Mongoose + Compression"]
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

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for full Render + Vercel + MongoDB Atlas instructions. Production uses [vercel.json](./vercel.json) to proxy `/api/*` on the same origin so HTTP-only cookies persist cleanly across restarts on iOS Safari and Android Chrome.

---

## Manual QA Checklist

### Offline & Sync Flow
- [ ] Sign in online; verify default categories bootstrap into Dexie and status pill shows `Synced`.
- [ ] Switch DevTools Network to **Offline**; verify status pill flips to `Offline`.
- [ ] Add (including inline math like `450+120`), edit, and delete a transaction from Calendar while offline; verify instant UI updates and pending count badge incrementing.
- [ ] Switch back to **Online**; verify outbox drains to `0`, `"N entries synced"` toast appears, and MongoDB contains the updated/soft-deleted records.

### Restore & Data Portability Flow
- [ ] Export CSV and JSON while offline; verify files download cleanly.
- [ ] Export Excel (`.xlsx`) and PDF Report while online; verify formatting and category chart.
- [ ] Import a CSV or `.xlsx` file (using the Format Guide / Sample CSV) and verify dry-run preview and upload/sync acknowledgement.
- [ ] Download an encrypted JSON backup with a passphrase, then upload it in Restore: verify passphrase prompt, dry-run preview counts, and `RESTORE` confirmation guard for Overwrite mode.

### Install Flow (iOS & Android)
- [ ] **Android (Chrome)**: Open production URL over HTTPS; tap **Install** on the install prompt banner, verify standalone launch, and confirm login persists after closing and reopening.
- [ ] **iOS (Safari)**: Tap **How to** on the iOS install banner, follow **Share → Add to Home Screen**, launch from home screen, and verify safe-area padding (`pb-safe`) and persistent login across restarts.

---

## Deferred Maintenance

- [ ] **Major Dependency Upgrades:** Schedule a dedicated upgrade window for `mongoose` (`v8` → `v9`) and `zod` (`v3` → `v4`), and review `exceljs` (`uuid` transitive dependency) once ready to test breaking API changes across `packages/shared` and `apps/api`.


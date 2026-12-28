# FinManager Deployment Guide

## 1. Architecture Overview

- **API (`apps/api`)**: Node 20+ / Express / Mongoose deployed on **Render**, **Railway**, or **Fly.io** connected to **MongoDB Atlas**.
- **Web PWA (`apps/web`)**: Vite React SPA/PWA deployed on **Vercel**, **Netlify**, or **Cloudflare Pages**.

---

## 2. Environment Variables

| Variable | App | Required | Example / Default | Notes |
|---|---|---|---|---|
| `NODE_ENV` | `api` | Yes | `production` | Enables production cookie & secret checks |
| `PORT` | `api` | Yes | `4000` | Provided automatically by Render/Railway/Fly |
| `MONGODB_URI` | `api` | Yes | `mongodb+srv://...` | MongoDB Atlas SRV connection string |
| `CORS_ORIGIN` | `api` | Yes | `https://app.finmanager.dev` | Comma-separated allowlist (with credentials) |
| `COOKIE_SAME_SITE` | `api` | Yes | `none` | Use `none` for cross-site HTTPS; `lax` for same-site |
| `JWT_ACCESS_SECRET` | `api` | Yes | 32+ char random hex | Must NOT be the dev fallback in production |
| `GOOGLE_CLIENT_ID` | `api` | Optional | `...apps.googleusercontent.com` | Google OAuth 2.0 Client ID |
| `GOOGLE_CLIENT_SECRET` | `api` | Optional | `GOCSPX-...` | Google OAuth 2.0 Client Secret |
| `GOOGLE_CALLBACK_URL` | `api` | Optional | `https://api.finmanager.dev/api/auth/google/callback` | Must match Google Cloud Console |
| `LOG_LEVEL` | `api` | No | `info` | `fatal \| error \| warn \| info \| debug` |
| `VITE_API_URL` | `web` | Yes (cross-origin) | `https://api.finmanager.dev` | Leave blank if API & Web share a reverse proxy |

---

## 3. Cross-Site HTTPS Cookie Configuration

When the Web app is hosted on `https://app.example.com` and the API is hosted on `https://api.example.com` (different origins):

1. Set `COOKIE_SAME_SITE=none` on the API. The API automatically sets `Secure: true`, `HttpOnly: true`, and `SameSite: 'none'` on both `access_token` and `refresh_token` cookies.
2. Set `CORS_ORIGIN=https://app.example.com` (no trailing slash, no `*`).
3. Ensure `app.set('trust proxy', 1)` is active (already configured in `apps/api/src/app.ts`) so `express-rate-limit` and HTTPS headers work behind the platform load balancer.
4. On the Web app, set `VITE_API_URL=https://api.example.com` before running `pnpm --filter @finmanager/web build`.

---

## 4. Google OAuth Redirect URIs

In **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client ID**:

- **Authorized JavaScript origins**:
  - `http://localhost:5173` (local)
  - `https://app.example.com` (production)
- **Authorized redirect URIs**:
  - `http://localhost:4000/api/auth/google/callback` (local)
  - `https://api.example.com/api/auth/google/callback` (production)

---

## 5. Deploying the API (Render / Railway / Fly.io)

1. Build command:
   ```bash
   pnpm install --frozen-lockfile && pnpm --filter @finmanager/shared build && pnpm --filter @finmanager/api build
   ```
2. Start command:
   ```bash
   pnpm --filter @finmanager/api start
   ```
3. Health check path: `/api/health` (returns `200` with `{ status: "ok", db: "connected" }`).

---

## 6. Deploying the Web PWA (Vercel / Netlify / Cloudflare Pages)

1. Build command:
   ```bash
   pnpm install --frozen-lockfile && pnpm --filter @finmanager/shared build && pnpm --filter @finmanager/web build
   ```
2. Output directory: `apps/web/dist`
3. SPA fallback rewrite: route all non-file paths (`/*`) to `/index.html` (`200`), and ensure `sw.js` and `manifest.webmanifest` are served with `Cache-Control: no-cache` so PWA updates propagate immediately.

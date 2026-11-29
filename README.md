# Shamba Ledger

Offline-first farm records for small poultry and dairy farms in Kenya.

## Project status

Phase 1 provides the React + TypeScript + Vite foundation, shared schemas, English/Swahili language support, design tokens, farm illustrations, and mobile navigation. Phase 2 adds the Express API, PostgreSQL migrations, owner/helper authentication, and scoped sync endpoints. Phase 3 adds Dexie local repositories and ledger calculations. Phase 4 adds automatic push/pull sync and retry handling. Phase 5 delivers onboarding, Today, Animals, Add Entry, and Money workflows with local-first saves and Undo. Phase 6 adds period-based farm reports and validated local JSON backup/restore. Phase 7 adds an installable PWA manifest, home-screen icons, service-worker app-shell caching, and offline-ready/install guidance. Phase 8 completes release hardening, mobile smoke coverage, and a clean full dependency audit. Phase 9 adds account registration/sign-in and guarded farm linking so local records only sync after the phone is explicitly linked to that farm owner. Phase 10 completes helper account onboarding and permissions: owners can create and view helper logins, while helpers can add farm records but cannot create animal groups or undo synced entries, matching the API’s write restrictions.

## Requirements

- Node.js 20 or newer
- PostgreSQL 14 or newer for the API

## Run locally

1. Install packages: `npm install`
2. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` and a private `JWT_SECRET` of at least 32 characters.
3. Create an empty PostgreSQL database that matches `DATABASE_URL`.
4. Apply migrations: `npm run migrate --workspace backend`
5. Start the API in one terminal: `npm run dev:backend`
6. Start the web app in another terminal: `npm run dev`

The API listens on port 3000 by default. Vite serves the app on port 5173. Set `FRONTEND_ORIGIN` to the exact deployed frontend origin; in development, localhost origins are also allowed. Production must use HTTPS so secure sessions, service-worker caching, and home-screen installation work.

## Local backup

Open **Settings** to download a JSON copy of the local farm records or add records from a backup file. Newer copies of the same records are merged without removing the phone's newer data; a backup for a different farm is rejected. The backup is a separate local file and does not replace automatic sync.

## Release checklist

- Use HTTPS and set `FRONTEND_ORIGIN` to the deployed app's exact origin.
- Set a private `JWT_SECRET` (at least 32 characters) and a production PostgreSQL `DATABASE_URL`; apply migrations before starting the API.
- Keep periodic local JSON backups in a separate safe location. Browser storage is local to each device; backups are the recovery path if browser data is cleared.
- Confirm the browser offers installation and that the installed app opens while offline before handing devices to farmers.

## Checks

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run e2e
npm run build
npm audit
```

Unit and Playwright tests use an isolated in-memory API and do not need PostgreSQL. The offline reload test covers both local record persistence and the installed app shell served from its service worker. Install Shamba Ledger from your browser menu or its install button; the app shell and farm icons remain available offline, while account sync resumes automatically when internet returns. To run the API against PostgreSQL, apply the migrations first. Never commit `.env` files or production secrets.

# FLOPSHOW Codebase Mindmap

Quick-reference architecture index for locating frontend pages, player components, backend routes, services, and PostgreSQL tables in seconds.

## Index Files
- [FRONTEND.md](./FRONTEND.md) — React pages, navigation, context hooks, player components, and `src/services/api.ts` client modules.
- [BACKEND.md](./BACKEND.md) — Express server bootstrap, route mounts, services, repositories, and background jobs.
- [DATABASE_AND_FLOWS.md](./DATABASE_AND_FLOWS.md) — Core PostgreSQL/SQLite tables (`app_settings`, `users`, `content`, `payment_requests`, `watch_passes`, `watch_progress`, etc.) and end-to-end streaming, monetization, and Telegram approval flows.

## Root Entrypoints
- Frontend entry: `src/main.tsx` → `src/App.tsx` (wrapped in `AppErrorBoundary`, players wrapped in `PlayerErrorBoundary`)
- Global styles & player viewport CSS: `src/index.css`
- Backend entry: `backend/src/index.ts` → `backend/src/server.ts` (`createServer()`)
- Environment & config: `backend/src/config/env.ts`

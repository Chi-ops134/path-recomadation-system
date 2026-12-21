# LearnPath AI — Full-Stack 3D Career & Learning Path Platform

**🔗 Live site: [learnpath-ai-84wh.onrender.com](https://learnpath-ai-84wh.onrender.com)** (free hosting: the first load of news and roadmaps can take about a minute)

An AI-powered personalized learning path platform built with **Angular 21 + Three.js (WebGL) + GSAP** on the frontend and **Django 6 + Django REST Framework** on the backend, integrating Groq LLM roadmaps and YouTube Data API v3 tutorials.

---

## Architecture Overview

- **Frontend (`frontend/`)**: Angular 21 standalone components, lazy-loaded routes (`/`, `/login`, `/register`, `/dashboard`), a full-screen WebGL aurora + starfield background with a cursor light (`AuroraBackgroundComponent`), interactive Three.js sculptures (`Hero3dComponent`: faceted gem, iridescent knot, wireframe crystal), and GSAP entrance animations.
- **Live IT market data**: `/api/v1/news/` returns today's real headlines (AI, cyber security, hiring, layoffs, languages) from Google News RSS + Hacker News, refreshed hourly; `/api/v1/careers/outlook/` ranks career paths by their share of real job posts in Hacker News' monthly "Who is hiring?" thread vs. six months earlier.
- **Backend (`slpr/`)**: Django 6 + DRF `/api/v1/` with JWT authentication + HttpOnly refresh token rotation, brute-force login lockout, DRF throttling, Redis-ready caching (`REDIS_URL` with `LocMemCache` local fallback), CORS + security headers middleware, and OpenAPI/Swagger UI (`/api/v1/docs/`).

## Run Locally

### 1. Start Django Backend (`http://127.0.0.1:8000`)
```powershell
cd d:\lerningpathrecomendation\slpr
D:\lerningpathrecomendation\env_student\Scripts\python.exe manage.py migrate
D:\lerningpathrecomendation\env_student\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

### 2. Start Angular Frontend (`http://localhost:4200`)
```powershell
cd d:\lerningpathrecomendation\frontend
npx ng serve --port 4200
```

### 3. Useful URLs
- **Home Page (3D + AI Search):** `http://localhost:4200`
- **Swagger / OpenAPI Docs:** `http://127.0.0.1:8000/api/v1/docs/`
- **Health Check:** `http://127.0.0.1:8000/api/v1/health/`

## Production Stack (Docker)

```powershell
copy .env.example .env      # then set SECRET_KEY and POSTGRES_PASSWORD
docker compose up -d --build
docker compose up -d --scale backend=5   # scale out at any time
```

Open `http://localhost`. The stack:

| Layer | What it does |
|---|---|
| **Nginx** (`frontend/nginx.conf`) | Serves the Angular build; **load balancer** (`least_conn`) across all backend replicas, re-resolving Docker DNS every 10 s so scaling is picked up live; retries a failed replica once; keep-alive connection pool. |
| **Flood protection** (Nginx) | Per-IP rate limits — API 20 req/s (burst 40), auth 10/min, AI generation 6/min → HTTP 429; max 40 concurrent connections per IP; 10 s header/body timeouts against slow-client (slowloris) attacks; 2 MB body cap. |
| **Django + Gunicorn** ×3 | Stateless replicas (3 workers × 4 threads each), worker recycling, request timeouts, health check on `/api/v1/health/`. Not exposed directly — only through Nginx. |
| **App rate limits** (DRF) | anon 60/min, user 180/min, login 10/min + 5-strike lockout, register 10/hour, AI preview 15/min, news/careers 30/min. Uses the real client IP from Nginx (`NUM_PROXIES=1`), so users behind the load balancer are not lumped together and `X-Forwarded-For` cannot be spoofed. All limits are overridable via `THROTTLE_*` env vars. |
| **PostgreSQL 17** | Persistent volume, health-checked, pooled connections with health checks, 15 s statement timeout. Migrations run once in a dedicated `migrate` service before replicas start. |
| **Redis 7** | Shared cache for throttles, login lockout, news and career data across all replicas (256 MB, LRU eviction). |

## Free-Tier Deployment Options & Honest Limitations

- **Frontend:** **Vercel** or **Cloudflare Pages** (free static hosting + global CDN + HTTPS; subject to monthly bandwidth/build caps).
- **Backend:** **Render** Web Service free tier (spins down after ~15 minutes of inactivity, causing a cold-start delay on the first request; single instance).
- **Database:** **Neon** or **Supabase** free PostgreSQL tier (storage/compute hour caps; sleeping compute on Neon after inactivity).
- **Cache / Rate Limiting:** **Upstash Redis** or **Redis Cloud** free tier (command/memory limits).
- **Load Balancing & Multi-Instance Scaling:** Handled at the edge/platform layer (Cloudflare/Render/Vercel); local `LocMemCache` does not share rate-limit/JWT revocation state across multiple workers, so connect `REDIS_URL` before running >1 backend worker.

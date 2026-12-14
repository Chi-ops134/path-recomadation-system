# LearnPath AI — Full-Stack 3D Career & Learning Path Platform

An AI-powered personalized learning path platform built with **Angular 21 + Three.js (WebGL) + GSAP** on the frontend and **Django 6 + Django REST Framework** on the backend, integrating Groq LLM roadmaps and YouTube Data API v3 tutorials.

---

## Architecture Overview

- **Frontend (`frontend/`)**: Angular 21 standalone components, lazy-loaded routes (`/`, `/login`, `/register`, `/dashboard`), Three.js `RobotSceneComponent` (`/assets/models/robot.glb` with `/assets/images/robot.png` fallback), Three.js `Roadmap3dComponent` (`OrbitControls` + `Raycaster`), and GSAP entrance animations.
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

## Free-Tier Deployment Options & Honest Limitations

- **Frontend:** **Vercel** or **Cloudflare Pages** (free static hosting + global CDN + HTTPS; subject to monthly bandwidth/build caps).
- **Backend:** **Render** Web Service free tier (spins down after ~15 minutes of inactivity, causing a cold-start delay on the first request; single instance).
- **Database:** **Neon** or **Supabase** free PostgreSQL tier (storage/compute hour caps; sleeping compute on Neon after inactivity).
- **Cache / Rate Limiting:** **Upstash Redis** or **Redis Cloud** free tier (command/memory limits).
- **Load Balancing & Multi-Instance Scaling:** Handled at the edge/platform layer (Cloudflare/Render/Vercel); local `LocMemCache` does not share rate-limit/JWT revocation state across multiple workers, so connect `REDIS_URL` before running >1 backend worker.

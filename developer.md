# Developer Setup Guide — AI Video Generation Pipeline

Complete onboarding document for new developers. Follow every section to get the project running locally.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Architecture](#architecture)
3. [Prerequisites](#prerequisites)
4. [Repository Structure](#repository-structure)
5. [Environment Variables & API Keys](#environment-variables--api-keys)
6. [Backend Setup (Python / FastAPI)](#backend-setup)
7. [Frontend Setup (Next.js / React)](#frontend-setup)
8. [Motion Canvas Render Server (Node.js)](#motion-canvas-render-server)
9. [Running the Full Stack](#running-the-full-stack)
10. [API Endpoints Reference](#api-endpoints-reference)
11. [External Services](#external-services)
12. [Common Issues & Troubleshooting](#common-issues--troubleshooting)

---

## Project Overview

This project is an **AI-powered animated video generation pipeline**. A user submits a topic, the system generates slides via Google Gemini, creates background images via ComfyUI (Flux 2), generates voice narration via ChatterboxTTS, and renders the final MP4 using Motion Canvas + Puppeteer + FFmpeg.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                         User (Browser)                               │
│                    Next.js Frontend (:3000)                           │
└────────────────────────────┬─────────────────────────────────────────┘
                             │  HTTP (REST API)
                             ▼
┌──────────────────────────────────────────────────────────────────────┐
│                   FastAPI Backend (:8000)                             │
│                                                                      │
│  ┌─────────────┐  ┌──────────────┐  ┌────────────┐  ┌────────────┐  │
│  │ Gemini API  │  │ ComfyUI API  │  │  TTS (via  │  │ Job Store  │  │
│  │ (content)   │  │ (images)     │  │  ComfyUI)  │  │ (in-mem)   │  │
│  └─────────────┘  └──────────────┘  └────────────┘  └────────────┘  │
└────────────────────────────┬─────────────────────────────────────────┘
                             │  HTTP (localhost:4000)
                             ▼
┌──────────────────────────────────────────────────────────────────────┐
│           Node.js Render Server (:4000)                              │
│   Vite (:9000) → Puppeteer → PNG frames → FFmpeg → MP4              │
│   Motion Canvas animation engine                                     │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Prerequisites

Install these **before** starting project setup:

| Tool | Min Version | Purpose | Install |
|------|-------------|---------|---------|
| **Node.js** | v18+ | Frontend, Render Server, Motion Canvas | [nodejs.org](https://nodejs.org) |
| **npm** | v9+ | Node package manager | Comes with Node.js |
| **Python** | 3.10+ | Backend API server | [python.org](https://python.org) |
| **pip** | latest | Python package manager | Comes with Python |
| **FFmpeg** | 5.0+ | Video encoding (PNG → MP4, audio stitching) | `sudo apt install ffmpeg` |
| **ffprobe** | 5.0+ | Audio duration probing | Comes with FFmpeg |
| **Google Chrome / Chromium** | latest | Puppeteer uses it to capture frames | `sudo apt install chromium-browser` |
| **Git** | latest | Version control | `sudo apt install git` |

### Verify installations:

```bash
node --version      # v18+
npm --version       # v9+
python3 --version   # 3.10+
ffmpeg -version     # 5.0+
ffprobe -version    # should be available
chromium --version  # or google-chrome --version
```

---

## Repository Structure

```
my-animation/
├── package.json              # Root — Motion Canvas + Render Server deps
├── server.render.js          # Node.js Render Server (port 4000)
├── vite.config.ts            # Vite config for Motion Canvas
├── tsconfig.json             # TypeScript config
│
├── src/                      # Motion Canvas animation source
│   ├── project.ts            # Motion Canvas project definition
│   ├── variables.json        # Runtime variables (written by backend)
│   └── scenes/
│       └── example.tsx       # Main animation scene
│
├── backend/                  # Python FastAPI backend
│   ├── main.py               # App entry point
│   ├── config.py             # Settings loader (pydantic-settings)
│   ├── .env                  # ⚠️  YOUR API KEYS GO HERE (not in git)
│   ├── requirements.txt      # Python dependencies
│   ├── routers/
│   │   ├── content.py        # /api/content/* endpoints
│   │   ├── image.py          # /api/image/* endpoints
│   │   └── render.py         # /api/render/* endpoints
│   ├── services/
│   │   ├── gemini_service.py # Google Gemini integration
│   │   ├── comfyui_service.py# ComfyUI image generation
│   │   ├── tts_service.py    # Text-to-Speech via ComfyUI
│   │   └── render_service.py # Full pipeline orchestrator
│   ├── models/
│   │   └── schemas.py        # Pydantic request/response models
│   └── utils/
│       └── job_store.py      # In-memory job tracker
│
├── frontend/                 # Next.js frontend
│   ├── package.json          # Frontend deps (Next.js, React, Tailwind)
│   ├── next.config.ts        # API proxy config
│   ├── tailwind.config.ts    # Tailwind CSS config
│   ├── app/                  # Next.js App Router pages
│   ├── components/           # React UI components
│   └── lib/
│       ├── api.ts            # Typed API client
│       └── types.ts          # TypeScript interfaces
│
├── output/                   # Rendered video + audio output
│   └── audio/                # Generated narration audio files
│
└── public/                   # Static assets (background images)
```

---

## Environment Variables & API Keys

### Backend `.env` file

Create the file at `backend/.env`:

```bash
cp backend/.env.example backend/.env   # or create from scratch
```

**Full list of environment variables:**

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `GEMINI_API_KEY` | **YES** | _(none)_ | Google Gemini API key for content generation |
| `GEMINI_MODEL` | No | `gemini-2.0-flash` | Gemini model name (e.g. `gemini-2.0-flash`, `gemini-1.5-pro`) |
| `COMFYUI_URL` | **YES** | `http://110.93.240.151:8190` | ComfyUI server URL for image generation |
| `COMFYUI_TTS_URL` | **YES** | `http://110.93.240.151:8190` | ComfyUI server URL for TTS (can be same as above) |
| `TTS_REFERENCE_AUDIO` | No | `Admission Counsellor USA English.mp3` | Reference voice audio filename for ChatterboxTTS |
| `RENDER_WORKER_DIR` | No | `/home/syed/animations/my-animation` | Absolute path to this project root on your machine |
| `HOST` | No | `0.0.0.0` | Backend server bind host |
| `PORT` | No | `8000` | Backend server bind port |
| `CORS_ORIGINS` | No | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed CORS origins |

### Example `backend/.env` file:

```env
# ─── REQUIRED ────────────────────────────────────────────────────
GEMINI_API_KEY=AIzaSyBV21_USrBGCo38bZki1LIQRwsvxWI-bM0

# ─── ComfyUI (Image Generation + TTS) ───────────────────────────
COMFYUI_URL=http://110.93.240.151:8190
COMFYUI_TTS_URL=http://110.93.240.151:8190
TTS_REFERENCE_AUDIO=Admission Counsellor USA English.mp3

# ─── Gemini Model ───────────────────────────────────────────────
GEMINI_MODEL=gemini-2.0-flash

# ─── Project Path (change to YOUR local path) ───────────────────
RENDER_WORKER_DIR=/home/syed/animations/my-animation

# ─── Server ─────────────────────────────────────────────────────
HOST=0.0.0.0
PORT=8000
CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

### Frontend Environment (Optional)

The frontend reads one optional env variable. Create `frontend/.env.local` if the backend is not on `localhost:8000`:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

---

## How to Get the API Keys

### 1. Google Gemini API Key (`GEMINI_API_KEY`)

1. Go to [Google AI Studio](https://aistudio.google.com/apikey)
2. Sign in with your Google account
3. Click **"Create API Key"**
4. Copy the key and paste it into `backend/.env`

> **Free tier** is available with rate limits. Paid tier for production.

### 2. ComfyUI Server (`COMFYUI_URL` / `COMFYUI_TTS_URL`)

ComfyUI is a self-hosted AI image/audio generation server. You need:

- A running ComfyUI instance with the following models loaded:
  - **Image generation (Flux 2):**
    - `flux2_dev_fp8mixed.safetensors` (UNet / Diffusion model)
    - `flux2-vae.safetensors` (VAE)
    - `mistral_3_small_flux2_fp8.safetensors` (CLIP)
  - **TTS (ChatterboxTTS):**
    - `resembleai_default_voice` model pack
    - A reference audio file (e.g., `Admission Counsellor USA English.mp3`) in ComfyUI's `input/` folder
- The ComfyUI URL must be accessible from the backend server

> If you don't have ComfyUI, you can skip image/audio generation with `skip_image: true` and `skip_audio: true` in API requests.

---

## Backend Setup

```bash
cd backend

# 1. Create Python virtual environment
python3 -m venv .venv
source .venv/bin/activate        # Linux / macOS
# .venv\Scripts\activate         # Windows

# 2. Install Python dependencies
pip install -r requirements.txt

# 3. Create .env file with your API keys (see above)
nano .env  # or use any editor

# 4. Start the backend server
uvicorn main:app --reload --port 8000
```

Backend runs at: **http://localhost:8000**
API docs at: **http://localhost:8000/docs** (Swagger UI)

### Python Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| `fastapi` | 0.115.6 | Web framework |
| `uvicorn[standard]` | 0.34.0 | ASGI server |
| `httpx` | 0.28.1 | Async HTTP client (Gemini, ComfyUI calls) |
| `python-dotenv` | 1.0.1 | Load `.env` files |
| `python-multipart` | 0.0.20 | File upload support |
| `aiofiles` | 24.1.0 | Async file I/O |
| `pydantic` | 2.10.4 | Data validation |
| `pydantic-settings` | 2.7.1 | Settings from env/`.env` |

---

## Frontend Setup

```bash
cd frontend

# 1. Install Node.js dependencies
npm install

# 2. (Optional) Create .env.local if backend is not on localhost:8000
echo "NEXT_PUBLIC_API_URL=http://localhost:8000" > .env.local

# 3. Start the dev server
npm run dev
```

Frontend runs at: **http://localhost:3000**

### Frontend Dependencies

| Package | Purpose |
|---------|---------|
| `next` 15.x | React framework (App Router) |
| `react` 19.x | UI library |
| `tailwindcss` 3.x | Utility-first CSS |
| `typescript` 5.x | Type safety |

---

## Motion Canvas Render Server

The render server is a Node.js/Express app that uses Puppeteer + FFmpeg to render Motion Canvas animations into MP4 video.

```bash
# From the project root (my-animation/)

# 1. Install Node.js dependencies
npm install

# 2. Start the render server
npm run render
# or: node server.render.js
```

Render server runs at: **http://localhost:4000**

### Root Node.js Dependencies

| Package | Purpose |
|---------|---------|
| `@motion-canvas/2d` | 2D animation engine |
| `@motion-canvas/core` | Core animation library |
| `@motion-canvas/ffmpeg` | FFmpeg integration |
| `express` | HTTP server for render endpoints |
| `puppeteer` | Headless Chrome for frame capture |
| `@motion-canvas/vite-plugin` | Vite plugin (dev) |
| `vite` | Dev server for Motion Canvas |

---

## Running the Full Stack

You need **3 terminal windows** running simultaneously:

### Terminal 1 — Backend (FastAPI)
```bash
cd backend
source .venv/bin/activate
uvicorn main:app --reload --port 8000
```

### Terminal 2 — Render Server (Node.js)
```bash
# from project root
npm run render
```

### Terminal 3 — Frontend (Next.js)
```bash
cd frontend
npm run dev
```

### Or use the root `package.json` shortcuts:
```bash
npm run backend    # starts FastAPI backend
npm run render     # starts Node.js render server
npm run frontend   # starts Next.js frontend
```

### Startup Order

1. **Backend** (port 8000) — must start first
2. **Render Server** (port 4000) — must be running before render requests
3. **Frontend** (port 3000) — user-facing UI

---

## API Endpoints Reference

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/content/generate` | Generate slides + image prompts via Gemini |
| `POST` | `/api/image/generate` | Generate a background image via ComfyUI |
| `POST` | `/api/image/upload` | Upload a custom background image |
| `POST` | `/api/render` | Start full pipeline (returns `job_id`) |
| `GET` | `/api/render/{job_id}` | Poll render job status & progress |
| `GET` | `/api/render/{job_id}/download` | Download rendered MP4 video |
| `GET` | `/api/render` | List recent render jobs |
| `GET` | `/health` | Health check |

### Quick Test

```bash
# Health check
curl http://localhost:8000/health

# Generate content only (requires GEMINI_API_KEY)
curl -X POST http://localhost:8000/api/content/generate \
  -H "Content-Type: application/json" \
  -d '{"topic": "What is Machine Learning?", "slide_count": 3}'

# Full render (requires all services running)
curl -X POST http://localhost:8000/api/render \
  -H "Content-Type: application/json" \
  -d '{"topic": "Solar System", "duration": 30}'
```

---

## External Services

### Ports Used

| Port | Service | Description |
|------|---------|-------------|
| `3000` | Next.js Frontend | User-facing web UI |
| `4000` | Node.js Render Server | Puppeteer + FFmpeg render service |
| `8000` | FastAPI Backend | Main API, orchestration |
| `8190` | ComfyUI (external) | Image generation + TTS (Flux 2, ChatterboxTTS) |
| `9000` | Vite (internal) | Motion Canvas dev server (managed by render server) |

### ComfyUI Required Models

For **image generation** (Flux 2 workflow):
- **UNet:** `flux2_dev_fp8mixed.safetensors`
- **VAE:** `flux2-vae.safetensors`
- **CLIP:** `mistral_3_small_flux2_fp8.safetensors`

For **TTS** (ChatterboxTTS workflow):
- **Model pack:** `resembleai_default_voice`
- **Reference audio:** Place your reference `.mp3` in ComfyUI's `input/` directory

### Image Output Specs
- Resolution: **1248 × 832** pixels
- Steps: 30
- Sampler: Euler
- Guidance scale: 7

---

## Common Issues & Troubleshooting

| Problem | Solution |
|---------|----------|
| `GEMINI_API_KEY` not set | Create `backend/.env` and add your key |
| ComfyUI connection refused | Verify `COMFYUI_URL` in `.env`, ensure ComfyUI server is running |
| Puppeteer can't find Chrome | Install Chromium: `sudo apt install chromium-browser` |
| FFmpeg not found | Install: `sudo apt install ffmpeg` |
| Port already in use | Kill the process: `fuser -k 8000/tcp` (replace port number) |
| Vite port conflict (9000) | The render server auto-kills orphaned Vite processes |
| `RENDER_WORKER_DIR` wrong | Set it to the absolute path of the project root |
| CORS errors in browser | Add your frontend URL to `CORS_ORIGINS` in `.env` |
| Backend `.venv` not found | Run `python3 -m venv .venv` in `backend/` directory |
| TTS reference audio missing | Place the `.mp3` file in ComfyUI's `input/` directory |

---

## Git Ignore Rules

Make sure these are **NOT** committed to version control:

```
backend/.env          # API keys & secrets
backend/.venv/        # Python virtual environment
node_modules/         # Node.js packages
output/               # Rendered videos & audio
public/*.png          # Generated background images
src/variables.json    # Runtime-generated scene config
```

---

## Checklist for New Developers

- [ ] Node.js v18+ installed
- [ ] Python 3.10+ installed
- [ ] FFmpeg installed and in PATH
- [ ] Chrome/Chromium installed (for Puppeteer)
- [ ] `backend/.env` created with `GEMINI_API_KEY`
- [ ] `COMFYUI_URL` configured (or plan to use `skip_image`/`skip_audio`)
- [ ] `RENDER_WORKER_DIR` set to your local project path
- [ ] `npm install` run in project root
- [ ] `npm install` run in `frontend/`
- [ ] Python venv created and `pip install -r requirements.txt` done
- [ ] All 3 servers running (backend :8000, render :4000, frontend :3000)
- [ ] Health check passes: `curl http://localhost:8000/health`

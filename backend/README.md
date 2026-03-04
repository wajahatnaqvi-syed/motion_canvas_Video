# AI Video Generation Pipeline — Backend

Production-ready FastAPI backend for the AI video generation pipeline.

## Architecture

```
User submits topic  ──►  Gemini API  ──►  slides + image prompt
                                              │
                                              ▼
                                        ComfyUI API  ──►  background image
                                              │
                                              ▼
                                    Motion Canvas + Puppeteer  ──►  PNG frames
                                              │
                                              ▼
                                          FFmpeg  ──►  MP4 video
```

## Quick Start

```bash
cd backend

# Create virtual environment
python3 -m venv .venv
source .venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Configure environment (edit .env with your API keys)
cp .env .env.local  # optional: override settings

# Run the server
uvicorn main:app --reload --port 8000
```

The API is available at **http://localhost:8000**.  
Interactive docs at **http://localhost:8000/docs**.

## API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/content/generate` | Generate slides + image prompt (Gemini only) |
| `POST` | `/api/image/generate` | Generate background image (ComfyUI only) |
| `POST` | `/api/image/upload` | Upload a custom background image |
| `POST` | `/api/render` | Start full render pipeline (returns job_id) |
| `GET`  | `/api/render/{job_id}` | Poll render job status |
| `GET`  | `/api/render/{job_id}/download` | Download rendered MP4 |
| `GET`  | `/api/render` | List recent render jobs |
| `GET`  | `/health` | Health check |

## Example Usage

### Generate content preview
```bash
curl -X POST http://localhost:8000/api/content/generate \
  -H "Content-Type: application/json" \
  -d '{"topic": "What is Quantum Computing?"}'
```

### Start a full render
```bash
curl -X POST http://localhost:8000/api/render \
  -H "Content-Type: application/json" \
  -d '{"topic": "Machine Learning Basics", "circle_color": "#D4AF37"}'
```

Response:
```json
{"job_id": "a1b2c3d4e5f6", "status": "queued", "message": "Render job queued"}
```

### Poll status
```bash
curl http://localhost:8000/api/render/a1b2c3d4e5f6
```

### Download video
```bash
curl -O http://localhost:8000/api/render/a1b2c3d4e5f6/download
```

## Project Structure

```
backend/
├── main.py                 # FastAPI app entry, CORS, lifespan
├── config.py               # Settings from .env (pydantic-settings)
├── .env                    # Environment variables
├── requirements.txt        # Python dependencies
├── render_worker.js        # Node.js subprocess for Motion Canvas rendering
├── routers/
│   ├── content.py          # /api/content/* endpoints
│   ├── image.py            # /api/image/* endpoints
│   └── render.py           # /api/render/* endpoints
├── services/
│   ├── gemini_service.py   # Gemini API integration
│   ├── comfyui_service.py  # ComfyUI API integration
│   └── render_service.py   # Pipeline orchestrator (background task)
├── models/
│   └── schemas.py          # Pydantic request/response models
├── utils/
│   └── job_store.py        # In-memory job tracking
└── tests/
    └── test_services.py    # Unit tests
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `GEMINI_API_KEY` | — | Google Gemini API key |
| `GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model name |
| `COMFYUI_URL` | `http://110.93.240.151:8190` | ComfyUI server URL |
| `RENDER_WORKER_DIR` | `../` (parent dir) | Path to Motion Canvas project root |
| `HOST` | `0.0.0.0` | Server bind host |
| `PORT` | `8000` | Server bind port |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated allowed origins |



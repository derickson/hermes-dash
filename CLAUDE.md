# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Hermes Dashboard — a read-only monitoring dashboard for the Hermes AI agent. Displays sessions, cron jobs, tool usage, and cost metrics. Data comes from `~/.hermes/state.db` (SQLite) and `~/.hermes/cron/` (JSON + markdown files).

## Running

```bash
./start.sh          # creates venv, installs deps, starts server on :8050
PORT=9000 ./start.sh  # custom port
```

Backend only (if venv already exists):
```bash
source .venv/bin/activate
cd backend && uvicorn main:app --host 0.0.0.0 --port 8050 --reload
```

Venv lives at `~/.venvs/hermes-dash` with a `.venv` symlink at the project root for uv/IDE discovery.

## Architecture

**Backend** (`backend/`): FastAPI serving both the REST API (`/api/*`) and the frontend as static files.
- `main.py` — FastAPI app with route definitions, mounts `frontend/` as static files at `/`
- `data_sources.py` — `HermesDB` (SQLite reader) and `CronReader` (JSON/file reader), all read-only
- SQLite is opened in read-only mode (`?mode=ro`); no writes ever happen
- Dependencies: just `fastapi` + `uvicorn` (Python 3.12, venv at `~/.venvs/hermes-dash`)

**Frontend** (`frontend/`): Vanilla HTML/CSS/JS single-page dashboard, no build step.
- `index.html` — page structure with CSS Grid layout
- `style.css` — dark theme (#0d1117 background, #7c3aed purple accent)
- `app.js` — polls all `/api/*` endpoints every 120 seconds, renders dashboard

**Key data flow**: Frontend JS polls → FastAPI endpoints → `HermesDB`/`CronReader` read from `~/.hermes/` → JSON responses rendered in DOM.

## macOS Service

The dashboard runs as a launchd LaunchAgent (`com.dave.hermes-dash`) so it stays up permanently.
- Plist: `~/Library/LaunchAgents/com.dave.hermes-dash.plist`
- Logs: `~/.hermes/hermes-dash.log`
- Runs uvicorn directly from the venv (no `--reload`); restart with `launchctl unload` then `load`
- `KeepAlive` is enabled so it auto-restarts on crash

## API Endpoints

- `GET /api/overview` — summary stats (counts, costs, sources, models)
- `GET /api/sessions?limit=&offset=&source=` — paginated session list
- `GET /api/sessions/{id}` — session detail with messages (content truncated to 500 chars)
- `GET /api/tools` — tool usage counts (merges `tool_name` column + parsed `tool_calls` JSON)
- `GET /api/cron` — cron job statuses with recent output filenames
- `GET /api/cron/{job_id}/output/{filename}` — raw cron output content

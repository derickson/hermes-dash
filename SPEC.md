# Hermes Dashboard — Project Specification

## Overview

A fullscreen, dark-themed, auto-refreshing web dashboard that provides real-time visibility into a **Hermes AI agent** — its recent conversations, scheduled tasks, tool usage, and operational metrics.

**Stack:** FastAPI (Python backend) + Vanilla JS/HTML/CSS frontend (served by FastAPI static files)
**Auto-refresh:** Every 2 minutes via frontend polling

---

## Architecture

```
hermes-dash/
├── backend/
│   ├── main.py              # FastAPI app, serves API + static files
│   ├── data_sources.py      # SQLite reader + cron jobs reader
│   └── requirements.txt     # FastAPI, uvicorn
├── frontend/
│   ├── index.html           # Single-page dashboard
│   ├── style.css            # Dark theme styles
│   └── app.js               # Dashboard logic + auto-refresh
├── SPEC.md
├── README.md
├── start.sh                 # Launch script
└── .gitignore
```

No build step needed — vanilla JS frontend served as static files by FastAPI.

---

## Data Sources

All data is **read-only** from the Hermes agent's local storage.

### 1. SQLite Session Database
- **Path:** `~/.hermes/state.db`
- **Tables:**
  - `sessions` — conversation sessions with metadata
    - `id` TEXT PK, `source` TEXT (cli/discord/cron), `model` TEXT, `title` TEXT
    - `started_at` REAL (unix timestamp), `ended_at` REAL
    - `message_count` INT, `tool_call_count` INT
    - `input_tokens` INT, `output_tokens` INT, `cache_read_tokens` INT, `cache_write_tokens` INT, `reasoning_tokens` INT
    - `estimated_cost_usd` REAL, `actual_cost_usd` REAL
    - `end_reason` TEXT, `parent_session_id` TEXT
  - `messages` — individual messages within sessions
    - `id` INT PK, `session_id` TEXT FK, `role` TEXT (user/assistant/tool/session_meta)
    - `content` TEXT, `tool_calls` TEXT (JSON array), `tool_name` TEXT
    - `timestamp` REAL, `token_count` INT, `finish_reason` TEXT

### 2. Cron Jobs
- **Path:** `~/.hermes/cron/jobs.json`
- **Format:** JSON with `jobs` array, each containing:
  - `id`, `name`, `prompt`, `schedule` (with `kind`, `expr`, `display`)
  - `enabled`, `state`, `last_run_at`, `last_status`, `last_error`
  - `next_run_at`, `deliver`, `repeat` (with `times`, `completed`)
  - `origin` (platform, chat_id, chat_name)

### 3. Cron Output
- **Path:** `~/.hermes/cron/output/<job_id>/`
- **Format:** Markdown files named `YYYY-MM-DD_HH-MM-SS.md`

---

## API Endpoints

All endpoints return JSON. Base path: `/api`

### `GET /api/overview`
Dashboard summary stats:
```json
{
  "total_sessions": 25,
  "total_messages": 905,
  "sessions_today": 8,
  "sessions_this_week": 20,
  "total_tool_calls": 142,
  "total_cost_usd": 1.23,
  "cost_today_usd": 0.45,
  "sources": {"cli": 5, "discord": 18, "cron": 2},
  "top_models": [{"model": "anthropic/claude-opus-4.6", "count": 20}],
  "last_updated": "2026-03-31T05:38:00Z"
}
```

### `GET /api/sessions?limit=20&offset=0&source=all`
Recent sessions list:
```json
{
  "sessions": [
    {
      "id": "20260331_053542_379054f3",
      "source": "discord",
      "model": "anthropic/claude-opus-4.6",
      "title": "hermes-dash project",
      "started_at": "2026-03-31T05:35:42Z",
      "ended_at": null,
      "duration_seconds": 120,
      "message_count": 8,
      "tool_call_count": 2,
      "input_tokens": 15000,
      "output_tokens": 3000,
      "estimated_cost_usd": 0.12
    }
  ],
  "total": 25
}
```

### `GET /api/sessions/<session_id>`
Session detail with messages (for expandable view):
```json
{
  "session": { ... },
  "messages": [
    {"role": "user", "content": "...", "timestamp": "..."},
    {"role": "assistant", "content": "...", "tool_calls": [...], "timestamp": "..."},
    {"role": "tool", "tool_name": "terminal", "content": "...", "timestamp": "..."}
  ]
}
```

### `GET /api/tools`
Tool usage analytics:
```json
{
  "tool_calls_total": 142,
  "tool_calls_today": 35,
  "tools": [
    {"name": "terminal", "count": 45, "last_used": "2026-03-31T05:38:00Z"},
    {"name": "web_search", "count": 20, "last_used": "2026-03-31T04:00:00Z"}
  ]
}
```

### `GET /api/cron`
Cron jobs status:
```json
{
  "jobs": [
    {
      "id": "10586267e186",
      "name": "morning-gather",
      "schedule_display": "30 3 * * *",
      "enabled": true,
      "state": "scheduled",
      "last_run_at": "2026-03-31T03:30:25Z",
      "last_status": "ok",
      "next_run_at": "2026-04-01T03:30:00Z",
      "deliver": "local",
      "repeat": {"times": null, "completed": 1},
      "recent_outputs": [
        {"file": "2026-03-31_03-30-25.md", "timestamp": "2026-03-31T03:30:25Z"}
      ]
    }
  ],
  "updated_at": "2026-03-31T04:20:44Z"
}
```

### `GET /api/cron/<job_id>/output/<filename>`
Returns the content of a specific cron output file.

---

## Frontend Design

### Layout
Full-screen, single-page dashboard with a **CSS Grid** layout:

```
┌──────────────────────────────────────────────────┐
│  HERMES DASHBOARD                   Last: 2m ago │
├────────────────────┬─────────────────────────────┤
│                    │                             │
│   STATS CARDS      │    RECENT SESSIONS          │
│   (4 cards grid)   │    (scrollable list)        │
│                    │                             │
├────────────────────┼─────────────────────────────┤
│                    │                             │
│   CRON JOBS        │    TOOL USAGE               │
│   (status cards)   │    (bar chart / list)       │
│                    │                             │
└────────────────────┴─────────────────────────────┘
```

### Stats Cards (top-left)
- **Sessions Today** — count with sparkline trend
- **Messages Today** — total messages
- **Tool Calls Today** — total tool invocations
- **Cost Today** — estimated USD spend

### Recent Sessions (top-right)
- Scrollable list of recent sessions
- Each row shows: source icon (🖥️ cli / 💬 discord / ⏰ cron), title/id, model, duration, message count, tool calls
- Click to expand and see message flow (user → assistant → tool calls)
- Color-coded by source

### Cron Jobs (bottom-left)
- Card per job showing name, schedule, status
- Green dot = enabled & ok, yellow = enabled & pending, red = last error, gray = disabled
- Shows next run time as countdown
- Click to see recent outputs

### Tool Usage (bottom-right)
- Horizontal bar chart of top tools by usage count
- Shows tool name and count
- Color gradient for visual appeal

### Theme
- **Background:** #0d1117 (GitHub dark)
- **Cards:** #161b22 with subtle border #30363d
- **Text:** #e6edf3 (primary), #8b949e (secondary)
- **Accent:** #7c3aed (purple, Hermes brand)
- **Success:** #3fb950, **Warning:** #d29922, **Error:** #f85149
- **Font:** system-ui, -apple-system, sans-serif
- **Monospace:** 'JetBrains Mono', 'Fira Code', monospace (for code/IDs)

### Auto-Refresh
- Polls `/api/overview`, `/api/sessions`, `/api/tools`, `/api/cron` every 120 seconds
- Shows "Last updated: Xs ago" in header with countdown
- Subtle pulse animation on refresh
- Manual refresh button

---

## Implementation Notes

1. **SQLite access:** Use `sqlite3` stdlib, open in read-only mode (`?mode=ro`), use `check_same_thread=False`
2. **Tool call extraction:** Parse the `tool_calls` JSON column from messages table to get tool names and arguments
3. **Timestamps:** SQLite stores as Unix floats — convert to ISO 8601 for API, format as relative time in frontend
4. **CORS:** Not needed since frontend is served by the same FastAPI server
5. **No auth:** This is a local-only dashboard
6. **Port:** Default 8050 (configurable via `PORT` env var)
7. **Startup:** `start.sh` creates venv, installs deps, launches uvicorn

---

## Non-Goals (v1)
- No WebSocket/SSE (simple polling is fine for 2-min intervals)
- No historical charts/graphs beyond current data
- No ability to modify/cancel sessions or cron jobs
- No authentication (local network only)
- No database for the dashboard itself (pure read-only from Hermes data)

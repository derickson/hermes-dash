# Hermes Dashboard

A fullscreen, dark-themed, auto-refreshing web dashboard for monitoring a [Hermes](https://github.com/your/hermes) AI agent.

## Features

- **Recent Sessions** — see all conversations across CLI, Discord, and cron
- **Cron Jobs** — monitor scheduled tasks, next runs, and output history
- **Tool Usage** — track which tools the agent uses most
- **Cost Tracking** — estimated API costs per session and daily totals
- **Auto-Refresh** — updates every 2 minutes

## Quick Start

```bash
./start.sh
```

Then open http://localhost:8050

## Stack

- **Backend:** FastAPI + uvicorn (Python)
- **Frontend:** Vanilla HTML/CSS/JS (no build step)
- **Data:** Reads from Hermes SQLite DB + cron jobs JSON (read-only)

## Configuration

Set `PORT` environment variable to change the default port (8050).

The dashboard reads from `~/.hermes/state.db` and `~/.hermes/cron/jobs.json`.

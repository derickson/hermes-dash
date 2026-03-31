# Hermes Dashboard

A fullscreen, dark-themed, auto-refreshing web dashboard for monitoring a [Hermes](https://github.com/your/hermes) AI agent.

<img width="1334" height="990" alt="image" src="https://github.com/user-attachments/assets/819d1684-7ea7-4510-8b5f-4b701a34aac1" />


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

## Running as a macOS Service

To keep the dashboard running permanently (survives reboots, auto-restarts on crash), register it as a LaunchAgent:

```bash
# Install the plist
cp com.dave.hermes-dash.plist ~/Library/LaunchAgents/

# Load (start) the service
launchctl load ~/Library/LaunchAgents/com.dave.hermes-dash.plist
```

| Action | Command |
|--------|---------|
| Stop | `launchctl unload ~/Library/LaunchAgents/com.dave.hermes-dash.plist` |
| Start | `launchctl load ~/Library/LaunchAgents/com.dave.hermes-dash.plist` |
| Check status | `launchctl list \| grep hermes-dash` |
| View logs | `tail -f ~/.hermes/hermes-dash.log` |

The service starts automatically on login and logs to `~/.hermes/hermes-dash.log`.

## Configuration

Set `PORT` environment variable to change the default port (8050).

The dashboard reads from `~/.hermes/state.db` and `~/.hermes/cron/jobs.json`.

"""Hermes Dashboard - FastAPI backend."""

import os
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from data_sources import HermesDB, CronReader, GatewayReader

app = FastAPI(title="Hermes Dashboard API")

# CORS for local dev
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

db = HermesDB()
cron = CronReader()
gateway = GatewayReader()


@app.get("/api/overview")
def api_overview():
    return db.get_overview()


@app.get("/api/sessions")
def api_sessions(
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    source: str = Query("all"),
):
    return db.get_sessions(limit=limit, offset=offset, source=source)


@app.get("/api/sessions/{session_id}")
def api_session_detail(session_id: str):
    result = db.get_session_detail(session_id)
    if result is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return result


@app.get("/api/tools")
def api_tools():
    return db.get_tool_usage()


@app.get("/api/gateway")
def api_gateway():
    return gateway.get_status()


@app.get("/api/activity")
def api_activity(days: int = Query(5, ge=1, le=365)):
    return db.get_activity_histogram(days=days)


@app.get("/api/cron")
def api_cron():
    return cron.get_cron_jobs()


@app.get("/api/cron/{job_id}/output/{filename}")
def api_cron_output(job_id: str, filename: str):
    content = cron.get_cron_output(job_id, filename)
    if content is None:
        raise HTTPException(status_code=404, detail="Output not found")
    return {"content": content}


# Mount frontend static files last (catch-all)
frontend_dir = Path(__file__).parent.parent / "frontend"
if frontend_dir.is_dir():
    app.mount("/", StaticFiles(directory=str(frontend_dir), html=True), name="frontend")


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8050))
    uvicorn.run(app, host="0.0.0.0", port=port)

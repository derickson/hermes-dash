"""Data source readers for Hermes Dashboard."""

import json
import sqlite3
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Optional


def _ts_to_iso(ts) -> Optional[str]:
    """Convert Unix timestamp float to ISO 8601 string."""
    if ts is None:
        return None
    try:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).isoformat()
    except (ValueError, TypeError, OSError):
        return None


def _today_start() -> float:
    """Unix timestamp for start of today (UTC)."""
    now = datetime.now(timezone.utc)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return start.timestamp()


def _week_start() -> float:
    """Unix timestamp for start of this week (Monday, UTC)."""
    now = datetime.now(timezone.utc)
    start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    return start.timestamp()


class HermesDB:
    """Read-only access to Hermes state.db."""

    def __init__(self):
        self.db_path = Path.home() / ".hermes" / "state.db"

    def _connect(self):
        if not self.db_path.exists():
            return None
        try:
            uri = f"file:{self.db_path}?mode=ro"
            conn = sqlite3.connect(uri, check_same_thread=False, uri=True)
            conn.row_factory = sqlite3.Row
            return conn
        except sqlite3.Error:
            return None

    def _query(self, sql, params=(), fetchone=False):
        conn = self._connect()
        if not conn:
            return None
        try:
            cur = conn.execute(sql, params)
            return cur.fetchone() if fetchone else cur.fetchall()
        except sqlite3.Error:
            return [] if not fetchone else None
        finally:
            conn.close()

    def get_overview(self) -> dict:
        today = _today_start()
        week = _week_start()

        row = self._query("SELECT COUNT(*) as c FROM sessions", fetchone=True)
        total_sessions = row["c"] if row else 0

        row = self._query("SELECT COUNT(*) as c FROM messages", fetchone=True)
        total_messages = row["c"] if row else 0

        row = self._query("SELECT COUNT(*) as c FROM sessions WHERE started_at >= ?", (today,), fetchone=True)
        sessions_today = row["c"] if row else 0

        row = self._query("SELECT COUNT(*) as c FROM sessions WHERE started_at >= ?", (week,), fetchone=True)
        sessions_this_week = row["c"] if row else 0

        row = self._query("SELECT COUNT(*) as c FROM messages WHERE tool_name IS NOT NULL", fetchone=True)
        total_tool_calls = row["c"] if row else 0

        row = self._query("SELECT COALESCE(SUM(estimated_cost_usd), 0) as c FROM sessions", fetchone=True)
        total_cost_usd = round(row["c"], 4) if row else 0

        row = self._query("SELECT COALESCE(SUM(estimated_cost_usd), 0) as c FROM sessions WHERE started_at >= ?", (today,), fetchone=True)
        cost_today_usd = round(row["c"], 4) if row else 0

        sources_rows = self._query("SELECT source, COUNT(*) as c FROM sessions GROUP BY source") or []
        sources = {r["source"]: r["c"] for r in sources_rows}

        model_rows = self._query("SELECT model, COUNT(*) as c FROM sessions WHERE model IS NOT NULL GROUP BY model ORDER BY c DESC LIMIT 10") or []
        top_models = [{"model": r["model"], "count": r["c"]} for r in model_rows]

        return {
            "total_sessions": total_sessions,
            "total_messages": total_messages,
            "sessions_today": sessions_today,
            "sessions_this_week": sessions_this_week,
            "total_tool_calls": total_tool_calls,
            "total_cost_usd": total_cost_usd,
            "cost_today_usd": cost_today_usd,
            "sources": sources,
            "top_models": top_models,
            "last_updated": datetime.now(timezone.utc).isoformat(),
        }

    def get_sessions(self, limit: int = 20, offset: int = 0, source: str = "all") -> dict:
        where = ""
        params: list = []
        if source and source != "all":
            where = "WHERE source = ?"
            params.append(source)

        row = self._query(f"SELECT COUNT(*) as c FROM sessions {where}", params, fetchone=True)
        total = row["c"] if row else 0

        rows = self._query(
            f"""SELECT id, source, model, title, started_at, ended_at,
                       message_count, tool_call_count, input_tokens, output_tokens,
                       estimated_cost_usd
                FROM sessions {where}
                ORDER BY started_at DESC
                LIMIT ? OFFSET ?""",
            params + [limit, offset],
        ) or []

        sessions = []
        for r in rows:
            started = r["started_at"]
            ended = r["ended_at"]
            duration = round(ended - started, 1) if (started and ended) else None
            sessions.append({
                "id": r["id"],
                "source": r["source"],
                "model": r["model"],
                "title": r["title"],
                "started_at": _ts_to_iso(started),
                "ended_at": _ts_to_iso(ended),
                "duration_seconds": duration,
                "message_count": r["message_count"],
                "tool_call_count": r["tool_call_count"],
                "input_tokens": r["input_tokens"],
                "output_tokens": r["output_tokens"],
                "estimated_cost_usd": r["estimated_cost_usd"],
            })

        return {"sessions": sessions, "total": total}

    def get_session_detail(self, session_id: str) -> Optional[dict]:
        session = self._query(
            """SELECT id, source, model, title, started_at, ended_at,
                      message_count, tool_call_count, input_tokens, output_tokens,
                      estimated_cost_usd
               FROM sessions WHERE id = ?""",
            (session_id,),
            fetchone=True,
        )
        if not session:
            return None

        started = session["started_at"]
        ended = session["ended_at"]
        info = {
            "id": session["id"],
            "source": session["source"],
            "model": session["model"],
            "title": session["title"],
            "started_at": _ts_to_iso(started),
            "ended_at": _ts_to_iso(ended),
            "duration_seconds": round(ended - started, 1) if (started and ended) else None,
            "message_count": session["message_count"],
            "tool_call_count": session["tool_call_count"],
            "input_tokens": session["input_tokens"],
            "output_tokens": session["output_tokens"],
            "estimated_cost_usd": session["estimated_cost_usd"],
        }

        msg_rows = self._query(
            """SELECT role, content, tool_calls, tool_name, timestamp
               FROM messages WHERE session_id = ? ORDER BY timestamp""",
            (session_id,),
        ) or []

        messages = []
        for m in msg_rows:
            content = m["content"]
            if content and len(content) > 500:
                content = content[:500] + "…"
            tool_calls = None
            if m["tool_calls"]:
                try:
                    tool_calls = json.loads(m["tool_calls"])
                except (json.JSONDecodeError, TypeError):
                    tool_calls = m["tool_calls"]
            messages.append({
                "role": m["role"],
                "content": content,
                "tool_calls": tool_calls,
                "tool_name": m["tool_name"],
                "timestamp": _ts_to_iso(m["timestamp"]),
            })

        return {"session": info, "messages": messages}

    def get_tool_usage(self) -> dict:
        today = _today_start()
        counts: dict[str, int] = {}

        # (a) messages where tool_name IS NOT NULL
        rows = self._query("SELECT tool_name, COUNT(*) as c FROM messages WHERE tool_name IS NOT NULL GROUP BY tool_name") or []
        for r in rows:
            counts[r["tool_name"]] = counts.get(r["tool_name"], 0) + r["c"]

        # (b) parse tool_calls JSON
        tc_rows = self._query("SELECT tool_calls FROM messages WHERE tool_calls IS NOT NULL") or []
        for r in tc_rows:
            try:
                calls = json.loads(r["tool_calls"])
                if isinstance(calls, list):
                    for call in calls:
                        name = None
                        if isinstance(call, dict):
                            fn = call.get("function")
                            if isinstance(fn, dict):
                                name = fn.get("name")
                        if name:
                            counts[name] = counts.get(name, 0) + 1
            except (json.JSONDecodeError, TypeError):
                pass

        total = sum(counts.values())

        # Today count
        row = self._query("SELECT COUNT(*) as c FROM messages WHERE tool_name IS NOT NULL AND timestamp >= ?", (today,), fetchone=True)
        today_count = row["c"] if row else 0

        tools = sorted(
            [{"name": k, "count": v} for k, v in counts.items()],
            key=lambda x: x["count"],
            reverse=True,
        )

        return {
            "tool_calls_total": total,
            "tool_calls_today": today_count,
            "tools": tools,
        }


class CronReader:
    """Read Hermes cron jobs and outputs."""

    def __init__(self):
        self.cron_dir = Path.home() / ".hermes" / "cron"
        self.jobs_file = self.cron_dir / "jobs.json"
        self.output_dir = self.cron_dir / "output"

    def get_cron_jobs(self) -> list:
        if not self.jobs_file.exists():
            return []
        try:
            data = json.loads(self.jobs_file.read_text())
        except (json.JSONDecodeError, OSError):
            return []

        jobs_list = data.get("jobs", [])
        result = []
        for j in jobs_list:
            job_id = j.get("id", "")
            # Get recent outputs
            out_dir = self.output_dir / job_id
            recent_outputs = []
            if out_dir.is_dir():
                files = sorted(out_dir.iterdir(), key=lambda f: f.name, reverse=True)
                recent_outputs = [f.name for f in files[:5]]

            result.append({
                "id": job_id,
                "name": j.get("name"),
                "schedule_display": j.get("schedule_display"),
                "enabled": j.get("enabled"),
                "state": j.get("state"),
                "last_run_at": j.get("last_run_at"),
                "last_status": j.get("last_status"),
                "next_run_at": j.get("next_run_at"),
                "deliver": j.get("deliver"),
                "repeat": j.get("repeat"),
                "recent_outputs": recent_outputs,
            })
        return result

    def get_cron_output(self, job_id: str, filename: str) -> Optional[str]:
        # Sanitize to prevent path traversal
        safe_job_id = Path(job_id).name
        safe_filename = Path(filename).name
        filepath = self.output_dir / safe_job_id / safe_filename
        if not filepath.is_file():
            return None
        try:
            return filepath.read_text()
        except OSError:
            return None

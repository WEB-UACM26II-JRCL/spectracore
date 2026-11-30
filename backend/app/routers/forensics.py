import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Header, HTTPException, Request

from app.config import MAX_WAV_BYTES
from app.db.database import get_connection, run_db
from app.services.forensics import analyze_wav_bytes

router = APIRouter(prefix="/api/v1/forensics", tags=["forensics"])


def _save_report_sync(report: dict[str, Any], project_id: str | None) -> dict[str, Any]:
    rid = str(uuid.uuid7())
    now = datetime.now(timezone.utc).isoformat()
    with get_connection() as conn:
        conn.execute(
            """INSERT INTO forensic_reports (
                id, project_id, filename, sha256, file_size_bytes, sample_rate,
                bit_depth, channels, duration_sec, dc_offset, peak_dbfs, rms_dbfs,
                clipping_events, max_clip_run, estimated_cutoff_hz, verdict, findings_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                rid, project_id, report["filename"], report["sha256"], report["file_size_bytes"],
                report["sample_rate"], report["bit_depth"], report["channels"], report["duration_sec"],
                report["dc_offset"], report["peak_dbfs"], report["rms_dbfs"], report["clipping_events"],
                report["max_clip_run"], report["estimated_cutoff_hz"], report["verdict"],
                json.dumps(report["findings"], ensure_ascii=False), now,
            ),
        )
    return {"id": rid, "project_id": project_id, "created_at": now, **report}


def _list_reports_sync() -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM forensic_reports ORDER BY created_at DESC LIMIT 30").fetchall()
        return [{**dict(r), "findings": json.loads(r["findings_json"])} for r in rows]


@router.post("/analyze")
async def analyze_wav(
    request: Request,
    x_filename: str = Header(default="audio.wav"),
    x_project_id: str | None = Header(default=None),
) -> dict[str, Any]:
    raw = await request.body()
    if len(raw) > MAX_WAV_BYTES:
        raise HTTPException(status_code=413, detail="El archivo WAV excede 30 MB")
    try:
        report = await asyncio.to_thread(analyze_wav_bytes, raw, x_filename)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return await run_db(_save_report_sync, report, x_project_id)


@router.get("/reports")
async def list_reports() -> list[dict[str, Any]]:
    return await run_db(_list_reports_sync)

import json
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import FileResponse

from app.config import AUDIO_DIR, MAX_WAV_BYTES
from app.db.database import get_connection, run_db
from app.schemas import ProjectCreate
from app.services.bundler import build_project_zip

router = APIRouter(prefix="/api/v1/projects", tags=["projects"])


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _list_projects_sync() -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute("SELECT * FROM projects ORDER BY updated_at DESC LIMIT 50").fetchall()
        return [dict(r) for r in rows]


def _get_project_sync(project_id: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM projects WHERE id = ?", (project_id,)).fetchone()
        if not row:
            return None
        proj = dict(row)
        proj["wiener_enabled"] = bool(proj["wiener_enabled"])
        proj["noise_region"] = json.loads(proj["noise_region_json"]) if proj["noise_region_json"] else None
        edits = conn.execute("SELECT * FROM spectral_edits WHERE project_id = ?", (project_id,)).fetchall()
        proj["spectral_edits"] = [{**dict(e), "enabled": bool(e["enabled"])} for e in edits]
        return proj


def _create_project_sync(payload: ProjectCreate) -> dict[str, Any]:
    pid = str(uuid.uuid7())
    now = _now_iso()
    noise_json = payload.noise_region.model_dump_json() if payload.noise_region else None
    with get_connection() as conn:
        conn.execute(
            """INSERT INTO projects (
                id, name, source_type, demo_seed, sample_rate, channels, duration_sec,
                source_sha256, eq_low_db, eq_mid_db, eq_high_db,
                wiener_enabled, wiener_alpha, wiener_beta, noise_region_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                pid, payload.name, payload.source_type, payload.demo_seed, payload.sample_rate,
                payload.channels, payload.duration_sec, payload.source_sha256, payload.eq_low_db,
                payload.eq_mid_db, payload.eq_high_db, 1 if payload.wiener_enabled else 0,
                payload.wiener_alpha, payload.wiener_beta, noise_json, now, now,
            ),
        )
        for edit in payload.spectral_edits:
            eid = edit.id or str(uuid.uuid7())
            conn.execute(
                """INSERT INTO spectral_edits (
                    id, project_id, label, t_start, t_end, f_low_hz, f_high_hz, gain_db, feather_bins, enabled
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    eid, pid, edit.label, edit.t_start, edit.t_end, edit.f_low_hz,
                    edit.f_high_hz, edit.gain_db, edit.feather_bins, 1 if edit.enabled else 0,
                ),
            )
    return _get_project_sync(pid)  # type: ignore[return-value]


def _delete_project_sync(project_id: str) -> bool:
    with get_connection() as conn:
        return conn.execute("DELETE FROM projects WHERE id = ?", (project_id,)).rowcount > 0


def _get_latest_forensic_sync(project_id: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute(
            "SELECT * FROM forensic_reports WHERE project_id = ? ORDER BY created_at DESC LIMIT 1",
            (project_id,),
        ).fetchone()
        if not row:
            return None
        d = dict(row)
        d["findings"] = json.loads(d.pop("findings_json"))
        return d


@router.get("")
async def list_projects() -> list[dict[str, Any]]:
    return await run_db(_list_projects_sync)


@router.post("", status_code=201)
async def create_project(payload: ProjectCreate) -> dict[str, Any]:
    return await run_db(_create_project_sync, payload)


@router.get("/{project_id}")
async def get_project(project_id: str) -> dict[str, Any]:
    proj = await run_db(_get_project_sync, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    return proj


@router.delete("/{project_id}", status_code=204)
async def delete_project(project_id: str) -> Response:
    if not await run_db(_delete_project_sync, project_id):
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    (AUDIO_DIR / f"{project_id}.wav").unlink(missing_ok=True)
    return Response(status_code=204)


@router.put("/{project_id}/audio")
async def upload_project_audio(project_id: str, request: Request) -> dict[str, Any]:
    if not await run_db(_get_project_sync, project_id):
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    raw = await request.body()
    if len(raw) > MAX_WAV_BYTES:
        raise HTTPException(status_code=413, detail="Archivo WAV excede 30 MB")
    if len(raw) < 44 or raw[:4] != b"RIFF" or raw[8:12] != b"WAVE":
        raise HTTPException(status_code=422, detail="Cabecera WAV invalida")
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    await run_db((AUDIO_DIR / f"{project_id}.wav").write_bytes, raw)
    return {"project_id": project_id, "bytes": len(raw)}


@router.get("/{project_id}/audio")
async def download_project_audio(project_id: str) -> FileResponse:
    audio_file = AUDIO_DIR / f"{project_id}.wav"
    if not audio_file.exists():
        raise HTTPException(status_code=404, detail="Audio de proyecto no disponible")
    return FileResponse(path=audio_file, media_type="audio/wav", filename=f"{project_id}.wav")


@router.get("/{project_id}/bundle")
async def download_project_bundle(project_id: str) -> Response:
    proj = await run_db(_get_project_sync, project_id)
    if not proj:
        raise HTTPException(status_code=404, detail="Proyecto no encontrado")
    forensic = await run_db(_get_latest_forensic_sync, project_id)
    zip_bytes = await run_db(build_project_zip, proj, forensic)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="spectracore-{project_id}.zip"'},
    )

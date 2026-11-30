import secrets
import uuid
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, ConfigDict, Field

from app.db.database import get_connection, run_db
from app.services.room_hub import hub

router = APIRouter(tags=["rooms"])


class RoomCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(default="Sala de Revision", min_length=1, max_length=100)
    project_id: str | None = None


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _create_room_sync(payload: RoomCreate) -> dict[str, Any]:
    code = secrets.token_urlsafe(9)
    now = _now_iso()
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO review_rooms (room_code, project_id, title, created_at) VALUES (?, ?, ?, ?)",
            (code, payload.project_id, payload.title, now),
        )
    return {"room_code": code, "project_id": payload.project_id, "title": payload.title, "created_at": now}


def _get_room_sync(room_code: str) -> dict[str, Any] | None:
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM review_rooms WHERE room_code = ?", (room_code,)).fetchone()
        if not row:
            return None
        anns = conn.execute(
            "SELECT * FROM room_annotations WHERE room_code = ? ORDER BY created_at ASC",
            (room_code,),
        ).fetchall()
        return {**dict(row), "annotations": [dict(a) for a in anns]}


def _add_annotation_sync(room_code: str, author: str, t_sec: float, f_hz: float, comment: str) -> dict[str, Any]:
    aid = str(uuid.uuid7())
    now = _now_iso()
    with get_connection() as conn:
        conn.execute(
            "INSERT INTO room_annotations (id, room_code, author, t_sec, f_hz, comment, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (aid, room_code, author[:40], t_sec, f_hz, comment[:240], now),
        )
    return {"id": aid, "room_code": room_code, "author": author[:40], "t_sec": t_sec, "f_hz": f_hz, "comment": comment[:240], "created_at": now}


def _del_annotation_sync(room_code: str, annotation_id: str) -> bool:
    with get_connection() as conn:
        return conn.execute(
            "DELETE FROM room_annotations WHERE id = ? AND room_code = ?",
            (annotation_id, room_code),
        ).rowcount > 0


@router.post("/api/v1/rooms", status_code=201)
async def create_room(payload: RoomCreate) -> dict[str, Any]:
    return await run_db(_create_room_sync, payload)


@router.get("/api/v1/rooms/{room_code}")
async def get_room(room_code: str) -> dict[str, Any]:
    room = await run_db(_get_room_sync, room_code)
    if not room:
        raise HTTPException(status_code=404, detail="Sala no encontrada")
    return room


@router.websocket("/ws/rooms/{room_code}")
async def room_websocket(
    ws: WebSocket,
    room_code: str,
    alias: str = Query(default="Invitado", min_length=1, max_length=32),
) -> None:
    room = await run_db(_get_room_sync, room_code)
    if not room:
        await ws.close(code=4404, reason="Sala no encontrada")
        return

    session = await hub.connect(room_code, ws, alias)
    await ws.send_json({
        "type": "room_state",
        "room_code": room_code,
        "participants": hub.participants(room_code),
        "transport": session.transport,
        "annotations": room["annotations"],
    })
    await hub.broadcast(
        room_code,
        {"type": "participants_update", "participants": hub.participants(room_code)},
        exclude=ws,
    )

    try:
        while True:
            data = await ws.receive_json()
            msg_type = data.get("type")

            if msg_type == "transport_sync":
                playhead = max(0.0, float(data.get("playheadSec", 0.0)))
                is_playing = bool(data.get("isPlaying", False))
                ab_mode = "A" if data.get("abMode") == "A" else "B"
                hub.update_transport(room_code, playhead, is_playing, ab_mode)
                await hub.broadcast(
                    room_code,
                    {
                        "type": "transport_sync",
                        "playheadSec": playhead,
                        "isPlaying": is_playing,
                        "abMode": ab_mode,
                        "sender": alias,
                    },
                    exclude=ws,
                )
            elif msg_type == "annotation_add":
                comment = str(data.get("comment", "")).strip()
                if not comment:
                    continue
                t_sec = max(0.0, float(data.get("tSec", 0.0)))
                f_hz = max(20.0, float(data.get("fHz", 1000.0)))
                ann = await run_db(_add_annotation_sync, room_code, alias, t_sec, f_hz, comment)
                await hub.broadcast(room_code, {"type": "annotation_added", "annotation": ann})
            elif msg_type == "annotation_delete":
                aid = str(data.get("annotationId", ""))
                if aid and await run_db(_del_annotation_sync, room_code, aid):
                    await hub.broadcast(room_code, {"type": "annotation_deleted", "annotationId": aid})
            elif msg_type == "cursor_hover":
                await hub.broadcast(
                    room_code,
                    {
                        "type": "cursor_hover",
                        "alias": alias,
                        "tSec": float(data.get("tSec", 0.0)),
                        "fHz": float(data.get("fHz", 1000.0)),
                    },
                    exclude=ws,
                )
    except WebSocketDisconnect:
        remaining = hub.disconnect(room_code, ws)
        await hub.broadcast(room_code, {"type": "participants_update", "participants": remaining})

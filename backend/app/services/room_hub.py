from dataclasses import dataclass, field
from typing import Any
from fastapi import WebSocket


@dataclass
class RoomSession:
    clients: dict[WebSocket, str] = field(default_factory=dict)
    transport: dict[str, Any] = field(
        default_factory=lambda: {"playheadSec": 0.0, "isPlaying": False, "abMode": "B"}
    )


class RoomHub:
    def __init__(self) -> None:
        self._rooms: dict[str, RoomSession] = {}

    def _get(self, room_code: str) -> RoomSession:
        if room_code not in self._rooms:
            self._rooms[room_code] = RoomSession()
        return self._rooms[room_code]

    async def connect(self, room_code: str, ws: WebSocket, alias: str) -> RoomSession:
        await ws.accept()
        session = self._get(room_code)
        session.clients[ws] = alias
        return session

    def disconnect(self, room_code: str, ws: WebSocket) -> list[str]:
        session = self._rooms.get(room_code)
        if not session:
            return []
        session.clients.pop(ws, None)
        participants = list(session.clients.values())
        if not session.clients:
            self._rooms.pop(room_code, None)
        return participants

    def participants(self, room_code: str) -> list[str]:
        session = self._rooms.get(room_code)
        return list(session.clients.values()) if session else []

    def update_transport(self, room_code: str, playhead: float, is_playing: bool, ab_mode: str) -> None:
        session = self._get(room_code)
        session.transport = {
            "playheadSec": playhead,
            "isPlaying": is_playing,
            "abMode": ab_mode,
        }

    async def broadcast(
        self, room_code: str, message: dict[str, Any], exclude: WebSocket | None = None
    ) -> None:
        session = self._rooms.get(room_code)
        if not session:
            return
        dead: list[WebSocket] = []
        for ws in list(session.clients.keys()):
            if ws is exclude:
                continue
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            session.clients.pop(ws, None)


hub = RoomHub()

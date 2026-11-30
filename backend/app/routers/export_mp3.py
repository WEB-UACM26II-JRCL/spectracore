import asyncio
import subprocess
from fastapi import APIRouter, HTTPException, Request, Response

router = APIRouter(prefix="/api/v1/export", tags=["export"])


def _wav_to_mp3(wav_bytes: bytes) -> bytes:
    proc = subprocess.run(
        ["ffmpeg", "-y", "-f", "wav", "-i", "pipe:0", "-codec:a", "libmp3lame", "-b:a", "192k", "-f", "mp3", "pipe:1"],
        input=wav_bytes,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.decode("utf-8", errors="ignore")[:200])
    return proc.stdout


@router.post("/mp3")
async def export_mp3(request: Request) -> Response:
    raw = await request.body()
    if len(raw) < 44:
        raise HTTPException(status_code=422, detail="WAV invalido")
    try:
        mp3_bytes = await asyncio.to_thread(_wav_to_mp3, raw)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Error al codificar MP3: {exc}") from exc
    return Response(
        content=mp3_bytes,
        media_type="audio/mpeg",
        headers={"Content-Disposition": 'attachment; filename="spectracore-restaurado.mp3"'},
    )

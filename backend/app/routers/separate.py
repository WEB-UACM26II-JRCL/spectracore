import asyncio
import subprocess
import uuid
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from app.config import AUDIO_DIR, MAX_WAV_BYTES

router = APIRouter(prefix="/api/v1/separate", tags=["separate"])
STEMS_DIR = AUDIO_DIR.parent / "stems"
VALID_STEMS = ("vocals", "drums", "bass", "other")


def _run_demucs(job_id: str, wav_bytes: bytes) -> dict[str, str]:
    job_dir = STEMS_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)
    input_wav = job_dir / "input.wav"
    input_wav.write_bytes(wav_bytes)

    proc = subprocess.run(
        ["demucs", "-n", "htdemucs", "-d", "cpu", "-o", str(job_dir), str(input_wav)],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="ignore")[-300:]
        raise RuntimeError(f"Demucs fallo: {err}")

    out_dir = job_dir / "htdemucs" / "input"
    urls: dict[str, str] = {}
    for stem in VALID_STEMS:
        if (out_dir / f"{stem}.wav").exists():
            urls[stem] = f"/api/v1/separate/{job_id}/{stem}"
    if not urls:
        raise RuntimeError("Demucs no genero pistas de salida")
    return urls


@router.post("")
async def separate_audio(request: Request) -> dict[str, object]:
    raw = await request.body()
    if len(raw) < 44:
        raise HTTPException(status_code=422, detail="Audio WAV invalido")
    if len(raw) > MAX_WAV_BYTES:
        raise HTTPException(status_code=413, detail="El audio excede 120 MB")

    job_id = str(uuid.uuid4())[:12]
    try:
        stems = await asyncio.to_thread(_run_demucs, job_id, raw)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    return {"job_id": job_id, "stems": stems}


@router.get("/{job_id}/{stem}")
async def get_stem(job_id: str, stem: str) -> FileResponse:
    if stem not in VALID_STEMS:
        raise HTTPException(status_code=400, detail="Pista invalida")
    path = STEMS_DIR / job_id / "htdemucs" / "input" / f"{stem}.wav"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Pista no encontrada")
    return FileResponse(path=path, media_type="audio/wav", filename=f"{stem}.wav")

import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = Path(os.getenv("DB_PATH", str(BASE_DIR / "data" / "spectracore.db")))
AUDIO_DIR = Path(os.getenv("AUDIO_DIR", str(DB_PATH.parent / "audio")))
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS",
        "http://localhost:8080,http://127.0.0.1:8080,http://localhost:4200",
    ).split(",")
    if o.strip()
]
MAX_WAV_BYTES = 120 * 1024 * 1024  # 30 MB

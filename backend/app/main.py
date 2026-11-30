from contextlib import asynccontextmanager
from typing import AsyncIterator
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.config import ALLOWED_ORIGINS
from app.db.database import init_db, run_db
from app.routers import export_mp3, projects, rooms, separate

journal_mode = "unknown"

@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    global journal_mode
    journal_mode = await run_db(init_db)
    yield

app = FastAPI(title="SpectraCore API", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)
app.include_router(projects.router)
app.include_router(rooms.router)
app.include_router(export_mp3.router)
app.include_router(separate.router)

@app.get("/api/v1/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "sqlite_journal_mode": journal_mode, "version": "1.0.0"}

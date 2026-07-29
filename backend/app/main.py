"""FastAPI application entrypoint."""
from __future__ import annotations

import asyncio

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import store
from .config import config
from .events import broker
from .routers.packets import router as packets_router

app = FastAPI(title="AfterCare API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def _startup() -> None:
    store.init_db()
    broker.bind_loop(asyncio.get_running_loop())
    # Serve local assets when not using B2.
    if not config.use_b2:
        config.storage_dir.mkdir(parents=True, exist_ok=True)
        app.mount("/files", StaticFiles(directory=str(config.storage_dir)), name="files")


@app.get("/health")
async def health() -> dict:
    return {
        "status": "ok",
        "mode": "mock" if config.mock else "live",
        "storage": "b2" if config.use_b2 else "local",
    }


@app.get("/p/{run_id}")
async def patient_link(run_id: str):
    """Public patient short link (as shown in Delivery). Redirects to the
    packet.zip once the packet is approved."""
    packet = store.get_by_run_id(run_id)
    if not packet or packet["status"] not in {"approved"}:
        raise HTTPException(status_code=404, detail="not_available")
    return RedirectResponse(url=packet.get("packetFileUrl") or "/", status_code=302)


app.include_router(packets_router)

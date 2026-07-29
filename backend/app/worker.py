"""Pipeline execution (single worker thread, one packet at a time). Produces
the exact packet / asset / manifest shapes the UI expects, streams
step-complete events, and persists the finished packet."""
from __future__ import annotations

import io
import json
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from . import store
from .config import config
from .events import broker
from .genblaze_pipeline import (
    ASSET_META, MODALITY_LABEL, PIPELINE_STEPS, StepArtifact,
    build_genblaze_manifest, resolve_required, run_step,
)
from .storage import sha256_hex, storage

_executor = ThreadPoolExecutor(max_workers=1)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _human_size(n: int) -> str:
    for unit in ("B", "KB", "MB", "GB"):
        if n < 1024 or unit == "GB":
            return f"{n:.0f} {unit}" if unit == "B" else f"{n/1:.1f} {unit}"
        n /= 1024
    return f"{n:.1f} GB"


def _log(level: str, pid: str, rid: str, msg: str, **extra) -> None:
    print(json.dumps({"level": level, "ts": _now().isoformat(), "packetId": pid,
                      "runId": rid, "msg": msg, **extra}))


def enqueue(job: dict) -> None:
    _executor.submit(_process, job)


def _process(job: dict) -> None:
    pid, rid = job["id"], job["runId"]
    store.update_packet(pid, {"status": "generating"})
    _log("info", pid, rid, "pipeline started")

    required = resolve_required(job["modalities"])
    context = {"raw_summary": job["rawSummary"], "language": job["language"],
               "reading_level": job["readingLevel"]}

    assets: list[dict] = []
    manifest_steps: list[dict] = []
    attempts: list[tuple[StepArtifact, str | None]] = []
    zip_files: list[tuple[str, bytes]] = []
    produced_modalities: list[str] = []
    script_text: str | None = None

    for step in PIPELINE_STEPS:
        meta = ASSET_META[step.modality]
        if step.modality not in required:
            assets.append({
                "id": step.modality, "type": step.modality, "label": meta["review"],
                "patientLabel": meta["patient"], "status": "skipped",
                "model": step.model_label, "fallbackModel": step.fallback_label,
                "b2Key": "", "url": "", "sizeBytes": 0, "sizeLabel": "—", "sha256": "",
            })
            continue

        art = run_step(step, context)

        m_step: dict = {"id": step.key, "modality": step.modality, "model": art.model,
                        "fallback": art.fallback, "status": "ok" if art.status == "ok" else "error",
                        "out": art.out}
        if art.tokens is not None:
            m_step["tokens"] = art.tokens

        if art.status == "error" or not art.files:
            _log("error", pid, rid, f"step {step.key} failed", error=art.error)
            manifest_steps.append(m_step)
            attempts.append((art, None))
            assets.append({
                "id": step.modality, "type": step.modality, "label": meta["review"],
                "patientLabel": meta["patient"], "status": "error",
                "model": art.model, "fallbackModel": art.fallback,
                "b2Key": "", "url": "", "sizeBytes": 0, "sizeLabel": "—", "sha256": "",
            })
            broker.publish(pid, {"event": "step-complete", "data": m_step})
            continue

        primary_key = primary_sha = primary_url = ""
        total = 0
        real_duration = None
        for i, f in enumerate(art.files):
            key = f"{rid}/{step.modality}/{f.filename}"
            put = storage.put(key, f.data, f.media_type, lock=False)
            zip_files.append((f"{step.modality}/{f.filename}", f.data))
            if i == 0:
                primary_key, primary_sha, primary_url = put.key, put.sha256, put.url
                real_duration = f.duration_seconds
            total += put.size_bytes

        produced_modalities.append(step.modality)
        if step.modality == "script" and art.text:
            script_text = art.text
        m_step["assets"] = len(art.files)
        if real_duration is not None:
            m_step["duration_seconds"] = real_duration
        manifest_steps.append(m_step)
        attempts.append((art, primary_sha))

        asset = {
            "id": step.modality, "type": step.modality, "label": meta["review"],
            "patientLabel": meta["patient"], "status": "ok", "model": art.model,
            "b2Key": primary_key, "url": primary_url, "sizeBytes": total,
            "sizeLabel": meta["size"] if config.mock else _human_size(total),
            "sha256": primary_sha,
        }
        if not art.used_fallback:
            asset["fallbackModel"] = art.fallback
        if "duration" in meta:
            asset["duration"] = meta["duration"]
        if "count" in meta:
            asset["count"] = meta["count"]
        assets.append(asset)

        _log("info", pid, rid, f"step {step.key} ok", model=art.model, usedFallback=art.used_fallback)
        broker.publish(pid, {"event": "step-complete", "data": m_step})

    # ---- bundle, hash, lock ----
    packet_key = f"{rid}/packet.zip"                     # matches the UI's B2 key
    zip_bytes = _make_zip(zip_files)
    zip_sha = sha256_hex(zip_bytes)
    gb = build_genblaze_manifest(rid, attempts)

    try:
        put = storage.put(packet_key, zip_bytes, "application/zip", lock=config.use_b2)
    except Exception as exc:  # noqa: BLE001
        _log("error", pid, rid, "packet upload failed", error=str(exc))
        store.update_packet(pid, {"status": "error"})
        broker.publish(pid, {"event": "error", "data": {"message": str(exc)}})
        return

    manifest = {
        "run_id": rid,
        "created_at": _now().isoformat(),
        "patient_language": job["language"],
        "reading_level": job["readingLevel"],
        "steps": manifest_steps,
        "b2_bucket": storage.bucket,
        "b2_key": packet_key,
        "object_lock": put.locked,
        "lock_ttl_years": config.object_lock_years,
        "sha256": zip_sha,
        "clinician_approval": None,
        "genblaze_canonical_hash": gb.canonical_hash,
        "genblaze_verified": gb.verified,
    }
    storage.put(f"{rid}/manifest.json", json.dumps(manifest, indent=2).encode(), "application/json")

    modalities_labels = [MODALITY_LABEL[m] for m in
                         [s.modality for s in PIPELINE_STEPS if s.modality in produced_modalities]]
    patient_url = f"{config.patient_link_base}/p/{rid}"

    store.update_packet(pid, {
        "status": "review", "assets": assets, "manifest": manifest,
        "scriptText": script_text,
        "modalities": modalities_labels, "b2Bucket": storage.bucket,
        "b2Key": packet_key, "packetFileUrl": put.url, "patientUrl": patient_url,
    })
    _log("info", pid, rid, "pipeline complete, awaiting review")
    broker.publish(pid, {"event": "done", "data": {"status": "review"}})


def _make_zip(files: list[tuple[str, bytes]]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for path, data in files:
            z.writestr(path, data)
    return buf.getvalue()

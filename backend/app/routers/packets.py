"""The packet endpoints, matched to the UI contract."""
from __future__ import annotations

import asyncio
import json
import random
import re
import string
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import RedirectResponse, StreamingResponse

from .. import store, worker
from ..auth import STAFF_ROLES, AuthUser, current_user, require_roles
from ..config import config
from ..events import broker
from ..genblaze_pipeline import MODALITY_LABEL, PIPELINE_STEPS, extract_discharge_fields
from ..schemas import (
    ApproveResponse, CarePacket, ClinicianInfo, CreatePacketRequest, CreatePacketResponse,
    ExtractRequest, ExtractResponse, ExtractedPatient, ExtractedProvider,
    PacketList, PipelineStepInfo, ProviderInfo, RejectResponse, UsersResponse, VerifyResponse,
)
from ..storage import storage

router = APIRouter(prefix="/api/v1")
_ALNUM = string.digits + string.ascii_lowercase


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _run_id() -> str:
    return "run_" + "".join(random.choices(_ALNUM, k=8))


def _patient_id() -> str:
    return "PT-" + "".join(random.choices(string.digits, k=4))


def _derive_diagnosis(raw: str) -> str:
    first = raw.strip().splitlines()[0] if raw.strip() else ""
    for sep in ("—", " - ", ":"):
        if sep in first:
            return first.split(sep)[-1].strip()[:80]
    return (first[:80] or "Discharge care plan")


def _owned(packet: dict | None, user: AuthUser) -> dict:
    if not packet:
        raise HTTPException(status_code=404, detail="not_found")
    is_owner = packet["clinicianId"] == user.sub or packet["patientId"] == user.sub
    if user.role in STAFF_ROLES or is_owner:
        return packet
    raise HTTPException(status_code=403, detail="forbidden")


# ---- pipeline step catalog (UI renders these) ----
@router.get("/pipeline/steps", response_model=list[PipelineStepInfo])
async def pipeline_steps():
    return [PipelineStepInfo(id=s.key, label=s.label, modality=s.modality,
                             model=s.model_label, fallback=s.fallback_label, out=s.out)
            for s in PIPELINE_STEPS]


def _norm(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


# ---- POST /extract (LLM reads the discharge summary) ----
@router.post("/extract", response_model=ExtractResponse)
async def extract_summary(body: ExtractRequest,
                         user: AuthUser = Depends(require_roles("admin", "doctor"))):
    """Segregate a discharge summary into patient details and clinician/hospital
    details. Uses the configured LLM (or a regex parser in mock mode)."""
    fields = await run_in_threadpool(extract_discharge_fields, body.raw_summary)
    return ExtractResponse(
        patient=ExtractedPatient(
            patient_name=fields.get("patientName", ""),
            patient_id=fields.get("patientId", ""),
            age=fields.get("age", ""),
            admission_date=fields.get("admissionDate", ""),
            discharge_date=fields.get("dischargeDate", ""),
            summary_date=fields.get("summaryDate", ""),
            contact_number=fields.get("contactNumber", ""),
            email=fields.get("email", ""),
        ),
        provider=ExtractedProvider(
            doctor=fields.get("doctor", ""),
            provider_name=fields.get("providerName", ""),
            provider_address=fields.get("providerAddress", ""),
        ),
    )


# ---- GET /users (admin User Management) ----
@router.get("/users", response_model=UsersResponse)
async def list_users(user: AuthUser = Depends(require_roles("admin", "doctor"))):
    """Clinicians and providers derived from every packet's discharge summary.
    Doctors are deduplicated by name (existing ones are ignored)."""
    packets = await run_in_threadpool(store.all_packets)
    clinicians: dict[str, ClinicianInfo] = {}
    providers: dict[str, ProviderInfo] = {}
    for p in packets:
        doc = (p.get("doctor") or "").strip()
        prov = (p.get("providerName") or "").strip()
        addr = (p.get("providerAddress") or "").strip()
        if doc:
            key = _norm(doc)
            info = clinicians.get(key)
            if info is None:
                clinicians[key] = ClinicianInfo(name=doc, department=prov, packets=1)
            else:
                info.packets += 1
                if not info.department and prov:
                    info.department = prov
        if prov:
            pkey = _norm(prov)
            pinfo = providers.get(pkey)
            if pinfo is None:
                providers[pkey] = ProviderInfo(name=prov, address=addr, packets=1)
            else:
                pinfo.packets += 1
                if not pinfo.address and addr:
                    pinfo.address = addr
    return UsersResponse(clinicians=list(clinicians.values()),
                         providers=list(providers.values()))


# ---- POST /packets ----
@router.post("/packets", status_code=202, response_model=CreatePacketResponse)
async def create_packet(body: CreatePacketRequest, request: Request,
                        user: AuthUser = Depends(require_roles("admin", "doctor"))):
    packet_id = await run_in_threadpool(store.next_packet_id)
    run_id = _run_id()
    now = _now()
    doctor = (body.doctor or "").strip() or request.headers.get("X-Clinician-Name") or f"Dr. {user.sub}"
    patient_id = body.patient_id or _patient_id()
    diagnosis = body.diagnosis or _derive_diagnosis(body.raw_summary)

    packet = {
        "id": packet_id, "runId": run_id, "patientName": body.patient_name,
        "patient": body.patient_name, "patientId": patient_id, "diagnosis": diagnosis,
        "doctor": doctor, "providerName": (body.provider_name or "").strip(),
        "providerAddress": (body.provider_address or "").strip(),
        "mrn": (body.mrn or "").strip(), "age": (body.age or "").strip(),
        "admissionDate": (body.admission_date or "").strip(),
        "dischargeDate": (body.discharge_date or "").strip(),
        "summaryDate": (body.summary_date or "").strip(),
        "contactNumber": (body.contact_number or "").strip(),
        "email": (body.email or "").strip(),
        "clinicianId": user.sub, "status": "generating",
        "language": body.language, "readingLevel": body.reading_level,
        "modalities": [MODALITY_LABEL[m] for m in body.modalities],
        "assets": [], "manifest": None, "b2Bucket": "aftercare-packets",
        "b2Key": "", "packetFileUrl": "", "patientUrl": "",
        "date": now.strftime("%b %-d"), "dateLong": now.strftime("%b %-d, %Y"),
        "createdAt": now.isoformat(), "updatedAt": now.isoformat(),
    }
    await run_in_threadpool(store.create_packet, packet)

    worker.enqueue({
        "id": packet_id, "runId": run_id, "patientName": body.patient_name,
        "patientId": patient_id, "diagnosis": diagnosis, "doctor": doctor,
        "clinicianId": user.sub, "rawSummary": body.raw_summary,
        "language": body.language, "readingLevel": body.reading_level,
        "modalities": body.modalities,
    })
    return CreatePacketResponse(id=packet_id, run_id=run_id, status="generating")


# ---- GET /packets ----
@router.get("/packets", response_model=PacketList)
async def list_packets(user: AuthUser = Depends(current_user),
                       status: str | None = Query(default=None),
                       limit: int = Query(default=20, ge=1, le=100),
                       cursor: str | None = Query(default=None)):
    if user.role in STAFF_ROLES:
        items, nxt = await run_in_threadpool(
            store.list_packets, clinician_id=user.sub, status=status, limit=limit, cursor=cursor)
    else:  # patient sees packets addressed to them
        items, nxt = await run_in_threadpool(
            store.list_packets, patient_id=user.sub, status=status, limit=limit, cursor=cursor)
    return PacketList(items=[CarePacket(**p) for p in items], next_cursor=nxt)


# ---- GET /packets/:id ----
@router.get("/packets/{packet_id}", response_model=CarePacket)
async def get_packet(packet_id: str, user: AuthUser = Depends(current_user)):
    return CarePacket(**_owned(await run_in_threadpool(store.get_packet, packet_id), user))


# ---- GET /packets/:id/stream (SSE) ----
@router.get("/packets/{packet_id}/stream")
async def stream_packet(packet_id: str, user: AuthUser = Depends(current_user)):
    packet = _owned(await run_in_threadpool(store.get_packet, packet_id), user)

    TERMINAL = {"review", "approved", "error", "rejected"}

    def _replay(p: dict):
        for step in (p.get("manifest") or {}).get("steps", []):
            yield _sse("step-complete", step)
        yield _sse("done", {"status": p["status"]})

    async def event_source():
        # Fast path: the packet already finished before the client connected.
        if packet["status"] in TERMINAL:
            for chunk in _replay(packet):
                yield chunk
            return
        q = broker.subscribe(packet_id)
        try:
            # Re-check after subscribing to close the race where the (very fast,
            # mock-mode) pipeline finishes between the initial fetch above and
            # this subscribe — otherwise the completion events are published to
            # nobody and the client hangs on the pipeline step forever.
            fresh = await run_in_threadpool(store.get_packet, packet_id)
            if fresh and fresh["status"] in TERMINAL:
                for chunk in _replay(fresh):
                    yield chunk
                return
            while True:
                try:
                    event = await asyncio.wait_for(q.get(), timeout=15.0)
                except asyncio.TimeoutError:
                    yield ": ping\n\n"
                    continue
                yield _sse(event["event"], event.get("data"))
                if event["event"] in {"done", "error"}:
                    return
        finally:
            broker.unsubscribe(packet_id, q)

    return StreamingResponse(event_source(), media_type="text/event-stream")


def _sse(event: str, data) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


# ---- POST /packets/:id/approve ----
@router.post("/packets/{packet_id}/approve", response_model=ApproveResponse)
async def approve_packet(packet_id: str, request: Request,
                         user: AuthUser = Depends(require_roles("admin", "doctor"))):
    packet = _owned(await run_in_threadpool(store.get_packet, packet_id), user)
    if packet["status"] != "review":
        raise HTTPException(status_code=409, detail={"error": "invalid_state", "status": packet["status"]})
    if not packet.get("manifest"):
        raise HTTPException(status_code=409, detail="manifest_missing")

    approval = {
        "clinician_id": user.sub,
        "timestamp": _now().isoformat(),
        "ip_address": request.client.host if request.client else "unknown",
        "manifest_sha256_at_approval": packet["manifest"]["sha256"],
    }
    manifest = {**packet["manifest"], "clinician_approval": approval}
    await run_in_threadpool(
        storage.put, f"{packet['runId']}/manifest.json",
        json.dumps(manifest, indent=2).encode(), "application/json")

    updated = await run_in_threadpool(store.update_packet, packet_id, {
        "status": "approved", "manifest": manifest,
        "approvalTimestamp": approval["timestamp"]})
    return ApproveResponse(status="approved", patient_url=updated["patientUrl"])


# ---- POST /packets/:id/reject ----
@router.post("/packets/{packet_id}/reject", response_model=RejectResponse)
async def reject_packet(packet_id: str, user: AuthUser = Depends(require_roles("admin", "doctor"))):
    packet = _owned(await run_in_threadpool(store.get_packet, packet_id), user)
    for asset in packet.get("assets", []):
        if asset.get("status") == "ok" and asset.get("b2Key"):
            try:
                await run_in_threadpool(storage.delete, asset["b2Key"])
            except Exception:  # noqa: BLE001
                pass
    await run_in_threadpool(store.update_packet, packet_id, {"status": "rejected"})
    return RejectResponse(status="rejected")


# ---- GET /packets/:id/manifest/verify ----
@router.get("/packets/{packet_id}/manifest/verify", response_model=VerifyResponse)
async def verify_manifest(packet_id: str, user: AuthUser = Depends(current_user)):
    packet = _owned(await run_in_threadpool(store.get_packet, packet_id), user)
    if not packet.get("manifest") or not packet.get("b2Key"):
        raise HTTPException(status_code=409, detail="not_ready")
    valid, computed = await run_in_threadpool(
        storage.verify, packet["b2Key"], packet["manifest"]["sha256"])
    return VerifyResponse(valid=valid, computed_sha256=computed,
                          manifest_sha256=packet["manifest"]["sha256"])

"""Pydantic models. Packet fields are camelCase to match the React frontend;
the nested `manifest` is kept as a snake_case dict exactly as the UI renders it
in the Provenance Manifest tab (run_id, sha256, b2_bucket, ...)."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Modality = Literal["script", "diagrams", "video", "audio", "captions"]
PacketStatus = Literal["pending", "generating", "review", "approved", "rejected", "error"]
Role = Literal["admin", "doctor", "patient"]


class CamelModel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True,
                              from_attributes=True)


# ---------- requests ----------

class CreatePacketRequest(CamelModel):
    patient_name: str = Field(min_length=1)                 # "James Mitchell, 58M"
    raw_summary: str = Field(min_length=20)
    language: str = Field(min_length=1)
    reading_level: str = Field(min_length=1)
    modalities: list[Modality] = Field(min_length=1)
    patient_id: str | None = None                          # "PT-1042" (optional; else generated)
    diagnosis: str | None = None                           # optional; else derived from summary
    doctor: str | None = None                              # attending doctor extracted from summary
    provider_name: str | None = None                       # hospital / facility name
    provider_address: str | None = None                    # hospital / facility address
    mrn: str | None = None                                 # medical record number
    age: str | None = None
    admission_date: str | None = None
    discharge_date: str | None = None
    summary_date: str | None = None
    contact_number: str | None = None
    email: str | None = None


class ExtractRequest(CamelModel):
    raw_summary: str = Field(min_length=1)


class ExtractedPatient(CamelModel):
    patient_name: str = ""
    patient_id: str = ""          # MRN
    age: str = ""
    admission_date: str = ""
    discharge_date: str = ""
    summary_date: str = ""
    contact_number: str = ""
    email: str = ""


class ExtractedProvider(CamelModel):
    doctor: str = ""
    provider_name: str = ""
    provider_address: str = ""


class ExtractResponse(CamelModel):
    patient: ExtractedPatient
    provider: ExtractedProvider


# ---------- responses ----------

class CreatePacketResponse(CamelModel):
    id: str
    run_id: str
    status: PacketStatus


class CarePacket(CamelModel):
    id: str                       # "PKT-0042"
    run_id: str                   # "run_xxxxxxxx"
    patient_name: str
    patient: str                  # display alias == patientName (UI list uses `patient`)
    patient_id: str               # "PT-1042"
    diagnosis: str
    doctor: str
    provider_name: str = ""
    provider_address: str = ""
    mrn: str = ""
    age: str = ""
    admission_date: str = ""
    discharge_date: str = ""
    summary_date: str = ""
    contact_number: str = ""
    email: str = ""
    clinician_id: str
    status: PacketStatus
    language: str
    reading_level: str
    modalities: list[str]         # capitalized labels: ["Script","Video","Audio"]
    assets: list[dict[str, Any]]
    script_text: str | None = None  # generated plain-language script (UI preview)
    manifest: dict[str, Any] | None = None
    b2_bucket: str = "aftercare-packets"
    b2_key: str = ""              # "{runId}/packet.zip"
    packet_file_url: str = ""     # direct storage URL for packet.zip
    patient_url: str = ""         # short link: {base}/p/{runId}
    date: str = ""                # "Jul 27"
    date_long: str = ""           # "Jul 27, 2026"
    approval_timestamp: str | None = None
    created_at: str
    updated_at: str


class PacketList(CamelModel):
    items: list[CarePacket]
    next_cursor: str | None = None


class ApproveResponse(CamelModel):
    status: PacketStatus
    patient_url: str


class RejectResponse(CamelModel):
    status: PacketStatus


class VerifyResponse(CamelModel):
    valid: bool
    computed_sha256: str
    manifest_sha256: str


class PipelineStepInfo(CamelModel):
    id: str            # llm | image | video | audio | vision
    label: str
    modality: Modality
    model: str
    fallback: str
    out: str


# ---------- user management ----------

class ClinicianInfo(CamelModel):
    name: str
    role: str = "Clinician"
    department: str = ""          # provider / specialty context
    packets: int = 0
    status: str = "active"


class ProviderInfo(CamelModel):
    name: str
    address: str = ""
    packets: int = 0


class UsersResponse(CamelModel):
    clinicians: list[ClinicianInfo]
    providers: list[ProviderInfo]

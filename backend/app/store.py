"""Persistence. `packets` table keyed by the human packet id ("PKT-0042"),
with promoted columns for lookups (run_id, patient_id, clinician_id, status)."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import (
    JSON, DateTime, String, create_engine, func, select,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from .config import config

PACKET_ID_START = 43  # continue the demo series (mock ends at PKT-0042)


class Base(DeclarativeBase):
    pass


class PacketRow(Base):
    __tablename__ = "packets"

    id: Mapped[str] = mapped_column(String, primary_key=True)          # PKT-0042
    run_id: Mapped[str] = mapped_column(String, index=True, unique=True)
    patient_id: Mapped[str] = mapped_column(String, index=True)
    clinician_id: Mapped[str] = mapped_column(String, index=True)
    status: Mapped[str] = mapped_column(String, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    data: Mapped[dict] = mapped_column(JSON)


_connect_args = {"check_same_thread": False} if config.database_url.startswith("sqlite") else {}
engine = create_engine(config.database_url, connect_args=_connect_args, future=True)


def init_db() -> None:
    Base.metadata.create_all(engine)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def next_packet_id() -> str:
    with Session(engine) as s:
        count = s.scalar(select(func.count()).select_from(PacketRow)) or 0
    return f"PKT-{PACKET_ID_START + count:04d}"


def create_packet(packet: dict) -> dict:
    row = PacketRow(
        id=packet["id"], run_id=packet["runId"], patient_id=packet["patientId"],
        clinician_id=packet["clinicianId"], status=packet["status"],
        created_at=_now(), updated_at=_now(), data=packet,
    )
    with Session(engine) as s:
        s.add(row)
        s.commit()
    return packet


def get_packet(packet_id: str) -> dict | None:
    with Session(engine) as s:
        row = s.get(PacketRow, packet_id)
        return row.data if row else None


def get_by_run_id(run_id: str) -> dict | None:
    with Session(engine) as s:
        row = s.scalar(select(PacketRow).where(PacketRow.run_id == run_id))
        return row.data if row else None


def update_packet(packet_id: str, patch: dict) -> dict | None:
    with Session(engine) as s:
        row = s.get(PacketRow, packet_id)
        if not row:
            return None
        data = {**row.data, **patch, "updatedAt": _now().isoformat()}
        row.data = data
        row.status = data["status"]
        row.updated_at = _now()
        s.add(row)
        s.commit()
        return data


def all_packets() -> list[dict]:
    """Every packet across all clinicians (used by admin User Management)."""
    with Session(engine) as s:
        rows = list(s.scalars(select(PacketRow).order_by(PacketRow.created_at.desc())))
    return [r.data for r in rows]


def list_packets(*, clinician_id: str | None = None, patient_id: str | None = None,
                 status: str | None, limit: int, cursor: str | None) -> tuple[list[dict], str | None]:
    stmt = select(PacketRow)
    if clinician_id is not None:
        stmt = stmt.where(PacketRow.clinician_id == clinician_id)
    if patient_id is not None:
        stmt = stmt.where(PacketRow.patient_id == patient_id)
    if status:
        stmt = stmt.where(PacketRow.status == status)
    if cursor:
        stmt = stmt.where(PacketRow.created_at < datetime.fromisoformat(cursor))
    stmt = stmt.order_by(PacketRow.created_at.desc()).limit(limit + 1)

    with Session(engine) as s:
        rows = list(s.scalars(stmt))
    has_more = len(rows) > limit
    page = rows[:limit]
    next_cursor = page[-1].created_at.isoformat() if has_more and page else None
    return [r.data for r in page], next_cursor

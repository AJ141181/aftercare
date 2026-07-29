"""Central configuration, read once from the environment."""
from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

# Load a local .env if present so GMI/OpenAI/Anthropic keys reach the SDKs
# (each provider SDK reads its key from the process environment).
try:
    from dotenv import load_dotenv
    load_dotenv()
except Exception:
    pass


def _bool(name: str, default: bool) -> bool:
    v = os.getenv(name)
    if v is None:
        return default
    return v.strip().lower() in {"1", "true", "yes", "on"}


def _resolve_jwt_key() -> str | None:
    path = os.getenv("JWT_PUBLIC_KEY_FILE")
    if path:
        return Path(path).read_text(encoding="utf-8")
    key = os.getenv("JWT_PUBLIC_KEY")
    if key:
        return key.replace("\\n", "\n")
    return None


@dataclass(frozen=True)
class Config:
    mock: bool
    gmi_api_key: str | None
    openai_api_key: str | None
    anthropic_api_key: str | None
    elevenlabs_api_key: str | None
    pipeline_id: str
    # Script (llm) step is provider-swappable: "openai" | "anthropic" | "gmicloud".
    script_provider: str
    script_model: str
    script_fallback_model: str

    b2_key_id: str | None
    b2_app_key: str | None
    b2_bucket: str
    b2_endpoint: str
    b2_region: str
    b2_public_host: str | None
    object_lock_years: int

    jwt_public_key: str | None
    jwt_issuer: str
    auth_dev_mode: bool

    port: int
    public_base_url: str
    patient_link_base: str
    database_url: str
    cors_origins: list[str]
    storage_dir: Path

    @property
    def use_b2(self) -> bool:
        return bool(self.b2_key_id and self.b2_app_key)


def load_config() -> Config:
    return Config(
        mock=_bool("GENBLAZE_MOCK", True),
        gmi_api_key=os.getenv("GMI_API_KEY"),
        openai_api_key=os.getenv("OPENAI_API_KEY"),
        anthropic_api_key=os.getenv("ANTHROPIC_API_KEY"),
        elevenlabs_api_key=os.getenv("ELEVENLABS_API_KEY"),
        pipeline_id=os.getenv("GENBLAZE_PIPELINE_ID", "aftercare-discharge-v1"),
        script_provider=os.getenv("SCRIPT_PROVIDER", "gmicloud"),
        script_model=os.getenv("SCRIPT_MODEL", "openai/gpt-5.6-terra"),
        script_fallback_model=os.getenv("SCRIPT_FALLBACK_MODEL", "openai/gpt-5.6-luna"),
        b2_key_id=os.getenv("B2_KEY_ID"),
        b2_app_key=os.getenv("B2_APP_KEY"),
        b2_bucket=os.getenv("B2_BUCKET", "aftercare-packets"),
        b2_endpoint=os.getenv("B2_ENDPOINT", "https://s3.us-west-004.backblazeb2.com"),
        b2_region=os.getenv("B2_REGION", "us-west-004"),
        b2_public_host=os.getenv("B2_PUBLIC_HOST") or None,
        object_lock_years=int(os.getenv("OBJECT_LOCK_YEARS", "7")),
        jwt_public_key=_resolve_jwt_key(),
        jwt_issuer=os.getenv("JWT_ISSUER", "aftercare.optum.internal"),
        auth_dev_mode=_bool("AUTH_DEV_MODE", True),
        port=int(os.getenv("PORT", "3001")),
        public_base_url=os.getenv("PUBLIC_BASE_URL", "http://localhost:3001"),
        patient_link_base=os.getenv(
            "PATIENT_LINK_BASE", os.getenv("PUBLIC_BASE_URL", "http://localhost:3001")
        ),
        database_url=os.getenv("DATABASE_URL", "sqlite:///./aftercare.db"),
        cors_origins=[o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",")],
        storage_dir=Path(os.getenv("STORAGE_DIR", "./storage")).resolve(),
    )


config = load_config()

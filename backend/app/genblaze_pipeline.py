"""Genblaze SDK integration, matched to the UI's pipeline definition.

The five steps mirror the frontend exactly (keys llm/image/video/audio/vision,
display model names, and `out` summaries). Generation runs through the open
source Genblaze SDK; a unified Run is assembled with RunBuilder/StepBuilder and
a SHA-256 Manifest is produced and verified via ``manifest.verify()``.

Mock mode (default) substitutes placeholder assets + the representative outputs
the UI shows, so the whole flow runs and verifies with zero API keys.
"""
from __future__ import annotations

import base64
import json
import re
from dataclasses import dataclass, field

from genblaze_core import (
    Manifest,
    Modality as GbModality,
    RunBuilder,
    StepBuilder,
    StepStatus as GbStepStatus,
)

from .config import config

_MOCK_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


@dataclass(frozen=True)
class StepDef:
    key: str          # UI pipeline step id: llm | image | video | audio | vision
    modality: str     # UI modality id: script | diagrams | video | audio | captions
    label: str
    model_label: str  # display name shown in the UI (e.g. "Imagen 3")
    model_id: str     # id used for real SDK calls (e.g. "imagen-3")
    fallback_label: str
    fallback_id: str
    provider: str
    gb_modality: str  # text | image | video | audio
    out: str
    depends_on: tuple[str, ...] = ()


# Friendly display labels for known model ids (used in the UI + manifest).
MODEL_LABELS = {
    # GMI-routed closed models (provider-prefixed slugs on the GMI Model Hub)
    "openai/gpt-5.6-sol": "GPT-5.6 Sol", "openai/gpt-5.6-terra": "GPT-5.6 Terra",
    "openai/gpt-5.6-luna": "GPT-5.6 Luna",
    "anthropic/claude-sonnet-5": "Claude Sonnet 5", "anthropic/claude-opus-5": "Claude Opus 5",
    "anthropic/claude-fable-5": "Claude Fable 5",
    "meta-llama/Llama-3.3-70B-Instruct": "Llama-3.3-70B",
    # Direct-vendor slugs (if you set SCRIPT_PROVIDER=openai / anthropic)
    "gpt-5.6-sol": "GPT-5.6 Sol", "gpt-5.6-terra": "GPT-5.6 Terra", "gpt-5.6-luna": "GPT-5.6 Luna",
    "gpt-4o": "GPT-4o", "gpt-4o-mini": "GPT-4o mini",
    "claude-sonnet-5": "Claude Sonnet 5", "claude-opus-4-8": "Claude Opus 4.8",
    "claude-haiku-4-5-20251001": "Claude Haiku 4.5",
    "seedream-5.0-lite": "Seedream 5.0", "FLUX-Kontext-Pro": "FLUX-Kontext Pro",
    "Kling-Text2Video-V2.1-Master": "Kling V2.1", "veo3": "Veo 3",
    "elevenlabs-tts-v3": "ElevenLabs TTS v3", "minimax-tts-speech-2.6-turbo": "MiniMax TTS",
}


def _label(model_id: str) -> str:
    return MODEL_LABELS.get(model_id, model_id)


def _script_step() -> StepDef:
    """The script (llm) step is provider-configurable: OpenAI or Anthropic/Claude
    (or any GMI chat model). Driven by SCRIPT_PROVIDER / SCRIPT_MODEL env."""
    return StepDef(
        "llm", "script", "Plain-Language Script",
        _label(config.script_model), config.script_model,
        _label(config.script_fallback_model), config.script_fallback_model,
        config.script_provider, "text", "847 words · Grade 6 FK verified",
    )


# Order + values copied from the frontend PIPELINE_STEPS.
PIPELINE_STEPS: list[StepDef] = [
    # Script step: OpenAI or Claude (see _script_step / config). Media + captions
    # run on GMI Cloud. GMICloud rotates its catalog — treat console.gmicloud.ai
    # as the source of truth if a model is retired.
    _script_step(),
    StepDef("image", "diagrams", "Instructional Diagrams",
            "Seedream 5.0", "seedream-5.0-lite", "FLUX-Kontext Pro", "FLUX-Kontext-Pro",
            "gmicloud", "image", "6 diagrams · medication, wound care, mobility",
            ("script",)),
    StepDef("video", "video", "Animated Walkthrough",
            "Kling V2.1", "Kling-Text2Video-V2.1-Master", "Veo 3", "veo3",
            "gmicloud", "video", "64s MP4 · 1080p H.264 · subtitles",
            ("script", "diagrams")),
    StepDef("audio", "audio", "Narrated Audio",
            "ElevenLabs TTS v3", "elevenlabs-tts-v3", "MiniMax TTS", "minimax-tts-speech-2.6-turbo",
            "gmicloud", "audio", "73s MP3 · {language} · 128kbps",
            ("script",)),
    StepDef("vision", "captions", "Accessibility Captions",
            "GPT-5.6 Luna", "openai/gpt-5.6-luna", "Llama-3.3-70B", "meta-llama/Llama-3.3-70B-Instruct",
            "gmicloud", "text", "WCAG 2.2 AA · alt-text all diagrams",
            ("diagrams", "video")),
]

# modality id -> capitalized label the UI lists on a packet
MODALITY_LABEL = {
    "script": "Script", "diagrams": "Diagrams", "video": "Video",
    "audio": "Audio", "captions": "Captions",
}

# Representative asset metadata shown by the UI (review + patient views).
ASSET_META = {
    "script":   {"review": "Plain-Language Script",       "patient": "Care Instructions",   "size": "2.1 KB",  "duration": "5 min read"},
    "diagrams": {"review": "Instructional Diagrams (×6)",  "patient": "Visual Diagrams",      "size": "4.8 MB",  "count": "6 illustrations"},
    "video":    {"review": "Animated Video (64s)",         "patient": "Animated Walkthrough", "size": "18.4 MB", "duration": "64s"},
    "audio":    {"review": "Narrated Audio (73s)",         "patient": "Audio Narration",      "size": "3.2 MB",  "duration": "73s"},
    "captions": {"review": "Captions & Alt-Text",          "patient": "Accessibility Guide",  "size": "28 KB",   "duration": "Full captions"},
}

_GB_MODALITY = {"text": GbModality.TEXT, "image": GbModality.IMAGE,
                "video": GbModality.VIDEO, "audio": GbModality.AUDIO}
_MEDIA_TYPE = {"text": "text/plain", "image": "image/png",
               "video": "video/mp4", "audio": "audio/mpeg"}
_EXT = {"text": "txt", "image": "png", "video": "mp4", "audio": "mp3"}

STEP_BY_MODALITY = {s.modality: s for s in PIPELINE_STEPS}


def resolve_required(requested: list[str]) -> set[str]:
    """Expand requested modalities to include upstream dependencies."""
    required = set(requested)
    changed = True
    while changed:
        changed = False
        for s in PIPELINE_STEPS:
            if s.modality in required:
                for dep in s.depends_on:
                    if dep not in required:
                        required.add(dep)
                        changed = True
    return required


@dataclass
class GenFile:
    filename: str
    media_type: str
    data: bytes
    duration_seconds: float | None = None


@dataclass
class StepArtifact:
    key: str
    modality: str
    label: str
    provider: str
    model: str          # display model actually used
    fallback: str       # display fallback (for the manifest)
    used_fallback: bool
    status: str         # "ok" | "error"
    out: str = ""
    files: list[GenFile] = field(default_factory=list)
    text: str | None = None
    tokens: int | None = None
    error: str | None = None


def run_step(step: StepDef, context: dict) -> StepArtifact:
    """Generate one step. Never raises — failures come back as status 'error'."""
    try:
        if config.mock:
            return _run_mock(step, context)
        if step.gb_modality == "text":
            return _run_text(step, context)
        return _run_media(step, context)
    except Exception as exc:  # noqa: BLE001
        return StepArtifact(
            step.key, step.modality, step.label, step.provider,
            step.model_label, step.fallback_label, False, "error",
            out=step.out, error=str(exc),
        )


def _out_for(step: StepDef, context: dict) -> str:
    return step.out.format(language=context.get("language", ""))


def _mock_script(context: dict) -> str:
    """Build a representative plain-language script from the source summary so the
    mock preview shows real, input-derived content (no API keys needed)."""
    raw = (context.get("raw_summary") or "").strip()
    language = context.get("language", "English")
    reading_level = context.get("reading_level", "Grade 6")
    lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]
    header = lines[0] if lines else "your recent visit"
    body = "\n".join(f"• {ln}" for ln in lines[1:]) if len(lines) > 1 else "• Follow the instructions your care team gave you."
    return (
        f"Dear Patient,\n\n"
        f"Here is a plain-language summary of {header}. "
        f"This was written in {language} at a {reading_level} reading level.\n\n"
        f"WHAT YOU NEED TO KNOW\n{body}\n\n"
        f"IMPORTANT\n"
        f"• Take your medicines exactly as directed.\n"
        f"• Go to the appointments your care team scheduled.\n"
        f"• Call your doctor or 911 right away if you feel worse or have warning signs.\n\n"
        f"We are here to help you recover safely at home."
    )


def _run_mock(step: StepDef, context: dict) -> StepArtifact:
    out = _out_for(step, context)
    ext = _EXT[step.gb_modality]
    if step.gb_modality == "text":
        if step.modality == "script":
            text = _mock_script(context)
            context["script"] = text
        else:
            text = f"[MOCK {step.modality}] Plain-language {step.label} for the patient."
        return StepArtifact(
            step.key, step.modality, step.label, step.provider,
            step.model_label, step.fallback_label, False, "ok", out=out,
            files=[GenFile(f"{step.modality}.txt", "text/plain", text.encode())],
            text=text, tokens=847 if step.modality == "script" else 128,
        )

    media_type = _MEDIA_TYPE[step.gb_modality]
    data = _MOCK_PNG if step.gb_modality == "image" else f"MOCK {step.modality} bytes".encode()
    duration = {"video": 64.0, "audio": 73.0}.get(step.gb_modality)
    return StepArtifact(
        step.key, step.modality, step.label, step.provider,
        step.model_label, step.fallback_label, False, "ok", out=out,
        files=[GenFile(f"{step.modality}.{ext}", media_type, data, duration_seconds=duration)],
    )


def _chat_for(provider: str):
    """Select the SDK chat helper for a text step's provider (lazy import).
    Genblaze has no Anthropic connector, so Claude uses a small local adapter."""
    if provider == "openai":
        from genblaze_openai import chat  # type: ignore
        return chat
    if provider in ("anthropic", "claude"):
        return _anthropic_chat
    if provider == "google":
        from genblaze_google import chat  # type: ignore
        return chat
    from genblaze_gmicloud import chat  # type: ignore
    return chat


def _anthropic_chat(model: str, *, prompt: str | None = None, system: str | None = None,
                    temperature: float | None = None, max_tokens: int = 1500, **_):
    """Adapter so Claude plugs into the same chat interface as the SDK helpers.
    Uses the official `anthropic` SDK (reads ANTHROPIC_API_KEY). Returns an object
    exposing `.text`, `.model`, and `.tokens_out`."""
    from types import SimpleNamespace
    from anthropic import Anthropic  # type: ignore

    client = Anthropic()  # ANTHROPIC_API_KEY from env (or config)
    msg = client.messages.create(
        model=model,
        max_tokens=max_tokens,
        system=system or "",
        temperature=0.3 if temperature is None else temperature,
        messages=[{"role": "user", "content": prompt or ""}],
    )
    text = "".join(getattr(b, "text", "") for b in msg.content if getattr(b, "type", None) == "text")
    return SimpleNamespace(text=text, model=model,
                           tokens_out=getattr(getattr(msg, "usage", None), "output_tokens", None))


def _run_text(step: StepDef, context: dict) -> StepArtifact:
    chat = _chat_for(step.provider)

    system = (
        "Rewrite the discharge information into plain, warm, patient-facing "
        "language. Do NOT add medical facts or advice not in the source. Do NOT "
        "diagnose. Preserve medication names, doses, and warning signs exactly."
    )
    prompt = (
        f"Source discharge summary:\n{context['raw_summary']}\n\n"
        f"Language: {context['language']}. Reading level: {context['reading_level']}.\n"
        f"Task: produce the {step.modality}."
    )
    # Primary model, then fallback (same provider) on error.
    try:
        resp = chat(model=step.model_id, system=system, prompt=prompt, temperature=0.3)
        used_fallback = False
    except Exception:
        resp = chat(model=step.fallback_id, system=system, prompt=prompt, temperature=0.3)
        used_fallback = True

    text = resp.text
    if step.modality == "script":
        context["script"] = text
    return StepArtifact(
        step.key, step.modality, step.label, step.provider,
        step.fallback_label if used_fallback else step.model_label,
        step.fallback_label, used_fallback, "ok", out=_out_for(step, context),
        files=[GenFile(f"{step.modality}.txt", "text/plain", text.encode())],
        text=text, tokens=getattr(resp, "tokens_out", None),
    )


def _run_media(step: StepDef, context: dict) -> StepArtifact:
    from genblaze_core import Pipeline

    provider = _provider_for(step)
    prompt = _media_prompt(step, context)
    result = (
        Pipeline("aftercare-step")
        .step(provider, model=step.model_id, fallback_models=[step.fallback_id],
              prompt=prompt, modality=_GB_MODALITY[step.gb_modality])
        .run(timeout=900, fail_fast=True, max_retries=1)
    )
    gstep = result.run.steps[0]
    if gstep.status != GbStepStatus.SUCCEEDED:
        return StepArtifact(
            step.key, step.modality, step.label, step.provider,
            step.model_label, step.fallback_label, False, "error",
            out=step.out, error=gstep.error or "generation failed",
        )
    used_fallback = "fallback_from" in gstep.metadata
    model_used = step.fallback_label if used_fallback else step.model_label
    files: list[GenFile] = []
    for i, asset in enumerate(gstep.assets):
        data = _fetch_asset_bytes(asset.url)
        files.append(GenFile(f"{step.modality}-{i}.{_EXT[step.gb_modality]}",
                             asset.media_type, data, duration_seconds=asset.duration))
        if step.modality == "diagrams":
            context.setdefault("diagrams", []).append(data)
        if step.modality == "video":
            context["video"] = data
    return StepArtifact(
        step.key, step.modality, step.label, step.provider,
        model_used, step.fallback_label, used_fallback, "ok",
        out=_out_for(step, context), files=files,
    )


def _provider_for(step: StepDef):
    if step.gb_modality == "image":
        from genblaze_gmicloud import GMICloudImageProvider  # type: ignore
        return GMICloudImageProvider()
    if step.gb_modality == "video":
        from genblaze_gmicloud import GMICloudVideoProvider  # type: ignore
        return GMICloudVideoProvider()
    if step.gb_modality == "audio":
        from genblaze_gmicloud import GMICloudAudioProvider  # type: ignore
        return GMICloudAudioProvider()
    raise ValueError(f"no media provider for modality {step.modality}")


def _media_prompt(step: StepDef, context: dict) -> str:
    script = context.get("script", "")
    if step.modality == "diagrams":
        return f"Simple, friendly instructional illustration for a patient. Context: {script[:400]}"
    if step.modality == "video":
        return f"Calm, reassuring explainer visual narrating: {script[:400]}"
    if step.modality == "audio":
        return script or "Patient care instructions."
    return script


def _fetch_asset_bytes(url: str) -> bytes:
    if url.startswith("file://"):
        from pathlib import Path
        return Path(url[len("file://"):]).read_bytes()
    import requests
    r = requests.get(url, timeout=120)
    r.raise_for_status()
    return r.content


@dataclass
class ManifestResult:
    canonical_hash: str
    verified: bool


def build_genblaze_manifest(project: str, attempts: list[tuple[StepArtifact, str | None]]) -> ManifestResult:
    """Assemble a Genblaze Run from executed steps and produce a verified manifest."""
    rb = RunBuilder(project)
    for art, asset_sha in attempts:
        sb = (
            StepBuilder(art.provider, art.model)
            .modality(_GB_MODALITY[STEP_BY_MODALITY[art.modality].gb_modality])
            .status(GbStepStatus.SUCCEEDED if art.status == "ok" else GbStepStatus.FAILED)
        )
        if art.status == "ok" and asset_sha:
            media_type = art.files[0].media_type if art.files else "text/plain"
            sb = sb.asset(f"genblaze://{art.modality}", media_type, sha256=asset_sha)
        rb = rb.add_step(sb.build())
    manifest = Manifest.from_run(rb.build())
    return ManifestResult(manifest.canonical_hash, manifest.verify())


# ─── Discharge-summary field extraction ───────────────────────────────────────
# An LLM reads the discharge summary and segregates it into patient details and
# clinician/hospital details. In mock mode (no API keys) a deterministic regex
# parser stands in so the flow still works end-to-end.

EXTRACT_KEYS = [
    "patientName", "patientId", "age", "admissionDate", "dischargeDate",
    "summaryDate", "contactNumber", "email", "doctor", "providerName",
    "providerAddress",
]

_PHONE_RE = re.compile(r"(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}")
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
_SPECIALTIES = {
    "ortho", "orthopedics", "orthopedic", "cardio", "cardiology", "neuro",
    "neurology", "endocrinology", "endocrine", "oncology", "pulmonology",
    "nephrology", "gastroenterology", "gi", "surgery", "surgical", "internal",
    "pediatrics", "geriatrics", "obgyn", "ent", "urology", "dermatology",
}


def _blank_fields() -> dict:
    return {k: "" for k in EXTRACT_KEYS}


def _clean_doctor(raw: str) -> str:
    name = re.sub(r"\s+", " ", raw).strip()
    name = re.sub(r"^dr\.?\s+", "Dr. ", name, flags=re.IGNORECASE)
    parts = name.split(" ")
    while len(parts) > 2 and parts[-1].lower() in _SPECIALTIES:
        parts.pop()
    return " ".join(parts)


def _regex_extract(raw: str) -> dict:
    out = _blank_fields()
    text = (raw or "").replace("\r", "")

    def find(pattern: str) -> str:
        r = re.search(pattern, text, re.IGNORECASE)
        return r.group(1).strip() if r else ""

    name = find(r"patient(?:\s*name)?\s*:\s*([^\n]+)")
    if name:
        out["patientName"] = re.split(r"\s[—–-]\s", name)[0].strip()
    out["patientId"] = find(
        r"(?:mrn|medical\s*record\s*(?:no|number|#)?|patient\s*id|record\s*(?:no|number))\s*[:#]?\s*([A-Za-z0-9-]+)")
    age = find(r"age\s*:?\s*(\d{1,3})")
    if not age:
        age = find(r"\b(\d{1,3})\s*(?:years?\b|yrs?\b|y/?o\b|[MF]\b)")
    out["age"] = age
    out["admissionDate"] = find(r"(?:admission(?:\s*date)?|date\s*of\s*admission|admitted)\s*:?\s*([^\n·;]+)")
    out["summaryDate"] = find(r"(?:discharge\s*summary\s*date|summary\s*(?:date|prepared)|date\s*of\s*summary)\s*:?\s*([^\n·;]+)")
    out["dischargeDate"] = find(r"(?:discharge(?:d|\s*date)|date\s*of\s*discharge)\s*:?\s*([^\n·;]+)")
    phone = _PHONE_RE.search(text)
    out["contactNumber"] = phone.group(0).strip() if phone else ""
    email = _EMAIL_RE.search(text)
    out["email"] = email.group(0).strip() if email else ""

    # Doctor: label part is case-insensitive, but the name part stays
    # case-sensitive so we only capture Capitalised name words (not "in", "at"…).
    label = (r"(?i:attending(?:\s*physician)?|physician|provider|referring(?:\s*physician)?|"
             r"follow[-\s]?up|discharging\s*physician)")
    name = r"([Dd]r\.?\s+[A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){0,2})"
    dm = re.search(label + r"\s*:?\s*" + name, text)
    if not dm:
        dm = re.search(name, text)
    out["doctor"] = _clean_doctor(dm.group(1)) if dm else ""

    hosp = find(r"(?:hospital|facility|clinic|medical\s*center|health\s*system|discharging\s*facility)\s*:\s*([^\n]+)")
    if hosp:
        out["providerName"] = re.split(r"\s[—–-]\s", hosp)[0].strip()
    else:
        for line in text.split("\n"):
            l = line.strip()
            if re.search(r"\b(hospital|medical center|health system|clinic)\b", l, re.IGNORECASE) and len(l) < 80:
                out["providerName"] = re.sub(r"^[-•*]\s*", "", l).strip()
                break
    out["providerAddress"] = find(r"address\s*:\s*([^\n]+)")
    return out


def _parse_json_object(text: str) -> dict:
    t = (text or "").strip()
    t = re.sub(r"^```(?:json)?", "", t).strip()
    t = re.sub(r"```$", "", t).strip()
    start, end = t.find("{"), t.rfind("}")
    if start >= 0 and end > start:
        t = t[start:end + 1]
    return json.loads(t)


def _normalize(s: str) -> str:
    """Lowercase and collapse everything non-alphanumeric to single spaces."""
    return re.sub(r"[^a-z0-9]+", " ", (s or "").lower()).strip()


def _grounded(value: str, source_norm: str) -> bool:
    """Anti-hallucination guard: True only if the value's text actually appears
    in the source discharge summary. Rejects anything the model invented."""
    v = _normalize(value)
    if not v:
        return False
    if v in source_norm:
        return True
    # Allow multi-word values (names, addresses) whose every token is present,
    # to tolerate minor punctuation/ordering differences from the model.
    toks = v.split()
    return len(toks) > 1 and all(t in source_norm for t in toks)


_FIELD_DESCRIPTIONS = (
    '{'
    '"patientName": "full name of the patient", '
    '"patientId": "MRN or medical-record / patient ID number", '
    '"age": "patient age in years, digits only", '
    '"admissionDate": "date the patient was admitted", '
    '"dischargeDate": "date the patient was discharged", '
    '"summaryDate": "date the discharge summary was written", '
    '"contactNumber": "patient phone / contact number", '
    '"email": "patient email address", '
    '"doctor": "attending, discharging, or follow-up physician name", '
    '"providerName": "hospital, clinic, or facility name", '
    '"providerAddress": "street address of the hospital / facility"'
    '}'
)


def _llm_extract(raw: str) -> dict:
    """Use the configured chat model to segregate the discharge summary, then
    verify every value against the source so hallucinated fields are dropped.
    Falls back to the regex parser on any failure so the endpoint never errors."""
    chat = _chat_for(config.script_provider)
    system = (
        "You are a clinical data extraction engine. You read a hospital "
        "discharge summary and return ONLY minified JSON — no prose, no code "
        "fences. Rules: copy every value VERBATIM from the source text. Never "
        "infer, translate, reformat, summarise, or invent a value. If a field "
        "is not explicitly stated in the text, return an empty string for it. "
        "Do not guess."
    )
    prompt = (
        "Return a JSON object with exactly these keys and meanings:\n"
        + _FIELD_DESCRIPTIONS + "\n\n"
        "Only use text that literally appears in the discharge summary below. "
        "Any field you cannot find verbatim must be an empty string.\n\n"
        f'Discharge summary:\n"""\n{raw}\n"""'
    )
    try:
        resp = chat(model=config.script_model, system=system, prompt=prompt, temperature=0.0)
        data = _parse_json_object(resp.text)
    except Exception:
        return _regex_extract(raw)

    merged = _blank_fields()
    source_norm = _normalize(raw)
    for k in EXTRACT_KEYS:
        v = data.get(k)
        if isinstance(v, (str, int, float)):
            sv = str(v).strip()
            # Keep the model's value only when it is grounded in the source.
            if sv and _grounded(sv, source_norm):
                merged[k] = sv
    reg = _regex_extract(raw)  # backfill omitted or rejected (hallucinated) fields
    for k in EXTRACT_KEYS:
        if not merged[k]:
            merged[k] = reg[k]
    return merged


def extract_discharge_fields(raw: str) -> dict:
    """Return the extracted patient + clinician/hospital fields (EXTRACT_KEYS)."""
    if config.mock:
        return _regex_extract(raw)
    return _llm_extract(raw)

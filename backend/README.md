# AfterCare — Python backend (Genblaze SDK)

Backend for the **Personalized Care Plan Generator** UI (Optum/AfterCare). It is
matched field-for-field to the frontend: roles, pipeline step keys, ID formats,
packet/asset shapes, and the provenance manifest all mirror what the UI renders,
so the mocked frontend can be wired to it by swapping its mock data for fetches.

Generation runs through the open-source **Genblaze SDK** (`genblaze-core`:
`RunBuilder` / `StepBuilder` / `Manifest.verify()`, plus `Pipeline` + provider
connectors in live mode). Built with FastAPI.

## Quick start (zero keys)

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # defaults: GENBLAZE_MOCK=true, AUTH_DEV_MODE=true
uvicorn app.main:app --port 3001 --reload
```

Mock mode uses the SDK builders + placeholder assets to produce a real, verifiable
manifest with no API keys; assets are written to `./storage` and served at
`/files/*`. Point the UI's API base at `http://localhost:3001`.

Dev auth: send `X-Clinician-Id`, `X-Role` (`admin` | `doctor` | `patient`), and
optionally `X-Clinician-Name` — no JWT needed while `AUTH_DEV_MODE=true`.

## Endpoints

| Method | Path | Role | |
| --- | --- | --- | --- |
| GET | `/api/v1/pipeline/steps` | any | the 5-step catalog (id, label, modality, model, fallback, out) |
| POST | `/api/v1/packets` | admin, doctor | `{patientName, rawSummary, language, readingLevel, modalities[], patientId?, diagnosis?}` → `202 {id, runId, status}` |
| GET | `/api/v1/packets` | staff → own; patient → theirs | `?status=&limit=&cursor=` → `{items[], nextCursor}` |
| GET | `/api/v1/packets/{id}` | owner/staff | full `CarePacket` |
| GET | `/api/v1/packets/{id}/stream` | owner/staff | SSE: `step-complete` per step, then `done` |
| POST | `/api/v1/packets/{id}/approve` | admin, doctor | writes `clinician_approval`, → `{status, patientUrl}` |
| POST | `/api/v1/packets/{id}/reject` | admin, doctor | deletes draft assets → `{status}` |
| GET | `/api/v1/packets/{id}/manifest/verify` | owner/staff | `{valid, computedSha256, manifestSha256}` |
| GET | `/p/{runId}` | public | patient short link → 302 to `packet.zip` (when approved) |

## Contract (matched to the UI)

- **Roles**: `admin`, `doctor`, `patient`. Create & approve are staff-only.
- **IDs**: packet `PKT-0043`; run `run_xxxxxxxx` (8 base-36 chars).
- **Pipeline steps** (keys as in the UI). By default the **whole pipeline runs
  on one `GMI_API_KEY`** — GMI's Model Hub proxies OpenAI/Anthropic/Google, so
  the `llm` (script) step uses `openai/gpt-5.6-terra` (fallback
  `openai/gpt-5.6-luna`) via GMI; set `openai/gpt-5.6-sol` for the flagship or
  `anthropic/claude-sonnet-5` for Claude — all on the same key. (Prefer a direct
  vendor key? Set `SCRIPT_PROVIDER=openai|anthropic`.) Media + captions:
  `image` (seedream-5.0-lite / FLUX-Kontext-Pro), `video`
  (Kling-Text2Video-V2.1-Master / veo3), `audio` (elevenlabs-tts-v3 /
  minimax-tts-speech-2.6-turbo), `vision` (openai/gpt-5.6-luna /
  meta-llama/Llama-3.3-70B-Instruct). Requested modalities are expanded to
  include upstream dependencies.
- **CarePacket** (camelCase): `id, runId, patientName, patient, patientId,
  diagnosis, doctor, clinicianId, status, language, readingLevel, modalities[]
  (["Script","Video",…]), assets[], manifest, b2Bucket, b2Key
  ("{runId}/packet.zip"), packetFileUrl, patientUrl ("{base}/p/{runId}"), date
  ("Jul 27"), dateLong, approvalTimestamp?, createdAt, updatedAt`.
- **Asset** (per modality): `id, type, label, patientLabel, status, model,
  fallbackModel?, b2Key, url, sizeBytes, sizeLabel, duration?/count?, sha256`.
- **Provenance manifest** (snake_case, exactly as the UI's manifest tab renders):
  `run_id, created_at, patient_language, reading_level, steps[], b2_bucket,
  b2_key, object_lock, lock_ttl_years, sha256, clinician_approval` — plus
  `genblaze_canonical_hash` and `genblaze_verified` from the SDK.
- **Statuses**: `pending, generating, review, approved, rejected` (`error` internal).

## Going live

Set `GENBLAZE_MOCK=false` with `GMI_API_KEY` / `ELEVENLABS_API_KEY` and
`pip install genblaze-gmicloud genblaze-elevenlabs`. Set B2 credentials to store
assets in Backblaze B2 (final `packet.zip` under COMPLIANCE Object Lock). Set
`JWT_PUBLIC_KEY` and `AUTH_DEV_MODE=false` for real RS256 auth.

## Layout

```
app/
  main.py               FastAPI app, CORS, /files, /p/{runId}
  config.py             env config
  schemas.py            Pydantic models = UI contract
  auth.py               JWT RS256 + dev headers, roles
  store.py              SQLAlchemy packets table + repository
  events.py             thread-safe SSE broker
  storage.py            B2 (boto3, Object Lock) or local FS
  genblaze_pipeline.py  Genblaze SDK: 5-step config, generation, verified manifest
  worker.py             background runner (one packet at a time)
  routers/packets.py    endpoints
```

## Notes

- **One key by default**: GMI's Model Hub proxies OpenAI, Anthropic, and Google
  behind its OpenAI-compatible endpoint, so the entire pipeline runs on a single
  `GMI_API_KEY` (closed models bill per-token against your GMI credits). Confirm
  exact slugs at console.gmicloud.ai. Set `SCRIPT_PROVIDER=openai|anthropic` only
  if you'd rather call a vendor directly with its own key.
- **DB / queue** default to SQLite + an in-process thread worker. Swap
  `DATABASE_URL` for Postgres and lift the worker into Celery/RQ for scale.
- **Object Lock** applies only in B2 mode; `object_lock` reflects reality.
- `diagnosis` / `patientId` are derived/generated when not supplied (the input
  form only collects patientName, language, readingLevel, rawSummary).

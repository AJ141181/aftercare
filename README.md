# AfterCare

Personalized Care Plan Generator — a generative-AI discharge care-packet system.
A clinician submits a discharge summary; a Genblaze multi-model pipeline produces
a plain-language script, diagrams, an explainer video, narrated audio, and
captions; everything is stored with a SHA-256 provenance manifest and Object
Lock on Backblaze B2; a clinician reviews and approves before the patient link
is released.

```
aftercare/
├── docker-compose.yml     run both together
├── backend/               Python · FastAPI · Genblaze SDK  (port 3001)
└── frontend/              React · Vite  (port 5173)
```

## Run both (Docker)

```bash
docker compose up --build
# frontend → http://localhost:5173
# backend  → http://localhost:3001  (health: /health, docs: /docs)
```

Defaults run the backend in **mock mode** (no API keys, local file storage) and
**dev auth** (the frontend sends `X-Clinician-Id` / `X-Role` headers). Log in on
the frontend as Admin to create a packet, watch the pipeline stream live, review
the real provenance manifest, and approve it.

## Run manually

Backend:
```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --port 3001 --reload
```

Frontend (uses the standalone `package.json` — no private registry needed):
```bash
cd frontend
npm install
npm run dev          # http://localhost:5173
```

## How they connect

The frontend calls the backend through `frontend/src/lib/api.ts`
(`VITE_API_BASE_URL`, default `http://localhost:3001`). The app is wired:

- **Login** → sets dev-auth headers (`api.setAuth`).
- **New packet** (Admin) → `POST /api/v1/packets`.
- **Pipeline screen** → live `GET /api/v1/packets/{id}/stream` (SSE) instead of
  the old `setTimeout` simulation.
- **Review** → loads the real packet; assets + provenance manifest come from the
  backend; Approve/Reject call `POST …/approve|reject`.
- **Dashboards / history / patient list** → `GET /api/v1/packets`.
- **Pipeline step catalog** available at `GET /api/v1/pipeline/steps`.

The backend returns the exact field names/shapes the UI uses (packet `id`
`PKT-####`, `runId` `run_xxxxxxxx`, capitalized `modalities`, snake_case
`manifest`, asset `type/label/duration/count`), so no adapter layer is needed.

## Notes

- Models: by default the **entire pipeline runs on one `GMI_API_KEY`** — GMI's
  Model Hub proxies OpenAI (GPT-5.6), Anthropic (Claude), and Google behind its
  OpenAI-compatible endpoint. The script step defaults to `openai/gpt-5.6-terra`;
  set `openai/gpt-5.6-sol` or `anthropic/claude-sonnet-5` (same key). Confirm
  slugs at console.gmicloud.ai.
- Going live: set `GENBLAZE_MOCK=false` and `GMI_API_KEY`; add B2 credentials for
  real storage + Object Lock, and `JWT_PUBLIC_KEY` with `AUTH_DEV_MODE=false` for
  RS256 auth. (Only add `OPENAI_API_KEY`/`ANTHROPIC_API_KEY` if you switch the
  script step to a direct vendor call.) See `backend/README.md`.
- Going live: set `GENBLAZE_MOCK=false`, `GMI_API_KEY`, and the script key
  (`OPENAI_API_KEY` or `ANTHROPIC_API_KEY`); B2 credentials for real storage +
  Object Lock; and `JWT_PUBLIC_KEY` with `AUTH_DEV_MODE=false` for RS256 auth.
  See `backend/README.md`.
- Patient portal: login isn't yet tied to a real `patientId`, so the patient
  list falls back to sample data when no packets match. Wiring the patient
  identity (e.g. the access-code → patientId lookup) is the one remaining TODO;
  the Admin and Clinician flows are fully live.

# AfterCare — Frontend

React + Vite UI (Figma Make export) for the Personalized Care Plan Generator.
`src/app/App.tsx` is self-contained (all screens/components inline) and currently
runs on **mock data**. The matching API lives in `../backend`.

## Run

```bash
npm install
npm run dev        # Vite dev server
```

Note: `package.json` lists `@uhg-harmony/*` packages that resolve only from an
internal registry. `App.tsx` itself imports only `react`, `motion`, and
`lucide-react`, so if the Harmony packages block `npm install`, you can run with
just those four deps.

## Connect to the backend (replace the mocks)

1. Set `VITE_API_BASE_URL` (see `.env.example`) and read it via
   `import.meta.env.VITE_API_BASE_URL`.
2. Swap the mock arrays / simulations in `src/app/App.tsx` for real calls:
   - `MOCK_PACKETS` / `MOCK_PATIENT_PACKETS` → `GET /api/v1/packets`
   - the `PipelineView` `setTimeout` loop → the SSE stream
     `GET /api/v1/packets/{id}/stream` (`step-complete` events, then `done`)
   - `PIPELINE_STEPS` constant → `GET /api/v1/pipeline/steps`
   - Input form submit → `POST /api/v1/packets`
   - Review approve/reject → `POST /api/v1/packets/{id}/approve|reject`
   - Manifest tab → the packet's `manifest` field; integrity via
     `GET /api/v1/packets/{id}/manifest/verify`
3. Dev auth headers (while backend `AUTH_DEV_MODE=true`): `X-Clinician-Id`,
   `X-Role` (`admin|doctor|patient`), optional `X-Clinician-Name`.

The backend already returns the exact field names/shapes this UI uses (packet
`id` `PKT-####`, `runId` `run_xxxxxxxx`, capitalized `modalities`, snake_case
`manifest`, asset `type/label/duration/count`). See `../backend/README.md`.

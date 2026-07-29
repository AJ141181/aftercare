// AfterCare backend client. Talks to the FastAPI backend (see ../../backend).
// Base URL comes from VITE_API_BASE_URL (see .env.example); defaults to :3001.

export type Role = "admin" | "doctor" | "patient";

const BASE = (import.meta.env.VITE_API_BASE_URL as string) || "http://localhost:3001";

let auth = { clinicianId: "u-anon", role: "doctor" as Role, name: "" };
try {
  const s = typeof localStorage !== "undefined" && localStorage.getItem("aftercare_auth");
  if (s) auth = JSON.parse(s);
} catch { /* ignore */ }

export function setAuth(role: Role, clinicianId: string, name: string) {
  auth = { role, clinicianId, name };
  try { localStorage.setItem("aftercare_auth", JSON.stringify(auth)); } catch { /* ignore */ }
}

// Dev auth: backend AUTH_DEV_MODE=true accepts these headers. Swap for a real
// Authorization: Bearer <jwt> header in production.
function headers(json = false): Record<string, string> {
  const h: Record<string, string> = {
    "X-Clinician-Id": auth.clinicianId || "u-anon",
    "X-Role": auth.role || "doctor",
  };
  if (auth.name) h["X-Clinician-Name"] = auth.name;
  if (json) h["Content-Type"] = "application/json";
  return h;
}

async function req(path: string, opts: RequestInit = {}): Promise<any> {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { ...headers(!!opts.body), ...(opts.headers || {}) },
  });
  if (!res.ok) throw new Error(`${opts.method || "GET"} ${path} → ${res.status}`);
  return res.status === 204 ? null : res.json();
}

export interface CreatePacketInput {
  patientName: string; rawSummary: string; language: string;
  readingLevel: string; modalities: string[]; patientId?: string; diagnosis?: string;
  doctor?: string; providerName?: string; providerAddress?: string;
  mrn?: string; age?: string; admissionDate?: string; dischargeDate?: string;
  summaryDate?: string; contactNumber?: string; email?: string;
}

export interface ExtractResponse {
  patient: {
    patientName: string; patientId: string; age: string; admissionDate: string;
    dischargeDate: string; summaryDate: string; contactNumber: string; email: string;
  };
  provider: { doctor: string; providerName: string; providerAddress: string };
}
export const extractDischarge = (rawSummary: string) =>
  req("/api/v1/extract", { method: "POST", body: JSON.stringify({ rawSummary }) }) as Promise<ExtractResponse>;

export const createPacket = (body: CreatePacketInput) =>
  req("/api/v1/packets", { method: "POST", body: JSON.stringify(body) }) as
    Promise<{ id: string; runId: string; status: string }>;

export function listPackets(params: { status?: string; limit?: number; cursor?: string } = {}) {
  const q = new URLSearchParams();
  if (params.status) q.set("status", params.status);
  if (params.limit) q.set("limit", String(params.limit));
  if (params.cursor) q.set("cursor", params.cursor);
  const qs = q.toString();
  return req(`/api/v1/packets${qs ? "?" + qs : ""}`) as Promise<{ items: any[]; nextCursor: string | null }>;
}

export const getPacket = (id: string) => req(`/api/v1/packets/${id}`) as Promise<any>;export const approvePacket = (id: string) => req(`/api/v1/packets/${id}/approve`, { method: "POST" }) as Promise<any>;
export const rejectPacket = (id: string) => req(`/api/v1/packets/${id}/reject`, { method: "POST" }) as Promise<any>;
export const verifyManifest = (id: string) => req(`/api/v1/packets/${id}/manifest/verify`) as Promise<any>;
export const getPipelineSteps = () => req("/api/v1/pipeline/steps") as Promise<any[]>;

export interface UsersResponse {
  clinicians: { name: string; role: string; department: string; packets: number; status: string }[];
  providers: { name: string; address: string; packets: number }[];
}
export const getUsers = () => req("/api/v1/users") as Promise<UsersResponse>;

// Server-Sent Events via fetch streaming (EventSource can't send auth headers).
// Returns a stop() function.
export function streamPacket(
  id: string,
  handlers: { onStep?: (s: any) => void; onDone?: (d: any) => void; onError?: (e: any) => void },
): () => void {
  const ctrl = new AbortController();
  (async () => {
    try {
      const res = await fetch(`${BASE}/api/v1/packets/${id}/stream`, {
        headers: headers(false), signal: ctrl.signal,
      });
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, idx); buf = buf.slice(idx + 2);
          let event = "message"; let data = "";
          for (const line of frame.split("\n")) {
            if (line.startsWith("event:")) event = line.slice(6).trim();
            else if (line.startsWith("data:")) data += line.slice(5).trim();
          }
          if (!data) continue;
          let parsed: any; try { parsed = JSON.parse(data); } catch { parsed = data; }
          if (event === "step-complete") handlers.onStep?.(parsed);
          else if (event === "done") { handlers.onDone?.(parsed); return; }
          else if (event === "error") { handlers.onError?.(parsed); return; }
        }
      }
    } catch (e) {
      if (!ctrl.signal.aborted) handlers.onError?.(e);
    }
  })();
  return () => ctrl.abort();
}

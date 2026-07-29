import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
// @ts-ignore - prebuilt browser bundle has no bundled types
import mammoth from "mammoth/mammoth.browser.js";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export const ACCEPTED_EXTENSIONS = [".pdf", ".docx", ".json"];
export const ACCEPT_ATTR =
  "application/pdf,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx,application/json,.json";

/**
 * Extract text from a PDF while preserving its original layout as closely as
 * possible. Text items are grouped into lines by their vertical position and
 * ordered left-to-right, so the returned text keeps the document's line breaks
 * and structure. This both mirrors the uploaded format in the UI and gives the
 * LLM well-structured context (jumbled text is a common cause of hallucination).
 */
export async function extractPdfText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();

    // Bucket items into rows by their y-coordinate (transform[5]).
    const rows: { y: number; items: { x: number; str: string }[] }[] = [];
    for (const it of content.items as any[]) {
      if (!("str" in it) || !it.str) continue;
      const tr = it.transform as number[];
      const x = tr[4];
      const y = tr[5];
      let row = rows.find((r) => Math.abs(r.y - y) <= 2.5);
      if (!row) {
        row = { y, items: [] };
        rows.push(row);
      }
      row.items.push({ x, str: it.str });
    }

    rows.sort((a, b) => b.y - a.y); // top-to-bottom
    const lines = rows.map((r) =>
      r.items
        .sort((a, b) => a.x - b.x) // left-to-right
        .map((it) => it.str)
        .join(" ")
        .replace(/[ \t]+/g, " ")
        .trimEnd()
    );
    const pageText = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (pageText) pages.push(pageText);
  }
  return pages.join("\n\n").trim();
}

/** Extract plain text from a Word .docx file in the browser. */
export async function extractDocxText(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return (result?.value || "").replace(/\n{3,}/g, "\n\n").trim();
}

/** Flatten a parsed JSON value into readable "Key: value" lines. */
function jsonToText(value: any, prefix = ""): string[] {
  if (value === null || value === undefined) return [];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) =>
      typeof v === "object" && v !== null
        ? jsonToText(v, prefix)
        : [`${prefix ? prefix + ": " : ""}${String(v)}`]
    );
  }
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => {
      const label = prefix ? `${prefix} ${humanize(k)}` : humanize(k);
      if (v && typeof v === "object") return jsonToText(v, label);
      return [`${label}: ${String(v)}`];
    });
  }
  return [`${prefix ? prefix + ": " : ""}${String(value)}`];
}

function humanize(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

/** Extract text from a JSON discharge file. Prefers a known summary field. */
export async function extractJsonText(file: File): Promise<string> {
  const raw = await file.text();
  let data: any;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error("invalid-json");
  }
  // Prefer a common free-text field if present.
  const preferred = ["rawSummary", "raw_summary", "summary", "dischargeSummary",
    "discharge_summary", "text", "notes", "note"];
  if (data && typeof data === "object" && !Array.isArray(data)) {
    for (const key of preferred) {
      if (typeof data[key] === "string" && data[key].trim().length > 0) {
        return data[key].trim();
      }
    }
  }
  if (typeof data === "string") return data.trim();
  return jsonToText(data).join("\n").trim();
}

/**
 * Dispatch extraction by file type. Returns the extracted plain text.
 * Throws Error("unsupported") for unknown types, Error("invalid-json") for
 * malformed JSON, or "empty" when no selectable text is found.
 */
export async function extractFileText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || name.endsWith(".pdf");
  const isDocx =
    file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    name.endsWith(".docx");
  const isJson = file.type === "application/json" || name.endsWith(".json");

  let text = "";
  if (isPdf) text = await extractPdfText(file);
  else if (isDocx) text = await extractDocxText(file);
  else if (isJson) text = await extractJsonText(file);
  else throw new Error("unsupported");

  if (!text) throw new Error("empty");
  return text;
}

// ─── Discharge-summary field parsing ──────────────────────────────────────────

export interface ParsedDischarge {
  patientName?: string;
  doctor?: string;
  providerName?: string;
  providerAddress?: string;
}

const SPECIALTIES = [
  "ortho", "orthopedics", "orthopedic", "cardio", "cardiology", "neuro",
  "neurology", "endocrinology", "endocrine", "oncology", "pulmonology",
  "nephrology", "gastroenterology", "gi", "surgery", "surgical", "internal",
  "pediatrics", "geriatrics", "obgyn", "ent", "urology", "dermatology",
];

/** Trim trailing specialty words off a captured doctor name ("Dr. Chen Ortho" → "Dr. Chen"). */
function cleanDoctor(raw: string): string {
  let name = raw.replace(/\s+/g, " ").trim();
  name = name.replace(/^dr\.?\s+/i, "Dr. ");
  const parts = name.split(" ");
  while (parts.length > 2 && SPECIALTIES.includes(parts[parts.length - 1].toLowerCase())) {
    parts.pop();
  }
  return parts.join(" ");
}

/**
 * Heuristically pull the patient name, attending doctor, and provider (hospital
 * name + address) out of a free-text discharge summary. All fields are optional
 * and best-effort — the UI lets the user correct them before submitting.
 */
export function parseDischarge(text: string): ParsedDischarge {
  const out: ParsedDischarge = {};
  const clean = (text || "").replace(/\r/g, "");

  const pm = clean.match(/patient(?:\s*name)?\s*:\s*([^\n]+)/i);
  if (pm) {
    const name = pm[1].split(/\s[—–-]\s/)[0].replace(/\s{2,}/g, " ").trim();
    if (name) out.patientName = name;
  }

  let dm = clean.match(
    /(?:attending(?:\s*physician)?|physician|provider|referring\s*(?:physician|provider)?|follow[-\s]?up|discharging\s*physician)\s*:?\s*(Dr\.?\s+[A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){0,2})/i,
  );
  if (!dm) dm = clean.match(/\b(Dr\.?\s+[A-Z][A-Za-z.'’-]+(?:\s+[A-Z][A-Za-z.'’-]+){0,2})/);
  if (dm) out.doctor = cleanDoctor(dm[1]);

  const hm = clean.match(
    /(?:hospital|facility|clinic|medical\s*center|health\s*system|discharging\s*facility)\s*:\s*([^\n]+)/i,
  );
  if (hm) {
    out.providerName = hm[1].split(/\s[—–-]\s/)[0].trim();
  } else {
    const line = clean
      .split(/\n/)
      .map((l) => l.trim())
      .find((l) => /\b(hospital|medical center|health system|clinic)\b/i.test(l) && l.length < 80);
    if (line) out.providerName = line.replace(/^[-•*]\s*/, "").trim();
  }

  const am = clean.match(/address\s*:\s*([^\n]+)/i);
  if (am) out.providerAddress = am[1].trim();

  return out;
}

// Moving study progress between devices without an account, and custom card sets.
// Pure: no DOM, no storage (the browser-only parts are in app.js and qr.js).

export const EXPORT_SCHEMA = "pbe.flashcards.export.v1";
export const SET_SCHEMA = "pbe.flashcards.set.v1";
export const PLAN_SCHEMA = "pbe.flashcards.plan.v1";
export const MAX_SET_CARDS = 500;
const MAX_FIELD = 600;

function reviewedAt(entry) {
  const time = entry?.fsrs?.last_review ? Date.parse(entry.fsrs.last_review) : 0;
  return Number.isFinite(time) ? time : 0;
}

// Two copies of one plan's progress become one: for each card the more recently studied copy
// wins, stars and flags are kept from either, unit start dates keep the earlier day, and study
// days keep the larger count. Nothing in either copy is dropped.
export function mergeProgress(mine = {}, theirs = {}) {
  const cards = { ...(mine.cards || {}) };
  for (const [id, entry] of Object.entries(theirs.cards || {})) {
    const current = cards[id];
    const winner = !current || reviewedAt(entry) > reviewedAt(current) ? entry : current;
    cards[id] = {
      ...winner,
      starred: Boolean(current?.starred || entry?.starred) || undefined,
      flagged: Boolean(current?.flagged || entry?.flagged) || undefined,
    };
  }
  const units = { ...(mine.units || {}) };
  for (const [key, unit] of Object.entries(theirs.units || {})) {
    const current = units[key];
    if (!current) {
      units[key] = unit;
      continue;
    }
    const introduced = [current.introduced, unit.introduced].filter(Boolean).sort()[0];
    const tiers = Math.max(Number(current.tiers) || 0, Number(unit.tiers) || 0) || undefined;
    units[key] = { ...current, introduced, tiers };
  }
  const days = { ...(mine.days || {}) };
  for (const [day, count] of Object.entries(theirs.days || {})) {
    days[day] = Math.max(Number(days[day]) || 0, Number(count) || 0);
  }
  return { ...mine, cards, units, days };
}

// The export file: every plan on this device with its progress, and the custom sets
export function buildExport({ plans, progressByPlan, sets }, now = new Date()) {
  return { schema: EXPORT_SCHEMA, exportedAt: new Date(now).toISOString(), plans, progressByPlan, sets };
}

export function readExport(data) {
  if (!data || data.schema !== EXPORT_SCHEMA || !Array.isArray(data.plans)) {
    throw new Error("This isn't a Flash Cards progress file.");
  }
  return {
    plans: data.plans.filter((plan) => plan && typeof plan.id === "string"),
    progressByPlan: data.progressByPlan && typeof data.progressByPlan === "object" ? data.progressByPlan : {},
    sets: Array.isArray(data.sets) ? data.sets.map(cleanSet).filter(Boolean) : [],
  };
}

// --- Custom card sets ---

function cleanField(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, MAX_FIELD);
}

export function cleanSet(set) {
  if (!set || typeof set !== "object") return null;
  const cards = (Array.isArray(set.cards) ? set.cards : [])
    .map((card) => ({ front: cleanField(card?.front), back: cleanField(card?.back), ref: cleanField(card?.ref) || undefined }))
    .filter((card) => card.front && card.back)
    .slice(0, MAX_SET_CARDS);
  if (!cards.length) return null;
  const id = /^[A-Za-z0-9_-]{4,40}$/.test(String(set.id)) ? String(set.id) : newSetId();
  return { id, name: cleanField(set.name).slice(0, 60) || "My cards", cards };
}

export function newSetId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  return Math.random().toString(36).slice(2, 14);
}

// One card per line: "front | back", "front<TAB>back" or a CSV row "front","back"[,"reference"].
// A first CSV row of headers (question, answer...) is skipped.
export function parseCardLines(text) {
  const lines = String(text || "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const cards = [];
  lines.forEach((line, index) => {
    let parts;
    if (line.includes("|")) parts = line.split("|");
    else if (line.includes("\t")) parts = line.split("\t");
    else parts = parseCsvRow(line);
    parts = parts.map((part) => part.trim());
    if (index === 0 && /^(front|question|term)$/i.test(parts[0] || "")) return;
    if (parts.length >= 2 && parts[0] && parts[1]) {
      cards.push({ front: parts[0], back: parts[1], ref: parts[2] || undefined });
    }
  });
  return cards;
}

function parseCsvRow(line) {
  const out = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(field);
      field = "";
    } else field += ch;
  }
  out.push(field);
  return out;
}

// base64url, for sharing a set in a link (after the #, so it never reaches the server)
export function toBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(text) {
  const b64 = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(b64 + "===".slice((b64.length + 3) % 4));
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
}

async function streamBytes(bytes, stream) {
  const piped = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(piped).arrayBuffer());
}

// Link text for a set or a plan: "z." + deflated JSON when the browser can compress, else
// "j." + plain JSON, both base64url
async function encodeLink(data) {
  const json = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === "function") {
    return `z.${toBase64Url(await streamBytes(json, new CompressionStream("deflate-raw")))}`;
  }
  return `j.${toBase64Url(json)}`;
}

async function decodeLink(text, schema) {
  const [flag, body] = [String(text).slice(0, 2), String(text).slice(2)];
  let bytes = fromBase64Url(body);
  if (flag === "z.") bytes = await streamBytes(bytes, new DecompressionStream("deflate-raw"));
  else if (flag !== "j.") throw new Error("This link isn't one Flash Cards can read.");
  const data = JSON.parse(new TextDecoder().decode(bytes));
  if (data?.schema !== schema) throw new Error("This link isn't one Flash Cards can read.");
  return data;
}

export async function encodeSet(set) {
  return encodeLink({ schema: SET_SCHEMA, ...cleanSet(set) });
}

export async function decodeSet(text) {
  const set = cleanSet(await decodeLink(text, SET_SCHEMA));
  if (!set) throw new Error("The set has no cards.");
  return set;
}

// A plan shared without any progress: what to study and how, so a coach can set up a learner
const PLAN_FIELDS = ["name", "yearId", "ranges", "cardTypes", "questionsPerVerse", "versesPerWeek", "testDates", "answerStyle", "grades", "sessionMinutes", "shuffle", "knownDays", "mode", "bufferDays", "validateDays"];

export async function encodePlan(plan) {
  const data = { schema: PLAN_SCHEMA };
  for (const field of PLAN_FIELDS) if (plan[field] !== undefined) data[field] = plan[field];
  return encodeLink(data);
}

export async function decodePlan(text) {
  const data = await decodeLink(text, PLAN_SCHEMA);
  const plan = {};
  for (const field of PLAN_FIELDS) if (data[field] !== undefined) plan[field] = data[field];
  if (!Array.isArray(plan.ranges)) throw new Error("The plan has no chapters.");
  return plan;
}

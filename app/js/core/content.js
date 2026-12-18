// The whole syllabus of the chosen oposición is downloaded once and kept in IndexedDB,
// so the app works offline. Every file is stored under "<kind>/<unit>@<hash>": a later
// visit compares keys with the index and downloads only the files that changed.
import { idbDelete, idbGet, idbGetMany, idbKeys, idbPut, kvGet, kvSet } from "./db.js";
import { buildIndex, unitsOfItems } from "./select.js";

const PARALLEL = 6;
const FILES = "files";

export class OfflineError extends Error {}

async function fetchJson(path) {
  let response;
  try {
    response = await fetch(path, { cache: "no-cache" });
  } catch {
    throw new OfflineError("Sin conexión: conéctate a internet para descargar el temario.");
  }
  if (!response.ok) throw new Error(`No se pudo descargar ${path} (${response.status}).`);
  return response.json();
}

export function getCatalog() {
  return fetchJson("data/catalogo.json");
}

function fetchOposicion(id) {
  return fetchJson(`data/oposiciones/${id}.json`);
}

function fileKey(kind, unitId, hash) {
  return `${kind}/${unitId}@${hash}`;
}

function wantedFiles(index) {
  return Object.entries(index.units).flatMap(([id, meta]) => [
    { kind: "unidades", id, hash: meta.hash, key: fileKey("unidades", id, meta.hash) },
    { kind: "preguntas", id, hash: meta.qhash, key: fileKey("preguntas", id, meta.qhash) },
  ]).concat(index.exams.map((e) => (
    { kind: "examenes", id: e.id, hash: e.hash, key: fileKey("examenes", e.id, e.hash) })));
}

async function inBatches(items, worker, onProgress = () => {}) {
  let done = 0;
  const queue = items.slice();
  const runners = Array.from({ length: Math.min(PARALLEL, queue.length) }, async () => {
    while (queue.length) {
      await worker(queue.shift());
      done += 1;
      onProgress(done, items.length);
    }
  });
  await Promise.all(runners);
}

async function download(file) {
  const data = await fetchJson(`data/${file.kind}/${file.id}.json?v=${file.hash}`);
  await idbPut(FILES, data, file.key);
  return data;
}

/** Files of this index that are not on the device yet (new or changed units). */
export async function pendingFiles(index) {
  const stored = new Set(await idbKeys(FILES));
  return wantedFiles(index).filter((f) => !stored.has(f.key));
}

/**
 * Downloads what the device lacks for this oposición, then makes it the saved index.
 * The saved index only changes once every file it needs is stored, so an interrupted
 * download never leaves the app pointing at content it does not have.
 */
export async function installOposicion(id, onProgress) {
  const op = await fetchOposicion(id);
  const index = buildIndex(op);
  const pending = await pendingFiles(index);
  await inBatches(pending, download, onProgress);
  await kvSet(`op:${id}`, op);
  const keep = new Set(wantedFiles(index).map((f) => f.key));
  for (const key of await idbKeys(FILES)) {
    if (!keep.has(key)) await idbDelete(FILES, key);
  }
  await loadQuestions(index, Object.keys(index.units));
  return { index, downloaded: pending.length };
}

/** The index saved on this device, with its questions loaded; null if there is none. */
export async function savedOposicion(id) {
  const op = await kvGet(`op:${id}`);
  if (!op) return null;
  const index = buildIndex(op);
  await loadQuestions(index, Object.keys(index.units)).catch(() => {});
  return index;
}

/** True when the published content differs from what this device has. */
export async function hasUpdate(id) {
  const [fresh, saved] = await Promise.all([fetchOposicion(id), kvGet(`op:${id}`)]);
  if (!saved || saved.hash !== fresh.hash) return true;
  return (await pendingFiles(buildIndex(fresh))).length > 0;
}

async function readFile(kind, unitId, hash) {
  const key = fileKey(kind, unitId, hash);
  const saved = await idbGet(FILES, key).catch(() => null);
  return saved || download({ kind, id: unitId, hash, key });
}

export async function getUnitText(index, unitId) {
  const meta = index.units[unitId];
  if (!meta) throw new Error("Unidad no encontrada.");
  return readFile("unidades", unitId, meta.hash);
}

/** Loads the questions of these units into `index.content`, from the device first. */
export async function loadQuestions(index, unitIds) {
  const missing = unitIds.filter((id) => index.units[id]
    && index.units[id].qids.some((qid) => !index.content.has(qid)));
  const add = (data) => {
    for (const q of data.preguntas) index.content.set(q.id, q);
  };
  const saved = await idbGetMany(FILES,
    missing.map((id) => fileKey("preguntas", id, index.units[id].qhash)));
  const absent = missing.filter((id, i) => {
    if (saved[i]) add(saved[i]);
    return !saved[i];
  });
  await inBatches(absent, async (id) => add(await readFile("preguntas", id, index.units[id].qhash)));
}

/** A past exam of this oposición, from the device first; kept in `index.examContent`. */
export async function getExam(index, examId) {
  if (index.examContent.has(examId)) return index.examContent.get(examId);
  const meta = index.exams.find((e) => e.id === examId);
  if (!meta) throw new Error("Este examen ya no está en el temario descargado.");
  const exam = await readFile("examenes", examId, meta.hash);
  index.examContent.set(examId, exam);
  return exam;
}

/** Makes sure every question of these test items can be shown. */
export async function loadItems(index, items) {
  const exams = new Set(items.filter((it) => it.kind === "exam").map((it) => it.exam));
  await Promise.all([loadQuestions(index, unitsOfItems(index, items)),
    ...[...exams].map((id) => getExam(index, id))]);
}

/** How much of the syllabus is on the device. */
export async function contentStatus(index) {
  const stored = new Set(await idbKeys(FILES));
  const units = Object.entries(index.units);
  const complete = units.filter(([id, m]) => stored.has(fileKey("unidades", id, m.hash))
    && stored.has(fileKey("preguntas", id, m.qhash)));
  return {
    units: units.length,
    stored: complete.length,
    bytes: complete.reduce((n, [, m]) => n + (m.bytes || 0), 0),
  };
}

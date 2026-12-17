import { kvGet, kvSet } from "./db.js";
import { emptyState, mergeStates, migrate } from "./merge.js";

const SAVE_DELAY_MS = 400;
// Older sessions keep their score but drop the per-question review, so the state
// (and the exported file) does not grow without limit.
const SESSIONS_WITH_REVIEW = 30;

let state = null;
let timer = null;
let onError = (err) => console.error(err);

export function randomId() {
  if (globalThis.crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function onSaveError(handler) {
  onError = handler;
}

export async function loadState() {
  const saved = await kvGet("state");
  state = saved ? migrate(saved) : emptyState(randomId(), Date.now());
  if (!saved) await kvSet("state", state);
  return state;
}

export function getState() {
  return state;
}

export function update(mutator) {
  mutator(state);
  clearTimeout(timer);
  timer = setTimeout(() => flush().catch(onError), SAVE_DELAY_MS);
}

export async function flush() {
  clearTimeout(timer);
  timer = null;
  if (state) await kvSet("state", state);
}

export function addSession(session) {
  update((s) => {
    s.sessions.push(session);
    const strip = s.sessions.length - SESSIONS_WITH_REVIEW;
    for (let i = 0; i < strip; i += 1) {
      delete s.sessions[i].items;
      delete s.sessions[i].answers;
    }
  });
}

export function exportSnapshot(appVersion) {
  const copy = JSON.parse(JSON.stringify(state));
  return { ...copy, activeTest: null, exportedAt: Date.now(), appVersion };
}

export async function importSnapshot(snapshot) {
  state = mergeStates(state, snapshot);
  await flush();
  return state;
}

/** Stops saving: used right before wiping the database, so nothing is written back. */
export function detach() {
  clearTimeout(timer);
  timer = null;
  state = null;
}

// Merging two progress snapshots (this device + an imported file). The merge is
// deterministic and idempotent: importing the same file twice changes nothing.

export const SCHEMA_VERSION = 1;
export const FORMAT = "prepara-oposiciones-progress";

/** An empty progress state. */
export function emptyState(deviceId, now) {
  return {
    format: FORMAT,
    schemaVersion: SCHEMA_VERSION,
    deviceId,
    createdAt: now,
    settings: { oposicionId: null, examDate: null, dailyGoal: 2, fontScale: 1,
      theme: "auto", reminderTime: "19:00", updatedAt: 0 },
    units: {},
    questions: {},
    psico: {},
    sessions: [],
    activeTest: null,
  };
}

/** Brings an older snapshot up to the current schema. Throws on unknown data. */
export function migrate(snapshot) {
  if (!snapshot || snapshot.format !== FORMAT) {
    throw new Error("El fichero no es una copia de progreso de esta aplicación.");
  }
  if (typeof snapshot.schemaVersion !== "number" || snapshot.schemaVersion > SCHEMA_VERSION) {
    throw new Error("La copia es de una versión más nueva de la aplicación. Actualízala primero.");
  }
  const base = emptyState(snapshot.deviceId || "unknown", snapshot.createdAt || 0);
  // "flags" (questions reported as wrong) existed in earlier versions; it is dropped.
  const { flags, ...rest } = snapshot;
  return {
    ...base,
    ...rest,
    settings: { ...base.settings, ...(snapshot.settings || {}) },
    units: snapshot.units || {},
    questions: snapshot.questions || {},
    psico: snapshot.psico || {},
    sessions: snapshot.sessions || [],
    schemaVersion: SCHEMA_VERSION,
  };
}

function newer(a, b) {
  if (!a) return b;
  if (!b) return a;
  return (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
}

function minDefined(a, b) {
  if (a == null) return b ?? null;
  if (b == null) return a;
  return Math.min(a, b);
}

function maxDefined(a, b) {
  if (a == null) return b ?? null;
  if (b == null) return a;
  return Math.max(a, b);
}

function mergeUnit(a, b) {
  if (!a) return b;
  if (!b) return a;
  const latest = newer(a, b);
  return {
    ...latest,
    readAt: minDefined(a.readAt, b.readAt),
    completedAt: minDefined(a.completedAt, b.completedAt),
    bestScore: maxDefined(a.bestScore, b.bestScore),
    updatedAt: Math.max(a.updatedAt || 0, b.updatedAt || 0),
  };
}

function mergeMap(a, b, fn) {
  const out = { ...a };
  for (const [key, value] of Object.entries(b)) out[key] = fn(a[key], value);
  return out;
}

function unionBy(a, b, keyFn) {
  const seen = new Map();
  for (const item of [...a, ...b]) {
    const key = keyFn(item);
    if (!seen.has(key)) seen.set(key, item);
  }
  return [...seen.values()];
}

/**
 * Merges `incoming` into `local`. Per item, the most recently updated record wins;
 * completion dates keep the earliest, best scores the highest; history lists are
 * united without duplicates. The local in-progress test is kept.
 */
export function mergeStates(local, incoming) {
  const a = migrate(local);
  const b = migrate(incoming);
  return {
    ...a,
    settings: newer(a.settings, b.settings),
    units: mergeMap(a.units, b.units, mergeUnit),
    questions: mergeMap(a.questions, b.questions, newer),
    psico: mergeMap(a.psico, b.psico, newer),
    sessions: unionBy(a.sessions, b.sessions, (s) => s.id)
      .sort((x, y) => (x.date || 0) - (y.date || 0)),
    activeTest: a.activeTest,
  };
}

/** Counts used to preview an import before applying it. */
export function describe(snapshot) {
  const s = migrate(snapshot);
  const answered = Object.values(s.questions).reduce((n, q) => n + (q.right || 0) + (q.wrong || 0), 0);
  return {
    exportedAt: snapshot.exportedAt || null,
    units: Object.values(s.units).filter((u) => u.completedAt).length,
    answers: answered,
    sessions: s.sessions.length,
  };
}

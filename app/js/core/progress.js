import { isMastered } from "./leitner.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function summarize(index, state) {
  const unitIds = index.unitOrder.filter((id) => index.units[id]);
  const completed = unitIds.filter((id) => state.units[id] && state.units[id].completedAt);
  const qids = [...index.questions.keys()];
  const mastered = qids.filter((id) => isMastered(state.questions[id])).length;
  const temas = index.temas.map((t) => {
    const units = t.unidades.filter((id) => index.units[id]);
    const done = units.filter((id) => state.units[id] && state.units[id].completedAt).length;
    return { ...t, total: units.length, done, fraction: units.length ? done / units.length : 0 };
  });
  const withContent = temas.filter((t) => t.total > 0);
  return {
    units: unitIds.length,
    completed: completed.length,
    studied: unitIds.length ? completed.length / unitIds.length : 0,
    syllabus: temas.length ? temas.reduce((sum, t) => sum + t.fraction, 0) / temas.length : 0,
    questions: qids.length,
    mastered,
    masteredFraction: qids.length ? mastered / qids.length : 0,
    temas,
    temasWithContent: withContent.length,
    totalTemas: temas.length,
  };
}

export function nextUnit(index, state) {
  return index.unitOrder.find((id) => index.units[id] && !(state.units[id] && state.units[id].completedAt)) || null;
}

export function temasOfUnit(index, unitId) {
  return index.temas.filter((t) => t.unidades.includes(unitId));
}

export function unitsCompletedOn(state, ts) {
  const key = dayKey(ts);
  return Object.values(state.units).filter((u) => u.completedAt && dayKey(u.completedAt) === key).length;
}

export function streak(state, now) {
  const days = new Set(state.sessions.map((s) => dayKey(s.date)));
  for (const u of Object.values(state.units)) if (u.completedAt) days.add(dayKey(u.completedAt));
  let count = 0;
  let cursor = now;
  if (!days.has(dayKey(cursor))) cursor -= DAY_MS;
  while (days.has(dayKey(cursor))) {
    count += 1;
    cursor -= DAY_MS;
  }
  return count;
}

export function daysUntil(isoDate, now) {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.split("-").map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const today = new Date(now);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((target - start) / DAY_MS);
}

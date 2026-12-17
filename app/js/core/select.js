import { isDue } from "./leitner.js";
import { generatePsico } from "./psico.js";
import { newSeed, shuffle } from "./rng.js";

export function temaKey(bloque, n) {
  return `${bloque}.${n}`;
}

/**
 * Builds the in-memory index of an oposición from its downloaded index file only.
 * `units` holds per-unit metadata (titulo, minutos, hashes, qids); question texts
 * live in `content` and are filled on demand before a test is shown.
 */
export function buildIndex(oposicion) {
  const units = Object.fromEntries(Object.entries(oposicion.unidades || {})
    .map(([id, meta]) => [id, { id, ...meta }]));
  const temas = [];
  const questions = new Map();
  const unitOrder = [];
  for (const bloque of oposicion.bloques) {
    for (const tema of bloque.temas) {
      const key = temaKey(bloque.id, tema.n);
      temas.push({ key, bloque: bloque.id, n: tema.n, titulo: tema.titulo,
        unidades: tema.unidades, pendiente: tema.pendiente || null });
      for (const unitId of tema.unidades) {
        if (!unitOrder.includes(unitId)) unitOrder.push(unitId);
        const unit = units[unitId];
        if (!unit) continue;
        for (const qid of unit.qids) {
          const entry = questions.get(qid) || { unitId, temas: [], bloques: [] };
          if (!entry.temas.includes(key)) entry.temas.push(key);
          if (!entry.bloques.includes(bloque.id)) entry.bloques.push(bloque.id);
          questions.set(qid, entry);
        }
      }
    }
  }
  return { oposicion, units, temas, questions, unitOrder, content: new Map() };
}

/** Unit ids whose questions are needed to show these test items. */
export function unitsOfItems(index, items) {
  const ids = new Set();
  for (const item of items) {
    const entry = item.kind === "q" ? index.questions.get(item.qid) : null;
    if (entry && !index.content.has(item.qid)) ids.add(entry.unitId);
  }
  return [...ids];
}

export function completedUnits(index, state) {
  return index.unitOrder.filter((id) => index.units[id] && state.units[id]?.completedAt);
}

function prioritized(qids, state, rng) {
  const noise = new Map(qids.map((id) => [id, rng()]));
  return qids.slice().sort((a, b) => {
    const sa = state.questions[a];
    const sb = state.questions[b];
    if (!sa !== !sb) return sa ? 1 : -1;
    if (sa && sb) {
      const fa = (sa.wrong || 0) - (sa.right || 0);
      const fb = (sb.wrong || 0) - (sb.right || 0);
      if (fa !== fb) return fb - fa;
      if ((sa.lastAt || 0) !== (sb.lastAt || 0)) return (sa.lastAt || 0) - (sb.lastAt || 0);
    }
    return noise.get(a) - noise.get(b);
  });
}

// Round-robin over temas so a long test does not cluster on one topic.
function stratified(index, qids, n, state, rng) {
  const byTema = new Map();
  for (const id of qids) {
    const key = index.questions.get(id).temas[0];
    if (!byTema.has(key)) byTema.set(key, []);
    byTema.get(key).push(id);
  }
  const queues = shuffle(rng, [...byTema.values()]).map((ids) => prioritized(ids, state, rng));
  const out = [];
  while (out.length < n && queues.some((qu) => qu.length)) {
    for (const queue of queues) {
      if (queue.length && out.length < n) out.push(queue.shift());
    }
  }
  return shuffle(rng, out);
}

export function questionItem(qid, rng) {
  return { kind: "q", qid, perm: shuffle(rng, [0, 1, 2, 3]) };
}

export function psicoItem(seed = newSeed(), tipo = null) {
  return tipo ? { kind: "psico", seed, tipo } : { kind: "psico", seed };
}

export function selectForTema(index, key, n, state, rng) {
  const qids = [...index.questions.entries()]
    .filter(([, e]) => e.temas.includes(key)).map(([id]) => id);
  return stratified(index, qids, n, state, rng).map((id) => questionItem(id, rng));
}

export function selectStudied(index, n, state, rng) {
  const done = new Set(completedUnits(index, state));
  const qids = [...index.questions.entries()]
    .filter(([, e]) => done.has(e.unitId)).map(([id]) => id);
  return stratified(index, qids, n, state, rng).map((id) => questionItem(id, rng));
}

export function selectMini(index, unitId, n, state, rng) {
  const qids = index.units[unitId] ? index.units[unitId].qids : [];
  return prioritized(qids, state, rng).slice(0, n).map((id) => questionItem(id, rng));
}

export function dueQuestions(index, state, now) {
  const done = new Set(completedUnits(index, state));
  return [...index.questions.entries()]
    .filter(([id, e]) => done.has(e.unitId) && isDue(state.questions[id], now))
    .map(([id]) => id)
    .sort((a, b) => (state.questions[a]?.dueAt || 0) - (state.questions[b]?.dueAt || 0));
}

export function selectReview(index, state, now, cap, rng) {
  return dueQuestions(index, state, now).slice(0, cap).map((id) => questionItem(id, rng));
}

export function nextFreeItem(index, state, rng, askedIds, lastTema) {
  let pool = [...index.questions.keys()].filter((id) => !askedIds.has(id));
  if (!pool.length) return null;
  const otherTema = pool.filter((id) => !index.questions.get(id).temas.includes(lastTema));
  if (otherTema.length) pool = otherTema;
  return questionItem(prioritized(pool, state, rng)[0], rng);
}

export function buildExam(index, state, rng) {
  const exam = index.oposicion.examen;
  const items = [];
  const parts = [];
  const notes = [];
  const used = new Set();
  for (const part of exam.partes) {
    const from = items.length;
    let official = 0;
    for (const section of part.secciones) {
      official += section.preguntas;
      if (section.tipo === "psicotecnico") {
        for (let i = 0; i < section.preguntas; i += 1) items.push(psicoItem(newSeed()));
      } else if (section.tipo === "temario") {
        const qids = [...index.questions.entries()]
          .filter(([id, e]) => !used.has(id) && e.bloques.some((b) => section.bloques.includes(b)))
          .map(([id]) => id);
        const chosen = stratified(index, qids, section.preguntas, state, rng);
        chosen.forEach((id) => used.add(id));
        items.push(...chosen.map((id) => questionItem(id, rng)));
        if (chosen.length < section.preguntas) {
          notes.push(`${part.nombre}: ${chosen.length} de ${section.preguntas} preguntas del bloque ${section.bloques.join(", ")} (aún no hay más contenido).`);
        }
      } else {
        notes.push(`${part.nombre}: el supuesto práctico aún no está disponible.`);
      }
    }
    if (items.length > from) {
      parts.push({ id: part.id, nombre: part.nombre, max: part.max, minimo: part.minimo,
        from, to: items.length, official });
    }
  }
  return { items, parts, notes };
}

export function resolveItem(item, index) {
  if (item.kind === "psico") {
    const p = generatePsico(item.seed, item.tipo);
    return { id: p.id, kind: "psico", tipo: p.tipo, enunciado: p.enunciado, detalle: p.detalle || null,
      opciones: p.opciones, correct: p.correcta, explicacion: p.explicacion, fuente: p.fuente,
      unitId: null, temas: [] };
  }
  const entry = index.questions.get(item.qid);
  const q = index.content.get(item.qid);
  if (!entry || !q) return null;
  return { id: q.id, kind: "q", enunciado: q.enunciado, detalle: null,
    opciones: item.perm.map((i) => q.opciones[i]), correct: item.perm.indexOf(q.correcta),
    explicacion: q.explicacion, fuente: q.fuente, unitId: entry.unitId, temas: entry.temas };
}

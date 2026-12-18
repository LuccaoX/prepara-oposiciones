import { isDue } from "./leitner.js";
import { PSICO_FAMILIES, TABLE_QUESTIONS, examPsicoTypes, generatePsico } from "./psico.js";
import { makeRng, newSeed, pick, shuffle } from "./rng.js";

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
  return { oposicion, units, temas, questions, unitOrder, content: new Map(),
    exams: oposicion.examenes || [], examContent: new Map() };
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

/** A psychotechnical item, saved with its resolved type and verbal bank item or table question. */
export function psicoItem(seed = newSeed(), tipo = null, ref = null) {
  const p = generatePsico(seed, tipo, ref);
  const item = { kind: "psico", seed, tipo: p.tipo };
  if (p.ref !== undefined && p.ref !== null) item.ref = p.ref;
  return item;
}

const isTable = (item) => item.kind === "psico" && item.tipo === "tablas";

/**
 * Items for these types (or families). Table questions come in blocks of six on the
 * same table, each block kept together; verbal bank questions are not repeated
 * while possible.
 */
export function psicoItems(tipos, rng = makeRng(newSeed())) {
  const concrete = tipos.map((t) => (PSICO_FAMILIES[t] ? pick(rng, PSICO_FAMILIES[t].tipos) : t));
  const used = new Set();
  const singles = concrete.filter((t) => t !== "tablas").map((tipo) => {
    let item = psicoItem(newSeed(), tipo);
    for (let tries = 0; typeof item.ref === "string" && used.has(item.ref) && tries < 20; tries += 1) {
      item = psicoItem(newSeed(), tipo);
    }
    if (typeof item.ref === "string") used.add(item.ref);
    return [item];
  });
  const blocks = [];
  for (let left = concrete.length - singles.length; left > 0; left -= TABLE_QUESTIONS) {
    const seed = newSeed();
    blocks.push(Array.from({ length: Math.min(TABLE_QUESTIONS, left) },
      (_, ref) => ({ kind: "psico", seed, tipo: "tablas", ref })));
  }
  return shuffle(rng, [...singles, ...blocks]).flat();
}

/** Shuffles items keeping each table block in one piece and in order. */
export function mixItems(rng, items) {
  const units = [];
  for (const item of items) {
    const last = units[units.length - 1];
    if (isTable(item) && last && isTable(last[0]) && last[0].seed === item.seed) last.push(item);
    else units.push([item]);
  }
  return shuffle(rng, units).flat();
}

export { examPsicoTypes };

/** Questions from any of these temas, spread evenly across them. */
export function selectForTemas(index, keys, n, state, rng) {
  const wanted = new Set(keys);
  const qids = [...index.questions.entries()]
    .filter(([, e]) => e.temas.some((k) => wanted.has(k))).map(([id]) => id);
  return stratified(index, qids, n, state, rng).map((id) => questionItem(id, rng));
}

export function selectForTema(index, key, n, state, rng) {
  return selectForTemas(index, [key], n, state, rng);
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

/**
 * Builds an ensayo in the official format. `supuesto` ({ exam, part, sup }), when given,
 * fills the supuesto práctico with a case of a past exam (see pickSupuesto).
 */
export function buildExam(index, state, rng, supuesto = null) {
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
        items.push(...psicoItems(examPsicoTypes(section.preguntas, rng), rng));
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
      } else if (supuesto) {
        const { exam, part: pi, sup } = supuesto;
        const group = examGroup(exam, pi, sup).items;
        items.push(...group.slice(0, section.preguntas));
        notes.push(`${part.nombre}: ${exam.partes[pi].supuestos[sup].nombre} del examen oficial ${exam.titulo}, elegido al azar.`);
      } else if (index.exams.some((e) => (e.supuestos || []).length)) {
        notes.push(`${part.nombre}: un supuesto práctico real de un examen anterior, elegido al azar al empezar.`);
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

/**
 * Items of a past exam in the oposición's exam format. Annulled questions are left out
 * and the first valid reserve questions take their places, after the part's last
 * question, as the tribunal does. `supuesto` picks the case of a part with several.
 */
function examGroup(exam, pi, sup) {
  const part = exam.partes[pi];
  const group = sup === null ? part : part.supuestos[sup];
  const item = (q, res) => ({ kind: "exam", exam: exam.id, part: pi, sup, res, n: q.n });
  const annulled = group.preguntas.filter((q) => q.anulada).length;
  const spare = group.reserva.filter((q) => !q.anulada).slice(0, annulled);
  return { annulled, spare: spare.length,
    items: [...group.preguntas.filter((q) => !q.anulada).map((q) => item(q, false)),
      ...spare.map((q) => item(q, true))] };
}

/** A random supuesto práctico among the past exams that have them, for an ensayo. */
export function pickSupuesto(index, rng) {
  const cases = index.exams.flatMap((e) => (e.supuestos || []).map((_, sup) => ({ examId: e.id, sup })));
  return cases.length ? pick(rng, cases) : null;
}

export function buildSimulacro(index, exam, supuesto = 0) {
  const official = index.oposicion.examen.partes;
  const items = [];
  const parts = [];
  const notes = exam.aviso ? [exam.aviso] : [];
  exam.partes.forEach((part, pi) => {
    const sup = part.supuestos ? Math.min(supuesto, part.supuestos.length - 1) : null;
    const from = items.length;
    const { annulled, spare, items: groupItems } = examGroup(exam, pi, sup);
    items.push(...groupItems);
    const nombre = sup === null ? part.nombre : `${part.nombre} · ${part.supuestos[sup].nombre}`;
    if (annulled) {
      const replaced = spare < annulled ? `solo hay ${spare} de reserva para sustituirlas`
        : annulled === 1 ? "la sustituye una de reserva, al final de la parte"
          : "las sustituyen las de reserva, al final de la parte";
      notes.push(`${nombre}: ${annulled === 1 ? "1 pregunta anulada" : `${annulled} preguntas anuladas`}`
        + ` en la plantilla definitiva; ${replaced}.`);
    }
    const off = official.find((p) => p.id === part.id) || { max: 50, minimo: 25 };
    parts.push({ id: part.id, nombre, max: off.max, minimo: off.minimo, from, to: items.length,
      official: items.length - from });
  });
  return { items, parts, notes };
}

function resolveExamItem(item, index) {
  const exam = index.examContent.get(item.exam);
  const part = exam && exam.partes[item.part];
  const group = part && (item.sup === null || item.sup === undefined ? part : part.supuestos[item.sup]);
  const q = group && (item.res ? group.reserva : group.preguntas).find((x) => x.n === item.n);
  if (!q) return null;
  const contexts = [...new Set([group.contexto, q.contexto].filter(Boolean))]
    .map((id) => ({ id: `${exam.id}/${id}`, ...exam.contextos[id] }));
  const where = [part.nombre, group === part ? null : group.nombre,
    `${item.res ? "pregunta de reserva" : "pregunta"} ${q.n}`].filter(Boolean).join(", ");
  return { id: `${exam.id}/${part.id}/${item.sup ?? ""}${item.res ? "r" : ""}${q.n}`, kind: "exam",
    enunciado: q.enunciado, detalle: null,
    tabla: (contexts.find((c) => c.tabla) || {}).tabla || null,
    contextos: contexts.filter((c) => c.html),
    opciones: q.opciones, correct: q.correcta,
    explicacion: q.nota || "Respuesta de la plantilla definitiva del INAP.",
    fuente: `${exam.titulo}, ${where}`, unitId: null, temas: [] };
}

export function resolveItem(item, index) {
  if (item.kind === "exam") return resolveExamItem(item, index);
  if (item.kind === "psico") {
    const p = generatePsico(item.seed, item.tipo, item.ref);
    return { id: p.id, kind: "psico", tipo: p.tipo, enunciado: p.enunciado, detalle: p.detalle || null,
      tabla: p.tabla || null,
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

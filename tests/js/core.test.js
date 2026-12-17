import assert from "node:assert/strict";
import { test } from "node:test";

import { INTERVAL_DAYS, isDue, isMastered, recordAnswer } from "../../app/js/core/leitner.js";
import { describe, emptyState, mergeStates, migrate } from "../../app/js/core/merge.js";
import { PSICO_TYPES, generatePsico } from "../../app/js/core/psico.js";
import { makeRng, shuffle } from "../../app/js/core/rng.js";
import { scoreExam } from "../../app/js/core/scoring.js";
import { buildExam, buildIndex, dueQuestions, nextFreeItem, resolveItem, selectForTema,
  selectMini, selectStudied, unitsOfItems } from "../../app/js/core/select.js";
import { daysUntil, nextUnit, streak, summarize } from "../../app/js/core/progress.js";

const DAY = 24 * 60 * 60 * 1000;

function questionsOf(id, n) {
  return Array.from({ length: n }, (_, i) => ({
    id: `${id}-q${String(i + 1).padStart(2, "0")}`, enunciado: `${id} ${i}`,
    opciones: ["a", "b", "c", "d"], correcta: i % 4, explicacion: "", fuente: "",
  }));
}

function fixture({ withContent = true } = {}) {
  const counts = { "aa-01": 12, "aa-02": 12, "bb-01": 10 };
  const unidades = Object.fromEntries(Object.entries(counts).map(([id, n]) => [id, {
    titulo: id, minutos: 5, hash: "h", qhash: "q", qids: questionsOf(id, n).map((q) => q.id),
  }]));
  const op = {
    id: "op", unidades, bloques: [
      { id: "I", temas: [{ n: 1, titulo: "T1", unidades: ["aa-01", "aa-02"] }, { n: 2, titulo: "T2", unidades: [] }] },
      { id: "II", temas: [{ n: 1, titulo: "T3", unidades: ["bb-01"] }] },
    ],
    examen: { minutos: 110, penalizacion: 1 / 3, partes: [
      { id: "p1", nombre: "P1", max: 50, minimo: 25, secciones: [
        { tipo: "temario", bloques: ["I"], preguntas: 30 }, { tipo: "psicotecnico", preguntas: 30 }] },
      { id: "p2", nombre: "P2", max: 50, minimo: 25, secciones: [
        { tipo: "temario", bloques: ["II"], preguntas: 50 }] },
    ] },
  };
  const index = buildIndex(op);
  if (withContent) {
    for (const [id, n] of Object.entries(counts)) {
      for (const q of questionsOf(id, n)) index.content.set(q.id, q);
    }
  }
  return index;
}

test("leitner moves up on right answers and back to box 1 on a wrong one", () => {
  let s = recordAnswer(undefined, true, 0);
  assert.equal(s.box, 1);
  assert.equal(s.dueAt, INTERVAL_DAYS[0] * DAY);
  for (let i = 0; i < 10; i += 1) s = recordAnswer(s, true, 0);
  assert.equal(s.box, 5);
  assert.ok(isMastered(s));
  s = recordAnswer(s, false, 100);
  assert.equal(s.box, 1);
  assert.equal(s.wrong, 1);
  assert.ok(!isDue(s, 100));
  assert.ok(isDue(s, 100 + DAY));
  assert.ok(isDue(undefined, 0));
});

test("scoring subtracts a third per error and checks the minimum per part", () => {
  const items = Array.from({ length: 6 }, () => ({ correct: 0 }));
  const parts = [{ id: "a", nombre: "A", max: 50, minimo: 25, from: 0, to: 3 },
    { id: "b", nombre: "B", max: 50, minimo: 25, from: 3, to: 6 }];
  const r = scoreExam(parts, items, { 0: 0, 1: 0, 2: 1, 3: 0, 4: 1, 5: 1 }, 1 / 3);
  assert.equal(r.parts[0].right, 2);
  assert.equal(r.parts[0].net, 1.67);
  assert.equal(r.parts[0].nota, 27.78);
  assert.ok(r.parts[0].passed);
  assert.equal(r.parts[1].nota, 5.56);
  assert.ok(!r.parts[1].passed);
  assert.ok(!r.passed);
  const blank = scoreExam(parts, items, {}, 1 / 3);
  assert.equal(blank.parts[0].blank, 3);
  assert.equal(blank.total, 0);
});

test("merge keeps the newest record, earliest completion and unions sessions", () => {
  const a = emptyState("A", 0);
  const b = emptyState("B", 0);
  a.units.u = { readAt: 5, completedAt: 50, bestScore: 0.8, updatedAt: 50 };
  b.units.u = { readAt: 3, completedAt: 40, bestScore: 0.6, updatedAt: 60 };
  a.questions.q = { box: 2, updatedAt: 10 };
  b.questions.q = { box: 4, updatedAt: 20 };
  a.sessions = [{ id: "s1", date: 1 }];
  b.sessions = [{ id: "s1", date: 1 }, { id: "s2", date: 2 }];
  a.activeTest = { id: "t" };
  b.settings = { ...b.settings, oposicionId: "x", updatedAt: 9 };
  const m = mergeStates(a, b);
  assert.deepEqual(m.units.u, { readAt: 3, completedAt: 40, bestScore: 0.8, updatedAt: 60 });
  assert.equal(m.questions.q.box, 4);
  assert.deepEqual(m.sessions.map((s) => s.id), ["s1", "s2"]);
  assert.equal(m.deviceId, "A");
  assert.equal(m.activeTest.id, "t");
  assert.equal(m.settings.oposicionId, "x");
  assert.deepEqual(mergeStates(m, b), m);
});

test("migrate rejects foreign or newer files", () => {
  assert.throws(() => migrate({ foo: 1 }));
  assert.throws(() => migrate({ ...emptyState("A", 0), schemaVersion: 99 }));
  assert.equal(describe(emptyState("A", 0)).units, 0);
  const legacy = { ...emptyState("A", 0), flags: [{ questionId: "x", at: 1, note: "n" }] };
  assert.equal("flags" in migrate(legacy), false);
});

test("every psychotechnical type gives 4 distinct options with the right one marked", () => {
  for (const tipo of Object.keys(PSICO_TYPES)) {
    for (let seed = 1; seed <= 400; seed += 1) {
      const q = generatePsico(seed, tipo);
      assert.equal(q.opciones.length, 4, `${tipo} ${seed}`);
      assert.equal(new Set(q.opciones).size, 4, `${tipo} ${seed}: ${q.opciones}`);
      assert.ok(q.correcta >= 0 && q.correcta < 4);
      assert.ok(!q.opciones.some((o) => /undefined|NaN/.test(o)), `${tipo} ${seed}`);
    }
  }
  assert.deepEqual(generatePsico(7, "calculo"), generatePsico(7, "calculo"));
});

test("alphabetical ordering follows Spanish rules (ñ after n, accents ignored)", () => {
  const collator = new Intl.Collator("es", { sensitivity: "base" });
  const sorted = ["Núñez", "Nuñez", "Martínez", "Martín Pérez", "Marín"].sort(collator.compare);
  assert.deepEqual(sorted.slice(0, 2), ["Marín", "Martín Pérez"]);
  assert.ok(collator.compare("Nuño", "Nuno") > 0);
});

test("shuffle is a permutation", () => {
  const rng = makeRng(3);
  assert.deepEqual(shuffle(rng, [1, 2, 3, 4, 5]).sort(), [1, 2, 3, 4, 5]);
});

test("index, selection and exam building", () => {
  const index = fixture();
  assert.equal(index.questions.size, 34);
  assert.deepEqual(index.unitOrder, ["aa-01", "aa-02", "bb-01"]);
  const state = emptyState("A", 0);
  const rng = makeRng(1);
  const tema = selectForTema(index, "I.1", 10, state, rng);
  assert.equal(tema.length, 10);
  assert.ok(tema.every((it) => it.qid.startsWith("aa-")));
  assert.equal(selectStudied(index, 10, state, rng).length, 0);
  state.units["aa-01"] = { completedAt: 1 };
  const studied = selectStudied(index, 50, state, rng);
  assert.equal(studied.length, 12);
  assert.equal(dueQuestions(index, state, 0).length, 12);
  assert.equal(selectMini(index, "aa-02", 5, state, rng).length, 5);
  const item = tema[0];
  const q = resolveItem(item, index);
  const original = index.content.get(item.qid);
  assert.equal(q.opciones[q.correct], original.opciones[original.correcta]);
  assert.equal(index.units["aa-01"].id, "aa-01");
  assert.equal(nextUnit(index, state), "aa-02");
  const exam = buildExam(index, state, rng);
  assert.equal(exam.items.length, 24 + 30 + 10);
  assert.deepEqual(exam.parts.map((p) => [p.from, p.to]), [[0, 54], [54, 64]]);
  assert.equal(new Set(exam.items.filter((i) => i.qid).map((i) => i.qid)).size, 34);
  assert.equal(exam.notes.length, 2);
  const free = nextFreeItem(index, state, rng, new Set(), "I.1");
  assert.ok(free.qid.startsWith("bb-"));
});

test("progress summary and dates", () => {
  const index = fixture();
  const state = emptyState("A", 0);
  state.units["aa-01"] = { completedAt: 1 };
  const sum = summarize(index, state);
  assert.equal(sum.units, 3);
  assert.equal(sum.completed, 1);
  assert.equal(sum.temasWithContent, 2);
  assert.equal(sum.totalTemas, 3);
  assert.ok(Math.abs(sum.syllabus - 0.5 / 3) < 1e-9);
  const now = new Date(2026, 11, 17, 10).getTime();
  assert.equal(daysUntil("2026-12-20", now), 3);
  state.sessions = [{ id: "a", date: now - DAY }, { id: "b", date: now }];
  assert.equal(streak(state, now), 2);
});

test("selection works on question ids alone; content is needed only to show items", () => {
  const index = fixture({ withContent: false });
  const state = emptyState("A", 0);
  const items = selectForTema(index, "II.1", 5, state, makeRng(2));
  assert.equal(items.length, 5);
  assert.deepEqual(unitsOfItems(index, items), ["bb-01"]);
  assert.equal(resolveItem(items[0], index), null);
  const exam = buildExam(index, state, makeRng(3));
  assert.deepEqual(unitsOfItems(index, exam.items).sort(), ["aa-01", "aa-02", "bb-01"]);
});

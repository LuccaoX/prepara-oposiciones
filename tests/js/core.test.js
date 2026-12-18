import assert from "node:assert/strict";
import { test } from "node:test";

import { INTERVAL_DAYS, isDue, isMastered, recordAnswer } from "../../app/js/core/leitner.js";
import { describe, emptyState, mergeStates, migrate } from "../../app/js/core/merge.js";
import { ALL_PSICO_TYPES, PSICO_FAMILIES, PSICO_TYPES, TABLE_QUESTIONS, examPsicoTypes, generatePsico }
  from "../../app/js/core/psico.js";
import { VERBAL_BANK } from "../../app/js/core/verbal-bank.js";
import { makeRng, shuffle } from "../../app/js/core/rng.js";
import { scoreExam } from "../../app/js/core/scoring.js";
import { buildExam, buildIndex, buildSimulacro, dueQuestions, mixItems, nextFreeItem, psicoItem, psicoItems, resolveItem,
  selectForTema, selectMini, selectStudied, unitsOfItems } from "../../app/js/core/select.js";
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
  for (const tipo of ALL_PSICO_TYPES) {
    for (let seed = 1; seed <= 300; seed += 1) {
      const q = generatePsico(seed, tipo, tipo === "tablas" ? seed % TABLE_QUESTIONS : null);
      const where = `${tipo} ${seed}`;
      assert.equal(q.opciones.length, 4, where);
      assert.equal(new Set(q.opciones).size, 4, `${where}: ${q.opciones}`);
      assert.ok(q.correcta >= 0 && q.correcta < 4, where);
      const text = JSON.stringify([q.enunciado, q.opciones, q.explicacion, q.detalle, q.tabla]);
      assert.ok(!/undefined|NaN|Infinity/.test(text), `${where}: ${text.slice(0, 300)}`);
      assert.ok(q.explicacion && q.enunciado, where);
    }
  }
  assert.deepEqual(generatePsico(7, "calculo"), generatePsico(7, "calculo"));
  assert.deepEqual(generatePsico(7, "tablas", 3), generatePsico(7, "tablas", 3));
});

const right = (q) => q.opciones[q.correcta];
const parseNum = (t) => Number(t.replace(/[€%\s.]/g, "").replace("−", "-").replace(",", "."));

test("generated answers are right when checked independently", () => {
  const es = new Intl.Collator("es");
  for (let seed = 1; seed <= 300; seed += 1) {
    const order = generatePsico(seed, "ordenacion");
    const words = right(order).split(" – ");
    assert.deepEqual(words, words.slice().sort(es.compare), `ordenacion ${seed}`);
    for (const option of order.opciones.filter((o) => o !== right(order))) {
      const w = option.split(" – ");
      assert.notDeepEqual(w, w.slice().sort(es.compare), `ordenacion ${seed}: wrong option is sorted`);
    }

    const eq = generatePsico(seed, "ecuaciones");
    const [lhs, rhs] = eq.enunciado.replace("Halle el valor de x: ", "").split(" = ").map((side) => side
      .replace(/−/g, "-").replace(/(\d)\s*\(/g, "$1*(").replace(/(\d)x/g, "$1*x"));
    const solves = (x) => Math.abs(Function("x", `return (${lhs}) - (${rhs});`)(x)) < 1e-6;
    assert.ok(solves(parseNum(right(eq))), `ecuaciones ${seed}: ${eq.enunciado} -> ${right(eq)}`);
    assert.ok(eq.opciones.filter((o) => solves(parseNum(o))).length === 1, `ecuaciones ${seed}`);

    const ops = generatePsico(seed, "operadores");
    const target = Number(ops.enunciado.match(/= (−?[\d.]+)\?$/)[1].replace("−", "-").replace(/\./g, ""));
    const evaluate = (expr) => Function(`return ${expr.replace(/×/g, "*").replace(/−/g, "-")};`)();
    const holds = (option) => {
      if (ops.enunciado.includes("tres números")) {
        const [a, b, c] = option.replace(" y ", ", ").split(", ").map(Number);
        return a * b - c === target;
      }
      const nums = ops.enunciado.match(/igualdad (.*) =/)[1].split(" __ ");
      const signs = option.split("  ");
      return evaluate(nums.map((n, i) => (i < signs.length ? `${n} ${signs[i]}` : n)).join(" ")) === target;
    };
    assert.equal(ops.opciones.filter(holds).length, 1, `operadores ${seed}: ${ops.enunciado}`);
    assert.ok(holds(right(ops)), `operadores ${seed}`);

    const file = generatePsico(seed, "archivo");
    const starts = file.detalle.map((line) => line.match(/«(.*)»/)[1].split(", "));
    const [surname, name] = file.enunciado.match(/«(.*)»/)[1].split(", ");
    const cmp = (a, b) => es.compare(a[0], b[0]) || es.compare(a[1], b[1]);
    const drawer = starts.filter((st) => cmp(st, [surname, name]) <= 0).length;
    assert.equal(right(file), `Cajón ${drawer}`, `archivo ${seed}`);

    const mixed = generatePsico(seed, "series-mixtas");
    const ALPHABET = "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";
    const parts = mixed.enunciado.match(/serie\? (.*), …/)[1].split(", ");
    assert.equal(right(mixed), ALPHABET[ALPHABET.indexOf(parts[4]) + Number(parts[5]) + 1], `series-mixtas ${seed}`);
  }
});

test("the six questions of a table share it and differ from each other", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    const qs = Array.from({ length: TABLE_QUESTIONS }, (_, ref) => generatePsico(seed, "tablas", ref));
    assert.equal(new Set(qs.map((q) => JSON.stringify(q.tabla))).size, 1, `tablas ${seed}`);
    assert.equal(new Set(qs.map((q) => q.enunciado.replace(/\(pregunta \d de \d\): /, ""))).size, TABLE_QUESTIONS);
    assert.equal(qs[0].tabla.filas.length, 10);
  }
});

test("verbal bank items are well formed", () => {
  const prefixes = { sinonimos: "sin-", antonimos: "ant-", definiciones: "def-", analogias: "ana-",
    ortografia: "ort-", intruso: "int-" };
  const norm = (t) => t.trim().toLocaleLowerCase("es");
  assert.equal(new Set(VERBAL_BANK.map((it) => it.id)).size, VERBAL_BANK.length, "unique ids");
  for (const it of VERBAL_BANK) {
    assert.ok(prefixes[it.tipo] && it.id.startsWith(prefixes[it.tipo]), `${it.id}: tipo/prefix`);
    const statement = { sinonimos: it.palabra || it.enunciado, antonimos: it.palabra || it.enunciado,
      definiciones: it.palabra || it.definicion }[it.tipo] ?? it.enunciado;
    assert.ok(statement, `${it.id}: statement`);
    assert.equal(it.distractores.length, 3, `${it.id}: 3 distractores`);
    const options = [it.correcta, ...it.distractores].map(norm);
    assert.equal(new Set(options).size, 4, `${it.id}: distinct options`);
    assert.ok(!options.some((o) => !o || /todas|ninguna de las|anteriores/.test(o)), `${it.id}: option text`);
    assert.ok(it.explicacion && it.explicacion.length > 10, `${it.id}: explicacion`);
    if (it.palabra) assert.ok(!options.includes(norm(it.palabra)), `${it.id}: word among options`);
  }
  for (const tipo of PSICO_FAMILIES.verbales.tipos) {
    assert.ok(VERBAL_BANK.some((it) => it.tipo === tipo), `bank has ${tipo}`);
  }
});

test("psychotechnical items keep showing the same question", () => {
  const item = psicoItem(12345, "sinonimos");
  const bankItem = VERBAL_BANK.find((it) => it.id === item.ref);
  const shown = resolveItem(item, { content: new Map(), questions: new Map() });
  assert.equal(shown.opciones[shown.correct], bankItem.correcta);
  assert.deepEqual(resolveItem(item, {}), shown);
  const family = psicoItem(99, "verbales");
  assert.ok(PSICO_FAMILIES.verbales.tipos.includes(family.tipo) && family.ref);
  // Items saved before the verbal types existed have no tipo and keep their old kinds.
  for (let seed = 1; seed <= 50; seed += 1) {
    assert.ok(["serie-numerica", "serie-letras", "calculo", "orden-alfabetico", "comprobacion"]
      .includes(generatePsico(seed).tipo));
  }
  const refs = psicoItems(Array(10).fill("antonimos")).map((it) => it.ref);
  const available = VERBAL_BANK.filter((it) => it.tipo === "antonimos").length;
  assert.equal(new Set(refs).size, Math.min(10, available));
});

test("the exam psicotécnicos follow the mix of the last INAP exams", () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const tipos = examPsicoTypes(30, makeRng(seed));
    const count = (t) => tipos.filter((x) => x === t).length;
    assert.equal(tipos.length, 30);
    assert.equal(count("tablas"), 12);
    assert.equal(count("sinonimos"), 3);
    assert.equal(count("antonimos"), 3);
    assert.ok(count("ortografia") >= 2);
    assert.ok(tipos.every((t) => PSICO_TYPES[t]), tipos.join());
    const items = psicoItems(tipos, makeRng(seed));
    assert.equal(items.length, 30);
    const tables = items.map((it, i) => [it, i]).filter(([it]) => it.tipo === "tablas");
    for (const seedOfTable of new Set(tables.map(([it]) => it.seed))) {
      const block = tables.filter(([it]) => it.seed === seedOfTable);
      assert.deepEqual(block.map(([it]) => it.ref), [0, 1, 2, 3, 4, 5]);
      assert.equal(block[5][1] - block[0][1], 5, "a table block stays together");
    }
  }
  assert.equal(examPsicoTypes(10, makeRng(1)).filter((t) => t === "tablas").length, 6);
  assert.equal(examPsicoTypes(5, makeRng(1)).filter((t) => t === "tablas").length, 0);
  const mixed = mixItems(makeRng(3), [{ kind: "q", qid: "a" }, ...psicoItems(Array(6).fill("tablas")),
    { kind: "q", qid: "b" }, { kind: "q", qid: "c" }]);
  const at = mixed.findIndex((it) => it.tipo === "tablas");
  assert.deepEqual(mixed.slice(at, at + 6).map((it) => it.ref), [0, 1, 2, 3, 4, 5]);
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

test("a past exam replaces annulled questions with the reserve and scores per part", () => {
  const q = (n, extra = {}) => ({ n, enunciado: `P${n}`, opciones: ["a", "b", "c", "d"], correcta: 1, ...extra });
  const exam = {
    id: "inap-c1-x", titulo: "OEP X", minutos: 100, aviso: "Ley de entonces.",
    contextos: { s1: { titulo: "Supuesto I", html: "<p>Hechos</p>" }, s2: { titulo: "Supuesto II", html: "<p>Otros</p>" },
      t1: { titulo: "Tabla", tabla: { titulo: "Tabla", columnas: ["x"], filas: [["1"]], numericas: [true] } } },
    partes: [
      { id: "p1", nombre: "Primera parte", preguntas: [q(1, { contexto: "t1" }), q(2, { anulada: true, correcta: undefined }), q(3)],
        reserva: [q(1, { anulada: true, correcta: undefined }), q(2, { correcta: 3 })] },
      { id: "p2", nombre: "Segunda parte", supuestos: [
        { nombre: "Supuesto I", contexto: "s1", preguntas: [q(1), q(2)], reserva: [] },
        { nombre: "Supuesto II", contexto: "s2", preguntas: [q(1), q(2), q(3)], reserva: [] }] },
    ],
  };
  const index = fixture();
  index.examContent.set(exam.id, exam);
  const built = buildSimulacro(index, exam, 1);
  assert.deepEqual(built.items.map((it) => `${it.part}${it.sup ?? "-"}${it.res ? "r" : ""}${it.n}`),
    ["0-1", "0-3", "0-r2", "111", "112", "113"]);
  assert.deepEqual(built.parts.map((p) => [p.nombre, p.from, p.to]),
    [["Primera parte", 0, 3], ["Segunda parte · Supuesto II", 3, 6]]);
  assert.equal(built.notes[0], "Ley de entonces.");
  assert.match(built.notes[1], /1 pregunta anulada en la plantilla definitiva; la sustituye una de reserva/);
  const shown = built.items.map((it) => resolveItem(it, index));
  assert.equal(shown[0].tabla.titulo, "Tabla");
  assert.deepEqual(shown[0].contextos, []);
  assert.equal(shown[2].correct, 3);
  assert.match(shown[2].fuente, /OEP X, Primera parte, pregunta de reserva 2/);
  assert.equal(shown[3].contextos[0].html, "<p>Otros</p>");
  assert.equal(new Set(shown.map((x) => x.id)).size, shown.length);
  const answers = { 0: 1, 1: 0, 2: 3, 3: 1 };
  const result = scoreExam(built.parts, shown, answers, 1 / 3);
  assert.deepEqual(result.parts.map((p) => [p.right, p.wrong, p.blank]), [[2, 1, 0], [1, 0, 2]]);
  assert.equal(unitsOfItems(index, built.items).length, 0);

  // An ensayo takes the supuesto práctico from a past exam.
  index.exams = [{ id: exam.id, supuestos: ["Supuesto I", "Supuesto II"] }];
  index.oposicion.examen.partes[1].secciones = [{ tipo: "supuesto", bloques: ["II"], preguntas: 20 }];
  assert.match(buildExam(index, emptyState(), makeRng(3)).notes.join(" "), /elegido al azar al empezar/);
  const ensayo = buildExam(index, emptyState(), makeRng(3), { exam, part: 1, sup: 0 });
  const p2 = ensayo.parts[1];
  assert.deepEqual(ensayo.items.slice(p2.from, p2.to).map((it) => it.n), [1, 2]);
  assert.match(ensayo.notes.join(" "), /Supuesto I del examen oficial OEP X/);
});

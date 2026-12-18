import { getExam, loadItems } from "../core/content.js";
import { recordAnswer } from "../core/leitner.js";
import { makeRng, newSeed } from "../core/rng.js";
import { canSkip, frontier, nextStep, pendingSkipped, skipCurrent, skippedLeft } from "../core/run.js";
import { buildExam, buildSimulacro, nextFreeItem, pickSupuesto, resolveItem } from "../core/select.js";
import { scoreExam } from "../core/scoring.js";
import { addSession, flush, getState, randomId, update } from "../core/store.js";
import { needsScratch, scratchpad } from "../scratch.js";
import { confirmDialog, empty, explanation, fmtClock, h, link, questionView,
  toast, withBusy } from "../ui.js";

export const MINI_PASS = 0.7;
const WARN_MS = 5 * 60 * 1000;

export function recordStat(s, q, correct, now) {
  // Past-exam questions belong to no unit: they feed neither the review nor the stats.
  if (q.kind === "exam") return;
  if (q.kind === "psico") {
    const prev = s.psico[q.tipo] || { right: 0, wrong: 0 };
    s.psico[q.tipo] = {
      right: prev.right + (correct ? 1 : 0),
      wrong: prev.wrong + (correct ? 0 : 1),
      updatedAt: now,
    };
  } else {
    s.questions[q.id] = recordAnswer(s.questions[q.id], correct, now);
  }
}

async function prepare(app, items) {
  try {
    await withBusy("Preparando preguntas…", () => loadItems(app.index, items));
    return true;
  } catch (err) {
    toast(err.message, { error: true });
    return false;
  }
}

async function replaceActive() {
  const active = getState().activeTest;
  if (!active) return true;
  return confirmDialog({
    title: "Tienes un test sin terminar",
    body: `«${active.title}» sigue abierto. Si empiezas otro, se descartará sin guardar.`,
    confirmText: "Descartar y empezar",
    danger: true,
  });
}

export async function startRun(app, { mode, title, items, temaKey = null, unitId = null,
  endless = false, repeat = null, from = null }) {
  if (!items.length) {
    toast("No hay preguntas disponibles para este test.");
    return;
  }
  if (!(await replaceActive())) return;
  if (!(await prepare(app, items))) return;
  update((s) => {
    s.activeTest = { id: randomId(), kind: "run", mode, title, items, index: 0, answers: {},
      startedAt: Date.now(), temaKey, unitId, endless, repeat, from };
  });
  await flush();
  app.go("test");
}

export function examTotals(oposicion) {
  return oposicion.examen.partes.reduce(
    (n, p) => n + p.secciones.reduce((m, sec) => m + sec.preguntas, 0), 0);
}


async function randomSupuesto(app, rng) {
  const choice = pickSupuesto(app.index, rng);
  if (!choice) return null;
  const exam = await getExam(app.index, choice.examId).catch(() => null);
  const part = exam ? exam.partes.findIndex((p) => p.supuestos) : -1;
  return part < 0 ? null : { exam, part, sup: choice.sup };
}

export async function startExam(app, { repeat = null, from = null } = {}) {
  const rng = makeRng(newSeed());
  const built = buildExam(app.index, getState(), rng, await randomSupuesto(app, rng));
  if (!built.items.length) {
    toast("Aún no hay preguntas suficientes para un ensayo.");
    return;
  }
  if (!(await replaceActive())) return;
  if (!(await prepare(app, built.items))) return;
  // Always the official time, even while the app has fewer questions than the real exam.
  const minutes = app.index.oposicion.examen.minutos;
  const now = Date.now();
  update((s) => {
    s.activeTest = { id: randomId(), kind: "exam", mode: "ensayo", title: "Ensayo de examen",
      items: built.items, parts: built.parts, notes: built.notes, answers: {}, doubts: {},
      current: 0, startedAt: now, deadline: now + minutes * 60000, minutes, repeat, from };
  });
  await flush();
  app.go("test");
}

/** Starts a past exam with its own time; `supuesto` picks the case of a C1 exam. */
export async function startSimulacro(app, examId, supuesto = 0, { repeat = null, from = null } = {}) {
  if (!(await replaceActive())) return;
  let exam;
  try {
    exam = await withBusy("Preparando el examen…", () => getExam(app.index, examId));
  } catch (err) {
    toast(err.message, { error: true });
    return;
  }
  const built = buildSimulacro(app.index, exam, supuesto);
  const now = Date.now();
  update((s) => {
    s.activeTest = { id: randomId(), kind: "exam", mode: "simulacro", title: `Simulacro: ${exam.titulo}`,
      examId, items: built.items, parts: built.parts, notes: built.notes, answers: {}, doubts: {},
      current: 0, startedAt: now, deadline: now + exam.minutos * 60000, minutes: exam.minutos,
      repeat, from };
  });
  await flush();
  app.go("test");
}

export async function discardActive() {
  update((s) => {
    s.activeTest = null;
  });
  await flush();
}

function onKeys(handler) {
  const listener = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.target instanceof Element && e.target.closest("input, textarea, select, dialog")) return;
    handler(e);
  };
  document.addEventListener("keydown", listener);
  return () => document.removeEventListener("keydown", listener);
}

function keyToOption(key) {
  const n = "1234".indexOf(key);
  return n >= 0 ? n : "abcd".indexOf(key.toLowerCase());
}

function runView(app, t) {
  const root = h("section", { class: "session" });
  const rng = makeRng(newSeed());
  const cache = new Map();
  const resolve = (i) => {
    if (!cache.has(i)) cache.set(i, t.items[i] ? resolveItem(t.items[i], app.index) : null);
    return cache.get(i);
  };

  function tally() {
    let right = 0;
    let wrong = 0;
    for (const [i, chosen] of Object.entries(t.answers)) {
      const q = resolve(Number(i));
      if (!q) continue;
      if (chosen === q.correct) right += 1;
      else wrong += 1;
    }
    return { right, wrong };
  }

  function draw() {
    const q = resolve(t.index);
    const chosen = t.answers[t.index];
    const answered = chosen !== undefined;
    const { right, wrong } = tally();
    const isLast = nextStep(t).finish;
    const left = skippedLeft(t).length;
    const pending = pendingSkipped(t);
    const revisiting = (t.skipped || []).includes(t.index) && !answered;
    root.replaceChildren(
      h("header", { class: "session-bar" },
        h("div", {},
          h("div", { class: "session-title" }, t.title),
          h("div", { class: "session-meta" },
            t.endless ? `Pregunta ${t.index + 1}` : `${t.index + 1} de ${t.items.length}`,
            revisiting ? " (saltada)" : "",
            h("span", { class: "ok" }, ` · ✓ ${right}`),
            h("span", { class: "ko" }, ` · ✗ ${wrong}`),
            left ? ` · ${left} ${left === 1 ? "saltada" : "saltadas"}` : "")),
        h("button", { class: "btn small ghost", type: "button", onclick: finishEarly }, "Terminar")),
      q
        ? questionView(q, { chosen, reveal: answered, disabled: answered, onChoose: choose,
          markScope: `${t.id}:${t.index}` })
        : h("p", { class: "card" }, "Esta pregunta ya no está disponible (el contenido se actualizó)."),
      answered && q ? explanation(q, chosen) : "",
      answered || !q
        ? h("div", { class: "actions" },
          h("button", { class: "btn primary", type: "button", id: "next-btn", onclick: next },
            isLast ? "Ver resultado" : "Siguiente"))
        : h("div", {},
          h("div", { class: "actions" },
            canSkip(t) ? h("button", { class: "btn ghost", type: "button", onclick: skip },
              "Saltar") : null,
            pending.length && !revisiting ? h("button", { class: "btn ghost", type: "button",
              onclick: () => goTo(pending[0]) }, `Ir a las saltadas (${pending.length})`) : null),
          h("p", { class: "hint" }, canSkip(t)
            ? "Pulsa una respuesta o salta la pregunta para responderla al final. En el ordenador: teclas 1-4, S para saltar y Enter."
            : "Pulsa una respuesta. En el ordenador: teclas 1-4 y Enter.")),
    );
    const nextBtn = root.querySelector("#next-btn");
    if (nextBtn) nextBtn.focus({ preventScroll: true });
  }

  function choose(i) {
    const q = resolve(t.index);
    if (!q || t.answers[t.index] !== undefined) return;
    const now = Date.now();
    update((s) => {
      s.activeTest.answers[t.index] = i;
      recordStat(s, q, i === q.correct, now);
    });
    draw();
  }

  function goTo(i) {
    update((s) => {
      s.activeTest.frontier = Math.max(frontier(s.activeTest), i);
      s.activeTest.index = i;
    });
    draw();
    window.scrollTo(0, 0);
  }

  async function fetchMore() {
    const asked = new Set(t.items.map((it) => it.qid));
    const current = resolve(t.index);
    const item = nextFreeItem(app.index, getState(), rng, asked, current && current.temas[0]);
    if (!item) {
      const pending = pendingSkipped(t);
      if (pending.length) {
        toast("No quedan preguntas nuevas: siguen las que saltaste.");
        goTo(pending[0]);
      } else {
        toast("Has respondido todas las preguntas disponibles.");
        finish();
      }
      return;
    }
    if (!(await prepare(app, [item]))) return;
    update((s) => {
      s.activeTest.items.push(item);
    });
    goTo(t.items.length - 1);
  }

  async function next() {
    const step = nextStep(t);
    if (step.finish) finish();
    else if (step.more) await fetchMore();
    else goTo(step.go);
  }

  async function skip() {
    if (!canSkip(t)) return;
    const step = nextStep(t);
    update((s) => {
      s.activeTest.skipped = skipCurrent(s.activeTest);
    });
    if (step.more) await fetchMore();
    else goTo(step.go);
  }

  async function finishEarly() {
    const answered = Object.keys(t.answers).length;
    if (!answered) {
      const leave = await confirmDialog({ title: "¿Salir del test?",
        body: "No has respondido ninguna pregunta; no se guardará nada.", confirmText: "Salir" });
      if (!leave) return;
      await discardActive();
      location.hash = t.from || "#/tests";
      return;
    }
    const left = skippedLeft(t).length;
    const ok = await confirmDialog({ title: "¿Terminar el test?",
      body: `Se guardará el resultado de las ${answered} preguntas respondidas.`
        + (left ? ` ${left === 1 ? "La pregunta que saltaste quedará" : `Las ${left} preguntas que saltaste quedarán`} sin contestar.` : ""),
      confirmText: "Terminar", cancelText: "Volver al test" });
    if (ok) finish();
  }

  async function finish() {
    const now = Date.now();
    const { right, wrong } = tally();
    const session = {
      id: t.id, date: now, mode: t.mode, title: t.title, oposicionId: app.index.oposicion.id,
      n: right + wrong, right, wrong, blank: skippedLeft(t).length,
      durationSec: Math.round((now - t.startedAt) / 1000),
      items: t.items.slice(), answers: { ...t.answers },
      unitId: t.unitId, temaKey: t.temaKey, repeat: t.repeat || null, from: t.from || null,
    };
    if (t.mode === "mini" && t.unitId) {
      const ratio = right / t.items.length;
      session.passed = ratio >= MINI_PASS;
      update((s) => {
        const u = s.units[t.unitId] || {};
        s.units[t.unitId] = { ...u, readAt: u.readAt || now,
          completedAt: u.completedAt || (session.passed ? now : null),
          bestScore: Math.max(u.bestScore || 0, ratio), lastScore: ratio, updatedAt: now };
      });
    }
    update((s) => {
      s.activeTest = null;
    });
    addSession(session);
    await flush();
    app.go(`resultado/${session.id}`);
  }

  const removeKeys = onKeys((e) => {
    const option = keyToOption(e.key);
    const answered = t.answers[t.index] !== undefined;
    if (option >= 0 && !answered) {
      e.preventDefault();
      choose(option);
    } else if (e.key.toLowerCase() === "s" && canSkip(t)) {
      e.preventDefault();
      skip();
    } else if (e.key === "Enter" && answered && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      next();
    }
  });
  const unmountPad = needsScratch(t.items) ? scratchpad(t.id).mount() : null;
  draw();
  return { el: root, destroy: () => { removeKeys(); if (unmountPad) unmountPad(); } };
}

function examView(app, t) {
  const root = h("section", { class: "session exam" });
  const resolved = t.items.map((it) => resolveItem(it, app.index));
  let gridOpen = false;
  let submitted = false;
  const remaining = () => Math.max(0, t.deadline - Date.now());
  const partOf = (i) => t.parts.find((p) => i >= p.from && i < p.to);
  const isAnswered = (i) => t.answers[i] !== undefined && t.answers[i] !== null;

  function gridClass(k) {
    return ["qcell", isAnswered(k) ? "answered" : "", t.doubts[k] ? "doubt" : "",
      k === t.current ? "current" : ""].join(" ").trim();
  }

  function draw() {
    const i = t.current;
    const q = resolved[i];
    const answeredCount = t.items.filter((_, k) => isAnswered(k)).length;
    const left = remaining();
    root.replaceChildren(
      h("header", { class: "session-bar sticky" },
        h("div", { class: `timer${left < WARN_MS ? " warn" : ""}`, id: "timer",
          "aria-label": "Tiempo restante" }, fmtClock(left)),
        h("div", { class: "session-meta" },
          `Pregunta ${i + 1} de ${t.items.length} · ${answeredCount} contestadas`),
        h("button", { class: "btn small primary", type: "button", onclick: askSubmit }, "Entregar")),
      h("p", { class: "part-label" }, partOf(i) ? partOf(i).nombre : ""),
      q
        ? questionView(q, { chosen: t.answers[i], onChoose: choose, markScope: `${t.id}:${i}` })
        : h("p", { class: "card" }, "Pregunta no disponible."),
      h("div", { class: "actions spread" },
        h("button", { class: "btn", type: "button", disabled: i === 0, onclick: () => go(i - 1) },
          "← Anterior"),
        h("button", { class: `btn ghost${t.doubts[i] ? " on" : ""}`, type: "button",
          "aria-pressed": t.doubts[i] ? "true" : "false", onclick: toggleDoubt },
        t.doubts[i] ? "★ Dudosa" : "☆ Dudosa"),
        h("button", { class: "btn", type: "button", disabled: i === t.items.length - 1,
          onclick: () => go(i + 1) }, "Siguiente →")),
      h("details", { class: "card grid-wrap", open: gridOpen,
        ontoggle: (e) => { gridOpen = e.currentTarget.open; } },
      h("summary", {}, "Ver todas las preguntas"),
      h("div", { class: "qgrid" }, t.items.map((_, k) => h("button", {
        type: "button", class: gridClass(k), onclick: () => go(k),
        "aria-label": `Pregunta ${k + 1}${isAnswered(k) ? ", contestada" : ""}${t.doubts[k] ? ", dudosa" : ""}`,
      }, String(k + 1))))),
      h("p", { class: "hint" },
        "Pulsa otra vez una respuesta para dejarla en blanco. Cada error resta "
        + `${penaltyText(app.index.oposicion.examen.penalizacion)} de acierto.`),
    );
  }

  function go(k) {
    if (k < 0 || k >= t.items.length) return;
    update((s) => {
      s.activeTest.current = k;
    });
    draw();
    window.scrollTo(0, 0);
  }

  function choose(option) {
    update((s) => {
      const a = s.activeTest.answers;
      a[t.current] = a[t.current] === option ? null : option;
    });
    draw();
  }

  function toggleDoubt() {
    update((s) => {
      s.activeTest.doubts[t.current] = !s.activeTest.doubts[t.current];
    });
    draw();
  }

  async function askSubmit() {
    const blank = t.items.filter((_, k) => !isAnswered(k)).length;
    const doubts = Object.values(t.doubts).filter(Boolean).length;
    const ok = await confirmDialog({
      title: "¿Entregar el examen?",
      body: `Sin contestar: ${blank}. Marcadas como dudosas: ${doubts}. Después ya no podrás cambiar respuestas.`,
      confirmText: "Entregar",
    });
    if (ok) submit(false);
  }

  async function submit(auto) {
    if (submitted) return;
    submitted = true;
    clearInterval(tick);
    const now = Date.now();
    const answers = {};
    for (const [k, v] of Object.entries(t.answers)) if (v !== null && v !== undefined) answers[k] = v;
    const keyed = resolved.map((r) => ({ correct: r ? r.correct : -1 }));
    const result = scoreExam(t.parts, keyed, answers, app.index.oposicion.examen.penalizacion);
    update((s) => {
      for (const [k, v] of Object.entries(answers)) {
        const q = resolved[Number(k)];
        if (q) recordStat(s, q, v === q.correct, now);
      }
      s.activeTest = null;
    });
    const sum = (key) => result.parts.reduce((n, p) => n + p[key], 0);
    addSession({
      id: t.id, date: now, mode: t.mode || "ensayo", title: t.title, oposicionId: app.index.oposicion.id,
      examId: t.examId || null,
      n: t.items.length, right: sum("right"), wrong: sum("wrong"), blank: sum("blank"),
      durationSec: Math.round((Math.min(now, t.deadline) - t.startedAt) / 1000),
      minutes: t.minutes, result, notes: t.notes, items: t.items, answers, auto,
      repeat: t.repeat || null, from: t.from || null,
    });
    await flush();
    if (auto) toast("Se acabó el tiempo: examen entregado.");
    app.go(`resultado/${t.id}`);
  }

  const tick = setInterval(() => {
    const left = remaining();
    const el = root.querySelector("#timer");
    if (el) {
      el.textContent = fmtClock(left);
      el.classList.toggle("warn", left < WARN_MS);
    }
    if (left <= 0) submit(true);
  }, 1000);

  const removeKeys = onKeys((e) => {
    const option = keyToOption(e.key);
    if (option >= 0) {
      e.preventDefault();
      choose(option);
    } else if (e.key === "ArrowRight") go(t.current + 1);
    else if (e.key === "ArrowLeft") go(t.current - 1);
  });

  const unmountPad = needsScratch(t.items) ? scratchpad(t.id).mount() : null;
  draw();
  if (remaining() <= 0) setTimeout(() => submit(true), 0);
  return { el: root, destroy: () => { clearInterval(tick); removeKeys(); if (unmountPad) unmountPad(); } };
}

export function penaltyText(p) {
  const known = { 0.333333: "1/3", 0.25: "1/4", 0.5: "1/2" };
  return known[Math.round(p * 1e6) / 1e6] || String(p);
}

export async function testView(app) {
  const t = getState().activeTest;
  if (!t) return empty("No hay ningún test en curso.", link("#/tests", "Ir a Tests", "btn primary"));
  try {
    await withBusy("Cargando el test…", () => loadItems(app.index, t.items));
  } catch (err) {
    return empty(err.message, link("#/hoy", "Volver a Hoy"));
  }
  return t.kind === "exam" ? examView(app, t) : runView(app, t);
}

import { loadItems } from "../core/content.js";
import { nextUnit } from "../core/progress.js";
import { makeRng, newSeed } from "../core/rng.js";
import { resolveItem, selectMini } from "../core/select.js";
import { getState } from "../core/store.js";
import { empty, explanation, fmtDateTime, fmtDuration, fmtNum, h, link, pct,
  questionView } from "../ui.js";
import { MINI_PASS, startRun } from "./session.js";

export const MODE_NAMES = {
  mini: "Mini-test de unidad",
  repaso: "Repaso",
  tema: "Test por tema",
  psico: "Psicotécnicos",
  estudiado: "Temario estudiado",
  libre: "Test libre",
  ensayo: "Ensayo de examen",
  simulacro: "Simulacro de examen real",
};

function examSummary(app, session) {
  const r = session.result;
  const refs = app.index.oposicion.referencias || [];
  return h("section", { class: "card" },
    h("p", { class: "big-score" }, fmtNum(r.total), h("small", {}, ` / ${r.max}`)),
    h("p", { class: r.passed ? "ok" : "ko" },
      r.passed ? "Superarías todas las partes (mínimo 25 en cada una)."
        : "No llegarías al mínimo de 25 en alguna parte."),
    h("table", { class: "table" },
      h("thead", {}, h("tr", {}, ["Parte", "Aciertos", "Fallos", "Blanco", "Netas", "Nota"]
        .map((c) => h("th", { scope: "col" }, c)))),
      h("tbody", {}, r.parts.map((p) => h("tr", {},
        h("th", { scope: "row" }, p.nombre),
        h("td", {}, p.right), h("td", {}, p.wrong), h("td", {}, p.blank),
        h("td", {}, fmtNum(p.net)),
        h("td", { class: p.passed ? "ok" : "ko" }, `${fmtNum(p.nota)} / ${p.max}`))))),
    refs.length && r.max === 100 ? h("ul", { class: "refs" }, refs.map((ref) => {
      const diff = r.total - ref.nota;
      return h("li", {}, `${ref.etiqueta}: ${fmtNum(ref.nota)} → `,
        h("strong", { class: diff >= 0 ? "ok" : "ko" },
          diff >= 0 ? `${fmtNum(diff)} por encima` : `${fmtNum(-diff)} por debajo`));
    })) : null,
    (session.notes || []).length ? h("ul", { class: "notes" },
      session.notes.map((n) => h("li", {}, n))) : null,
    h("p", { class: "hint" },
      "Nota estimada con una escala lineal sobre las respuestas netas. La nota oficial "
      + "depende del baremo que fija la Comisión tras el examen."));
}

function runSummary(app, session) {
  const fraction = session.n ? session.right / session.n : 0;
  const parts = [
    h("p", { class: "big-score" }, `${session.right}`, h("small", {}, ` / ${session.n} aciertos`)),
    h("p", {}, `${pct(fraction)} de aciertos · ${session.wrong} fallos`
      + (session.blank ? ` · ${session.blank} sin contestar` : "")),
  ];
  if (session.mode === "mini" && session.unitId) {
    const unit = app.index.units[session.unitId];
    const nextId = nextUnit(app.index, getState());
    const retry = () => startRun(app, { mode: "mini", title: `Mini-test: ${unit.titulo}`,
      unitId: unit.id, items: selectMini(app.index, unit.id, 5, getState(), makeRng(newSeed())) });
    if (session.passed) {
      parts.push(h("p", { class: "ok" }, "¡Unidad completada! Sus preguntas entran ya en tus repasos."),
        h("div", { class: "actions" },
          nextId ? link(`#/unidad/${nextId}`, "Siguiente unidad", "btn primary") : null,
          link("#/hoy", "Volver a Hoy")));
    } else {
      parts.push(h("p", { class: "ko" },
        `Necesitas al menos un ${Math.round(MINI_PASS * 100)} % para completar la unidad. Repásala y vuelve a intentarlo.`),
      h("div", { class: "actions" },
        link(`#/unidad/${session.unitId}`, "Repasar la unidad", "btn primary"),
        h("button", { class: "btn", type: "button", onclick: retry }, "Repetir mini-test")));
    }
  }
  return h("section", { class: "card" }, parts);
}

function review(app, session) {
  if (!session.items) {
    return h("p", { class: "hint" }, "La revisión pregunta a pregunta solo se guarda para los últimos 30 tests.");
  }
  const rows = session.items.map((item, i) => ({ i, q: resolveItem(item, app.index),
    chosen: session.answers[i] }));
  const list = h("div", { class: "review" });
  const filters = [
    ["Falladas", (r) => r.chosen !== undefined && r.chosen !== null && r.chosen !== r.q.correct],
    ["Sin contestar", (r) => r.chosen === undefined || r.chosen === null],
    ["Todas", () => true],
  ];
  const buttons = filters.map(([label, fn]) => h("button", { class: "chip", type: "button",
    onclick: (e) => show(fn, e.currentTarget) }, label));
  function show(fn, button) {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b === button)));
    const chosen = rows.filter((r) => r.q && fn(r));
    list.replaceChildren(...(chosen.length ? chosen.map((r) => h("article", { class: "card" },
      h("p", { class: "q-number" }, `Pregunta ${r.i + 1}`),
      questionView(r.q, { chosen: r.chosen, reveal: true, disabled: true, contextOpen: false }),
      explanation(r.q, r.chosen))) : [h("p", { class: "hint" }, "Ninguna.")]));
  }
  show(filters[0][1], buttons[0]);
  return h("section", {}, h("h2", {}, "Revisión"), h("div", { class: "chips" }, buttons), list);
}

export async function resultView(app, [id]) {
  const session = getState().sessions.find((x) => x.id === id);
  if (!session) return empty("No se encontró este resultado.", link("#/progreso", "Ver progreso"));
  let reviewable = true;
  try {
    await loadItems(app.index, session.items || []);
  } catch {
    reviewable = false;
  }
  return h("div", {},
    h("h1", {}, session.title || MODE_NAMES[session.mode] || "Resultado"),
    h("p", { class: "muted" }, `${fmtDateTime(session.date)} · ${fmtDuration(session.durationSec || 0)}`
      + (session.minutes ? ` de ${session.minutes} min` : "")),
    session.result ? examSummary(app, session) : runSummary(app, session),
    reviewable ? review(app, session)
      : h("p", { class: "hint" }, "Sin conexión: la revisión de las preguntas estará disponible cuando vuelvas a tener internet."),
    h("div", { class: "actions" }, link("#/tests", "Otro test"), link("#/hoy", "Hoy", "btn ghost")));
}

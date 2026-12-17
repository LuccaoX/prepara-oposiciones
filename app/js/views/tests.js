import { PSICO_TYPES } from "../core/psico.js";
import { makeRng, newSeed } from "../core/rng.js";
import { buildExam, completedUnits, dueQuestions, nextFreeItem, psicoItem, selectForTema,
  selectReview, selectStudied } from "../core/select.js";
import { getState } from "../core/store.js";
import { h, link } from "../ui.js";
import { examTotals, penaltyText, startExam, startRun } from "./session.js";

const PSICO_KEY = "psico";

function hasPsico(op) {
  return op.examen.partes.some((p) => p.secciones.some((s) => s.tipo === "psicotecnico"));
}

function select(options, value) {
  const el = h("select", { class: "field" }, options.map(([v, label]) =>
    h("option", { value: v, selected: v === value }, label)));
  return el;
}

function card(title, description, ...body) {
  return h("section", { class: "card" }, h("h2", {}, title), h("p", { class: "muted" }, description), body);
}

export function testsView(app, [sub]) {
  if (sub === "ensayo") return examIntro(app);
  const state = getState();
  const { index } = app;
  const op = index.oposicion;
  const rng = () => makeRng(newSeed());
  const now = Date.now();

  const temaOptions = index.temas.filter((t) => t.unidades.some((id) => index.units[id]))
    .map((t) => [t.key, `Tema ${t.key} · ${t.titulo.slice(0, 70)}${t.titulo.length > 70 ? "…" : ""}`]);
  if (hasPsico(op)) temaOptions.push([PSICO_KEY, "Psicotécnicos (generados)"]);
  const temaSel = select(temaOptions, temaOptions.length ? temaOptions[0][0] : "");
  const psicoSel = select([["", "Todos los tipos"], ...Object.entries(PSICO_TYPES)], "");
  const psicoRow = h("label", { class: "field-label", hidden: temaSel.value !== PSICO_KEY },
    "Tipo de psicotécnico", psicoSel);
  temaSel.addEventListener("change", () => { psicoRow.hidden = temaSel.value !== PSICO_KEY; });
  const temaCount = select([["10", "10 preguntas"], ["20", "20 preguntas"], ["999", "Todas las del tema"]], "10");

  const startTema = () => {
    const n = Number(temaCount.value);
    if (temaSel.value === PSICO_KEY) {
      const count = Math.min(n, 30);
      const items = Array.from({ length: count }, () => psicoItem(newSeed(), psicoSel.value || null));
      startRun(app, { mode: "psico", title: "Psicotécnicos", items });
      return;
    }
    startRun(app, { mode: "tema", title: `Test del tema ${temaSel.value}`, temaKey: temaSel.value,
      items: selectForTema(index, temaSel.value, n, state, rng()) });
  };

  const studied = completedUnits(index, state).length;
  const studiedCount = select([["10", "10 preguntas"], ["20", "20 preguntas"], ["40", "40 preguntas"]], "20");
  const startStudied = () => startRun(app, { mode: "estudiado", title: "Temario estudiado",
    items: selectStudied(index, Number(studiedCount.value), state, rng()) });

  const startFree = () => {
    const first = nextFreeItem(index, state, rng(), new Set(), null);
    startRun(app, { mode: "libre", title: "Test libre", endless: true, items: first ? [first] : [] });
  };

  const due = dueQuestions(index, state, now).length;
  const startReview = () => startRun(app, { mode: "repaso", title: "Repaso",
    items: selectReview(index, state, now, 50, rng()) });

  return h("div", {},
    h("h1", {}, "Tests"),
    h("p", { class: "muted" }, "Los tres primeros se corrigen al momento; el ensayo y el simulacro, al entregar, restando los fallos."),
    due ? h("section", { class: "card highlight" }, h("p", {}, `Tienes ${due} preguntas pendientes de repaso.`),
      h("button", { class: "btn primary", type: "button", onclick: startReview }, "Repasar ahora")) : null,
    card("Por tema", "Preguntas de un tema concreto, estudiado o no.",
      temaOptions.length
        ? [h("label", { class: "field-label" }, "Tema", temaSel), psicoRow,
          h("label", { class: "field-label" }, "Número", temaCount),
          h("button", { class: "btn primary", type: "button", onclick: startTema }, "Empezar")]
        : h("p", {}, "Aún no hay temas con preguntas.")),
    card("Temario ya estudiado", "Mezcla preguntas de todas las unidades que has completado, priorizando las que fallas.",
      studied
        ? [h("label", { class: "field-label" }, "Número", studiedCount),
          h("button", { class: "btn primary", type: "button", onclick: startStudied }, "Empezar")]
        : h("p", {}, "Completa al menos una unidad (lectura + mini-test) para usar este modo.")),
    card("Libre", "Todo el temario disponible, sin límite de tiempo: una pregunta tras otra hasta que pulses Terminar.",
      h("button", { class: "btn primary", type: "button", onclick: startFree }, "Empezar")),
    card("Ensayo de examen", `Formato real del examen (${op.examen.minutos} min, ${examTotals(op)} preguntas, cada fallo resta ${penaltyText(op.examen.penalizacion)}) con preguntas de todo el temario, lo hayas estudiado o no. Se corrige al final.`,
      link("#/tests/ensayo", "Preparar ensayo", "btn primary")),
    card("Simulacro de examen real", "Exámenes oficiales de convocatorias anteriores, con su tiempo y su corrección.",
      h("p", { class: "badge soon" }, "Próximamente")));
}

function examIntro(app) {
  const op = app.index.oposicion;
  const preview = buildExam(app.index, getState(), makeRng(1));
  const available = preview.items.length;
  const official = examTotals(op);
  return h("div", {},
    h("p", { class: "eyebrow" }, h("a", { href: "#/tests" }, "← Tests")),
    h("h1", {}, "Ensayo de examen"),
    h("section", { class: "card" },
      h("h2", {}, `Formato oficial · ${op.subgrupo} ${op.nombre_corto}`),
      h("p", {}, `${op.examen.nombre}: ${official} preguntas en ${op.examen.minutos} minutos. Cada error resta ${penaltyText(op.examen.penalizacion)} de acierto; en blanco no resta.`),
      h("ul", {}, op.examen.partes.map((p) => h("li", {}, `${p.nombre}: `,
        p.secciones.map((sec) => `${sec.preguntas} ${sec.tipo === "psicotecnico" ? "psicotécnicas"
          : sec.tipo === "supuesto" ? "del supuesto práctico" : `del bloque ${sec.bloques.join(", ")}`}`).join(" + "),
        ` · de 0 a ${p.max}, mínimo ${p.minimo}`)))),
    h("section", { class: "card" },
      h("h2", {}, "Tu ensayo"),
      available
        ? h("p", {}, `${available} preguntas de todo el temario en ${op.examen.minutos} minutos (tiempo oficial completo).`)
        : h("p", {}, "Aún no hay preguntas suficientes."),
      preview.notes.length ? h("ul", { class: "notes" }, preview.notes.map((n) => h("li", {}, n))) : null,
      h("p", { class: "muted small" }, "Puedes moverte entre preguntas, dejarlas en blanco y marcarlas como dudosas. Al acabar el tiempo se entrega solo."),
      available ? h("button", { class: "btn primary", type: "button", onclick: () => startExam(app) }, "Empezar ensayo") : null));
}

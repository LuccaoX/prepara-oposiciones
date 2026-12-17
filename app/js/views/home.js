import { daysUntil, nextUnit, streak, summarize, temasOfUnit,
  unitsCompletedOn } from "../core/progress.js";
import { makeRng, newSeed } from "../core/rng.js";
import { dueQuestions, selectReview } from "../core/select.js";
import { getState } from "../core/store.js";
import { bar, fmtDate, h, link, pct } from "../ui.js";
import { discardActive, startRun } from "./session.js";

const REVIEW_CAP = 20;

function activeCard(app) {
  const t = getState().activeTest;
  if (!t) return null;
  const discard = async () => {
    await discardActive();
    app.render();
  };
  return h("section", { class: "card highlight" },
    h("h2", {}, "Tienes un test sin terminar"),
    h("p", {}, t.title),
    h("div", { class: "actions" },
      link("#/test", "Continuar", "btn primary"),
      h("button", { class: "btn ghost", type: "button", onclick: discard }, "Descartar")));
}

export function homeView(app) {
  const state = getState();
  const now = Date.now();
  const { index } = app;
  const sum = summarize(index, state);
  const due = dueQuestions(index, state, now).length;
  const nextId = nextUnit(index, state);
  const next = nextId ? index.units[nextId] : null;
  const doneToday = unitsCompletedOn(state, now);
  const goal = state.settings.dailyGoal || 1;
  const days = daysUntil(state.settings.examDate, now);
  const racha = streak(state, now);

  const review = () => startRun(app, { mode: "repaso", title: "Repaso del día",
    items: selectReview(index, state, now, REVIEW_CAP, makeRng(newSeed())) });

  return h("div", { class: "home" },
    h("h1", {}, "Hoy"),
    h("p", { class: "muted" }, fmtDate(now),
      days !== null && days >= 0 ? ` · Faltan ${days} días para el examen` : "",
      racha > 1 ? ` · Racha: ${racha} días` : ""),
    activeCard(app),
    h("section", { class: "card" },
      h("div", { class: "row" }, h("h2", {}, "Objetivo diario"),
        h("span", { class: "badge" }, `${Math.min(doneToday, goal)} / ${goal} unidades`)),
      bar(doneToday / goal, "Objetivo diario")),
    h("section", { class: "card step" },
      h("h2", {}, "1 · Repaso"),
      due
        ? [h("p", {}, `Tienes ${due} preguntas de unidades ya estudiadas para repasar hoy.`),
          h("button", { class: "btn primary", type: "button", onclick: review },
            `Repasar ${Math.min(due, REVIEW_CAP)} preguntas`)]
        : h("p", { class: "muted" }, sum.completed
          ? "Nada pendiente de repaso. ¡Bien!"
          : "Cuando completes tu primera unidad, sus preguntas aparecerán aquí para repasarlas.")),
    h("section", { class: "card step" },
      h("h2", {}, "2 · Nueva unidad"),
      next
        ? [h("p", { class: "unit-title" }, next.titulo),
          h("p", { class: "muted" }, `${temasOfUnit(index, next.id).map((t) => `Tema ${t.key}`).join(", ")} · unos ${next.minutos} min de lectura + mini-test`),
          link(`#/unidad/${next.id}`, doneToday >= goal ? "Estudiar otra más" : "Estudiar", "btn primary")]
        : h("p", {}, "Has completado todo el contenido disponible por ahora. Sigue practicando con los tests.")),
    h("section", { class: "card step" },
      h("h2", {}, "3 · Practica"),
      h("div", { class: "actions" }, link("#/tests", "Elegir test", "btn"),
        link("#/tests/ensayo", "Ensayo de examen", "btn ghost"))),
    h("section", { class: "card" },
      h("div", { class: "row" }, h("h2", {}, "Progreso"), link("#/progreso", "Ver más", "text-link")),
      h("p", {}, `Estudiado: ${pct(sum.studied)} del contenido disponible (${sum.completed} de ${sum.units} unidades)`),
      bar(sum.studied, "Contenido estudiado"),
      h("p", { class: "muted small" },
        `Contenido disponible para ${sum.temasWithContent} de ${sum.totalTemas} temas del programa oficial.`)));
}

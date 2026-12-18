import { PSICO_NAMES } from "../core/psico.js";
import { streak, summarize } from "../core/progress.js";
import { getState } from "../core/store.js";
import { bar, fmtDate, fmtDateTime, fmtNum, h, pct, s } from "../ui.js";
import { MODE_NAMES } from "./result.js";

function stat(value, label) {
  return h("div", { class: "stat" }, h("strong", {}, value), h("span", {}, label));
}

function examChart(sessions, refs) {
  const W = 320;
  const H = 180;
  const pad = { l: 30, r: 10, t: 10, b: 20 };
  const x = (i) => pad.l + (sessions.length < 2 ? (W - pad.l - pad.r) / 2
    : (i * (W - pad.l - pad.r)) / (sessions.length - 1));
  const y = (v) => pad.t + (1 - v / 100) * (H - pad.t - pad.b);
  const grid = [0, 25, 50, 75, 100].map((v) => [
    s("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v), class: "grid" }),
    s("text", { x: pad.l - 6, y: y(v) + 4, class: "axis", "text-anchor": "end" }, String(v)),
  ]);
  const refLines = refs.map((r) => [
    s("line", { x1: pad.l, x2: W - pad.r, y1: y(r.nota), y2: y(r.nota), class: "ref" }),
  ]);
  const points = sessions.map((ses, i) => `${x(i)},${y(ses.result.total)}`).join(" ");
  return s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img",
    "aria-label": `Notas de ${sessions.length} ensayos y simulacros` },
  grid, refLines,
  sessions.length > 1 ? s("polyline", { points, class: "line" }) : null,
  sessions.map((ses, i) => s("circle", { cx: x(i), cy: y(ses.result.total), r: 4, class: "dot" },
    s("title", {}, `${fmtDate(ses.date)}: ${fmtNum(ses.result.total)}`))));
}

export function progressView(app) {
  const state = getState();
  const { index } = app;
  const op = index.oposicion;
  const sum = summarize(index, state);
  const mine = state.sessions.filter((x) => x.oposicionId === op.id);
  const exams = mine.filter((x) => x.result && x.result.max === 100);
  const answered = Object.values(state.questions).reduce((n, q) => n + q.right + q.wrong, 0);
  const refs = op.referencias || [];
  const psico = Object.entries(state.psico);

  return h("div", {},
    h("h1", {}, "Progreso"),
    h("section", { class: "stats" },
      stat(pct(sum.studied), "del contenido disponible estudiado"),
      stat(pct(sum.masteredFraction), "de las preguntas dominadas"),
      stat(`${sum.temasWithContent}/${sum.totalTemas}`, "temas con contenido"),
      stat(String(streak(state, Date.now())), "días seguidos"),
      stat(String(answered), "respuestas en total")),
    h("p", { class: "muted small" }, `Cobertura del programa oficial completo: ${pct(sum.syllabus)}. Una pregunta está dominada cuando la aciertas varias veces seguidas en días distintos.`),
    h("section", { class: "card" },
      h("h2", {}, "Por tema"),
      sum.temas.filter((t) => t.total).map((t) => h("div", { class: "tema-progress" },
        h("a", { href: `#/tema/${t.key}` }, `Tema ${t.key}`),
        h("span", { class: "muted small" }, `${t.done}/${t.total} unidades`),
        bar(t.fraction, `Tema ${t.key}`)))),
    h("section", { class: "card" },
      h("h2", {}, "Ensayos y simulacros"),
      exams.length
        ? [examChart(exams.slice(-20), refs),
          refs.length ? h("ul", { class: "legend" }, refs.map((r) => h("li", {},
            h("span", { class: "ref-swatch" }), ` ${r.etiqueta}: ${fmtNum(r.nota)}`))) : null]
        : h("p", { class: "muted" }, "Aún no has hecho ningún ensayo ni simulacro. Aquí verás tu evolución frente a la nota de corte.")),
    psico.length ? h("section", { class: "card" },
      h("h2", {}, "Psicotécnicos"),
      h("ul", { class: "plain" }, psico.map(([tipo, p]) => h("li", {},
        `${PSICO_NAMES[tipo] || tipo}: ${pct(p.right / Math.max(1, p.right + p.wrong))} de aciertos (${p.right + p.wrong})`)))) : null,
    h("section", { class: "card" },
      h("h2", {}, "Historial"),
      mine.length
        ? h("ul", { class: "history" }, mine.slice(-30).reverse().map((x) => h("li", {},
          h("a", { href: `#/resultado/${x.id}` },
            h("span", {}, x.title || MODE_NAMES[x.mode] || x.mode),
            h("span", { class: "muted small" }, fmtDateTime(x.date)),
            h("strong", {}, x.result ? `${fmtNum(x.result.total)} / ${x.result.max}` : `${x.right}/${x.n}`)))))
        : h("p", { class: "muted" }, "Todavía no hay tests.")));
}

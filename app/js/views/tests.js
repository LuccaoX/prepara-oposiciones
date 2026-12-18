import { PSICO_FAMILIES, PSICO_TYPES } from "../core/psico.js";
import { makeRng, newSeed } from "../core/rng.js";
import { buildExam, completedUnits, dueQuestions, examPsicoTypes, mixItems, nextFreeItem, psicoItems,
  selectForTemas, selectReview, selectStudied } from "../core/select.js";
import { getState } from "../core/store.js";
import { empty, fmtDate, fmtNum, h, link } from "../ui.js";
import { examTotals, penaltyText, startExam, startRun, startSimulacro } from "./session.js";

const PSICO_KEY = "psico";
const TITLE_CHARS = 90;
// The last "Por tema" selection, kept while the app is open.
let lastPick = [];

function hasPsico(op) {
  return op.examen.partes.some((p) => p.secciones.some((s) => s.tipo === "psicotecnico"));
}

function select(options, value) {
  const el = h("select", { class: "field" }, options.map(([v, label]) =>
    h("option", { value: v, selected: v === value }, label)));
  return el;
}

function short(text) {
  return text.length > TITLE_CHARS ? `${text.slice(0, TITLE_CHARS)}…` : text;
}

/** Checkboxes for the temas with content, grouped by bloque, each bloque selectable whole. */
function temaPicker(index, onChange) {
  const picked = new Set(lastPick);
  const boxes = [];
  const groups = index.oposicion.bloques.map((bloque) => {
    const temas = index.temas.filter((t) => t.bloque === bloque.id
      && t.unidades.some((id) => index.units[id]));
    if (!temas.length) return null;
    const own = temas.map((t) => h("input", { type: "checkbox", value: t.key, checked: picked.has(t.key) }));
    boxes.push(...own);
    const all = h("input", { type: "checkbox", "aria-label": `Todo el bloque ${bloque.id}` });
    const count = h("span", { class: "muted small" });
    const sync = () => {
      const n = own.filter((b) => b.checked).length;
      all.checked = n === own.length;
      all.indeterminate = n > 0 && n < own.length;
      count.textContent = n ? ` · ${n} de ${own.length}` : "";
    };
    all.addEventListener("change", () => {
      own.forEach((b) => { b.checked = all.checked; });
      sync();
      onChange();
    });
    own.forEach((b) => b.addEventListener("change", () => { sync(); onChange(); }));
    sync();
    return h("details", { open: own.some((b) => b.checked) },
      h("summary", {}, all, h("span", {}, `Bloque ${bloque.id}. ${short(bloque.titulo || "")}`), count),
      temas.map((t, i) => h("label", { class: "check", title: t.titulo }, own[i],
        h("span", {}, h("strong", {}, `${t.key} `), short(t.titulo)))));
  });
  return { el: h("div", { class: "tema-picker" }, groups), count: boxes.length,
    keys: () => boxes.filter((b) => b.checked).map((b) => b.value) };
}

function card(title, description, ...body) {
  return h("section", { class: "card" }, h("h2", {}, title), h("p", { class: "muted" }, description), body);
}

export function testsView(app, [sub]) {
  if (sub === "ensayo") return examIntro(app);
  if (sub === "simulacro") return simulacroIntro(app);
  const state = getState();
  const { index } = app;
  const op = index.oposicion;
  const rng = () => makeRng(newSeed());
  const now = Date.now();

  const startBtn = h("button", { class: "btn primary", type: "button" }, "Empezar");
  const chosenText = h("p", { class: "muted small", "aria-live": "polite" });
  const psicoBox = hasPsico(op)
    ? h("input", { type: "checkbox", value: PSICO_KEY, checked: lastPick.includes(PSICO_KEY) }) : null;
  const psicoSel = select([["", "Todos los tipos (como en el examen)"],
    ...Object.entries(PSICO_FAMILIES).map(([key, f]) => [key, `${f.nombre}: todas`]),
    ...Object.entries(PSICO_TYPES)], "");
  const psicoRow = h("label", { class: "field-label", hidden: !(psicoBox && psicoBox.checked) },
    "Tipo de psicotécnico", psicoSel);
  const refresh = () => {
    const k = picker.keys().length;
    const withPsico = Boolean(psicoBox && psicoBox.checked);
    psicoRow.hidden = !withPsico;
    startBtn.disabled = !k && !withPsico;
    chosenText.textContent = !k && !withPsico ? "Marca uno o varios temas, o un bloque entero."
      : [k ? `${k} ${k === 1 ? "tema" : "temas"}` : "", withPsico ? "psicotécnicos" : ""].filter(Boolean).join(" y ");
  };
  const picker = temaPicker(index, refresh);
  if (psicoBox) psicoBox.addEventListener("change", refresh);
  const temaCount = select([["10", "10 preguntas"], ["20", "20 preguntas"], ["30", "30 preguntas"],
    ["999", "Todas las de los temas elegidos"]], "10");

  const startTema = () => {
    const keys = picker.keys();
    const withPsico = Boolean(psicoBox && psicoBox.checked);
    if (!keys.length && !withPsico) return;
    lastPick = withPsico ? [...keys, PSICO_KEY] : keys;
    const n = Number(temaCount.value);
    const r = rng();
    // Psicotécnicos count as one more tema in the share of questions, 30 at most.
    const psicoN = !withPsico ? 0
      : Math.min(30, keys.length ? Math.max(1, Math.round(Math.min(n, 60) / (keys.length + 1))) : n);
    const fromTemas = keys.length ? selectForTemas(index, keys, n >= 999 ? n : n - psicoN, state, r) : [];
    const psico = psicoN ? psicoItems(psicoSel.value ? Array(psicoN).fill(psicoSel.value)
      : examPsicoTypes(psicoN, r), r) : [];
    const title = !keys.length ? "Psicotécnicos"
      : `${keys.length === 1 ? `Test del tema ${keys[0]}` : `Test de ${keys.length} temas`}${withPsico ? " y psicotécnicos" : ""}`;
    startRun(app, { mode: keys.length ? "tema" : "psico", title, temaKey: keys.length === 1 ? keys[0] : null,
      items: mixItems(r, [...fromTemas, ...psico]) });
  };
  startBtn.addEventListener("click", startTema);
  refresh();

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
    card("Por tema", "Preguntas de los temas que elijas, estudiados o no: uno, varios o un bloque entero.",
      picker.count || psicoBox
        ? [picker.el,
          psicoBox ? h("label", { class: "check psico-check" }, psicoBox, h("span", {}, h("strong", {}, "Psicotécnicos"))) : null,
          psicoRow, chosenText,
          h("label", { class: "field-label" }, "Número", temaCount),
          startBtn]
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
    card("Simulacro de examen real", simulacroText(app.index.exams),
      app.index.exams.length ? link("#/tests/simulacro", "Elegir examen", "btn primary")
        : h("p", { class: "badge soon" }, "Próximamente")));
}

function simulacroText(exams) {
  if (!exams.length) return "Exámenes oficiales de convocatorias anteriores, con su tiempo y su corrección.";
  const years = exams.map((e) => Number(e.fecha.slice(0, 4)));
  const span = Math.min(...years) === Math.max(...years) ? `${years[0]}`
    : `${Math.min(...years)}-${Math.max(...years)}`;
  return `${exams.length === 1 ? "1 examen oficial" : `${exams.length} exámenes oficiales`} del INAP (${span}), `
    + "con sus preguntas, su tiempo y su plantilla definitiva. Se corrige al final.";
}

function simulacroCard(app, exam) {
  const op = app.index.oposicion;
  const tries = getState().sessions.filter((x) => x.examId === exam.id && x.result);
  const best = tries.reduce((m, x) => Math.max(m, x.result.total), -1);
  let supuesto = 0;
  const choice = exam.supuestos.length > 1 ? h("fieldset", { class: "choice" },
    h("legend", {}, "Supuesto práctico (en el examen eliges uno al leerlos)"),
    exam.supuestos.map((name, i) => h("label", { class: "check" },
      h("input", { type: "radio", name: `sup-${exam.id}`, value: String(i), checked: i === 0,
        onchange: () => { supuesto = i; } }),
      h("span", {}, name)))) : null;
  return h("section", { class: "card" },
    h("h2", {}, exam.titulo),
    h("p", {}, `${fmtDate(exam.fecha)} · ${exam.preguntas} preguntas · ${exam.minutos} min`
      + (exam.minutos !== op.examen.minutos ? ` (el examen actual dura ${op.examen.minutos})` : "")),
    exam.aviso ? h("p", { class: "muted small" }, exam.aviso) : null,
    tries.length ? h("p", { class: "muted small" }, `${tries.length === 1 ? "Hecho 1 vez" : `Hecho ${tries.length} veces`}`
      + ` · mejor nota ${fmtNum(best)} / ${tries[0].result.max} · `,
    link(`#/resultado/${tries[tries.length - 1].id}`, "último resultado", "")) : null,
    choice,
    h("div", { class: "actions" },
      h("button", { class: "btn primary", type: "button",
        onclick: () => startSimulacro(app, exam.id, supuesto) }, "Empezar"),
      exam.cuestionario ? h("a", { class: "btn ghost", href: exam.cuestionario, target: "_blank",
        rel: "noopener" }, "Cuadernillo oficial (PDF)") : null));
}

function simulacroIntro(app) {
  const { exams, oposicion: op } = app.index;
  return h("div", {},
    h("p", { class: "eyebrow" }, h("a", { href: "#/tests" }, "← Tests")),
    h("h1", {}, "Simulacro de examen real"),
    h("p", { class: "muted" }, "Exámenes oficiales del INAP, con sus preguntas literales, su tiempo y su "
      + `plantilla definitiva. Cada error resta ${penaltyText(op.examen.penalizacion)} de acierto; las `
      + "preguntas anuladas se sustituyen por las de reserva."),
    exams.length ? exams.map((e) => simulacroCard(app, e))
      : empty("Aún no hay exámenes oficiales en el temario descargado."),
    h("p", { class: "hint" }, "Las respuestas son las de la plantilla del día del examen: si una ley "
      + "cambió después, la revisión lo indica cuando se sabe. Fuente: sede electrónica del INAP."));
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

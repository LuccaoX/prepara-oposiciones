import { getExam } from "../core/content.js";
import { empty, fmtDate, h, link } from "../ui.js";
import { penaltyText } from "./session.js";

const LETTERS = ["a", "b", "c", "d"];
const COLUMNS = 4;

function row(label) {
  return h("div", { class: "sheet-row" }, h("span", { class: "sheet-n" }, label),
    LETTERS.map((l) => h("span", { class: "sheet-box" }, l)));
}

// Numbered down each column first, as on the official sheets.
function grid(labels, rows) {
  return h("div", { class: "sheet-grid", style: `grid-template-rows: repeat(${rows}, auto)` },
    labels.map(row));
}

/** A part of the exam; with supuestos, the longest one sets the rows. */
function shape(part) {
  const groups = part.supuestos || [part];
  const longest = (key) => groups.reduce((a, g) => (g[key].length > a.length ? g[key] : a), []);
  return { questions: longest("preguntas").map((q) => q.n), reserve: longest("reserva").map((q) => q.n) };
}

function partBlock(part) {
  const { questions, reserve } = shape(part);
  return h("section", { class: "sheet-part" },
    h("h2", {}, part.nombre, h("span", { class: "sheet-count" },
      ` · ${questions.length} preguntas${reserve.length ? ` + ${reserve.length} de reserva` : ""}`)),
    part.supuestos ? h("p", { class: "sheet-choice" }, "Supuesto elegido:",
      part.supuestos.map((s) => h("span", {}, h("span", { class: "sheet-square" }), s.nombre))) : null,
    h("div", { class: "sheet-body" },
      grid(questions.map(String), Math.ceil(questions.length / COLUMNS)),
      reserve.length ? h("div", { class: "sheet-reserve" },
        h("p", { class: "sheet-label" }, "Reserva"),
        grid(reserve.map((n) => `R${n}`), reserve.length)) : null));
}

function scoreTable(exam, op) {
  const penalty = penaltyText(op.examen.penalizacion);
  const blank = () => h("td", { class: "sheet-blank" });
  const rows = exam.partes.map((part) => {
    const off = op.examen.partes.find((p) => p.id === part.id) || { max: 50, minimo: 25 };
    return { nombre: part.nombre, n: shape(part).questions.length, ...off };
  });
  const max = rows.reduce((sum, r) => sum + r.max, 0);
  return h("section", { class: "sheet-correction" },
    h("h2", {}, "Corrección"),
    h("p", { class: "sheet-formula" },
      `Nota de cada parte = (aciertos − errores × ${penalty}) ÷ nº de preguntas × puntuación máxima. `
      + "Si la plantilla anula una pregunta, no la cuentes y valora en su lugar la primera de reserva "
      + "de esa parte."),
    h("table", { class: "sheet-score" },
      h("thead", {}, h("tr", {}, ["Parte", "Aciertos", "Errores", "En blanco", "Nota", "Mínimo"]
        .map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", {},
        rows.map((r) => h("tr", {},
          h("th", { scope: "row" }, r.nombre, h("span", { class: "sheet-hint" }, ` (÷ ${r.n} × ${r.max})`)),
          blank(), blank(), blank(),
          h("td", { class: "sheet-blank sheet-of" }, `/ ${r.max}`),
          h("td", {}, String(r.minimo)))),
        h("tr", {},
          h("th", { scope: "row" }, "Total"),
          h("td", { colspan: 3 }),
          h("td", { class: "sheet-blank sheet-of" }, `/ ${max}`),
          h("td", {})))));
}

/** A practice answer sheet shaped like the exam's, to print with the official booklet. */
export async function answerSheetView(app, [examId]) {
  const back = link("#/tests/simulacro", "Volver a los simulacros");
  if (!app.index.exams.some((e) => e.id === examId)) return empty("Examen no encontrado.", back);
  let exam;
  try {
    exam = await getExam(app.index, examId);
  } catch (err) {
    return empty(err.message, h("button", { class: "btn primary", type: "button",
      onclick: () => app.render() }, "Reintentar"));
  }
  const op = app.index.oposicion;
  const field = (label) => h("span", { class: "sheet-field" }, label, h("span", { class: "sheet-line" }));
  const doc = h("div", { class: "sheet" },
    h("header", { class: "sheet-head" },
      h("h1", {}, "Hoja de respuestas para practicar"),
      h("p", { class: "sheet-meta" },
        `${op.organismo_corto} · ${op.subgrupo} · ${op.nombre_corto} · Examen del INAP: ${exam.titulo}`
        + ` (modelo ${exam.modelo}), ${fmtDate(exam.fecha)} · ${exam.minutos} minutos`),
      h("div", { class: "sheet-fields" },
        field("Nombre"), field("Fecha"), field("Hora de inicio"), field("Hora de fin"))),
    h("ul", { class: "sheet-rules" },
      h("li", {}, "Rellena la casilla de la letra elegida con bolígrafo azul o negro. Una sola marca por pregunta."),
      h("li", {}, "Si cambias de respuesta, tacha la marca con una X y rellena la nueva."),
      h("li", {}, `Cada error resta ${penaltyText(op.examen.penalizacion)} de acierto; en blanco no resta. `
        + "Las de reserva solo cuentan si se anula alguna pregunta de su parte."),
      h("li", {}, "Sin calculadora ni hojas aparte: usa el cuadernillo como borrador.")),
    exam.partes.map(partBlock),
    scoreTable(exam, op),
    h("p", { class: "sheet-foot" }, "Hoja de práctica de Prepara Oposiciones, no oficial. "
      + "Corrige con la plantilla definitiva del INAP (enlace en la aplicación: Tests → Simulacro)."));

  const printTitle = `${op.subgrupo} Hoja de respuestas - ${exam.titulo}`;
  const print = () => {
    const original = document.title;
    document.title = printTitle;
    window.addEventListener("afterprint", () => { document.title = original; }, { once: true });
    window.print();
  };
  const pdf = (href, text) => h("a", { class: "btn small ghost", href, target: "_blank", rel: "noopener" }, text);
  return h("div", { class: "print-view" },
    h("div", { class: "print-controls card" },
      h("p", { class: "eyebrow" }, h("a", { href: "#/tests/simulacro" }, "← Simulacros")),
      h("p", {}, `Para hacer el examen en papel: imprime el cuadernillo oficial y esta hoja, ponte `
        + `${exam.minutos} minutos y, al terminar, corrige con la plantilla.`),
      h("div", { class: "sheet-links" },
        exam.cuestionario ? pdf(exam.cuestionario, "Cuadernillo (PDF)") : null,
        exam.plantilla ? pdf(exam.plantilla, "Plantilla (PDF)") : null),
      h("p", { class: "muted small" }, "Para obtener el PDF, elige «Guardar como PDF» como impresora en el diálogo que se abre."),
      h("button", { class: "btn primary", type: "button", onclick: print }, "Imprimir la hoja")),
    doc);
}

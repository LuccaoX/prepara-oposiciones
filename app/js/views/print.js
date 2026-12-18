import { getUnitText, loadQuestions } from "../core/content.js";
import { empty, h, link } from "../ui.js";

const LETTERS = ["a", "b", "c", "d"];

/** The tema's first sentence, cut at a word to keep the PDF file name short. */
function shortTitle(titulo, max = 70) {
  const first = titulo.split(/[.:]/)[0];
  if (first.length <= max) return first;
  return `${first.slice(0, first.lastIndexOf(" ", max)).replace(/[,;]$/, "")}…`;
}

function sources(text) {
  return text.fuentes.map((f) => `${f.norma}${f.articulos ? ` (${f.articulos})` : ""}`).join("; ");
}

/** The whole tema on one page, laid out for paper: print it or save it as PDF. */
export async function printView(app, [key]) {
  const { index } = app;
  const tema = index.temas.find((t) => t.key === key);
  if (!tema) return empty("Tema no encontrado.", link("#/temario", "Volver al temario"));
  const ids = tema.unidades.filter((id) => index.units[id]);
  if (!ids.length) return empty("Este tema aún no tiene contenido.", link(`#/tema/${key}`, "Volver al tema"));
  let texts;
  try {
    texts = await Promise.all(ids.map((id) => getUnitText(index, id)));
    await loadQuestions(index, ids);
  } catch (err) {
    return empty(err.message, h("button", { class: "btn primary", type: "button",
      onclick: () => app.render() }, "Reintentar"));
  }
  const op = index.oposicion;
  const questions = ids.flatMap((id) => index.units[id].qids.map((qid) => index.content.get(qid)).filter(Boolean));
  const minutes = ids.reduce((total, id) => total + (index.units[id].minutos || 0), 0);
  const withQuestions = h("input", { type: "checkbox", checked: true });

  const doc = h("div", { class: "print-doc" },
    h("header", { class: "print-head" },
      h("p", { class: "eyebrow" }, `${op.organismo_corto} · ${op.subgrupo} · ${op.nombre_corto} · Bloque ${tema.bloque}`),
      h("h1", {}, `Tema ${tema.key}`),
      h("p", { class: "tema-full" }, tema.titulo),
      h("p", { class: "muted small" }, `${ids.length} ${ids.length === 1 ? "unidad" : "unidades"} · unos ${minutes} min de lectura · `,
        `programa oficial: ${op.convocatoria.referencia}`),
      h("ol", { class: "print-toc" }, ids.map((id) => h("li", {}, index.units[id].titulo)))),
    ids.map((id, i) => h("section", { class: "print-unit" },
      h("h2", {}, `${i + 1}. ${index.units[id].titulo}`),
      h("article", { class: "unit-body", html: texts[i].html }),
      h("p", { class: "muted small" }, "Fuentes: ", sources(texts[i]),
        texts[i].revisado ? ` · Revisado: ${texts[i].revisado}` : ""))),
    questions.length ? h("section", { class: "print-questions" },
      h("h2", {}, `Preguntas de repaso (${questions.length})`),
      h("ol", { class: "print-qs" }, questions.map((q) => h("li", { class: "print-q" },
        h("p", {}, q.enunciado),
        h("ol", { class: "print-opts", type: "a" }, q.opciones.map((o) => h("li", {}, o)))))),
      h("h2", { class: "print-solutions-title" }, "Soluciones"),
      h("ol", { class: "print-solutions" }, questions.map((q) => h("li", {},
        h("strong", {}, `${LETTERS[q.correcta]}) `), q.explicacion,
        q.fuente ? h("span", { class: "muted" }, ` (${q.fuente})`) : null)))) : null);

  // The page title heads each printed page and names the saved PDF.
  const printTitle = `${op.subgrupo} Tema ${key} - ${shortTitle(tema.titulo)}`;
  const print = () => {
    const original = document.title;
    document.title = printTitle;
    window.addEventListener("afterprint", () => { document.title = original; }, { once: true });
    window.print();
  };
  withQuestions.addEventListener("change", () => doc.classList.toggle("no-questions", !withQuestions.checked));
  return h("div", { class: "print-view" },
    h("div", { class: "print-controls card" },
      h("p", { class: "eyebrow" }, h("a", { href: `#/tema/${key}` }, `← Tema ${key}`)),
      h("p", {}, "Todo el contenido del tema preparado para papel."),
      questions.length ? h("label", { class: "check" }, withQuestions,
        h("span", {}, "Incluir las preguntas de repaso, con las soluciones al final")) : null,
      h("p", { class: "muted small" }, "Para obtener el PDF, elige «Guardar como PDF» como impresora en el diálogo que se abre. En el iPhone, usa Compartir → Imprimir y pellizca la vista previa para abrirla como PDF."),
      h("button", { class: "btn primary", type: "button", onclick: print }, "Imprimir o guardar en PDF")),
    doc);
}

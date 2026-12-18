import { getUnitText } from "../core/content.js";
import { summarize, temasOfUnit } from "../core/progress.js";
import { makeRng, newSeed } from "../core/rng.js";
import { selectForTema, selectMini } from "../core/select.js";
import { getState, update } from "../core/store.js";
import { bar, empty, fmtDate, h, link, pct } from "../ui.js";
import { startRun } from "./session.js";

const MINI_SIZE = 5;

function unitStatus(state, id) {
  const u = state.units[id];
  if (u && u.completedAt) return { cls: "done", text: `Completada · ${fmtDate(u.completedAt)}` };
  if (u && u.readAt) return { cls: "read", text: "Leída, falta superar el mini-test" };
  return { cls: "", text: "Pendiente" };
}

export function opHeader(op) {
  return h("div", { class: "op-header" },
    h("p", { class: "eyebrow" }, `${op.organismo} (${op.organismo_corto})`),
    h("h1", {}, `${op.subgrupo} · ${op.nombre_corto}`),
    h("p", { class: "muted small" }, `${op.cuerpo} · ${op.acceso} · Programa oficial: `,
      h("a", { href: op.convocatoria.url, target: "_blank", rel: "noopener" },
        op.convocatoria.referencia)));
}

export function syllabusView(app) {
  const state = getState();
  const { index } = app;
  const sum = summarize(index, state);
  const byKey = new Map(sum.temas.map((t) => [t.key, t]));
  return h("div", {},
    opHeader(index.oposicion),
    h("section", { class: "card" },
      h("p", {}, `Has estudiado el ${pct(sum.studied)} del contenido disponible.`),
      bar(sum.studied, "Contenido estudiado"),
      sum.temasWithContent < sum.totalTemas
        ? h("p", { class: "muted small" }, `Hay contenido para ${sum.temasWithContent} de ${sum.totalTemas} temas. El resto aparecerá aquí cuando se publique.`)
        : null),
    index.oposicion.bloques.map((b) => h("section", { class: "block" },
      h("h2", {}, `Bloque ${b.id}. ${b.titulo}`),
      h("ol", { class: "tema-list" }, b.temas.map((tema) => {
        const t = byKey.get(`${b.id}.${tema.n}`);
        const status = t.total
          ? h("span", { class: `badge${t.done === t.total ? " done" : ""}` }, `${t.done}/${t.total}`)
          : h("span", { class: "badge soon" }, "Próximamente");
        return h("li", {}, h("a", { class: `tema-row${t.total ? "" : " disabled"}`, href: `#/tema/${t.key}` },
          h("span", { class: "tema-n" }, t.key),
          h("span", { class: "tema-title" }, t.titulo),
          status));
      })))));
}

export function temaView(app, [key]) {
  const state = getState();
  const { index } = app;
  const tema = index.temas.find((t) => t.key === key);
  if (!tema) return empty("Tema no encontrado.", link("#/temario", "Volver al temario"));
  const units = tema.unidades.filter((id) => index.units[id]);
  const startTest = () => startRun(app, { mode: "tema", title: `Test del tema ${tema.key}`,
    temaKey: tema.key, items: selectForTema(index, tema.key, 20, state, makeRng(newSeed())) });
  return h("div", {},
    h("p", { class: "eyebrow" }, h("a", { href: "#/temario" }, "← Temario"), ` · Bloque ${tema.bloque}`),
    h("h1", {}, `Tema ${tema.key}`),
    h("p", { class: "tema-full" }, tema.titulo),
    tema.pendiente ? h("p", { class: "notice" }, `Aún sin contenido en este tema: ${tema.pendiente}.`) : null,
    units.length
      ? [h("ol", { class: "unit-list" }, units.map((id) => {
        const st = unitStatus(state, id);
        return h("li", {}, h("a", { class: `unit-row ${st.cls}`, href: `#/unidad/${id}` },
          h("span", { class: "unit-name" }, index.units[id].titulo),
          h("span", { class: "muted small" }, `${index.units[id].minutos} min · ${st.text}`)));
      })),
      h("div", { class: "actions" },
        h("button", { class: "btn primary", type: "button", onclick: startTest }, "Test de este tema"),
        link(`#/imprimir/${tema.key}`, "Imprimir o PDF", "btn ghost"))]
      : empty("Este tema aún no tiene contenido. Se añadirá en próximas actualizaciones."));
}

export async function unitView(app, [id]) {
  const state = getState();
  const { index } = app;
  const unit = index.units[id];
  if (!unit) return empty("Unidad no encontrada.", link("#/temario", "Volver al temario"));
  let text;
  try {
    text = await getUnitText(index, id);
  } catch (err) {
    return empty(err.message, h("button", { class: "btn primary", type: "button",
      onclick: () => app.render() }, "Reintentar"));
  }
  const temas = temasOfUnit(index, id);
  const st = unitStatus(state, id);
  const order = index.unitOrder.filter((u) => index.units[u]);
  const pos = order.indexOf(id);
  const mini = () => {
    update((s) => {
      const u = s.units[id] || {};
      s.units[id] = { ...u, readAt: u.readAt || Date.now(), updatedAt: Date.now() };
    });
    startRun(app, { mode: "mini", title: `Mini-test: ${unit.titulo}`, unitId: id,
      items: selectMini(index, id, MINI_SIZE, getState(), makeRng(newSeed())) });
  };
  return h("div", { class: "unit" },
    h("p", { class: "eyebrow" }, temas.map((t, i) => [i ? " · " : "",
      h("a", { href: `#/tema/${t.key}` }, `Tema ${t.key}`)])),
    h("h1", {}, unit.titulo),
    h("p", { class: "muted small" }, `Unos ${unit.minutos} min · ${st.text}`),
    h("article", { class: "unit-body", html: text.html }),
    h("p", { class: "muted small" }, "Fuentes: ", text.fuentes.map((f) => `${f.norma}${f.articulos ? ` (${f.articulos})` : ""}`).join("; "),
      text.revisado ? ` · Revisado: ${text.revisado}` : ""),
    h("section", { class: "card highlight" },
      h("h2", {}, st.cls === "done" ? "Unidad completada" : "¿Terminaste de leer?"),
      h("p", {}, st.cls === "done"
        ? "Puedes repetir el mini-test cuando quieras; sus preguntas ya salen en tus repasos."
        : `Haz el mini-test de ${MINI_SIZE} preguntas. Con un 70 % o más, la unidad queda completada.`),
      h("button", { class: "btn primary", type: "button", onclick: mini },
        st.cls === "done" ? "Repetir mini-test" : "Hacer mini-test")),
    h("nav", { class: "actions spread", "aria-label": "Unidades" },
      pos > 0 ? link(`#/unidad/${order[pos - 1]}`, "← Anterior", "btn ghost") : h("span"),
      pos < order.length - 1 ? link(`#/unidad/${order[pos + 1]}`, "Siguiente →", "btn ghost") : h("span")));
}

import { getCatalog } from "../core/content.js";
import { getState } from "../core/store.js";
import { empty, fmtBytes, h, toast } from "../ui.js";
import { importButton } from "./backup.js";

function groupByOrganismo(oposiciones) {
  const groups = new Map();
  for (const o of oposiciones) {
    const label = `${o.organismo} (${o.organismo_corto})`;
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(o);
  }
  return [...groups.entries()];
}

function details(o) {
  return h("dl", { class: "op-details" },
    h("dt", {}, "Organismo"), h("dd", {}, o.organismo),
    h("dt", {}, "Cuerpo"), h("dd", {}, `${o.cuerpo} (subgrupo ${o.subgrupo})`),
    h("dt", {}, "Acceso"), h("dd", {}, `${o.acceso}${o.plazas ? ` · ${o.plazas.toLocaleString("es-ES")} plazas` : ""}`),
    h("dt", {}, "Titulación"), h("dd", {}, o.titulacion),
    h("dt", {}, "Convocatoria"), h("dd", {},
      h("a", { href: o.convocatoria.url, target: "_blank", rel: "noopener" },
        `${o.convocatoria.boletin} ${o.convocatoria.referencia}`)),
    h("dt", {}, "Contenido"), h("dd", {},
      `${o.temas_con_contenido} de ${o.temas} temas · ${o.preguntas} preguntas · descarga de ${fmtBytes(o.bytes || 0)}`));
}

export async function onboardingView(app) {
  const state = getState();
  let catalog;
  try {
    catalog = await getCatalog();
  } catch (err) {
    return empty(err.message, h("button", { class: "btn primary", type: "button",
      onclick: () => app.render() }, "Reintentar"));
  }
  const current = state.settings.oposicionId;
  const info = h("div", {});
  const status = h("p", { class: "muted", "aria-live": "polite" });
  const start = h("button", { class: "btn primary", type: "button", disabled: true }, "Descargar y empezar");
  const choose = h("select", { class: "field", id: "op-select" },
    h("option", { value: "" }, "Elige una oposición…"),
    groupByOrganismo(catalog.oposiciones).map(([label, ops]) => h("optgroup", { label },
      ops.map((o) => h("option", { value: o.id, selected: o.id === current },
        `${o.subgrupo} · ${o.nombre_corto} (${o.organismo_corto})`)))));

  const refresh = () => {
    const o = catalog.oposiciones.find((x) => x.id === choose.value);
    info.replaceChildren(o ? details(o) : "");
    start.disabled = !o;
  };
  choose.addEventListener("change", refresh);
  start.addEventListener("click", async () => {
    start.disabled = true;
    choose.disabled = true;
    try {
      status.textContent = "Descargando el temario…";
      await app.setOposicion(choose.value, (done, total) => {
        status.textContent = `Descargando el temario… ${Math.round((done / total) * 100)} %`;
      });
      app.go("hoy");
    } catch (err) {
      toast(err.message, { error: true });
      status.textContent = "";
      start.disabled = false;
      choose.disabled = false;
    }
  });
  refresh();

  return h("div", { class: "onboarding" },
    h("h1", {}, current ? "Cambiar de oposición" : "Prepara tu oposición"),
    current ? h("p", {}, "Tu progreso se conserva: las unidades compartidas entre oposiciones cuentan en ambas.")
      : h("ul", { class: "plain intro" },
        h("li", {}, "Estudia el temario en unidades cortas, un poco cada día."),
        h("li", {}, "Practica con tests de lo nuevo y de lo acumulado, y con ensayos de examen."),
        h("li", {}, "Al elegir la oposición se descarga su temario completo; después funciona sin conexión."),
        h("li", {}, "Tu progreso se guarda solo en este dispositivo.")),
    h("section", { class: "card" },
      h("label", { class: "field-label", for: "op-select" }, "¿Qué oposición preparas?"),
      choose, info, h("div", { class: "actions" }, start,
        current ? h("a", { class: "btn ghost", href: "#/hoy" }, "Cancelar") : null), status),
    current ? null : h("section", { class: "card" },
      h("p", {}, "¿Ya usabas la aplicación en otro dispositivo? Importa allí tu copia de progreso."),
      importButton(app, "Importar progreso")),
    h("p", { class: "muted small" },
      "Aplicación no oficial. Comprueba siempre las bases en la convocatoria publicada en el boletín oficial."));
}

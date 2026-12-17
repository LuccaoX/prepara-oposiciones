import { contentStatus } from "../core/content.js";
import { getState, randomId, update } from "../core/store.js";
import { dialog, downloadBlob, fmtBytes, h, toast } from "../ui.js";
import { canShareFiles, downloadBackup, importButton, shareBackup } from "./backup.js";

function setSetting(app, key, value) {
  update((s) => {
    s.settings[key] = value;
    s.settings.updatedAt = Date.now();
  });
  app.applySettings();
}

function field(label, control, help = null) {
  return h("label", { class: "field-label" }, label, control,
    help ? h("span", { class: "muted small" }, help) : null);
}

function selectOf(options, value, onChange) {
  const el = h("select", { class: "field" }, options.map(([v, text]) =>
    h("option", { value: String(v), selected: String(v) === String(value) }, text)));
  el.addEventListener("change", () => onChange(el.value));
  return el;
}

function pad(n) {
  return String(n).padStart(2, "0");
}

function reminderIcs(time, appUrl) {
  const [hh, mm] = time.split(":");
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const ymd = `${first.getFullYear()}${pad(first.getMonth() + 1)}${pad(first.getDate())}`;
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//prepara-oposiciones//ES", "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT", `UID:${randomId()}@prepara-oposiciones`, `DTSTAMP:${stamp}`,
    `DTSTART:${ymd}T${hh}${mm}00`, "DURATION:PT30M", "RRULE:FREQ=DAILY",
    "SUMMARY:Estudiar la oposición", `DESCRIPTION:Abre Prepara Oposiciones: ${appUrl}`,
    "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Hora de estudiar", "TRIGGER:PT0M", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

async function resetAll(app) {
  const res = await dialog({
    title: "Borrar todo",
    danger: true,
    body: h("div", {},
      h("p", {}, "Se borrará de este dispositivo todo tu progreso: unidades estudiadas, "
        + "estadísticas, historial de tests y ajustes. No se puede deshacer."),
      h("p", {}, "Si quieres conservarlo, descarga antes una copia de seguridad."),
      h("button", { class: "btn", type: "button", onclick: () => downloadBackup(app) },
        "Descargar copia")),
    input: { label: "Escribe BORRAR para confirmar", mustEqual: "BORRAR" },
    confirmText: "Borrar todo",
  });
  if (res.ok) await app.resetAll();
}

export async function settingsView(app) {
  const state = getState();
  const st = state.settings;
  const op = app.index.oposicion;
  const persisted = navigator.storage && navigator.storage.persisted
    ? await navigator.storage.persisted().catch(() => false) : false;
  const estimate = navigator.storage && navigator.storage.estimate
    ? await navigator.storage.estimate().catch(() => null) : null;
  const stored = await contentStatus(app.index);
  const usedMb = estimate && estimate.usage ? (estimate.usage / 1024 / 1024).toFixed(1).replace(".", ",") : null;

  const examDate = h("input", { class: "field", type: "date", value: st.examDate || "" });
  examDate.addEventListener("change", () => setSetting(app, "examDate", examDate.value || null));
  const reminder = h("input", { class: "field", type: "time", value: st.reminderTime || "19:00" });
  reminder.addEventListener("change", () => setSetting(app, "reminderTime", reminder.value || "19:00"));
  const downloadReminder = () => {
    const url = location.href.split("#")[0];
    downloadBlob(new Blob([reminderIcs(reminder.value || "19:00", url)], { type: "text/calendar" }),
      "recordatorio-estudio.ics");
  };

  const checkUpdates = async () => {
    try {
      const changed = await app.checkUpdates();
      toast(changed ? "Temario actualizado." : "Ya tienes la última versión del temario.");
      if (changed) app.render();
    } catch (err) {
      toast(err.message, { error: true });
    }
  };
  const install = async () => {
    app.installPrompt.prompt();
    await app.installPrompt.userChoice.catch(() => null);
    app.installPrompt = null;
    app.render();
  };

  return h("div", { class: "settings" },
    h("h1", {}, "Ajustes"),
    h("section", { class: "card" },
      h("h2", {}, "Oposición"),
      h("p", {}, h("strong", {}, `${op.organismo_corto} · ${op.subgrupo} · ${op.nombre_corto}`)),
      h("p", { class: "muted small" }, `${op.cuerpo} (${op.organismo})`),
      h("a", { class: "btn", href: "#/inicio" }, "Cambiar de oposición")),
    h("section", { class: "card" },
      h("h2", {}, "Estudio"),
      field("Fecha prevista del examen", examDate, "Para mostrar la cuenta atrás en Hoy."),
      field("Objetivo diario", selectOf([[1, "1 unidad al día"], [2, "2 unidades al día"],
        [3, "3 unidades al día"], [4, "4 unidades al día"]], st.dailyGoal,
      (v) => setSetting(app, "dailyGoal", Number(v)))),
      field("Recordatorio diario", reminder, "Descarga un evento diario para tu calendario."),
      h("button", { class: "btn", type: "button", onclick: downloadReminder }, "Descargar recordatorio (.ics)")),
    h("section", { class: "card" },
      h("h2", {}, "Pantalla"),
      field("Tamaño de letra", selectOf([[0.9, "Pequeña"], [1, "Normal"], [1.15, "Grande"],
        [1.3, "Muy grande"]], st.fontScale, (v) => setSetting(app, "fontScale", Number(v)))),
      field("Tema", selectOf([["auto", "Automático"], ["light", "Claro"], ["dark", "Oscuro"]],
        st.theme, (v) => setSetting(app, "theme", v))),
      app.installPrompt ? h("button", { class: "btn", type: "button", onclick: install }, "Instalar la aplicación")
        : h("p", { class: "muted small" }, "Para instalarla: en Android, menú del navegador → «Instalar aplicación»; en iPhone, Compartir → «Añadir a pantalla de inicio».")),
    h("section", { class: "card" },
      h("h2", {}, "Copia de seguridad"),
      h("p", { class: "muted small" }, "Tu progreso solo está en este dispositivo. Para llevarlo a otro (o no perderlo), "
        + "descarga una copia e impórtala en el otro. Al importar se combinan ambos: no se pisa nada."),
      h("div", { class: "actions" },
        h("button", { class: "btn primary", type: "button", onclick: () => downloadBackup(app) }, "Descargar copia"),
        canShareFiles() ? h("button", { class: "btn", type: "button", onclick: () => shareBackup(app) }, "Compartir copia") : null,
        importButton(app))),
    h("section", { class: "card" },
      h("h2", {}, "Contenido y almacenamiento"),
      h("p", { class: "muted small" }, `Versión de la aplicación: ${app.version || "?"} · Contenido: ${op.hash}`),
      h("p", {}, stored.stored === stored.units
        ? `Temario descargado en este dispositivo: ${stored.units} unidades (${fmtBytes(stored.bytes)}). Funciona sin conexión.`
        : `Temario descargado: ${stored.stored} de ${stored.units} unidades. Pulsa «Buscar actualizaciones» con conexión para descargar el resto.`),
      usedMb ? h("p", { class: "muted small" }, `Espacio total usado por la aplicación: ${usedMb} MB.`) : null,
      h("p", { class: "muted small" }, persisted
        ? "Almacenamiento persistente concedido: el navegador no borrará tus datos por falta de espacio."
        : "El navegador podría borrar los datos si se queda sin espacio. Haz copias de vez en cuando."),
      h("button", { class: "btn", type: "button", onclick: checkUpdates }, "Buscar actualizaciones")),
    h("section", { class: "card" },
      h("h2", {}, "Acerca de"),
      h("p", { class: "muted small" }, "Aplicación no oficial para estudiar. El contenido se basa en la normativa "
        + "publicada en el BOE y puede contener errores: ante cualquier duda, manda la norma y la convocatoria oficial.")),
    h("section", { class: "card danger-zone" },
      h("h2", {}, "Zona de peligro"),
      h("p", {}, "Borra todo el progreso y los ajustes de este dispositivo."),
      h("button", { class: "btn danger", type: "button", onclick: () => resetAll(app) }, "Borrar todo")));
}

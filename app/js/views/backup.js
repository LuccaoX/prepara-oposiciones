import { describe } from "../core/merge.js";
import { dayKey } from "../core/progress.js";
import { exportSnapshot, importSnapshot } from "../core/store.js";
import { confirmDialog, downloadBlob, fmtDateTime, h, toast } from "../ui.js";

function snapshotFile(app) {
  const name = `prepara-oposiciones-progreso-${dayKey(Date.now())}.json`;
  const blob = new Blob([JSON.stringify(exportSnapshot(app.version))], { type: "application/json" });
  return { name, blob };
}

export function canShareFiles() {
  try {
    const probe = new File(["{}"], "probe.json", { type: "application/json" });
    return Boolean(navigator.canShare && navigator.canShare({ files: [probe] }));
  } catch {
    return false;
  }
}

export function downloadBackup(app) {
  const { name, blob } = snapshotFile(app);
  downloadBlob(blob, name);
  toast("Copia descargada.");
}

export async function shareBackup(app) {
  const { name, blob } = snapshotFile(app);
  const file = new File([blob], name, { type: "application/json" });
  try {
    await navigator.share({ files: [file], title: "Progreso de Prepara Oposiciones" });
  } catch (err) {
    if (err.name !== "AbortError") downloadBlob(blob, name);
  }
}

async function importFile(app, file) {
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast("Ese fichero no es una copia válida (no es JSON).", { error: true });
    return;
  }
  let info;
  try {
    info = describe(data);
  } catch (err) {
    toast(err.message, { error: true });
    return;
  }
  const when = info.exportedAt ? ` del ${fmtDateTime(info.exportedAt)}` : "";
  const ok = await confirmDialog({
    title: "Importar progreso",
    body: `La copia${when} tiene ${info.units} unidades completadas, ${info.answers} respuestas y `
      + `${info.sessions} tests. Se combinará con lo que ya hay en este dispositivo; no se pierde nada.`,
    confirmText: "Importar",
  });
  if (!ok) return;
  await importSnapshot(data);
  try {
    await app.afterImport();
    toast("Progreso importado.");
  } catch (err) {
    toast(`Progreso importado, pero falta descargar el contenido: ${err.message}`, { error: true });
  }
}

export function importButton(app, label = "Importar copia", cls = "btn") {
  const input = h("input", { type: "file", accept: "application/json,.json", hidden: true });
  input.addEventListener("change", () => {
    const [file] = input.files;
    input.value = "";
    if (file) importFile(app, file);
  });
  return [input, h("button", { class: cls, type: "button", onclick: () => input.click() }, label)];
}

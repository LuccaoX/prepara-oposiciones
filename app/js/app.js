import { hasUpdate, installOposicion, savedOposicion } from "./core/content.js";
import { deleteDb, openDb } from "./core/db.js";
import { detach, flush, getState, loadState, onSaveError, update } from "./core/store.js";
import { empty, h, toast } from "./ui.js";
import { homeView } from "./views/home.js";
import { onboardingView } from "./views/onboarding.js";
import { progressView } from "./views/progress.js";
import { resultView } from "./views/result.js";
import { testView } from "./views/session.js";
import { settingsView } from "./views/settings.js";
import { printView } from "./views/print.js";
import { answerSheetView } from "./views/sheet.js";
import { syllabusView, temaView, unitView } from "./views/syllabus.js";
import { testsView } from "./views/tests.js";

function loadErrorView() {
  const retry = async () => {
    await app.loadIndex();
    render();
  };
  return empty(`No se pudo cargar el temario: ${app.loadError}`,
    h("button", { class: "btn primary", type: "button", onclick: retry }, "Reintentar"));
}

const VIEWS = {
  "sin-conexion": loadErrorView,
  inicio: onboardingView,
  hoy: homeView,
  temario: syllabusView,
  tema: temaView,
  unidad: unitView,
  imprimir: printView,
  hoja: answerSheetView,
  tests: testsView,
  test: testView,
  resultado: resultView,
  progreso: progressView,
  ajustes: settingsView,
};
const NAV_SECTION = { tema: "temario", unidad: "temario", imprimir: "temario", hoja: "tests", test: "tests", resultado: "tests" };
const FOCUS_VIEWS = new Set(["test"]);

let current = null;
let renderToken = 0;

const app = {
  index: null,
  loadError: null,
  version: null,
  installPrompt: null,

  go(path) {
    const target = `#/${path}`;
    if (location.hash === target) render();
    else location.hash = target;
  },

  render() {
    return render();
  },

  applySettings() {
    const st = getState().settings;
    document.documentElement.style.fontSize = `${(st.fontScale || 1) * 100}%`;
    document.documentElement.dataset.theme = st.theme || "auto";
  },

  /** Opens the syllabus saved on the device; downloads it if this device has none. */
  async loadIndex() {
    const id = getState().settings.oposicionId;
    app.loadError = null;
    app.index = null;
    if (!id) return;
    try {
      app.index = await savedOposicion(id) || (await installOposicion(id)).index;
    } catch (err) {
      app.loadError = err.message;
    }
  },

  /** Downloads only what changed in the published syllabus; true if anything did. */
  async refresh(onProgress) {
    const id = getState().settings.oposicionId;
    if (!id || !(await hasUpdate(id))) return false;
    app.index = (await installOposicion(id, onProgress)).index;
    app.loadError = null;
    return true;
  },

  async setOposicion(id, onProgress) {
    const { index } = await installOposicion(id, onProgress);
    update((s) => {
      // A test built from another oposición's syllabus cannot be resumed meaningfully.
      if (s.settings.oposicionId !== id) s.activeTest = null;
      s.settings.oposicionId = id;
      s.settings.updatedAt = Date.now();
    });
    await flush();
    app.index = index;
  },

  async afterImport() {
    app.applySettings();
    await app.loadIndex();
    app.refresh().catch(() => {});
    render();
  },

  async checkUpdates() {
    const changed = await app.refresh();
    if (app.registration) app.registration.update().catch(() => {});
    return changed;
  },

  async resetAll() {
    detach();
    await deleteDb();
    if (window.caches) {
      for (const key of await caches.keys()) if (!key.startsWith("shell-")) await caches.delete(key);
    }
    try {
      localStorage.clear();
    } catch {
      /* storage may be unavailable in private mode */
    }
    location.replace(`${location.pathname}#/inicio`);
    location.reload();
  },
};

function parseHash() {
  const [name, ...params] = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  return { name: name || "hoy", params: params.map(decodeURIComponent) };
}

/** A test and its result belong to the section the test was started from. */
function sectionOf(name, params) {
  const state = getState();
  const from = name === "test" ? state.activeTest && state.activeTest.from
    : name === "resultado" ? (state.sessions.find((x) => x.id === params[0]) || {}).from : null;
  const origin = from ? from.replace(/^#\/?/, "").split("/")[0] : null;
  const key = origin || name;
  return NAV_SECTION[key] || key;
}

function updateChrome(name, params) {
  const section = sectionOf(name, params);
  for (const a of document.querySelectorAll("#nav a")) {
    const active = a.dataset.route === section;
    a.classList.toggle("active", active);
    if (active) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  document.body.classList.toggle("onboarding", name === "inicio" && !getState().settings.oposicionId);
  document.body.classList.toggle("focus", FOCUS_VIEWS.has(name));
  const chip = document.getElementById("op-chip");
  if (app.index) {
    const op = app.index.oposicion;
    chip.textContent = `${op.organismo_corto} · ${op.subgrupo} · ${op.nombre_corto}`;
    chip.title = `${op.cuerpo} — ${op.organismo}`;
    chip.hidden = false;
  } else {
    chip.hidden = true;
  }
}

async function render() {
  const token = ++renderToken;
  let { name, params } = parseHash();
  const chosen = Boolean(getState().settings.oposicionId);
  if (!chosen || (!app.index && !app.loadError)) name = "inicio";
  else if (!app.index && name !== "inicio") name = "sin-conexion";
  if (!VIEWS[name]) name = "hoy";
  if (current && current.destroy) current.destroy();
  current = null;
  let result;
  try {
    result = await VIEWS[name](app, params);
  } catch (err) {
    console.error(err);
    result = empty(`Algo ha fallado: ${err.message}`, h("a", { class: "btn", href: "#/hoy" }, "Volver a Hoy"));
  }
  if (token !== renderToken) {
    if (result && result.destroy) result.destroy();
    return;
  }
  const main = document.getElementById("main");
  const isNode = result instanceof Node;
  main.replaceChildren(isNode ? result : result.el);
  current = isNode ? null : result;
  updateChrome(name, params);
  window.scrollTo(0, 0);
}

function showUpdateBanner(registration) {
  const banner = document.getElementById("update-banner");
  banner.hidden = false;
  banner.querySelector("button").onclick = () => {
    if (registration.waiting) registration.waiting.postMessage("SKIP_WAITING");
  };
}

async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  try {
    const registration = await navigator.serviceWorker.register("./sw.js");
    app.registration = registration;
    let reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) return;
      reloading = true;
      flush().finally(() => location.reload());
    });
    if (registration.waiting && navigator.serviceWorker.controller) showUpdateBanner(registration);
    registration.addEventListener("updatefound", () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener("statechange", () => {
        if (worker.state === "installed" && navigator.serviceWorker.controller) {
          showUpdateBanner(registration);
        }
      });
    });
    setInterval(() => registration.update().catch(() => {}), 60 * 60 * 1000);
  } catch (err) {
    console.warn("Service worker not registered", err);
  }
}

async function loadVersion() {
  try {
    const response = await fetch("version.json", { cache: "no-cache" });
    if (response.ok) app.version = (await response.json()).version;
  } catch {
    /* offline: the version is informative only */
  }
}

async function boot() {
  onSaveError((err) => {
    console.error(err);
    toast("No se pudo guardar el progreso en este dispositivo.", { error: true });
  });
  try {
    await openDb();
    await loadState();
  } catch (err) {
    document.getElementById("main").replaceChildren(empty(
      `No se puede guardar información en este navegador (${err.message}). `
      + "Si usas el modo privado o incógnito, abre la aplicación en una ventana normal."));
    return;
  }
  app.applySettings();
  await app.loadIndex();
  window.addEventListener("hashchange", render);
  window.addEventListener("pagehide", () => { flush().catch(() => {}); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush().catch(() => {});
  });
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    app.installPrompt = e;
  });
  await render();
  app.refresh().then((changed) => {
    if (changed) toast("Temario actualizado.");
  }).catch(() => { /* offline: the saved syllabus keeps working */ });
  registerServiceWorker();
  loadVersion();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

boot();

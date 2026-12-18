// Scratch paper for calculations during a test: one per test, it outlives question
// changes and redraws and is cleared only when the person asks.
import { h, s } from "./ui.js";

const MODE_KEY = "scratch-mode";
let cached = null;
let mounts = 0;

function savedMode() {
  try {
    const mode = localStorage.getItem(MODE_KEY);
    if (mode === "draw" || mode === "text") return mode;
  } catch {
    /* storage may be unavailable in private mode */
  }
  return window.matchMedia && window.matchMedia("(pointer: fine)").matches ? "text" : "draw";
}

function saveMode(mode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* storage may be unavailable in private mode */
  }
}

const icon = (...paths) => s("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" },
  paths.map((d) => s("path", { d })));

function drawingBoard() {
  const canvas = h("canvas", { "aria-label": "Zona para escribir con el dedo o el ratón" });
  const el = h("div", { class: "scratch-canvas" }, canvas);
  const ctx = canvas.getContext("2d");
  let strokes = [];
  let cleared = null;
  let active = null;

  function setPen() {
    ctx.strokeStyle = getComputedStyle(canvas).color;
    ctx.lineWidth = 2.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
  }

  function paint(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
    if (points.length === 1) ctx.lineTo(points[0].x + 0.1, points[0].y);
    ctx.stroke();
  }

  function redraw() {
    const { width, height } = el.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    setPen();
    strokes.forEach(paint);
  }

  const at = (e) => ({ x: e.clientX - active.rect.left, y: e.clientY - active.rect.top });

  canvas.addEventListener("pointerdown", (e) => {
    if (active || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    active = { id: e.pointerId, rect: canvas.getBoundingClientRect(), points: [] };
    active.points.push(at(e));
    strokes.push(active.points);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!active || e.pointerId !== active.id) return;
    const events = (e.getCoalescedEvents && e.getCoalescedEvents()) || [];
    for (const ev of events.length ? events : [e]) {
      const last = active.points[active.points.length - 1];
      const p = at(ev);
      active.points.push(p);
      ctx.beginPath();
      ctx.moveTo(last.x, last.y);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
  });
  const end = (e) => {
    if (!active || e.pointerId !== active.id) return;
    if (active.points.length === 1) paint(active.points);
    active = null;
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  if (window.ResizeObserver) new ResizeObserver(redraw).observe(el);

  return {
    el,
    clear() {
      if (!strokes.length) return;
      cleared = strokes;
      strokes = [];
      redraw();
    },
    // After "Borrar", undoing past the new strokes brings the cleared ones back.
    undo() {
      if (strokes.length) strokes.pop();
      else if (cleared) [strokes, cleared] = [cleared, null];
      redraw();
    },
    get strokes() { return strokes; },
  };
}

function createPad() {
  const board = drawingBoard();
  const text = h("textarea", { class: "scratch-text", "aria-label": "Zona para escribir con el teclado",
    placeholder: "Escribe aquí tus cálculos…", spellcheck: "false", autocomplete: "off",
    autocapitalize: "off", autocorrect: "off" });
  let mode = savedMode();

  const modeBtn = (m, label) => h("button", { class: "btn small", type: "button",
    onclick: () => setMode(m, true) }, label);
  const drawBtn = modeBtn("draw", "Dibujar");
  const textBtn = modeBtn("text", "Teclado");
  const undoBtn = h("button", { class: "btn small ghost scratch-icon", type: "button",
    "aria-label": "Deshacer", title: "Deshacer", onclick: () => board.undo() },
  icon("M3 7v6h6", "M3.5 13A9 9 0 1 0 6 6.3L3 9"));
  const clearBtn = h("button", { class: "btn small ghost", type: "button", onclick: () => {
    if (mode === "draw") board.clear();
    else text.value = "";
  } }, "Borrar");
  const closeBtn = h("button", { class: "btn small ghost scratch-icon", type: "button",
    "aria-label": "Cerrar borrador", title: "Cerrar", onclick: () => setOpen(false) },
  icon("M18 6 6 18", "M6 6l12 12"));

  const panel = h("section", { class: "scratch", "aria-label": "Borrador", hidden: true,
    onkeydown: (e) => { if (e.key === "Escape") setOpen(false); } },
  h("div", { class: "scratch-bar" },
    h("div", { class: "seg", role: "group", "aria-label": "Cómo escribir" }, drawBtn, textBtn),
    undoBtn, clearBtn, closeBtn),
  h("div", { class: "scratch-body" }, board.el, text));
  const fab = h("button", { class: "scratch-fab", type: "button", title: "Borrador para cálculos",
    "aria-expanded": "false", onclick: () => setOpen(true) },
  icon("M12 20h9", "M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"), "Borrador");

  function setMode(m, byUser = false) {
    mode = m;
    drawBtn.setAttribute("aria-pressed", String(m === "draw"));
    textBtn.setAttribute("aria-pressed", String(m === "text"));
    board.el.hidden = m !== "draw";
    text.hidden = m !== "text";
    undoBtn.hidden = m !== "draw";
    if (byUser) {
      saveMode(m);
      if (m === "text") text.focus();
    }
  }

  function setOpen(open) {
    const hadFocus = panel.contains(document.activeElement);
    panel.hidden = !open;
    fab.hidden = open;
    fab.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("scratch-open", open);
    if (open && mode === "text") text.focus();
    if (!open && hadFocus) fab.focus();
  }

  // With the on-screen keyboard open, keep the panel above it rather than behind it.
  const vv = window.visualViewport;
  const fit = () => {
    const gap = Math.abs(vv.scale - 1) < 0.01 ? window.innerHeight - vv.height - vv.offsetTop : 0;
    panel.style.bottom = `${Math.max(0, Math.round(gap))}px`;
  };

  setMode(mode);
  return {
    board,
    text,
    /** Returns the unmount; a stale view's unmount does not remove a newer view's pad. */
    mount() {
      const ticket = ++mounts;
      document.body.append(fab, panel);
      document.body.classList.add("has-scratch");
      document.body.classList.toggle("scratch-open", !panel.hidden);
      if (vv) {
        vv.addEventListener("resize", fit);
        vv.addEventListener("scroll", fit);
      }
      return () => {
        if (ticket === mounts) unmount();
      };
    },
  };

  function unmount() {
    fab.remove();
    panel.remove();
    document.body.classList.remove("has-scratch", "scratch-open");
    if (vv) {
      vv.removeEventListener("resize", fit);
      vv.removeEventListener("scroll", fit);
    }
  }
}

/** The scratch pad of this test: the same one when the test's view is built again. */
export function scratchpad(testId) {
  if (!cached || cached.testId !== testId) cached = { testId, pad: createPad() };
  return cached.pad;
}

/** Only tests with psicotécnicos or exam parts have calculations to work out. */
export function needsScratch(items) {
  return items.some((it) => it.kind === "psico" || it.kind === "exam");
}

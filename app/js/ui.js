export const LETTERS = ["a", "b", "c", "d"];

const SVG_NS = "http://www.w3.org/2000/svg";
const dateFmt = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("es-ES", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});

function appendChildren(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
}

function setAttrs(el, attrs) {
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "class") el.setAttribute("class", value);
    else if (key === "html") el.innerHTML = value;
    else if (key.startsWith("on") && typeof value === "function") {
      el.addEventListener(key.slice(2), value);
    } else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(value));
  }
}

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  setAttrs(el, attrs);
  appendChildren(el, children);
  return el;
}

export function s(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  setAttrs(el, attrs);
  appendChildren(el, children);
  return el;
}

/** Shows a "loading" notice only if the work takes long enough to be noticed. */
export async function withBusy(message, work) {
  let el = null;
  const timer = setTimeout(() => {
    el = h("div", { class: "busy", role: "status" }, message);
    document.body.append(el);
  }, 300);
  try {
    return await work();
  } finally {
    clearTimeout(timer);
    if (el) el.remove();
  }
}

export function fmtBytes(n) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / 1024 / 1024).toFixed(1).replace(".", ",")} MB`;
}

export function toast(message, { error = false, ms = 3500 } = {}) {
  const box = document.getElementById("toasts");
  if (!box) return;
  const el = h("div", { class: `toast${error ? " error" : ""}`, role: error ? "alert" : "status" }, message);
  box.append(el);
  setTimeout(() => el.remove(), ms);
}

/**
 * Modal dialog. Resolves to {ok, value}. With `input.mustEqual`, the confirm button
 * stays disabled until the typed text matches (used for destructive actions).
 */
export function dialog({ title, body = null, input = null, confirmText = "Aceptar",
  cancelText = "Cancelar", danger = false, extra = null }) {
  return new Promise((resolve) => {
    const field = input
      ? h(input.multiline ? "textarea" : "input", {
        class: "field", placeholder: input.placeholder || "", rows: input.multiline ? 4 : null,
        autocomplete: "off", autocapitalize: input.mustEqual ? "characters" : null,
        "aria-label": input.label || title,
      })
      : null;
    const confirm = h("button", { class: `btn ${danger ? "danger" : "primary"}`, type: "button" },
      confirmText);
    const cancel = cancelText
      ? h("button", { class: "btn ghost", type: "button" }, cancelText)
      : null;
    const dlg = h("dialog", { class: "dialog", "aria-labelledby": "dlg-title" },
      h("h2", { id: "dlg-title" }, title),
      body ? (body instanceof Node ? body : h("p", {}, body)) : null,
      extra,
      input && input.label ? h("label", { class: "field-label" }, input.label) : null,
      field,
      h("div", { class: "actions end" }, cancel, confirm));
    const check = () => {
      if (input && input.mustEqual) {
        confirm.disabled = field.value.trim().toUpperCase() !== input.mustEqual;
      }
    };
    if (field) field.addEventListener("input", check);
    check();
    let settled = false;
    const close = (ok) => {
      if (settled) return;
      settled = true;
      dlg.close();
      dlg.remove();
      resolve({ ok, value: field ? field.value.trim() : null });
    };
    confirm.addEventListener("click", () => close(true));
    if (cancel) cancel.addEventListener("click", () => close(false));
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      close(false);
    });
    document.body.append(dlg);
    dlg.showModal();
    (field || confirm).focus();
  });
}

export async function confirmDialog(options) {
  return (await dialog(options)).ok;
}

export function fmtDate(ts) {
  return dateFmt.format(new Date(ts));
}

export function fmtDateTime(ts) {
  return dateTimeFmt.format(new Date(ts));
}

export function fmtNum(x, digits = 2) {
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(x);
}

export function pct(fraction) {
  return `${Math.round(fraction * 100)} %`;
}

export function fmtClock(ms) {
  const total = Math.ceil(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = String(minutes).padStart(hours ? 2 : 1, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function fmtDuration(sec) {
  const minutes = Math.round(sec / 60);
  if (minutes < 1) return "menos de 1 min";
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function bar(fraction, label) {
  const width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
  return h("div", { class: "bar", role: "progressbar", "aria-label": label || null,
    "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(fraction * 100) },
  h("span", { style: `width:${width}` }));
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h("a", { href: url, download: filename, hidden: true });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Kept outside the DOM so highlights survive the redraw that follows answering a question.
const rowMarks = new Map();

function marksFor(scope, table) {
  if (!scope) return new Set();
  const key = `${scope}|${table}`;
  if (!rowMarks.has(key)) rowMarks.set(key, new Set());
  return rowMarks.get(key);
}

function markRows(el, marks) {
  const rows = [...el.querySelectorAll("tr")].filter((tr) => tr.querySelector("td"));
  rows.forEach((tr, i) => {
    tr.classList.add("markable");
    tr.classList.toggle("marked", marks.has(i));
    tr.addEventListener("click", () => {
      if (String(window.getSelection() || "")) return; // the person was selecting text
      if (marks.has(i)) marks.delete(i);
      else marks.add(i);
      tr.classList.toggle("marked", marks.has(i));
    });
  });
  return rows.length;
}

const MARK_HINT = "Pulsa una fila para resaltarla";

function tableView(t, marks) {
  const cell = (tag, text, i) => h(tag, { class: t.numericas[i] ? "num" : null, scope: tag === "th" ? "col" : null }, text);
  const wrap = h("div", { class: "q-table-wrap", role: "region", tabindex: "0", "aria-label": t.titulo },
    h("table", { class: "q-table" },
      h("caption", {}, t.titulo, h("span", { class: "mark-hint" }, MARK_HINT)),
      h("thead", {}, h("tr", {}, t.columnas.map((c, i) => cell("th", c, i)))),
      h("tbody", {}, t.filas.map((row) => h("tr", {}, row.map((c, i) => cell("td", c, i)))))));
  markRows(wrap, marks);
  return wrap;
}

// Supuesto texts the person folded during this visit stay folded on later questions.
const foldedContexts = new Set();

function contextView(c, open, marks) {
  const body = h("div", { class: "unit-body", html: c.html });
  if (markRows(body, marks)) body.prepend(h("p", { class: "mark-hint" }, MARK_HINT));
  return h("details", { class: "q-context", open: open && !foldedContexts.has(c.id),
    ontoggle: (e) => {
      if (e.currentTarget.open) foldedContexts.delete(c.id);
      else foldedContexts.add(c.id);
    } },
  h("summary", {}, c.titulo),
  body);
}

/** `markScope` ("<test id>:<n>") keeps highlighted rows across redraws; without it they reset. */
export function questionView(q, { chosen, reveal = false, disabled = false, onChoose = null,
  contextOpen = true, markScope = null }) {
  return h("div", { class: "question" },
    (q.contextos || []).map((c) => contextView(c, contextOpen, marksFor(markScope, `ctx:${c.id}`))),
    q.tabla ? tableView(q.tabla, marksFor(markScope, "tabla")) : null,
    h("p", { class: "q-text" }, q.enunciado),
    q.detalle ? h("ul", { class: "q-detail" }, q.detalle.map((line) => h("li", {}, line))) : null,
    h("div", { class: "options" }, q.opciones.map((text, i) => {
      const classes = ["option"];
      if (chosen === i) classes.push("chosen");
      if (reveal && i === q.correct) classes.push("correct");
      if (reveal && chosen === i && i !== q.correct) classes.push("wrong");
      return h("button", {
        class: classes.join(" "), type: "button", disabled: disabled || null,
        "aria-pressed": chosen === i ? "true" : "false",
        onclick: onChoose ? () => onChoose(i) : null,
      }, h("span", { class: "letter" }, `${LETTERS[i]})`), h("span", { class: "opt-text" }, text));
    })));
}

export function explanation(q, chosen) {
  const right = chosen === q.correct;
  const blank = chosen === undefined || chosen === null;
  const verdict = blank
    ? `Sin contestar. Correcta: ${LETTERS[q.correct]})`
    : right ? "¡Correcto!" : `Incorrecto. Correcta: ${LETTERS[q.correct]})`;
  return h("div", { class: `feedback ${right ? "ok" : "ko"}` },
    h("p", { class: "verdict" }, verdict),
    h("p", {}, q.explicacion),
    q.fuente ? h("p", { class: "source" }, `Fuente: ${q.fuente}`) : null);
}

export function empty(message, ...actions) {
  return h("section", { class: "card empty" }, h("p", {}, message), actions.length
    ? h("div", { class: "actions" }, actions) : null);
}

export function link(href, text, cls = "btn") {
  return h("a", { class: cls, href }, text);
}

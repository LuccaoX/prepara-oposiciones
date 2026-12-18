import { makeRng, newSeed } from "../core/rng.js";
import { examPsicoTypes, mixItems, nextFreeItem, psicoItems, selectForTemas, selectMini, selectReview,
  selectStudied } from "../core/select.js";
import { getState } from "../core/store.js";
import { startExam, startRun, startSimulacro } from "./session.js";

export const MINI_SIZE = 5;

// A test is started from a `spec`, saved with the result, so "Repetir" draws new
// questions from the same unit, temas or exam, and `from`, the screen to return to.

function temaTest(app, { keys, n, psico = false, psicoType = "" }, rng) {
  const { index } = app;
  // Psicotécnicos count as one more tema in the share of questions, 30 at most.
  const psicoN = !psico ? 0
    : Math.min(30, keys.length ? Math.max(1, Math.round(Math.min(n, 60) / (keys.length + 1))) : n);
  const fromTemas = keys.length ? selectForTemas(index, keys, n >= 999 ? n : n - psicoN, getState(), rng) : [];
  const psicoList = psicoN ? psicoItems(psicoType ? Array(psicoN).fill(psicoType)
    : examPsicoTypes(psicoN, rng), rng) : [];
  const title = !keys.length ? "Psicotécnicos"
    : `${keys.length === 1 ? `Test del tema ${keys[0]}` : `Test de ${keys.length} temas`}${psico ? " y psicotécnicos" : ""}`;
  return { mode: keys.length ? "tema" : "psico", title, temaKey: keys.length === 1 ? keys[0] : null,
    items: mixItems(rng, [...fromTemas, ...psicoList]) };
}

function runOf(app, spec, rng) {
  const { index } = app;
  const state = getState();
  switch (spec.kind) {
    case "mini": {
      const unit = index.units[spec.unitId];
      return unit && { mode: "mini", title: `Mini-test: ${unit.titulo}`, unitId: unit.id,
        items: selectMini(index, unit.id, MINI_SIZE, state, rng) };
    }
    case "tema":
      return temaTest(app, spec, rng);
    case "estudiado":
      return { mode: "estudiado", title: "Temario estudiado", items: selectStudied(index, spec.n, state, rng) };
    case "libre": {
      const first = nextFreeItem(index, state, rng, new Set(), null);
      return { mode: "libre", title: "Test libre", endless: true, items: first ? [first] : [] };
    }
    case "repaso":
      return { mode: "repaso", title: spec.title || "Repaso",
        items: selectReview(index, state, Date.now(), spec.cap, rng) };
    default:
      return null;
  }
}

export function launch(app, spec, from = location.hash) {
  const meta = { repeat: spec, from };
  const rng = makeRng(newSeed());
  if (spec.kind === "ensayo") return startExam(app, meta);
  if (spec.kind === "simulacro") return startSimulacro(app, spec.examId, spec.supuesto, meta);
  const run = runOf(app, spec, rng);
  return run ? startRun(app, { ...run, ...meta }) : undefined;
}

/** The label of the "Repetir" button for a finished test. */
export function repeatLabel(spec) {
  return {
    mini: "Repetir mini-test", ensayo: "Hacer otro ensayo", simulacro: "Repetir simulacro",
    libre: "Otro test libre", repaso: "Repasar otra vez",
  }[spec.kind] || "Repetir test";
}

/** Where "Volver" goes after a test, by the screen it was started from. */
export function backLink(from) {
  const name = (from || "").replace(/^#\/?/, "").split("/")[0];
  if (name === "unidad") return { href: from, label: "Volver a la unidad" };
  if (name === "tema") return { href: from, label: "Volver al tema" };
  if (name === "hoy") return { href: from, label: "Volver a Hoy" };
  if (name === "tests") return { href: from, label: "Otro test" };
  return null;
}

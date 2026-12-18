import { makeRng, pick, shuffle } from "./rng.js";
import { coding, filing, ordering } from "./psico-admin.js";
import { alphabeticalOrder, calculation, dataCheck, letterSeries, numericSeries } from "./psico-legacy.js";
import { equation, mixedSeries, operations, problem, series } from "./psico-numeric.js";
import { TABLE_QUESTIONS, tableQuestion } from "./psico-tables.js";
import { withOptions } from "./psico-util.js";
import { VERBAL_BANK } from "./verbal-bank.js";

export { TABLE_QUESTIONS };

// Every type the app can show, including retired ones that saved tests still use.
export const PSICO_NAMES = {
  series: "Series numéricas",
  "series-mixtas": "Series de letras y números",
  ecuaciones: "Ecuaciones",
  problemas: "Problemas",
  operadores: "Operaciones incompletas",
  tablas: "Interpretación de tablas",
  codificacion: "Codificación",
  ordenacion: "Ordenación alfabética",
  archivo: "Archivo",
  sinonimos: "Sinónimos",
  antonimos: "Antónimos",
  definiciones: "Definiciones",
  analogias: "Analogías verbales",
  ortografia: "Ortografía",
  intruso: "Palabra intrusa",
  // Retired: these formats do not appear in the INAP exams.
  "serie-numerica": "Series numéricas (formato anterior)",
  "serie-letras": "Series de letras",
  calculo: "Cálculo",
  "orden-alfabetico": "Orden de expedientes",
  comprobacion: "Comprobación de datos",
};

const VERBAL_KINDS = ["sinonimos", "antonimos", "definiciones", "analogias", "ortografia", "intruso"];
const inBank = (kind) => !VERBAL_KINDS.includes(kind) || VERBAL_BANK.some((item) => item.tipo === kind);

// The call asks for "aptitudes administrativas, numéricas o verbales". Types follow
// the INAP C2 exams of 2018-2025; a verbal type is offered once its bank has items.
export const PSICO_FAMILIES = Object.fromEntries(Object.entries({
  numericas: { nombre: "Numéricas", tipos: ["series", "series-mixtas", "ecuaciones", "problemas", "operadores"] },
  administrativas: { nombre: "Administrativas", tipos: ["tablas", "codificacion", "ordenacion", "archivo"] },
  verbales: { nombre: "Verbales", tipos: VERBAL_KINDS },
}).map(([key, family]) => [key, { ...family, tipos: family.tipos.filter(inBank) }]));

/** The types offered for practice, in display order. */
export const PSICO_TYPES = Object.fromEntries(Object.values(PSICO_FAMILIES)
  .flatMap((family) => family.tipos).map((tipo) => [tipo, PSICO_NAMES[tipo]]));

// Items saved without a tipo (the first version) resolve among these, in this order,
// so old results keep showing the same questions.
const LEGACY_KINDS = ["serie-numerica", "serie-letras", "calculo", "orden-alfabetico", "comprobacion"];

const BANK = new Map(VERBAL_BANK.map((item) => [item.id, item]));

function verbalStatement(kind, item) {
  if (kind === "sinonimos") return `¿Cuál de las siguientes palabras es sinónimo de «${item.palabra}»?`;
  if (kind === "antonimos") return `¿Cuál de las siguientes palabras es antónimo de «${item.palabra}»?`;
  if (item.definicion) return `¿Qué palabra corresponde a esta definición: «${item.definicion}»?`;
  return `¿Cuál es el significado de «${item.palabra}»?`;
}

function verbal(kind) {
  const pool = VERBAL_BANK.filter((item) => item.tipo === kind);
  return (rng, ref) => {
    // Always draw, so the options are shuffled the same way whether or not ref is given.
    const drawn = pick(rng, pool);
    const item = (ref && BANK.get(ref)) || drawn;
    const enunciado = item.enunciado || verbalStatement(kind, item);
    return { ref: item.id, enunciado, ...withOptions(rng, item.correcta, item.distractores),
      explicacion: item.explicacion };
  };
}

const GENERATORS = {
  series,
  "series-mixtas": mixedSeries,
  ecuaciones: equation,
  problemas: problem,
  operadores: operations,
  codificacion: coding,
  ordenacion: ordering,
  archivo: filing,
  ...Object.fromEntries(VERBAL_KINDS.filter(inBank).map((kind) => [kind, verbal(kind)])),
  "serie-numerica": numericSeries,
  "serie-letras": letterSeries,
  calculo: calculation,
  "orden-alfabetico": alphabeticalOrder,
  comprobacion: dataCheck,
};

/** Every type that can be generated, retired ones included (for tests). */
export const ALL_PSICO_TYPES = ["tablas", ...Object.keys(GENERATORS)];

/**
 * Builds a psychotechnical question from a seed. `tipo` may be a type, a family key
 * or empty (legacy items). `ref` pins the verbal bank item chosen when the item was
 * created, or the question number of a table.
 */
export function generatePsico(seed, tipo, ref = null) {
  const rng = makeRng(seed);
  let kind = tipo;
  if (!kind) kind = pick(rng, LEGACY_KINDS);
  else if (PSICO_FAMILIES[kind]) kind = pick(rng, PSICO_FAMILIES[kind].tipos);
  const item = kind === "tablas" ? tableQuestion(seed, Number(ref) || 0) : GENERATORS[kind](rng, ref);
  const hasRef = item.ref !== undefined && item.ref !== null;
  const id = hasRef ? `ps-${kind}-${item.ref}-${seed}` : `ps-${kind}-${seed}`;
  return { id, tipo: kind, fuente: PSICO_NAMES[kind], ...item };
}

// The psychotechnical part of the last INAP exams (2023-2025): two tables with six
// questions each, three sinónimos, three antónimos, ortografía, and numeric questions
// (series, equations, problems). Earlier exams also asked definitions, analogies,
// odd words out, coding, ordering and filing, so one slot of each kind rotates.
const EXAM_PROFILE = [
  "sinonimos", "sinonimos", "sinonimos", "antonimos", "antonimos", "antonimos",
  "ortografia", "ortografia", ["ortografia", "definiciones", "analogias", "intruso"],
  "series", "series", "ecuaciones", "ecuaciones", "problemas", "problemas", "problemas",
  ["operadores", "series-mixtas"], ["codificacion", "ordenacion", "archivo"],
];
const EXAM_TABLE_SHARE = 12 / 30;

function resolveSlot(slot, rng) {
  if (!Array.isArray(slot)) return slot;
  const offered = slot.filter((t) => PSICO_TYPES[t]);
  return pick(rng, offered.length ? offered : ["series"]);
}

/** Types for `n` psychotechnical questions in the proportions of the real exam. */
export function examPsicoTypes(n, rng) {
  const blocks = Math.min(Math.floor(n / TABLE_QUESTIONS), Math.round((n * EXAM_TABLE_SHARE) / TABLE_QUESTIONS));
  const tables = blocks * TABLE_QUESTIONS;
  const others = [];
  while (others.length < n - tables) others.push(...shuffle(rng, EXAM_PROFILE));
  return [...Array(tables).fill("tablas"),
    ...others.slice(0, n - tables).map((slot) => resolveSlot(slot, rng)).filter((t) => PSICO_TYPES[t])];
}

export { withOptions };

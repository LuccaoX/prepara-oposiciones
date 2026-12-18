// Shared helpers for the psychotechnical generators.
import { shuffle } from "./rng.js";

// Spanish alphabet as used in AGE psychotechnical tests: Ñ included, no CH/LL.
export const ALPHABET = "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";
export const collator = new Intl.Collator("es");

/** The right option plus the first three distinct distractors, shuffled. */
export function withOptions(rng, correct, distractors) {
  const unique = [...new Set(distractors.map(String))].filter((d) => d !== String(correct));
  if (unique.length < 3) throw new Error(`Not enough distractors for ${correct}`);
  const options = shuffle(rng, [String(correct), ...unique.slice(0, 3)]);
  return { opciones: options, correcta: options.indexOf(String(correct)) };
}

const formats = new Map();

/** Spanish number with exactly `decimals` decimals and a real minus sign. */
export function num(x, decimals = 0) {
  if (!formats.has(decimals)) {
    formats.set(decimals, new Intl.NumberFormat("es-ES",
      { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  }
  const text = formats.get(decimals).format(Math.abs(x));
  return x < 0 && /[1-9]/.test(text) ? `−${text}` : text;
}

export const eur = (x, decimals = 2) => `${num(x, decimals)} €`;
export const pct = (x) => `${num(x, 2)} %`;

/**
 * Formatted distractors for a numeric answer: the given likely mistakes first,
 * then nearby values, so there are always at least three that differ from the answer.
 */
export function numericChoices(answer, mistakes, format, { step = 1, min = -Infinity } = {}) {
  const right = format(answer);
  const out = [];
  const add = (x) => {
    if (!Number.isFinite(x) || x < min) return;
    const text = format(x);
    if (text !== right && !out.includes(text)) out.push(text);
  };
  mistakes.forEach(add);
  for (let k = 1; out.length < 6 && k < 40; k += 1) {
    add(answer + k * step);
    add(answer - k * step);
  }
  return { correct: right, distractors: out };
}

/** Picks up to `n` likely mistakes at random, then fills with the rest in order. */
export function preferMistakes(rng, choices, n = 2) {
  const [first, rest] = [choices.distractors.slice(0, n), choices.distractors.slice(n)];
  return [...shuffle(rng, first), ...rest];
}

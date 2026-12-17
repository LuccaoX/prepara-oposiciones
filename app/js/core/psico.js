import { makeRng, pick, randInt, shuffle } from "./rng.js";

export const PSICO_TYPES = {
  "serie-numerica": "Series numéricas",
  "serie-letras": "Series de letras",
  calculo: "Cálculo",
  "orden-alfabetico": "Ordenación alfabética",
  comprobacion: "Comprobación de datos",
};

// Spanish alphabet as used in AGE psychotechnical tests: Ñ included, no CH/LL.
const ALPHABET = "ABCDEFGHIJKLMNÑOPQRSTUVWXYZ";
const SURNAMES = [
  "Martín", "Martínez", "Marín", "Mariño", "Marina", "García", "Garcés", "Garrido",
  "Gallego", "Galindo", "Núñez", "Nieto", "Navarro", "Naranjo", "Ruiz", "Ruano",
  "Rubio", "Romero", "Román", "Rodríguez", "Rodrigo", "Sánchez", "Sanz", "Santos",
  "Santana", "Pérez", "Peña", "Pereira", "Pedrosa", "López", "Lorenzo", "Losada",
];
const NAMES = ["Ana", "Luis", "Marta", "Pablo", "Lucía", "Javier", "Elena", "Sergio"];
const CONFUSABLE = { 0: "O", O: "0", 1: "I", I: "1", 5: "S", S: "5", 8: "B", B: "8",
  6: "G", G: "6", 2: "Z", Z: "2", Q: "O", E: "F", F: "E", M: "N", N: "M" };
const ORDINALS = ["primer", "segundo", "tercer", "cuarto", "quinto"];
const collator = new Intl.Collator("es", { sensitivity: "base" });
const fmt = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });

function withOptions(rng, correct, distractors) {
  const unique = [...new Set(distractors.map(String))].filter((d) => d !== String(correct));
  if (unique.length < 3) throw new Error(`Not enough distractors for ${correct}`);
  const options = shuffle(rng, [String(correct), ...unique.slice(0, 3)]);
  return { opciones: options, correcta: options.indexOf(String(correct)) };
}

function numericDistractors(rng, answer, spread) {
  const out = new Set();
  while (out.size < 3) {
    const delta = randInt(rng, 1, spread) * (rng() < 0.5 ? -1 : 1);
    const value = answer + delta;
    if (value !== answer && value > 0) out.add(value);
  }
  return [...out];
}

function numericSeries(rng) {
  const kind = pick(rng, ["aritmetica", "geometrica", "diferencias", "alternas", "doble"]);
  let terms;
  let answer;
  let rule;
  if (kind === "aritmetica") {
    const a = randInt(rng, 1, 40);
    const d = randInt(rng, 2, 15);
    terms = Array.from({ length: 5 }, (_, i) => a + i * d);
    answer = a + 5 * d;
    rule = `Cada término suma ${d} al anterior.`;
  } else if (kind === "geometrica") {
    const a = randInt(rng, 1, 5);
    const r = randInt(rng, 2, 3);
    terms = Array.from({ length: 5 }, (_, i) => a * r ** i);
    answer = a * r ** 5;
    rule = `Cada término multiplica por ${r} el anterior.`;
  } else if (kind === "diferencias") {
    const a = randInt(rng, 1, 20);
    const d0 = randInt(rng, 1, 4);
    const inc = randInt(rng, 1, 3);
    terms = [a];
    for (let i = 0; i < 5; i += 1) terms.push(terms[i] + d0 + i * inc);
    answer = terms.pop();
    rule = `Las diferencias entre términos crecen de ${inc} en ${inc} (+${d0}, +${d0 + inc}, +${d0 + 2 * inc}…).`;
  } else if (kind === "alternas") {
    const a = randInt(rng, 1, 20);
    const b = randInt(rng, 30, 60);
    const da = randInt(rng, 2, 6);
    const db = randInt(rng, 2, 6);
    terms = [a, b, a + da, b - db, a + 2 * da, b - 2 * db];
    answer = a + 3 * da;
    rule = `Son dos series intercaladas: las posiciones impares suman ${da} y las pares restan ${db}.`;
  } else {
    const a = randInt(rng, 1, 6);
    const add = randInt(rng, 1, 3);
    terms = [a];
    for (let i = 0; i < 4; i += 1) terms.push(terms[i] * 2 + add);
    answer = terms[4] * 2 + add;
    rule = `Cada término es el doble del anterior más ${add}.`;
  }
  return {
    enunciado: `¿Qué número continúa la serie? ${terms.join(", ")}, …`,
    ...withOptions(rng, answer, numericDistractors(rng, answer, Math.max(3, Math.round(answer * 0.15)))),
    explicacion: `${rule} El siguiente término es ${answer}.`,
  };
}

function letterSeries(rng) {
  const step = randInt(rng, 2, 4);
  const start = randInt(rng, 0, ALPHABET.length - 1 - step * 5);
  const letters = Array.from({ length: 5 }, (_, i) => ALPHABET[start + i * step]);
  const answer = ALPHABET[start + 5 * step];
  const idx = start + 5 * step;
  const distractors = [idx - 1, idx + 1, idx - step, idx + 2, idx - 2, idx - 3]
    .filter((i) => i >= 0 && i < ALPHABET.length)
    .map((i) => ALPHABET[i]);
  return {
    enunciado: `¿Qué letra continúa la serie? ${letters.join(" ")} …`,
    ...withOptions(rng, answer, distractors),
    explicacion: `Se avanza ${step} posiciones en el abecedario (con Ñ y sin CH ni LL): ${letters.join(", ")}, ${answer}.`,
  };
}

function calculation(rng) {
  const kind = pick(rng, ["porcentaje", "reglaDeTres", "iva"]);
  if (kind === "porcentaje") {
    const p = pick(rng, [5, 10, 12, 15, 20, 25, 30, 40, 75]);
    const base = randInt(rng, 2, 30) * 20;
    const answer = (base * p) / 100;
    return {
      enunciado: `¿Cuánto es el ${p} % de ${fmt.format(base)}?`,
      ...withOptions(rng, fmt.format(answer), [answer + base * 0.05, answer - base * 0.05,
        (base * p) / 1000, answer * 2, answer * 1.5, answer + base * 0.1]
        .filter((x) => x > 0).map((x) => fmt.format(x))),
      explicacion: `${fmt.format(base)} × ${p} / 100 = ${fmt.format(answer)}.`,
    };
  }
  if (kind === "reglaDeTres") {
    const people = randInt(rng, 2, 6);
    const perPerson = randInt(rng, 4, 15);
    const total = people * perPerson;
    let target = randInt(rng, 2, 9);
    if (target === people) target += 1;
    const answer = perPerson * target;
    return {
      enunciado: `Si ${people} personas tramitan ${total} expedientes en una jornada, ¿cuántos tramitarán ${target} personas al mismo ritmo?`,
      ...withOptions(rng, answer, [answer + perPerson, answer - perPerson,
        total + target, Math.round((total * people) / target), answer + 2 * perPerson,
        answer * 2].filter((x) => x > 0)),
      explicacion: `Cada persona tramita ${total} / ${people} = ${perPerson}; ${target} personas tramitan ${perPerson} × ${target} = ${answer}.`,
    };
  }
  const net = randInt(rng, 4, 40) * 5;
  const answer = net * 1.21;
  const money = (x) => `${x.toFixed(2).replace(".", ",")} €`;
  return {
    enunciado: `Un material de oficina cuesta ${net} € sin IVA. Con un IVA del 21 %, ¿cuál es el precio final?`,
    ...withOptions(rng, money(answer), [money(net * 1.12), money(net + 21), money(net * 1.021),
      money(net * 1.31)]),
    explicacion: `${net} × 1,21 = ${money(answer)}.`,
  };
}

function alphabeticalOrder(rng) {
  const people = [];
  const used = new Set();
  const family = pick(rng, [0, 5, 10, 15, 20, 25]);
  const pool = SURNAMES.slice(family, family + 7);
  while (people.length < 5) {
    const label = `${pick(rng, pool)} ${pick(rng, SURNAMES)}, ${pick(rng, NAMES)}`;
    if (!used.has(label)) {
      used.add(label);
      people.push(label);
    }
  }
  const sorted = people.slice().sort(collator.compare);
  const position = randInt(rng, 1, 4);
  const answer = sorted[position];
  return {
    enunciado: `Al archivar estos expedientes por orden alfabético (primer apellido, segundo apellido y nombre), ¿cuál ocupa el ${ORDINALS[position]} lugar?`,
    detalle: shuffle(rng, people),
    ...withOptions(rng, answer, sorted.filter((p) => p !== answer)),
    explicacion: `Orden correcto: ${sorted.map((p, i) => `${i + 1}.º ${p}`).join("; ")}.`,
  };
}

function code(rng) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ0123456789";
  const part = (n) => Array.from({ length: n }, () => pick(rng, [...chars])).join("");
  return `${part(3)}-${part(3)}-${part(2)}`;
}

function alter(rng, value) {
  const positions = [...value].map((c, i) => (CONFUSABLE[c] ? i : -1)).filter((i) => i >= 0);
  const i = positions.length ? pick(rng, positions) : 0;
  const swap = CONFUSABLE[value[i]] || (value[i] === "A" ? "B" : "A");
  return value.slice(0, i) + swap + value.slice(i + 1);
}

function dataCheck(rng) {
  const pairs = [];
  let equal = 0;
  for (let i = 0; i < 5; i += 1) {
    const left = code(rng);
    const same = rng() < 0.45;
    if (same) equal += 1;
    pairs.push(`${left}   ${same ? left : alter(rng, left)}`);
  }
  const options = [0, 1, 2, 3, 4, 5].filter((n) => n !== equal);
  return {
    enunciado: "¿Cuántos de estos pares de códigos son exactamente iguales?",
    detalle: pairs,
    ...withOptions(rng, equal, shuffle(rng, options).slice(0, 3)),
    explicacion: `Hay ${equal} pares idénticos. En los demás cambia un carácter que se parece (0/O, 1/I, 5/S, 8/B…).`,
  };
}

const GENERATORS = {
  "serie-numerica": numericSeries,
  "serie-letras": letterSeries,
  calculo: calculation,
  "orden-alfabetico": alphabeticalOrder,
  comprobacion: dataCheck,
};

export function generatePsico(seed, tipo) {
  const rng = makeRng(seed);
  const kind = tipo || pick(rng, Object.keys(GENERATORS));
  const item = GENERATORS[kind](rng);
  return { id: `ps-${kind}-${seed}`, tipo: kind, fuente: PSICO_TYPES[kind], ...item };
}

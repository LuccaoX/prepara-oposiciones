// Administrative psychotechnical questions in the formats of the INAP C2 exams:
// coding by equivalences, ordering series alphabetically and filing in drawers.
import { pick, randInt, shuffle } from "./rng.js";
import { collator, num, numericChoices, preferMistakes, withOptions } from "./psico-util.js";

const CODE_LETTERS = "ABCDEFGHIJKLMNOPRSTUV";
const CODE_WORDS = ["PLANTEAR", "ARCHIVAR", "REGISTRO", "CARPETA", "DOCUMENTO", "OFICINA", "NOTIFICAR",
  "TRAMITAR", "SOLICITUD", "CERTIFICADO", "PRESUPUESTO", "CONVOCATORIA", "EXPEDIENTE", "ARCHIVO",
  "INFORME", "PLANTILLA", "CALENDARIO", "DIRECTORIO", "MOSTRADOR", "VENTANILLA", "CONTRATO", "PERMISO",
  "PORTAL", "CORREO", "AGENDA", "TRASLADO", "ESCRITORIO", "IMPRESORA", "PROCEDIMIENTO"];
const VOWELS = new Set("AEIOU");

function binaryCode(rng) {
  const letters = shuffle(rng, [...CODE_LETTERS]).slice(0, 6);
  const codes = shuffle(rng, Array.from({ length: 15 }, (_, i) => (i + 1).toString(2).padStart(4, "0"))).slice(0, 6);
  const table = Object.fromEntries(letters.map((l, i) => [l, codes[i]]));
  const word = Array.from({ length: 4 }, () => pick(rng, letters));
  const answer = word.join("");
  const wrong = new Set();
  for (let tries = 0; wrong.size < 5 && tries < 60; tries += 1) {
    const w = word.slice();
    if (rng() < 0.4) {
      const i = randInt(rng, 0, 2);
      [w[i], w[i + 1]] = [w[i + 1], w[i]];
    } else {
      w[randInt(rng, 0, 3)] = pick(rng, letters);
    }
    if (w.join("") !== answer) wrong.add(w.join(""));
  }
  return {
    enunciado: `Según la tabla de equivalencias, ¿qué letras corresponden al código ${word.map((l) => table[l]).join("")}?`,
    detalle: letters.map((l) => `${l} = ${table[l]}`),
    ...withOptions(rng, answer, [...wrong]),
    explicacion: `Se separa el código en grupos de cuatro cifras: ${word.map((l) => `${table[l]} = ${l}`).join("; ")}.`,
  };
}

function substitution(rng) {
  const word = pick(rng, CODE_WORDS);
  const distinct = [...new Set(word)];
  const letters = shuffle(rng, distinct).slice(0, 4);
  const digits = shuffle(rng, [1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 4);
  const encode = (map) => [...word].map((c) => (c in map ? map[c] : c)).join("");
  const map = Object.fromEntries(letters.map((l, i) => [l, digits[i]]));
  const answer = encode(map);
  const wrong = [];
  for (let i = 0; i < 4; i += 1) {
    for (let j = i + 1; j < 4; j += 1) {
      const swapped = { ...map, [letters[i]]: map[letters[j]], [letters[j]]: map[letters[i]] };
      wrong.push(encode(swapped));
    }
  }
  return {
    enunciado: `Si ${letters.map((l) => `${l} = ${map[l]}`).join(", ")}, ¿cómo se escribe la palabra ${word}?`,
    ...withOptions(rng, answer, shuffle(rng, wrong)),
    explicacion: `Se sustituye cada letra de la clave por su número y el resto se deja igual: ${answer}.`,
  };
}

function wordValue(rng) {
  const values = shuffle(rng, [-3, -2, -1, 1, 2, 3, 4]).slice(0, 4);
  const [upperVowel, lowerVowel, upperCons, lowerCons] = values;
  const base = pick(rng, CODE_WORDS.filter((w) => w.length <= 9));
  let word = [...base.toLowerCase()].map((c) => (rng() < 0.35 ? c.toUpperCase() : c)).join("");
  word = word[0].toUpperCase() + word.slice(1);
  const value = (c) => {
    const upper = c === c.toUpperCase();
    const vowel = VOWELS.has(c.toUpperCase());
    if (vowel) return upper ? upperVowel : lowerVowel;
    return upper ? upperCons : lowerCons;
  };
  const answer = [...word].reduce((sum, c) => sum + value(c), 0);
  // Typical slip: swapping the values of capital and small consonants.
  const swapped = [...word].reduce((sum, c) => sum + (VOWELS.has(c.toUpperCase()) ? value(c)
    : (c === c.toUpperCase() ? lowerCons : upperCons)), 0);
  const choices = numericChoices(answer, [swapped, answer + upperVowel, answer - lowerCons], (x) => num(x));
  const sign = (x) => (x < 0 ? `−${-x}` : `${x}`);
  return {
    enunciado: `Las vocales mayúsculas valen ${sign(upperVowel)}; las minúsculas, ${sign(lowerVowel)}; las consonantes mayúsculas, ${sign(upperCons)}, y las minúsculas, ${sign(lowerCons)}. ¿Cuánto vale «${word}»?`,
    ...withOptions(rng, choices.correct, preferMistakes(rng, choices)),
    explicacion: `${[...word].map((c) => `${c} (${sign(value(c))})`).join(" + ")} = ${num(answer)}.`,
  };
}

export function coding(rng) {
  return pick(rng, [binaryCode, substitution, wordValue])(rng);
}

// Words sharing a beginning, so the order depends on later letters, tildes and Ñ.
const WORD_GROUPS = [
  ["Carácter", "Cárcel", "Cartel", "Carta", "Cartón", "Carbón", "Cardo", "Carro", "Carril"],
  ["Óbice", "Obeso", "Obispo", "Objeto", "Oblea", "Obra", "Obrero", "Obtuso"],
  ["Pasta", "Pastel", "Pastor", "Pasillo", "Paso", "Pasión", "Pasaje", "Pase"],
  ["Mano", "Manta", "Mantel", "Manzana", "Maña", "Mañana", "Manual", "Mansión"],
  ["Cana", "Caña", "Canal", "Cañón", "Canto", "Cantar", "Cañada", "Canoa"],
  ["Látigo", "Latín", "Latitud", "Lata", "Lateral", "Latón", "Latido"],
  ["Corte", "Cortesía", "Corteza", "Cortina", "Cortejo", "Cortijo", "Corto"],
  ["Libro", "Librería", "Librero", "Libreta", "Libre", "Libra", "Libranza"],
  ["Sol", "Solar", "Soldado", "Soledad", "Solera", "Soltar", "Solapa", "Solución"],
  ["Peña", "Penal", "Pena", "Penalti", "Peñasco", "Pendiente", "Péndulo", "Peón"],
];

export function ordering(rng) {
  const words = shuffle(rng, pick(rng, WORD_GROUPS)).slice(0, 5);
  const sorted = words.slice().sort(collator.compare);
  const show = (list) => list.join(" – ");
  const wrong = [];
  for (const i of shuffle(rng, [0, 1, 2, 3])) {
    const w = sorted.slice();
    [w[i], w[i + 1]] = [w[i + 1], w[i]];
    wrong.push(show(w));
  }
  // Ordering the Ñ as an N is the usual mistake.
  const asN = words.slice().sort((a, b) => collator.compare(a.replace(/ñ/g, "n"), b.replace(/ñ/g, "n")));
  if (show(asN) !== show(sorted)) wrong.unshift(show(asN));
  return {
    enunciado: "¿Cuál de las siguientes series está ordenada alfabéticamente?",
    ...withOptions(rng, show(sorted), wrong),
    explicacion: `El orden correcto es ${show(sorted)}. Las tildes no cambian el orden y la ñ va después de la n.`,
  };
}

const FILE_SURNAMES = ["Álvarez", "Alonso", "Barreiro", "Blanco", "Castro", "Casal", "Díaz", "Domínguez",
  "Fernández", "Ferreiro", "Gómez", "González", "Iglesias", "López", "Lorenzo", "Martínez", "Méndez",
  "Núñez", "Nieto", "Otero", "Pérez", "Pereira", "Rey", "Rodríguez", "Romero", "Sánchez", "Seoane",
  "Vázquez", "Varela"];
const FILE_NAMES = ["Ana", "Carlos", "Elena", "Henry", "Isabel", "Javier", "Lucía", "Manuel", "María",
  "Pablo", "Rosa", "Sergio", "Teresa"];

const byName = (a, b) => collator.compare(a.apellido, b.apellido) || collator.compare(a.nombre, b.nombre);
const label = (p) => `${p.apellido}, ${p.nombre}`;

export function filing(rng) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const surnames = shuffle(rng, FILE_SURNAMES).slice(0, 5);
    const starts = surnames.map((apellido) => ({ apellido, nombre: pick(rng, FILE_NAMES) })).sort(byName);
    const target = rng() < 0.4
      ? { apellido: pick(rng, starts).apellido, nombre: pick(rng, FILE_NAMES) }
      : { apellido: pick(rng, FILE_SURNAMES), nombre: pick(rng, FILE_NAMES) };
    if (byName(target, starts[0]) < 0 || starts.some((s) => byName(s, target) === 0)) continue;
    let drawer = 0;
    starts.forEach((s, i) => { if (byName(s, target) <= 0) drawer = i; });
    const next = starts[drawer + 1];
    const others = [drawer - 1, drawer + 1, drawer + 2, drawer - 2, drawer + 3, drawer - 3]
      .filter((i) => i >= 0 && i < 5).map((i) => `Cajón ${i + 1}`);
    return {
      enunciado: `Un archivador tiene cinco cajones ordenados alfabéticamente por apellido y nombre; cada cajón empieza en el nombre que se indica. ¿En qué cajón se archiva «${label(target)}»?`,
      detalle: starts.map((s, i) => `Cajón ${i + 1}: desde «${label(s)}»`),
      ...withOptions(rng, `Cajón ${drawer + 1}`, others),
      explicacion: next
        ? `«${label(target)}» va después de «${label(starts[drawer])}» y antes de «${label(next)}», así que va en el cajón ${drawer + 1}.`
        : `«${label(target)}» va después de «${label(starts[drawer])}», con la que empieza el último cajón.`,
    };
  }
  throw new Error("No filing question found");
}

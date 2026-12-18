// Numeric psychotechnical questions in the formats of the INAP C2 exams (2018-2025):
// series with the operand inside, series of letters and numbers, equations, word
// problems and incomplete operations. No calculator is allowed in the exam.
import { pick, randInt, shuffle } from "./rng.js";
import { ALPHABET, eur, num, numericChoices, pct, preferMistakes, withOptions } from "./psico-util.js";

const int = (x) => num(x, 0);

function intQuestion(rng, enunciado, answer, mistakes, explicacion, opts = {}) {
  const choices = numericChoices(answer, mistakes, opts.format || int, opts);
  return { enunciado, ...withOptions(rng, choices.correct, preferMistakes(rng, choices)), explicacion };
}

export function series(rng) {
  const kind = pick(rng, ["producto", "producto", "suma", "division", "doble", "diferencias"]);
  const ask = (terms) => `¿Qué número continúa la serie? ${terms.map(int).join(", ")}, …`;
  if (kind === "producto") {
    // 5, 3, 15, 4, 60, 5, ? -> each result is multiplied by the number that follows it.
    const first = randInt(rng, 2, 4);
    const grows = rng() < 0.6;
    let value = randInt(rng, 2, 7);
    const terms = [value];
    let factor = first;
    for (let i = 0; i < 2; i += 1) {
      terms.push(factor, value * factor);
      value *= factor;
      if (grows) factor += 1;
    }
    terms.push(factor);
    const answer = value * factor;
    const rule = grows
      ? `Cada resultado se multiplica por el número que le sigue, que aumenta de uno en uno (${first}, ${first + 1}, ${first + 2}).`
      : `Cada resultado se multiplica por ${first}, el número que aparece intercalado.`;
    return intQuestion(rng, ask(terms), answer, [value + factor, value * (factor + 1), value * (factor - 1)],
      `${rule} ${int(value)} × ${factor} = ${int(answer)}.`, { step: factor });
  }
  if (kind === "suma") {
    // 32, −3, 29, 5, 34, −2, ? -> each result is added to the number that follows it.
    let value = randInt(rng, 12, 60);
    const terms = [value];
    const addends = [];
    for (let i = 0; i < 3; i += 1) {
      let a = 0;
      while (a === 0) a = randInt(rng, -9, 9);
      addends.push(a);
    }
    terms.push(addends[0], value + addends[0], addends[1], value + addends[0] + addends[1], addends[2]);
    value += addends[0] + addends[1];
    const answer = value + addends[2];
    return intQuestion(rng, ask(terms), answer, [value - addends[2], answer + 1, answer - 1, addends[2]],
      `Cada resultado se suma al número que le sigue: ${int(value)} + (${int(addends[2])}) = ${int(answer)}.`);
  }
  if (kind === "division") {
    // 384, 96, 24, ? -> each term is the previous one divided by the same number.
    const last = randInt(rng, 2, 9);
    const r = randInt(rng, 2, 4);
    const count = r === 2 ? 5 : 4;
    const terms = Array.from({ length: count }, (_, i) => last * r ** (count - i));
    return intQuestion(rng, ask(terms), last, [last * r, last + r, last - 1, last + 1],
      `Cada término es el anterior dividido entre ${r}: ${int(last * r)} : ${r} = ${last}.`, { min: 1 });
  }
  if (kind === "doble") {
    const add = randInt(rng, 1, 5);
    const terms = [randInt(rng, 1, 6)];
    for (let i = 0; i < 4; i += 1) terms.push(terms[i] * 2 + add);
    const answer = terms[4] * 2 + add;
    return intQuestion(rng, ask(terms), answer, [terms[4] * 2, answer + add, terms[4] + 2 * add],
      `Cada término es el doble del anterior más ${add}: ${int(terms[4])} × 2 + ${add} = ${int(answer)}.`, { min: 1 });
  }
  const start = randInt(rng, 1, 30);
  const d0 = randInt(rng, 1, 5);
  const inc = randInt(rng, 1, 4);
  const terms = [start];
  for (let i = 0; i < 5; i += 1) terms.push(terms[i] + d0 + i * inc);
  const answer = terms.pop();
  const lastGap = d0 + 4 * inc;
  return intQuestion(rng, ask(terms), answer, [answer - inc, answer + inc, terms[4] + d0],
    `Las diferencias entre términos crecen de ${inc} en ${inc}: la siguiente es ${lastGap}, y ${int(terms[4])} + ${lastGap} = ${int(answer)}.`,
    { min: 1 });
}

const NO_ENYE = ALPHABET.replace("Ñ", "");

/** B, 3, F, 4, K, 5, ? -> each number says how many letters are skipped (Ñ counts). */
export function mixedSeries(rng) {
  const step = pick(rng, [1, 1, 0, -1]);
  const first = step < 0 ? randInt(rng, 3, 4) : randInt(rng, 1, 4);
  const gaps = [first, first + step, first + 2 * step];
  const idx = [randInt(rng, 0, 8)];
  for (const g of gaps) idx.push(idx[idx.length - 1] + g + 1);
  const letters = idx.map((i) => ALPHABET[i]);
  const answer = letters[3];
  const shown = [letters[0], gaps[0], letters[1], gaps[1], letters[2], gaps[2]];
  const wrong = [-1, 1, 2, -2, -3, 3, -4].map((d) => idx[3] + d)
    .filter((i) => i >= 0 && i < ALPHABET.length).map((i) => ALPHABET[i]);
  // Forgetting the Ñ gives a typical wrong answer when the jump crosses it.
  const fromNoEnye = NO_ENYE.indexOf(letters[2]) + gaps[2] + 1;
  if (letters[2] !== "Ñ" && fromNoEnye < NO_ENYE.length) wrong.unshift(NO_ENYE[fromNoEnye]);
  const skipped = ALPHABET.slice(idx[2] + 1, idx[3]).split("").join(", ");
  return {
    enunciado: `¿Qué letra continúa la serie? ${shown.join(", ")}, …`,
    ...withOptions(rng, answer, wrong),
    explicacion: `Cada número indica cuántas letras se saltan (el abecedario incluye la Ñ): tras ${letters[2]} se saltan ${gaps[2]} (${skipped}) y sigue ${answer}.`,
  };
}

function gcd(a, b) {
  return b ? gcd(b, a % b) : Math.abs(a);
}

/** Smallest number of decimals (up to 3) that writes p/q exactly, or null. */
function exactDecimals(p, q) {
  for (let d = 0; d <= 3; d += 1) {
    if ((p * 10 ** d) % q === 0) return d;
  }
  return null;
}

function term(coef, withX = true) {
  if (!withX) return int(coef);
  if (coef === 1) return "x";
  if (coef === -1) return "−x";
  return `${int(coef)}x`;
}

function signed(value) {
  return value < 0 ? `− ${int(-value)}` : `+ ${int(value)}`;
}

export function equation(rng) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const form = pick(rng, ["parentesis", "lados", "fraccion", "dosParentesis"]);
    let p;
    let q;
    let text;
    let steps;
    let mistakes;
    if (form === "parentesis") {
      // a(bx − c) = dx  ->  (ab − d)x = ac
      const [a, b, c, d] = [randInt(rng, 2, 7), randInt(rng, 2, 6), randInt(rng, 1, 9), randInt(rng, 1, 9)];
      p = a * c;
      q = a * b - d;
      text = `${a}(${term(b)} − ${c}) = ${term(d)}`;
      steps = `${term(a * b)} − ${a * c} = ${term(d)} → ${term(q)} = ${p}`;
      mistakes = [c / q, p / (a * b + d), -p / q, q / p];
    } else if (form === "lados") {
      // ax + b = cx + e  ->  (a − c)x = e − b
      const [a, c] = [randInt(rng, 2, 12), randInt(rng, 1, 11)];
      const [b, e] = [randInt(rng, -20, 20), randInt(rng, -20, 20)];
      p = e - b;
      q = a - c;
      text = `${term(a)} ${signed(b)} = ${term(c)} ${signed(e)}`;
      steps = `${term(a)} − ${term(c)} = ${int(e)} − (${int(b)}) → ${term(q)} = ${int(p)}`;
      mistakes = [(e + b) / q, p / (a + c), -p / q, q / p];
    } else if (form === "fraccion") {
      // x/a + b = c  ->  x = a(c − b)
      const [a, b, c] = [randInt(rng, 2, 9), randInt(rng, 1, 15), randInt(rng, 1, 30)];
      p = a * (c - b);
      q = 1;
      text = `x/${a} + ${b} = ${c}`;
      steps = `x/${a} = ${int(c - b)} → x = ${a} × ${int(c - b)}`;
      mistakes = [(c - b) / a, a * (c + b), a * c - b];
    } else {
      // a(x + b) = c(x − e)  ->  (a − c)x = −ce − ab
      const [a, b, c, e] = [randInt(rng, 2, 9), randInt(rng, 1, 9), randInt(rng, 2, 9), randInt(rng, 1, 9)];
      p = -c * e - a * b;
      q = a - c;
      text = `${a}(x + ${b}) = ${c}(x − ${e})`;
      steps = `${term(a)} + ${a * b} = ${term(c)} − ${c * e} → ${term(q)} = ${int(p)}`;
      mistakes = [(c * e - a * b) / q, (c * e + a * b) / q, p / (a + c)];
    }
    if (q === 0 || p === 0) continue;
    if (q < 0) [p, q] = [-p, -q];
    const g = gcd(p, q);
    [p, q] = [p / g, q / g];
    const exact = exactDecimals(p, q);
    if (exact === null || Math.abs(p / q) > 200) continue;
    const decimals = exact === 0 ? 0 : Math.max(2, exact);
    const answer = p / q;
    const format = (x) => num(x, decimals);
    const choices = numericChoices(answer, mistakes, format, { step: decimals ? 0.25 : 1 });
    return {
      enunciado: `Halle el valor de x: ${text}`,
      ...withOptions(rng, choices.correct, preferMistakes(rng, choices)),
      explicacion: `${text} → ${steps} → x = ${format(answer)}.`,
    };
  }
  throw new Error("No equation with an exact answer");
}

const ITEMS = ["un ordenador", "una impresora", "una silla de oficina", "una destructora de papel",
  "un archivador", "una mesa de reuniones", "un proyector", "una centralita telefónica"];

export function problem(rng) {
  const kind = pick(rng, ["descuento", "subida", "asistencia", "fracciones", "reparto",
    "probabilidad", "capacidad", "inversa"]);
  if (kind === "descuento" || kind === "subida") {
    const price = randInt(rng, 12, 240) + pick(rng, [0, 0, 0.5]);
    const p = pick(rng, [3, 4, 5, 8, 10, 12, 15, 20, 25]);
    const sign = kind === "descuento" ? -1 : 1;
    const answer = price * (1 + (sign * p) / 100);
    const what = pick(rng, ITEMS);
    const enunciado = kind === "descuento"
      ? `El precio de ${what} es de ${eur(price)} y se aplica un descuento del ${p} %. ¿Cuál es el precio final?`
      : `El precio de ${what} es de ${eur(price)} y sube un ${p} %. ¿Cuál es el nuevo precio?`;
    return intQuestion(rng, enunciado, answer,
      [price + sign * p, (price * p) / 100, price * (1 - (sign * p) / 100), price * (1 + (sign * p) / 1000)],
      `${eur(price)} × ${num(1 + (sign * p) / 100, 2)} = ${eur(answer)}.`, { format: (x) => eur(x), step: 0.1, min: 0 });
  }
  if (kind === "asistencia") {
    const n = pick(rng, [20, 25, 40, 50, 60, 75, 80, 120, 150, 200, 250]);
    const unit = 100 / gcd(n, 100);
    const p = unit * randInt(rng, Math.ceil(30 / unit), Math.floor(95 / unit));
    const came = (n * p) / 100;
    const answer = n - came;
    return intQuestion(rng,
      `A una sesión de formación se convoca a ${n} personas y asiste el ${p} %. ¿Cuántas personas faltaron?`,
      answer, [came, n - p, 100 - p], `Asisten ${n} × ${p} / 100 = ${came}; faltan ${n} − ${came} = ${answer}.`, { min: 0 });
  }
  if (kind === "fracciones") {
    const den = pick(rng, [4, 5, 6, 8, 10, 12]);
    const total = den * randInt(rng, 12, 90);
    const a = randInt(rng, 1, den - 2);
    const b = randInt(rng, 1, den - 1 - a);
    const answer = (total * (den - a - b)) / den;
    return intQuestion(rng,
      `En una oficina hay ${int(total)} expedientes. Por la mañana se tramitan ${a}/${den} del total y por la tarde ${b}/${den}. ¿Cuántos quedan por tramitar?`,
      answer, [(total * (a + b)) / den, (total * (den - a)) / den, (total * (den - b)) / den],
      `Se tramitan ${a + b}/${den}; quedan ${den - a - b}/${den} de ${int(total)} = ${int(answer)}.`, { step: total / den, min: 0 });
  }
  if (kind === "reparto") {
    const shares = pick(rng, [[10, 25, 30, 35], [15, 20, 25, 40], [5, 20, 30, 45], [10, 15, 35, 40], [5, 15, 30, 50]]);
    const unit = randInt(rng, 2, 60) * 100;
    const [min, max] = [shares[0], shares[3]];
    const top = max * unit;
    const answer = min * unit;
    return intQuestion(rng,
      `Cuatro socios aportan el ${shares[0]} %, el ${shares[1]} %, el ${shares[2]} % y el ${shares[3]} % del capital de una sociedad. Si el que más aporta ha puesto ${eur(top, 0)}, ¿cuánto ha aportado el que menos?`,
      answer, [(top * min) / 100, shares[1] * unit, 100 * unit - top, answer * 2],
      `Cada 1 % son ${eur(top, 0)} : ${max} = ${eur(unit, 0)}; el ${min} % son ${eur(answer, 0)}.`,
      { format: (x) => eur(x, 0), step: unit, min: 0 });
  }
  if (kind === "probabilidad") {
    const counts = [randInt(rng, 1, 9), randInt(rng, 1, 9), randInt(rng, 1, 9)];
    const colors = ["rojas", "azules", "verdes"];
    const which = randInt(rng, 0, 2);
    const total = counts[0] + counts[1] + counts[2];
    const answer = (100 * counts[which]) / total;
    return intQuestion(rng,
      `En una caja hay ${counts[0]} bolas rojas, ${counts[1]} azules y ${counts[2]} verdes. Si se saca una al azar, ¿qué probabilidad hay de que sea de las ${colors[which]}?`,
      answer, [(100 * counts[which]) / (total - counts[which]), 100 - answer, 100 / total, (100 * counts[which]) / (total + 1)],
      `Casos favorables entre casos posibles: ${counts[which]} / ${total} = ${pct(answer)}.`,
      { format: pct, step: 2.5, min: 0 });
  }
  if (kind === "capacidad") {
    const load = pick(rng, [24, 36, 48, 50, 60, 96, 120]);
    const full = randInt(rng, 8, 60);
    const rest = randInt(rng, 1, load - 1);
    const units = full * load + rest;
    if (rng() < 0.5) {
      return intQuestion(rng,
        `Un almacén tiene ${int(units)} cajas de folios y cada envío lleva ${load} cajas. ¿Cuántos envíos completos pueden hacerse?`,
        full, [full + 1, full - 1, Math.round(units / (load - 1))],
        `${int(units)} : ${load} = ${full} envíos completos (sobran ${rest} cajas).`, { min: 0 });
    }
    return intQuestion(rng,
      `Un almacén tiene ${int(units)} cajas de folios y cada envío lleva ${load} cajas. Tras hacer todos los envíos completos posibles, ¿cuántas cajas sobran?`,
      rest, [load - rest, rest + 1, full], `${int(units)} = ${full} × ${load} + ${rest}; sobran ${rest} cajas.`, { min: 0 });
  }
  // Inverse rule of three: more people, fewer days.
  const [w1, w2] = shuffle(rng, [2, 3, 4, 5, 6, 8, 10, 12]).slice(0, 2);
  const unit = w2 / gcd(w1, w2);
  const d1 = unit * randInt(rng, 1, Math.max(1, Math.floor(30 / unit)));
  const answer = (w1 * d1) / w2;
  return intQuestion(rng,
    `${w1} personas tardan ${d1} días en digitalizar un archivo. Trabajando al mismo ritmo, ¿cuántos días tardarían ${w2} personas?`,
    answer, [(d1 * w2) / w1, d1 + w1 - w2, d1],
    `Es una proporción inversa: ${w1} × ${d1} = ${w1 * d1} días-persona; ${w1 * d1} : ${w2} = ${int(answer)} días.`,
    { min: 1, format: (x) => num(x, Number.isInteger(x) ? 0 : 2) });
}

const OPS = ["+", "−", "×"];

function evaluate(nums, ops) {
  // Multiplications first, then additions and subtractions from left to right.
  const terms = [nums[0]];
  const signs = [];
  ops.forEach((op, i) => {
    if (op === "×") terms[terms.length - 1] *= nums[i + 1];
    else {
      signs.push(op);
      terms.push(nums[i + 1]);
    }
  });
  return signs.reduce((acc, op, i) => (op === "+" ? acc + terms[i + 1] : acc - terms[i + 1]), terms[0]);
}

function allOps(n) {
  if (n === 0) return [[]];
  return allOps(n - 1).flatMap((rest) => OPS.map((op) => [op, ...rest]));
}

function writeOps(nums, ops) {
  return nums.map((n, i) => (i < ops.length ? `${n} ${ops[i]}` : `${n}`)).join(" ");
}

export function operations(rng) {
  if (rng() < 0.65) {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const nums = [randInt(rng, 10, 60), randInt(rng, 2, 40), randInt(rng, 2, 25), randInt(rng, 2, 60)];
      const ops = [pick(rng, OPS), pick(rng, OPS), pick(rng, OPS)];
      const result = evaluate(nums, ops);
      const combos = allOps(3);
      if (combos.filter((c) => evaluate(nums, c) === result).length !== 1) continue;
      const others = shuffle(rng, combos.filter((c) => evaluate(nums, c) !== result))
        .sort((a, b) => a.filter((op, i) => op !== ops[i]).length - b.filter((op, i) => op !== ops[i]).length);
      const show = (c) => c.join("  ");
      return {
        enunciado: `¿Qué signos, en este orden, hacen cierta la igualdad ${nums.join(" __ ")} = ${int(result)}?`,
        ...withOptions(rng, show(ops), others.map(show)),
        explicacion: `${writeOps(nums, ops)} = ${int(result)}${ops.includes("×") ? " (primero se multiplica)" : ""}.`,
      };
    }
  }
  // ¿Qué tres números cumplen __ × __ − __ = R?
  const [a, b] = [randInt(rng, 3, 12), randInt(rng, 3, 12)];
  const c = randInt(rng, 1, a * b - 1);
  const result = a * b - c;
  const wrong = [];
  for (const [x, y, z] of shuffle(rng, [[a, b + 1, c], [a + 1, b, c], [a, b, c + 1], [a, b - 1, c],
    [b, a, c + a], [a - 1, b, c], [a, b, c - 1], [a + 1, b + 1, c]])) {
    if (x > 0 && y > 0 && z > 0 && x * y - z !== result) wrong.push(`${x}, ${y} y ${z}`);
  }
  return {
    enunciado: `¿Qué tres números, en este orden, cumplen __ × __ − __ = ${int(result)}?`,
    ...withOptions(rng, `${a}, ${b} y ${c}`, wrong),
    explicacion: `${a} × ${b} − ${c} = ${a * b} − ${c} = ${int(result)}.`,
  };
}

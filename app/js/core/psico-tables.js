// Table interpretation, the largest psychotechnical block of the INAP C2 exams:
// a table of about ten rows and six questions on it. Every question of a table is
// rebuilt from the same seed, so the six items of a block share the table.
import { makeRng, pick, randInt, shuffle } from "./rng.js";
import { eur, num, numericChoices, pct, preferMistakes, withOptions } from "./psico-util.js";

export const TABLE_QUESTIONS = 6;

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const mean = (xs) => sum(xs) / xs.length;
const cents = (x) => Math.round(x * 100);
const int = (x) => num(x, 0);
const dec = (x) => num(x, 2);

/** Each value at least twice, the rest at random, in random order. */
function assign(rng, values, n) {
  const extra = Array.from({ length: Math.max(0, n - 2 * values.length) }, () => pick(rng, values));
  return shuffle(rng, [...values, ...values, ...extra]).slice(0, n);
}

/** Entries sorted from the highest value (or the lowest), or null if the first two tie. */
function ranked(entries, lowest = false) {
  const sorted = entries.slice().sort((a, b) => (lowest ? -1 : 1) * (cents(b[1]) - cents(a[1])));
  return cents(sorted[0][1]) === cents(sorted[1][1]) ? null : sorted;
}

function numeric(enunciado, answer, mistakes, format, explicacion, opts = {}) {
  const choices = numericChoices(answer, mistakes, format, opts);
  return { enunciado, correct: choices.correct, distractors: choices.distractors, explicacion };
}

function category(enunciado, sorted, explicacion) {
  if (!sorted) return null;
  return { enunciado, correct: sorted[0][0], distractors: sorted.slice(1, 4).map((e) => e[0]), explicacion };
}

/** A year (or value) close to `near` that no row has, so "before" and "after" are clear. */
function freeValue(taken, near, step = -1) {
  let v = near;
  while (taken.has(v)) v += step;
  return v;
}

const BOOKS = ["Atlas del litoral", "Manual de archivo", "Cuentos de invierno", "Historia del puerto",
  "Guía de redacción", "Cocina de mercado", "Poemas del norte", "El último faro", "Mapas antiguos",
  "Ciencia cotidiana", "Arte románico", "Rutas a pie", "La ría dormida", "Cartas al mar",
  "Economía básica", "Jardines urbanos", "El reloj de arena", "Viaje al sur", "Diccionario breve",
  "La casa de piedra"];
const PUBLISHERS = ["Aurora", "Brisa", "Cénit", "Delta", "Estela", "Faro"];
const CITIES = ["Madrid", "Barcelona", "Sevilla", "Valencia", "Bilbao", "Zaragoza"];

const library = {
  build(rng) {
    const pubs = shuffle(rng, PUBLISHERS).slice(0, 4);
    const cities = shuffle(rng, CITIES).slice(0, 4);
    const pubOf = assign(rng, pubs, 10);
    const cityOf = assign(rng, cities, 10);
    const rows = shuffle(rng, BOOKS).slice(0, 10).map((titulo, i) => {
      const ejemplares = randInt(rng, 4, 24);
      return { titulo, editorial: pubOf[i], ciudad: cityOf[i], anio: randInt(rng, 1988, 2023),
        ejemplares, prestados: randInt(rng, 0, ejemplares) };
    });
    return {
      rows, pubs, cities,
      tabla: {
        titulo: "Fondos de una biblioteca",
        columnas: ["Título", "Editorial", "Ciudad de edición", "Año", "Ejemplares", "Prestados"],
        numericas: [false, false, false, true, true, true],
        filas: rows.map((r) => [r.titulo, r.editorial, r.ciudad, String(r.anio), int(r.ejemplares), int(r.prestados)]),
      },
    };
  },
  questions: [
    (t) => {
      const totals = t.pubs.map((p) => [p, sum(t.rows.filter((r) => r.editorial === p).map((r) => r.ejemplares - r.prestados))]);
      return category("¿Qué editorial tiene más ejemplares disponibles (no prestados) en total?", ranked(totals),
        `Ejemplares disponibles por editorial: ${totals.map(([p, v]) => `${p}, ${v}`).join("; ")}.`);
    },
    (t, rng) => {
      const p = pick(rng, t.pubs);
      const loans = t.rows.filter((r) => r.editorial === p).map((r) => r.prestados);
      const n = loans.length;
      const other = t.rows.filter((r) => r.editorial !== p).map((r) => r.prestados);
      return numeric(`¿Cuál es la media de ejemplares prestados de los títulos de la editorial ${p}?`,
        mean(loans), [sum(loans) / (n + 1), sum(loans) / (n - 1), mean(other)], dec,
        `(${loans.join(" + ")}) / ${n} = ${dec(mean(loans))}.`, { step: 0.5, min: 0 });
    },
    (t, rng) => {
      const c = pick(rng, t.cities);
      const inCity = t.rows.filter((r) => r.ciudad === c);
      const part = sum(inCity.map((r) => r.ejemplares));
      const total = sum(t.rows.map((r) => r.ejemplares));
      const v = (100 * part) / total;
      return numeric(`¿Qué porcentaje del total de ejemplares corresponde a los títulos editados en ${c}?`, v,
        [(100 * part) / (total - part), (100 * inCity.length) / t.rows.length], pct,
        `${part} / ${total} × 100 = ${pct(v)}.`, { step: 1.5, min: 0 });
    },
    (t, rng) => {
      const r0 = pick(rng, t.rows);
      const year = freeValue(new Set(t.rows.map((r) => r.anio)), r0.anio - randInt(rng, 1, 6));
      const copies = Math.max(1, r0.ejemplares - randInt(rng, 1, 5));
      const inCity = t.rows.filter((r) => r.ciudad === r0.ciudad);
      const two = inCity.filter((r) => r.anio > year);
      const match = two.filter((r) => r.ejemplares > copies);
      return numeric(`¿Cuántos títulos editados en ${r0.ciudad} son posteriores a ${year} y tienen más de ${copies} ejemplares?`,
        match.length, [two.length, inCity.length, match.length + 1], int,
        `Cumplen las tres condiciones: ${match.map((r) => r.titulo).join(", ")}.`, { min: 0 });
    },
    (t) => {
      const shares = t.rows.map((r) => [r.titulo, (100 * r.prestados) / r.ejemplares, r]);
      const sorted = ranked(shares);
      if (!sorted) return null;
      const [a, b] = [sorted[0][2], sorted[1][2]];
      return category("¿Qué título tiene prestada una mayor proporción de sus ejemplares?", sorted,
        `${a.titulo}: ${a.prestados} de ${a.ejemplares} (${pct(sorted[0][1])}); le sigue ${b.titulo}, ${b.prestados} de ${b.ejemplares} (${pct(sorted[1][1])}).`);
    },
    (t, rng) => {
      const years = t.rows.map((r) => r.anio).sort((a, b) => a - b);
      const year = freeValue(new Set(years), years[randInt(rng, 3, 6)] + 1, 1);
      const before = t.rows.filter((r) => r.anio < year);
      const after = t.rows.filter((r) => r.anio > year);
      const free = (rows) => sum(rows.map((r) => r.ejemplares - r.prestados));
      return numeric(`¿Cuántos ejemplares quedan disponibles, en total, de los títulos anteriores a ${year}?`, free(before),
        [sum(before.map((r) => r.prestados)), sum(before.map((r) => r.ejemplares)), free(after)], int,
        `Ejemplares menos prestados de ${before.map((r) => r.titulo).join(", ")}: ${free(before)}.`, { min: 0 });
    },
    (t, rng) => {
      const p = pick(rng, t.pubs);
      const rows = t.rows.filter((r) => r.editorial === p);
      const loans = sum(rows.map((r) => r.prestados));
      return numeric(`¿Cuántos ejemplares de la editorial ${p} están prestados?`, loans,
        [sum(rows.map((r) => r.ejemplares)), sum(rows.map((r) => r.ejemplares - r.prestados))], int,
        `${rows.map((r) => r.prestados).join(" + ")} = ${loans}.`, { min: 0 });
    },
    (t) => {
      const totals = t.cities.map((c) => [c, sum(t.rows.filter((r) => r.ciudad === c).map((r) => r.prestados))]);
      return category("¿De los títulos editados en qué ciudad hay menos ejemplares prestados?", ranked(totals, true),
        `Prestados por ciudad de edición: ${totals.map(([c, v]) => `${c}, ${v}`).join("; ")}.`);
    },
  ],
};

const PEOPLE = ["Ana", "Luis", "Marta", "Pablo", "Lucía", "Javier", "Elena", "Sergio"];
const DESTINATIONS = ["Lugo", "Ourense", "León", "Oviedo", "Vigo", "Burgos", "Valladolid", "Santander"];

const trips = {
  build(rng) {
    const people = shuffle(rng, PEOPLE).slice(0, 5);
    const dests = shuffle(rng, DESTINATIONS).slice(0, 4);
    let personOf;
    let destOf;
    for (let tries = 0; tries < 50; tries += 1) {
      personOf = assign(rng, people, 10);
      destOf = assign(rng, dests, 10);
      const pairs = new Set(personOf.map((p, i) => `${p}>${destOf[i]}`));
      if (pairs.size === 10) break;
    }
    const rows = personOf.map((persona, i) => ({ persona, destino: destOf[i], km: randInt(rng, 6, 62) * 10,
      peajes: randInt(rng, 0, 45) + pick(rng, [0, 0.5]), dietas: randInt(rng, 4, 30) * 5 }));
    return {
      rows, people, dests,
      tabla: {
        titulo: "Desplazamientos en comisión de servicio",
        columnas: ["Funcionario", "Destino", "Km", "Peajes (€)", "Dietas (€)"],
        numericas: [false, false, true, true, true],
        filas: rows.map((r) => [r.persona, r.destino, int(r.km), dec(r.peajes), dec(r.dietas)]),
      },
    };
  },
  questions: [
    (t) => {
      const totals = t.people.map((p) => [p, sum(t.rows.filter((r) => r.persona === p).map((r) => r.km))]);
      return category("¿Qué funcionario ha recorrido más kilómetros en total?", ranked(totals),
        `Kilómetros por funcionario: ${totals.map(([p, v]) => `${p}, ${int(v)}`).join("; ")}.`);
    },
    (t, rng) => {
      const d = pick(rng, t.dests);
      const km = t.rows.filter((r) => r.destino === d).map((r) => r.km);
      return numeric(`¿Cuál es la media de kilómetros de los desplazamientos a ${d}?`, mean(km),
        [sum(km) / (km.length + 1), mean(t.rows.map((r) => r.km))], dec,
        `(${km.map(int).join(" + ")}) / ${km.length} = ${dec(mean(km))}.`, { step: 7.5, min: 0 });
    },
    (t, rng) => {
      const p = pick(rng, t.people);
      const part = sum(t.rows.filter((r) => r.persona === p).map((r) => r.dietas));
      const total = sum(t.rows.map((r) => r.dietas));
      const v = (100 * part) / total;
      return numeric(`¿Qué porcentaje del total de dietas corresponde a ${p}?`, v,
        [(100 * part) / (total - part), 100 / t.people.length], pct,
        `${dec(part)} / ${dec(total)} × 100 = ${pct(v)}.`, { step: 1.5, min: 0 });
    },
    (t, rng) => {
      const r0 = pick(rng, t.rows);
      const km = Math.max(5, r0.km - randInt(rng, 1, 9) * 10 - 5);
      const tolls = Math.floor(r0.peajes) + randInt(rng, 1, 6);
      const far = t.rows.filter((r) => r.km > km);
      const match = far.filter((r) => r.peajes < tolls);
      return numeric(`¿En cuántos desplazamientos se recorrieron más de ${int(km)} km y se pagaron menos de ${tolls} € de peajes?`,
        match.length, [far.length, match.length + 1, match.length - 1], int,
        `Cumplen las dos condiciones los de ${match.map((r) => `${r.persona} a ${r.destino}`).join(", ")}.`, { min: 0 });
    },
    (t, rng) => {
      const options = t.rows.filter((r) => r.peajes > 0);
      if (!options.length) return null;
      const r = pick(rng, options);
      const v = (100 * r.peajes) / r.km;
      return numeric(`En el desplazamiento de ${r.persona} a ${r.destino}, ¿cuántos euros de peaje se pagaron por cada 100 km?`,
        v, [(10 * r.peajes) / r.km, (100 * (r.peajes + r.dietas)) / r.km, (100 * r.peajes) / (r.km + 100)], (x) => eur(x),
        `${dec(r.peajes)} € / ${int(r.km)} km × 100 = ${eur(v)}.`, { step: 0.35, min: 0 });
    },
    (t, rng) => {
      const d = pick(rng, t.dests);
      const rows = t.rows.filter((r) => r.destino === d);
      const v = sum(rows.map((r) => r.peajes));
      return numeric(`¿Cuánto suman los peajes de los desplazamientos a ${d}?`, v,
        [sum(rows.map((r) => r.dietas)), v - rows[0].peajes, v + 10], (x) => eur(x),
        `${rows.map((r) => dec(r.peajes)).join(" + ")} = ${eur(v)}.`, { step: 2.5, min: 0 });
    },
    (t) => {
      const totals = t.dests.map((d) => [d, sum(t.rows.filter((r) => r.destino === d).map((r) => r.dietas))]);
      return category("¿A qué destino corresponde un mayor gasto total en dietas?", ranked(totals),
        `Dietas por destino: ${totals.map(([d, v]) => `${d}, ${eur(v)}`).join("; ")}.`);
    },
  ],
};

const OFFICES = ["Centro", "Norte", "Sur", "Puerto", "Estación", "Ensanche", "Universidad", "Mercado",
  "Alameda", "Ribera", "Castillo", "Plaza Mayor"];
const PROVINCES = ["A Coruña", "Lugo", "Ourense", "Pontevedra"];

const offices = {
  build(rng) {
    const provinceOf = assign(rng, PROVINCES, 10);
    const rows = shuffle(rng, OFFICES).slice(0, 10).map((oficina, i) => {
      const solicitudes = randInt(rng, 80, 600);
      return { oficina, provincia: provinceOf[i], solicitudes,
        resueltas: randInt(rng, Math.ceil(solicitudes / 2), solicitudes), personal: randInt(rng, 2, 9) };
    });
    return {
      rows, provinces: PROVINCES,
      tabla: {
        titulo: "Solicitudes atendidas por oficina",
        columnas: ["Oficina", "Provincia", "Solicitudes", "Resueltas", "Personal"],
        numericas: [false, false, true, true, true],
        filas: rows.map((r) => [r.oficina, r.provincia, int(r.solicitudes), int(r.resueltas), int(r.personal)]),
      },
    };
  },
  questions: [
    (t) => {
      const totals = t.provinces.map((p) => [p, sum(t.rows.filter((r) => r.provincia === p).map((r) => r.solicitudes - r.resueltas))]);
      return category("¿En qué provincia quedan más solicitudes sin resolver?", ranked(totals),
        `Solicitudes sin resolver por provincia: ${totals.map(([p, v]) => `${p}, ${int(v)}`).join("; ")}.`);
    },
    (t, rng) => {
      const p = pick(rng, t.provinces);
      const vals = t.rows.filter((r) => r.provincia === p).map((r) => r.solicitudes);
      return numeric(`¿Cuál es la media de solicitudes por oficina en la provincia de ${p}?`, mean(vals),
        [sum(vals) / (vals.length + 1), mean(t.rows.map((r) => r.solicitudes))], dec,
        `(${vals.map(int).join(" + ")}) / ${vals.length} = ${dec(mean(vals))}.`, { step: 6.5, min: 0 });
    },
    (t, rng) => {
      const r = pick(rng, t.rows);
      const v = (100 * r.resueltas) / r.solicitudes;
      return numeric(`¿Qué porcentaje de sus solicitudes ha resuelto la oficina ${r.oficina}?`, v,
        [100 - v, (100 * r.resueltas) / (r.solicitudes + r.resueltas), (100 * r.resueltas) / sum(t.rows.map((x) => x.resueltas))], pct,
        `${int(r.resueltas)} / ${int(r.solicitudes)} × 100 = ${pct(v)}.`, { step: 1.5, min: 0 });
    },
    (t, rng) => {
      const r0 = pick(rng, t.rows);
      const staff = Math.max(1, r0.personal - randInt(rng, 1, 2));
      const solved = freeValue(new Set(t.rows.map((r) => r.resueltas)), r0.resueltas - randInt(rng, 1, 40));
      const big = t.rows.filter((r) => r.personal > staff);
      const match = big.filter((r) => r.resueltas > solved);
      return numeric(`¿Cuántas oficinas tienen más de ${staff} personas y han resuelto más de ${int(solved)} solicitudes?`,
        match.length, [big.length, match.length + 1, match.length - 1], int,
        `Cumplen las dos condiciones: ${match.map((r) => r.oficina).join(", ")}.`, { min: 0 });
    },
    (t) => {
      const ratios = t.rows.map((r) => [r.oficina, r.resueltas / r.personal, r]);
      const sorted = ranked(ratios);
      if (!sorted) return null;
      const [a, b] = [sorted[0][2], sorted[1][2]];
      return category("¿Qué oficina ha resuelto más solicitudes por persona?", sorted,
        `${a.oficina}: ${int(a.resueltas)} / ${a.personal} = ${dec(sorted[0][1])}; le sigue ${b.oficina}, con ${dec(sorted[1][1])}.`);
    },
    (t, rng) => {
      const p = pick(rng, t.provinces);
      const rows = t.rows.filter((r) => r.provincia === p);
      const v = sum(rows.map((r) => r.solicitudes - r.resueltas));
      return numeric(`¿Cuántas solicitudes quedan sin resolver, en total, en la provincia de ${p}?`, v,
        [sum(rows.map((r) => r.resueltas)), sum(rows.map((r) => r.solicitudes))], int,
        `${rows.map((r) => `(${int(r.solicitudes)} − ${int(r.resueltas)})`).join(" + ")} = ${int(v)}.`, { step: 5, min: 0 });
    },
    (t, rng) => {
      const p = pick(rng, t.provinces);
      const part = sum(t.rows.filter((r) => r.provincia === p).map((r) => r.solicitudes));
      const total = sum(t.rows.map((r) => r.solicitudes));
      const v = (100 * part) / total;
      return numeric(`¿Qué porcentaje del total de solicitudes se presentó en la provincia de ${p}?`, v,
        [(100 * part) / (total - part), 25], pct, `${int(part)} / ${int(total)} × 100 = ${pct(v)}.`, { step: 1.5, min: 0 });
    },
  ],
};

const THEMES = [library, trips, offices];

/** Question `ref` (0 to 5) of the table built from `seed`. */
export function tableQuestion(seed, ref) {
  const rng = makeRng(seed);
  const theme = pick(rng, THEMES);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const t = theme.build(rng);
    const specs = [];
    for (const question of shuffle(rng, theme.questions)) {
      const spec = question(t, rng);
      if (spec && spec.distractors.length >= 3) specs.push(spec);
      if (specs.length === TABLE_QUESTIONS) break;
    }
    if (specs.length < TABLE_QUESTIONS) continue;
    const spec = specs[ref % TABLE_QUESTIONS];
    const optionRng = makeRng((seed ^ Math.imul(ref + 1, 0x9e3779b1)) >>> 0);
    return {
      ref,
      tabla: t.tabla,
      enunciado: `Según la tabla (pregunta ${(ref % TABLE_QUESTIONS) + 1} de ${TABLE_QUESTIONS}): ${spec.enunciado}`,
      ...withOptions(optionRng, spec.correct, preferMistakes(optionRng, spec)),
      explicacion: spec.explicacion,
    };
  }
  throw new Error("No table found");
}

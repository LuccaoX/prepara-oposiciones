// The real exam maps the commission's (unknown in advance) minimum to 25 and the
// maximum to 50; a linear 0..max scale of the net score is the closest estimate.
export function scoreExam(parts, items, answers, penalty) {
  const results = parts.map((part) => {
    let right = 0;
    let wrong = 0;
    let blank = 0;
    for (let i = part.from; i < part.to; i += 1) {
      const chosen = answers[i];
      if (chosen === undefined || chosen === null) blank += 1;
      else if (chosen === items[i].correct) right += 1;
      else wrong += 1;
    }
    const n = part.to - part.from;
    const net = right - wrong * penalty;
    const nota = n > 0 ? (Math.max(0, net) / n) * part.max : 0;
    return {
      id: part.id,
      nombre: part.nombre,
      n,
      right,
      wrong,
      blank,
      net: round2(net),
      nota: round2(nota),
      max: part.max,
      minimo: part.minimo,
      passed: nota >= part.minimo,
    };
  });
  const total = round2(results.reduce((sum, r) => sum + r.nota, 0));
  const max = results.reduce((sum, r) => sum + r.max, 0);
  return { parts: results, total, max, passed: results.every((r) => r.passed) };
}

export function round2(x) {
  return Math.round(x * 100) / 100;
}

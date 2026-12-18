// A test corrected question by question, where a skipped question comes back when the
// first pass ends. Tests saved before skipping existed have no `skipped` or `frontier`.

export function skippedLeft(t) {
  return (t.skipped || []).filter((i) => t.answers[i] === undefined);
}

export function pendingSkipped(t) {
  return skippedLeft(t).filter((i) => i !== t.index);
}

export function frontier(t) {
  return Math.max(t.frontier ?? 0, t.index);
}

/** `{ go: index }`, `{ more: true }` (endless: fetch a question) or `{ finish: true }`. */
export function nextStep(t) {
  const pending = pendingSkipped(t);
  const front = frontier(t);
  if (t.index < front && pending.length) return { go: pending[0] };
  if (t.endless) return { more: true };
  if (front < t.items.length - 1) return { go: front + 1 };
  if (pending.length) return { go: pending[0] };
  return { finish: true };
}

export function canSkip(t) {
  return t.answers[t.index] === undefined && !nextStep(t).finish;
}

export function skipCurrent(t) {
  return [...(t.skipped || []).filter((i) => i !== t.index), t.index];
}

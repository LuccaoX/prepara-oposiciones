// Leitner boxes: right answer -> next box, wrong answer -> box 1.
export const INTERVAL_DAYS = [1, 3, 7, 14, 30];
export const MASTERED_BOX = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export function recordAnswer(stat, correct, now) {
  const prev = stat || { box: 0, right: 0, wrong: 0 };
  const box = correct ? Math.min((prev.box || 0) + 1, INTERVAL_DAYS.length) : 1;
  return {
    box,
    right: (prev.right || 0) + (correct ? 1 : 0),
    wrong: (prev.wrong || 0) + (correct ? 0 : 1),
    lastAt: now,
    dueAt: now + INTERVAL_DAYS[box - 1] * DAY_MS,
    updatedAt: now,
  };
}

export function isDue(stat, now) {
  if (!stat || !stat.box) return true;
  return (stat.dueAt || 0) <= now;
}

export function isMastered(stat) {
  return Boolean(stat && stat.box >= MASTERED_BOX);
}

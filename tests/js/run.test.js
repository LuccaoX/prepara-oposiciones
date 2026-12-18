import assert from "node:assert/strict";
import { test } from "node:test";

import { canSkip, nextStep, pendingSkipped, skipCurrent, skippedLeft } from "../../app/js/core/run.js";

const run = (extra) => ({ items: ["a", "b", "c"], index: 0, answers: {}, endless: false, ...extra });

test("without skipping, the test goes in order and finishes after the last question", () => {
  assert.deepEqual(nextStep(run({ index: 0, answers: { 0: 1 } })), { go: 1 });
  assert.deepEqual(nextStep(run({ index: 2, frontier: 2, answers: { 0: 1, 1: 0, 2: 3 } })),
    { finish: true });
});

test("a skipped question comes back after the last one, then the test finishes", () => {
  const t = run({ index: 0 });
  assert.equal(canSkip(t), true);
  t.skipped = skipCurrent(t);
  assert.deepEqual(nextStep(t), { go: 1 });

  Object.assign(t, { index: 2, frontier: 2, answers: { 1: 0, 2: 1 } });
  assert.deepEqual(skippedLeft(t), [0]);
  assert.deepEqual(nextStep(t), { go: 0 });

  Object.assign(t, { index: 0, answers: { 0: 2, 1: 0, 2: 1 } });
  assert.deepEqual(nextStep(t), { finish: true });
  assert.deepEqual(skippedLeft(t), []);
});

test("skipped questions come back in the order they were skipped; skipping again sends one to the end", () => {
  const t = run({ items: ["a", "b", "c", "d"], index: 3, frontier: 3, skipped: [0, 2],
    answers: { 1: 0, 3: 1 } });
  assert.deepEqual(nextStep(t), { go: 0 });
  t.index = 0;
  assert.deepEqual(pendingSkipped(t), [2]);
  t.skipped = skipCurrent(t);
  assert.deepEqual(t.skipped, [2, 0]);
  assert.deepEqual(nextStep(t), { go: 2 });
});

test("the last unanswered question cannot be skipped", () => {
  const t = run({ items: ["a", "b"], index: 0, frontier: 1, skipped: [0], answers: { 1: 2 } });
  assert.equal(canSkip(t), false);
  assert.equal(canSkip(run({ index: 1, answers: { 1: 0 } })), false, "already answered");
});

test("going back to a skipped question mid-test resumes the first pass afterwards", () => {
  const t = run({ items: ["a", "b", "c", "d"], index: 0, frontier: 1, skipped: [0],
    answers: { 0: 1, 1: 0 } });
  assert.deepEqual(nextStep(t), { go: 2 });
});

test("an endless test fetches new questions unless skipped ones are being revisited", () => {
  assert.deepEqual(nextStep(run({ endless: true, index: 2, frontier: 2, skipped: [0] })), { more: true });
  const t = run({ endless: true, index: 0, frontier: 2, skipped: [0, 1], answers: { 0: 3, 2: 0 } });
  assert.deepEqual(nextStep(t), { go: 1 });
  assert.equal(canSkip(run({ endless: true, index: 0 })), true);
});

test("tests saved before skipping existed still navigate", () => {
  const old = { items: ["a", "b"], index: 1, answers: { 0: 1, 1: 2 }, endless: false };
  assert.deepEqual(nextStep(old), { finish: true });
  assert.deepEqual(skippedLeft(old), []);
});

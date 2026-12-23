import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShotTracker } from '../src/shot-tracker.js';

const rim = { isManual: true, bbox: { x: 100, y: 100, width: 80, height: 20 } };
const ball = (x, y) => ({ class: 'ball', bbox: { x: x - 10, y: y - 10, width: 20, height: 20 } });

test('twoGate can score a fast two-observation basket and retain Undo and cooldown', () => {
  const tracker = new ShotTracker();
  tracker.setMode('two-gate');
  assert.equal(tracker.update(rim, ball(140, 70)), false);
  assert.equal(tracker.update(rim, ball(140, 155)), true);
  assert.equal(tracker.getScore(), 1);
  assert.equal(tracker.undoLastScore(), true);
  assert.equal(tracker.getScore(), 0);
  assert.equal(tracker.update(rim, ball(140, 155)), false);
});

test('twoGate rejects an exterior graze, a rebound and an expired entry', () => {
  const originalNow = Date.now;
  try {
    for (const points of [
      [[180, 70, 0], [180, 155, 50]],
      [[140, 80, 0], [140, 115, 50], [140, 105, 100], [140, 145, 150]],
      [[140, 80, 0], [140, 115, 50], [140, 145, 2000]],
    ]) {
      const tracker = new ShotTracker();
      tracker.setMode('two-gate');
      for (const [x, y, time] of points) {
        Date.now = () => 10000 + time;
        tracker.update(rim, ball(x, y));
      }
      assert.equal(tracker.getScore(), 0);
    }
  } finally { Date.now = originalNow; }
});

test('changing rules discards a partial trajectory and retains score, Undo and cooldown', () => {
  const tracker = new ShotTracker();
  tracker.update(rim, ball(140, 70));
  tracker.setMode('two-gate');
  assert.equal(tracker.update(rim, ball(140, 155)), false);
  tracker.update(rim, ball(140, 70));
  assert.equal(tracker.update(rim, ball(140, 155)), true);
  const cooldown = tracker.cooldownEndTime;
  tracker.setMode('baseline');
  assert.equal(tracker.getScore(), 1);
  assert.equal(tracker.cooldownEndTime, cooldown);
  assert.equal(tracker.undoLastScore(), true);
  assert.equal(tracker.update(rim, ball(140, 155)), false);
});

test('twoGate uses observed ball crossings rather than the made-class shortcut; Reset clears entry', () => {
  const tracker = new ShotTracker();
  tracker.setMode('two-gate');
  assert.equal(tracker.update(rim, null, ball(140, 115)), false);
  tracker.update(rim, ball(140, 80));
  tracker.update(rim, ball(140, 115));
  tracker.reset();
  assert.equal(tracker.update(rim, ball(140, 155)), false);
  assert.equal(tracker.getScore(), 0);
});

test('twoGate retains the tested two-gate outcomes across inner-edge and missing-frame cases', () => {
  for (const x of [140, 169]) {
    const tracker = new ShotTracker();
    tracker.setMode('two-gate');
    tracker.update(rim, ball(x, 80));
    tracker.update(rim, ball(x, 115));
    tracker.update(rim, null);
    assert.equal(tracker.update(rim, ball(x, 145)), true);
    tracker.clearTrajectory();
    assert.equal(tracker.getScore(), 1);
  }
});

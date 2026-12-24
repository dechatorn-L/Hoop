import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RimLock } from '../src/rim-lock.js';
import { ShotTracker } from '../src/shot-tracker.js';
import { isBall, isMade, isRim } from '../src/detections.js';

const rim = { isManual: true, bbox: { x: 100, y: 100, width: 80, height: 20 } };
const ball = (x, y) => ({ class: 'ball', bbox: { x: x - 10, y: y - 10, width: 20, height: 20 } });

test('class names of custom models: "basketball" before another word does not make it a ball', () => {
  const kind = name => [isRim, isBall, isMade].map(is => (is({ class: name }) ? is.name : '')).join('');
  const names = { isRim: ['rim', 'Hoop', 'basket', '1', 'Basketball Hoop', 'basketball-hoop', 'basketball_rim', 'BasketballHoop', 'backboard'],
    isBall: ['ball', '2', 'basketball', 'Basketballs', 'sports ball', 'basketball-1', 'ball in hoop', 'basketball in hoop'],
    isMade: ['made', 'made-basket'], '': ['person', 'net', 'basketball net', 'Basketball Player'] };
  for (const [expected, list] of Object.entries(names)) for (const name of list) assert.equal(kind(name), expected, name);
});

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
      [[140, 80, 0], [140, 115, 50], [140, 85, 100], [190, 105, 150], [190, 145, 200]],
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

test('twoGate counts a ball that rattles inside the rim and a frame that includes the net', () => {
  const netFrame = { isManual: true, bbox: { x: 100, y: 100, width: 80, height: 80 } };
  for (const [box, ys] of [[rim, [80, 115, 105, 145]], [netFrame, [80, 120, 150]]]) {
    const tracker = new ShotTracker({ scoringMode: 'two-gate' });
    for (const y of ys) tracker.update(box, ball(140, y));
    assert.equal(tracker.getScore(), 1);
  }
});

test('twoGate ignores a ball held near the camera and one that drops beside the net', () => {
  const near = y => ({ class: 'ball', bbox: { x: 100, y: y - 40, width: 80, height: 80 } });
  for (const path of [[near(80), near(155)], [ball(140, 80), ball(150, 112), ball(185, 145)]]) {
    const tracker = new ShotTracker({ scoringMode: 'two-gate' });
    for (const observed of path) tracker.update(rim, observed);
    assert.equal(tracker.getScore(), 0);
  }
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

test('a locked frame is reported as moved only after a steady rim elsewhere, and recovers when it fits again', () => {
  const lock = new RimLock();
  const frame = { x: 100, y: 100, width: 80, height: 80 }; // Drawn with the net
  const fits = { x: 104, y: 98, width: 84, height: 30 };
  const elsewhere = { x: 160, y: 100, width: 84, height: 30 };
  const watch = (rims, from, to) => { for (let time = from; time <= to; time += 100) lock.update(frame, rims, time); return lock.moved; };

  assert.equal(watch([fits], 0, 1000), false);
  assert.equal(watch([elsewhere], 1100, 2900), false, 'Not before two seconds');
  assert.equal(watch([elsewhere, fits], 3000, 3000), false, 'A second hoop is ignored while the frame still fits');
  assert.equal(watch([], 3100, 6000), false, 'Seeing no rim is not a moved rim');
  assert.equal(lock.isMissing(6000), true);
  assert.equal(watch([elsewhere], 6100, 8200), true);
  assert.equal(watch([fits], 8300, 8300), false);
});

test('a frame the player just drew outranks the model until both agreed once', () => {
  const lock = new RimLock();
  const frame = { x: 100, y: 100, width: 80, height: 20 };
  const other = { x: 300, y: 100, width: 80, height: 20 };
  const watch = (rim, from, to) => { for (let time = from; time <= to; time += 100) lock.update(frame, [rim], time); return lock.moved; };
  lock.reset(true);
  assert.equal(watch(other, 0, 5000), false);
  assert.equal(lock.isMissing(5000), false);
  assert.equal(watch(frame, 5100, 5100), false);
  assert.equal(watch(other, 5200, 7300), true);
});

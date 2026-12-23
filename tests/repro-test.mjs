import assert from 'assert';
import { ShotTracker } from '../src/shot-tracker.js';

console.log('--- TEST 1: Smooth 60 FPS Interpolated Ball in ShotTracker ---');
const tracker = new ShotTracker({ scoreCooldownMs: 2000 });
const rim = { bbox: { x: 100, y: 100, width: 80, height: 20 } };

// Ball approaching above rim at 60 FPS: y goes from 70 -> 85 -> 105 -> 125
const frame1 = { bbox: { x: 140, y: 70, width: 20, height: 20 }, class: 'ball' };
assert.strictEqual(tracker.update(rim, frame1), false);
assert.strictEqual(tracker.state, 'BALL_ABOVE');

const frame2 = { bbox: { x: 140, y: 85, width: 20, height: 20 }, class: 'ball' };
assert.strictEqual(tracker.update(rim, frame2), false);
assert.strictEqual(tracker.state, 'BALL_ABOVE');

// Frame 3 crosses rimCenterY (110)
const frame3 = { bbox: { x: 140, y: 105, width: 20, height: 20 }, class: 'ball' };
const scored = tracker.update(rim, frame3);
console.log('Scored on frame 3:', scored, 'State:', tracker.state);
assert.strictEqual(scored, true);
assert.strictEqual(tracker.state, 'COOLDOWN');

console.log('--- TEST 2: Rebound Upward Rejection ---');
const tracker2 = new ShotTracker({ scoreCooldownMs: 2000 });
// Ball moving upwards from 130 -> 110 -> 90
const f1 = { bbox: { x: 140, y: 130, width: 20, height: 20 }, class: 'ball' };
tracker2.update(rim, f1);
const f2 = { bbox: { x: 140, y: 110, width: 20, height: 20 }, class: 'ball' };
assert.strictEqual(tracker2.update(rim, f2), false);
const f3 = { bbox: { x: 140, y: 90, width: 20, height: 20 }, class: 'ball' };
assert.strictEqual(tracker2.update(rim, f3), false, 'Upward ball must not score');
console.log('Upward ball rejection verified.');

console.log('--- TEST 3: SoundManager Random Mode Setting ---');
import { SoundManager } from '../src/sound-manager.js';
const soundMgr = new SoundManager();
soundMgr.setActiveSound('random');
assert.strictEqual(soundMgr.activeSoundId, 'random', 'SoundManager should accept random sound mode');
console.log('SoundManager random mode verified.');

console.log('--- TEST 4: Observations separated by a tracking timeout cannot score ---');
const originalNow = Date.now;
let now = 10000;
Date.now = () => now;
try {
  const delayedTracker = new ShotTracker();
  const manualRim = { ...rim, isManual: true };
  delayedTracker.update(manualRim, frame1);
  now += 2000;
  assert.strictEqual(delayedTracker.update(manualRim, frame3), false, 'A new observation cannot complete an expired trajectory');
  assert.strictEqual(delayedTracker.getScore(), 0);
  delayedTracker.update(manualRim, frame1);
  now += 50;
  assert.strictEqual(delayedTracker.update(manualRim, frame3), true, 'A fresh observed crossing must still score');
} finally {
  Date.now = originalNow;
}

console.log('--- TEST 5: Undo only the latest basket, retaining cooldown ---');
Date.now = () => now;
try {
  const correction = new ShotTracker();
  assert.strictEqual(correction.undoLastScore(), false);
  correction.update(rim, frame1);
  assert.strictEqual(correction.update(rim, frame3), true);
  const cooldown = correction.cooldownEndTime;
  assert.strictEqual(correction.undoLastScore(), true);
  assert.strictEqual(correction.getScore(), 0);
  assert.strictEqual(correction.cooldownEndTime, cooldown);
  assert.strictEqual(correction.getState(), 'COOLDOWN');
  assert.strictEqual(correction.undoLastScore(), false);
  assert.strictEqual(correction.update(rim, frame3), false);
  now += 2100;
  const made = { bbox: { x: 130, y: 105, width: 20, height: 20 } };
  assert.strictEqual(correction.update(rim, null, made), true);
  correction.clearTrajectory();
  assert.strictEqual(correction.canUndoScore, true);
  now += 2100;
  assert.strictEqual(correction.update(rim, null, made), true);
  assert.strictEqual(correction.undoLastScore(), true);
  assert.strictEqual(correction.getScore(), 1);
  assert.strictEqual(correction.undoLastScore(), false, 'Earlier baskets cannot be undone');
  now += 2100;
  correction.update(rim, null, made);
  correction.reset();
  assert.strictEqual(correction.undoLastScore(), false);
} finally {
  Date.now = originalNow;
}

console.log('--- TEST 6: Auto rim follows a moved camera but ignores brief or moving false rims ---');
Date.now = () => now;
try {
  const autoRim = x => ({ class: 'rim', bbox: { x, y: 100, width: 80, height: 20 } });
  const shoot = (tracker, x) => {
    let baskets = 0;
    for (let y = 30; y <= 190; y += 16) {
      now += 40;
      if (tracker.update(autoRim(x), { class: 'ball', bbox: { x: x + 30, y, width: 20, height: 20 } })) baskets++;
    }
    now += 2100;
    return baskets;
  };
  const hold = (tracker, xAt, ms) => {
    for (let t = 0; t < ms; t += 100) { now += 100; tracker.update(autoRim(xAt(t)), null); }
  };
  for (const mode of ['baseline', 'two-gate']) {
    const moved = new ShotTracker();
    moved.setMode(mode);
    assert.strictEqual(shoot(moved, 100), 1);
    hold(moved, () => 400, 1500);
    assert.strictEqual(shoot(moved, 400), 1, `${mode}: a steadily detected new rim position must score`);

    const distracted = new ShotTracker();
    distracted.setMode(mode);
    assert.strictEqual(shoot(distracted, 100), 1);
    hold(distracted, () => 400, 500);
    hold(distracted, () => 100, 200);
    hold(distracted, () => 400, 500);
    hold(distracted, t => 400 + t / 4, 1500);
    assert.strictEqual(distracted.lastKnownRimBox.x, 100, `${mode}: brief or moving false rims must not move the anchor`);
    assert.strictEqual(shoot(distracted, 100), 1);
  }
} finally {
  Date.now = originalNow;
}

console.log('--- ALL MATH & LOGIC TESTS PASSED ---');

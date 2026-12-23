/**
 * Observed entry/exit rule: the ball drops through the rim plane inside the rim, then
 * shows up below it, still in line with the net. Score, Undo and cooldown belong to ShotTracker.
 *
 * Every limit is a share of the rim width, so distance and resolution do not matter.
 * shortcut: tuned on simulated shots, recalibrate once labelled real footage exists.
 */
const ENTRY_HALF_WIDTH = 0.5;
const EXIT_DEPTH = 0.35;
const EXIT_HALF_WIDTH = 0.4;
const BOUNCE_OUT = 0.25;
const MAX_GAP_MS = 500;
const MAX_FALL_MS = 1200;
// A ball is about half as wide as the rim. A larger one is held near the camera; the low limit
// leaves room for a rim frame drawn too wide.
const BALL_TO_RIM = [0.2, 0.8];

export class TwoGateCrossing {
  constructor() { this.clear(); }

  clear() {
    this.previous = null;
    this.enteredAt = null;
  }

  update(rim, ball, now) {
    if (!rim || !ball) return false;
    if (![rim.x, rim.y, rim.width, rim.height, ball.x, ball.y, ball.width, ball.height].every(Number.isFinite)
      || rim.width <= 0 || rim.height <= 0 || ball.width <= 0 || ball.height <= 0) {
      this.clear();
      return false;
    }
    const size = ball.width / rim.width;
    if (size < BALL_TO_RIM[0] || size > BALL_TO_RIM[1]) return false;

    const centerX = rim.x + rim.width / 2;
    // A frame drawn by hand may include the net; the rim itself stays near the top of it
    const planeY = rim.y + Math.min(rim.height, rim.width * 0.4) / 2;
    const exitY = planeY + rim.width * EXIT_DEPTH;
    const current = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2, time: now };
    const previous = this.previous;
    this.previous = current;
    if (!previous || now - previous.time > MAX_GAP_MS) {
      this.enteredAt = null;
      return false;
    }

    const offsetAt = y => Math.abs(previous.x + (current.x - previous.x) * (y - previous.y) / (current.y - previous.y) - centerX);
    if (previous.y < planeY && current.y >= planeY) {
      this.enteredAt = offsetAt(planeY) <= rim.width * ENTRY_HALF_WIDTH ? now : null;
    }
    if (this.enteredAt === null) return false;
    if (current.y < planeY - rim.width * BOUNCE_OUT || now - this.enteredAt > MAX_FALL_MS) {
      this.enteredAt = null;
      return false;
    }
    if (current.y < exitY) return false;
    const offset = previous.y < exitY ? offsetAt(exitY) : Math.abs(current.x - centerX);
    this.clear();
    return offset <= rim.width * EXIT_HALF_WIDTH;
  }
}

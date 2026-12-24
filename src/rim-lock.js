/**
 * Tells whether a rim frame locked by the player still fits the rim the model sees.
 * A bumped phone, or a frame saved at another court, would otherwise count nothing in silence.
 */
// Largest offset, as a share of the detected rim's width. Simulated baskets were already lost at 0.2 to 0.35.
const MATCH = 0.25;
const MOVED_MS = 2000;
const MOVED_HITS = 5;
const MISSING_MS = 1500;

const centerX = box => box.x + box.width / 2;
// A frame drawn by hand may include the net; the rim itself stays near the top of it
const centerY = box => box.y + Math.min(box.height, box.width * 0.4) / 2;
const fits = (box, rim) => Math.max(Math.abs(centerX(box) - centerX(rim)), Math.abs(centerY(box) - centerY(rim))) <= rim.width * MATCH;

export class RimLock {
  constructor() { this.reset(false); }

  /**
   * @param {boolean} drawnNow The player just drew the frame. It outranks the model, which may see
   *   another hoop, until the model has agreed with it once.
   */
  reset(drawnNow) {
    this.outranksModel = drawnNow;
    this.seenAt = -Infinity;
    this.moved = false;
    this.other = null; // A rim seen elsewhere: { box, since, hits }
  }

  /** @param {Object} frame Locked box  @param {Array<Object>} rims Detected boxes, surest first */
  update(frame, rims, now) {
    if (rims.some(rim => fits(frame, rim))) {
      this.reset(false);
      this.seenAt = now;
      return;
    }
    if (this.outranksModel || !rims.length) return;
    if (!this.other || !fits(this.other.box, rims[0])) this.other = { box: rims[0], since: now, hits: 0 };
    this.other.hits++;
    if (this.other.hits >= MOVED_HITS && now - this.other.since >= MOVED_MS) this.moved = true;
  }

  /** The model has seen the rim in this frame before, but not in the check at this time. */
  lostSight(now) {
    return Number.isFinite(this.seenAt) && this.seenAt !== now;
  }

  /** The model should see a rim in the frame, but has not lately. */
  isMissing(now) {
    return !this.outranksModel && now - this.seenAt > MISSING_MS;
  }
}

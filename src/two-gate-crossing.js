/** Experimental observed entry/exit rule; score, Undo and cooldown belong to ShotTracker. */
export class TwoGateCrossing {
  constructor() { this.clear(); }

  clear() {
    this.previous = null;
    this.entered = false;
  }

  update(rim, ball, now) {
    if (!rim || !ball) return false;
    if (![rim.x, rim.y, rim.width, rim.height, ball.x, ball.y, ball.width, ball.height].every(Number.isFinite)
      || rim.width <= 0 || rim.height <= 0 || ball.width <= 0 || ball.height <= 0) {
      this.clear();
      return false;
    }
    const current = { x: ball.x + ball.width / 2, y: ball.y + ball.height / 2, width: ball.width, time: now };
    const previous = this.previous;
    this.previous = current;
    if (!previous) return false;
    // Experimental 500 ms gap matches the isolated two-gate trial; it is not device-calibrated.
    if (now - previous.time > 500 || current.y <= previous.y) {
      this.entered = false;
      return false;
    }
    const crossingFits = gateY => {
      const t = (gateY - previous.y) / (current.y - previous.y);
      const x = previous.x + (current.x - previous.x) * t;
      const radius = (previous.width + (current.width - previous.width) * t) / 2;
      return x - radius >= rim.x && x + radius <= rim.x + rim.width;
    };
    if (previous.y < rim.y && current.y >= rim.y) this.entered = crossingFits(rim.y);
    const lowerGate = rim.y + rim.height + ball.height / 2;
    if (this.entered && previous.y < lowerGate && current.y >= lowerGate) {
      const scored = crossingFits(lowerGate);
      this.clear();
      return scored;
    }
    return false;
  }
}

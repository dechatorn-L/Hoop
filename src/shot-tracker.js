/**
 * @fileoverview Shot Tracker & Scoring State Machine
 * Implements 5-state tracking: IDLE -> TRACKING -> BALL_ABOVE -> SCORED -> COOLDOWN -> IDLE
 */

import { computeContainment, computeIoU } from './detections.js';
import { TwoGateCrossing } from './two-gate-crossing.js';

export class ShotTracker {
  /**
   * @param {Object} [config={}] Configuration options
   * @param {number} [config.scoreCooldownMs=2000] Cooldown between scores (ms)
   * @param {number} [config.rimProximityFactor=2.0] Multiplier of rim width for tracking zone
   */
  constructor(config = {}) {
    this.config = config;
    this.score = 0;
    this.canUndoScore = false;
    this.mode = config.scoringMode ?? 'baseline';
    this.twoGate = new TwoGateCrossing();
    this.state = 'IDLE'; // IDLE, TRACKING, BALL_ABOVE, SCORED, COOLDOWN

    this.scoreCooldownMs = config.scoreCooldownMs ?? 2000;
    this.rimProximityFactor = config.rimProximityFactor ?? 2.0;

    this.previousBallCenterY = null;
    this.previousBallCenterX = null;
    this.lastSeenTime = 0;
    this.cooldownEndTime = 0;
    this.trackingTimeoutMs = 1500; // Return to IDLE if ball lost for > 1.5s
    this.lastKnownRimBox = null;
    this.lastKnownRimTime = 0;
    this.rimCandidate = null; // Possible new rim position: { box, since, hits }
  }

  /**
   * Update tracker with rim and ball detections
   * @param {Object|null} rim Rim detection
   * @param {Object|null} [ball] Ball detection
   * @param {Object|null} [madeBasket] Made basket detection
   * @returns {boolean} True if a score occurred in this frame
   */
  update(rim, ball, madeBasket) {
    const now = Date.now();

    if ((this.state === 'TRACKING' || this.state === 'BALL_ABOVE') && now - this.lastSeenTime > this.trackingTimeoutMs) {
      this._transitionTo('IDLE');
      this.previousBallCenterY = null;
      this.previousBallCenterX = null;
    }

    // Check if in COOLDOWN
    if (this.state === 'COOLDOWN') {
      if (now >= this.cooldownEndTime) {
        this._transitionTo('IDLE');
        this.previousBallCenterY = null;
        this.previousBallCenterX = null;
      } else {
        return false;
      }
    }

    const isManualRim = !!(rim && rim.isManual);
    let rimBox = rim ? (rim.bbox || rim) : null;
    const ballBox = ball ? (ball.bbox || ball) : null;

    // 1. If NOT a manual pinned rim: run Anti-Confusion Filter
    if (!isManualRim && rimBox && ballBox) {
      const iou = computeIoU(rimBox, ballBox);
      const containment = computeContainment(rimBox, ballBox);
      if (iou > 0.30 || containment > 0.40) {
        // The detector confused the ball in player's hand for a rim!
        rimBox = null;
      }
    }

    // 2. Stationary Rim Anchor & Cache (Auto mode only, manual is fixed)
    if (isManualRim && rimBox) {
      this.lastKnownRimBox = rimBox;
      this.lastKnownRimTime = now;
    } else if (rimBox) {
      if (this.lastKnownRimBox) {
        // If rim suddenly jumped > 100px in one frame (e.g. following moving hand), reject the jump
        // until it holds still there long enough to be a moved camera.
        if (this._centerDistance(rimBox, this.lastKnownRimBox) > 100) {
          if (this._isSteadyNewRim(rimBox, now)) {
            this.clearTrajectory(); // The old trajectory was measured against the old rim
            this.lastKnownRimBox = rimBox;
            this.lastKnownRimTime = now;
          } else {
            rimBox = this.lastKnownRimBox;
          }
        } else {
          this.rimCandidate = null;
          // Smooth rim position (EMA)
          this.lastKnownRimBox = {
            x: this.lastKnownRimBox.x * 0.7 + rimBox.x * 0.3,
            y: this.lastKnownRimBox.y * 0.7 + rimBox.y * 0.3,
            width: this.lastKnownRimBox.width * 0.7 + rimBox.width * 0.3,
            height: this.lastKnownRimBox.height * 0.7 + rimBox.height * 0.3,
          };
          this.lastKnownRimTime = now;
        }
      } else {
        this.lastKnownRimBox = rimBox;
        this.lastKnownRimTime = now;
      }
    } else if (this.lastKnownRimBox && (now - this.lastKnownRimTime < 15000)) {
      // Use cached stationary rim if seen recently
      rimBox = this.lastKnownRimBox;
    }

    if (this.mode === 'two-gate') {
      if (!this.twoGate.update(rimBox, ballBox, now)) return false;
      this.score++;
      this.canUndoScore = true;
      this.cooldownEndTime = now + this.scoreCooldownMs;
      this._transitionTo('COOLDOWN');
      return true;
    }

    // 3. Direct Made Basket Trigger (SOTA event trigger for models with 'made basket' class)
    if (madeBasket && rimBox) {
      const mbBox = madeBasket.bbox || madeBasket;
      const mbCenterX = mbBox.x + mbBox.width / 2;
      const mbCenterY = mbBox.y + mbBox.height / 2;
      const rimCenterX = rimBox.x + rimBox.width / 2;

      // Must be horizontally aligned with rim and vertically at/below the rim iron
      const xDist = Math.abs(mbCenterX - rimCenterX);
      const yRel = mbCenterY - rimBox.y;

      if (xDist <= rimBox.width * 0.55 && yRel >= 0 && yRel <= rimBox.height * 2.2) {
        const isUpward = this.previousBallCenterY !== null && (mbCenterY - this.previousBallCenterY < -5);
        if (!isUpward) {
          this.score++;
          this.canUndoScore = true;
          this._transitionTo('SCORED');
          this.cooldownEndTime = now + this.scoreCooldownMs;
          this._transitionTo('COOLDOWN');
          return true;
        }
      }
    }

    // If no stationary rim or no ball detected
    if (!rimBox || !ballBox) {
      return false;
    }

    this.lastSeenTime = now;

    // Calculate Centers
    const rimCenterX = rimBox.x + rimBox.width / 2;
    const rimCenterY = rimBox.y + rimBox.height / 2;
    const ballCenterX = ballBox.x + ballBox.width / 2;
    const ballCenterY = ballBox.y + ballBox.height / 2;

    const deltaX = Math.abs(ballCenterX - rimCenterX);
    const trackingZoneX = rimBox.width * this.rimProximityFactor;
    const isWithinTrackingZone = deltaX <= trackingZoneX;

    // State Machine Transitions (Continuous Trajectory Intersection Engine)
    let scored = false;

    // Check Continuous Downward Raycast Crossing through the Rim Plane (rimCenterY)
    const prevY = this.previousBallCenterY;
    const prevX = this.previousBallCenterX ?? ballCenterX;
    const dy = prevY !== null ? (ballCenterY - prevY) : 0;

    let crossedX = ballCenterX;
    if (prevY !== null && dy > 0 && prevY < rimCenterY && ballCenterY >= rimCenterY) {
      const t = (rimCenterY - prevY) / dy;
      crossedX = prevX + t * (ballCenterX - prevX);
    }

    const xTrajectoryAligned = Math.abs(crossedX - rimCenterX) <= rimBox.width * 0.52;
    const isCrossingDownward = prevY !== null && prevY < rimCenterY && ballCenterY >= rimCenterY && dy >= 2;

    switch (this.state) {
      case 'IDLE':
      case 'TRACKING':
        if (isWithinTrackingZone) {
          // Ball is approaching from above the rim plane
          if (ballCenterY <= rimCenterY) {
            this._transitionTo('BALL_ABOVE');
          }
        }
        break;

      case 'BALL_ABOVE':
        if (!isWithinTrackingZone && deltaX > rimBox.width * 1.5) {
          this._transitionTo('IDLE');
        } else if (isCrossingDownward && xTrajectoryAligned) {
          // Continuous Trajectory Match: Ball cleanly crossed downward through the rim plane!
          scored = true;
          this.score++;
          this.canUndoScore = true;
          this._transitionTo('SCORED');

          // Immediately enter COOLDOWN
          this.cooldownEndTime = now + this.scoreCooldownMs;
          this._transitionTo('COOLDOWN');
        } else if (dy < -6 && ballCenterY < rimBox.y) {
          // Ball bounced upward high away from rim -> Reset
          this._transitionTo('IDLE');
        } else if (ballCenterY > rimCenterY + rimBox.height * 2.8) {
          // Ball fell way below outside rim
          this._transitionTo('IDLE');
        }
        break;

      default:
        break;
    }

    // Save historical position
    this.previousBallCenterX = ballCenterX;
    this.previousBallCenterY = ballCenterY;

    return scored;
  }

  /**
   * Largest per-axis distance between two box centers
   * @private
   */
  _centerDistance(b1, b2) {
    return Math.max(
      Math.abs((b1.x + b1.width / 2) - (b2.x + b2.width / 2)),
      Math.abs((b1.y + b1.height / 2) - (b2.y + b2.height / 2)),
    );
  }

  /**
   * True once a rim has been detected at the same new place for 1s.
   * The hit count stops two stray detections 1s apart from moving the anchor.
   * @private
   */
  _isSteadyNewRim(box, now) {
    const candidate = this.rimCandidate;
    if (!candidate || this._centerDistance(box, candidate.box) > candidate.box.width / 2) {
      this.rimCandidate = { box, since: now, hits: 1 };
      return false;
    }
    candidate.hits++;
    return candidate.hits >= 3 && now - candidate.since >= 1000;
  }

  /**
   * Transition state with log
   * @private
   */
  _transitionTo(newState) {
    if (this.state !== newState) {
      console.log(`[ShotTracker] State: ${this.state} -> ${newState}`);
      this.state = newState;
    }
  }

  /**
   * Reset score and state machine to IDLE
   */
  reset() {
    this.score = 0;
    this.canUndoScore = false;
    this.state = 'IDLE';
    this.previousBallCenterY = null;
    this.previousBallCenterX = null;
    this.cooldownEndTime = 0;
    this.lastSeenTime = 0;
    this.twoGate.clear();
    console.log('[ShotTracker] Tracker reset to IDLE (score = 0)');
  }

  /** Discard trajectories at practice boundaries, retaining score and cooldown. */
  clearTrajectory() {
    this.state = Date.now() < this.cooldownEndTime ? 'COOLDOWN' : 'IDLE';
    this.previousBallCenterY = null;
    this.previousBallCenterX = null;
    this.lastSeenTime = 0;
    this.lastKnownRimBox = null;
    this.lastKnownRimTime = 0;
    this.rimCandidate = null;
    this.twoGate.clear();
  }

  /** Start from the rim the player saw during Setup instead of waiting to detect it again. */
  setRimAnchor(box) {
    this.lastKnownRimBox = box;
    this.lastKnownRimTime = Date.now();
  }

  /** The tracked rim while it is still being detected; null once it may have moved. */
  getFreshRim(maxAgeMs = 1500) {
    return Date.now() - this.lastKnownRimTime < maxAgeMs ? this.lastKnownRimBox : null;
  }

  /** Switch only the scoring rule, retaining score, Undo and cooldown. */
  setMode(mode) {
    if (!['baseline', 'two-gate'].includes(mode) || mode === this.mode) return;
    this.mode = mode;
    this.clearTrajectory();
  }

  /**
   * Get current state
   * @returns {'IDLE'|'TRACKING'|'BALL_ABOVE'|'SCORED'|'COOLDOWN'}
   */
  getState() {
    return this.state;
  }

  /**
   * Get current score
   * @returns {number}
   */
  getScore() {
    return this.score;
  }

  /** Correct the latest basket once, keeping the scoring cooldown intact. */
  undoLastScore() {
    if (!this.canUndoScore || this.score <= 0) return false;
    this.score--;
    this.canUndoScore = false;
    return true;
  }
}

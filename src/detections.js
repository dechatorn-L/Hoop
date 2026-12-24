/**
 * @fileoverview Detection helpers shared by the app, the UI, the scoring and the ONNX worker:
 * what a detection is, and how much two boxes overlap.
 */

// In "basketball hoop" the first word only tells what the hoop is for; it is not a ball
const className = (detection) => (detection?.class || '').toLowerCase().trim()
  .replace(/^basketball[\s_-]*(?=hoop|rim|net|backboard|player|court)/, '');

export function isMade(detection) {
  return className(detection).includes('made');
}

export function isBall(detection) {
  const c = className(detection);
  return c === '2' || c.includes('ball');
}

export function isRim(detection) {
  const c = className(detection);
  if (c.includes('ball') || c.includes('made')) return false;
  return c === '1' || c.includes('rim') || c.includes('hoop') || c.includes('backboard') || c === 'basket';
}

/** Counts as a rim only for models that do not detect the rim itself. */
export function isBackboard(detection) {
  return className(detection).includes('backboard');
}

function intersectionArea(b1, b2) {
  const width = Math.min(b1.x + b1.width, b2.x + b2.width) - Math.max(b1.x, b2.x);
  const height = Math.min(b1.y + b1.height, b2.y + b2.height) - Math.max(b1.y, b2.y);
  return Math.max(0, width) * Math.max(0, height);
}

/** Intersection over Union. Boxes that overlap have an area, so the divisor is never 0. */
export function computeIoU(b1, b2) {
  const shared = intersectionArea(b1, b2);
  return shared && shared / (b1.width * b1.height + b2.width * b2.height - shared);
}

/** Share of the smaller box that lies inside the other one. */
export function computeContainment(b1, b2) {
  const shared = intersectionArea(b1, b2);
  return shared && shared / Math.min(b1.width * b1.height, b2.width * b2.height);
}

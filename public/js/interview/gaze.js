/**
 * Approximate gaze / attention estimation from MediaPipe FaceLandmarker
 * landmarks (face mesh + refined iris points).
 *
 * Coarse geometric approximation — NOT eye tracking, NOT cheating/honesty detection.
 * Everything runs synchronously in the browser on landmark coordinates only:
 * no frame, crop, screenshot, landmark array or coordinate ever leaves the device.
 *
 * Output:
 *   gazeX: -1 (candidate's left in image space) .. +1 (right)
 *   gazeY: -1 (up) .. +1 (down)
 *   head:  yaw / pitch / roll in normalised units around 0
 */

export const BLINK_EAR_THRESHOLD = 0.15;
export const EYE_DISAGREEMENT_LIMIT = 0.9;
export const GAZE_STRONG_X = 0.6;
export const GAZE_STRONG_Y = 0.6;
export const MIN_FACE_WIDTH = 0.055;

export const H_SCALE = 7.5;
export const V_SCALE = 8.0;

export const NOSE_TIP = 1;
export const CHIN = 152;
export const FOREHEAD = 10;

/** Standard MediaPipe face-mesh indices; 468 is camera-left iris (subject right), 473 is camera-right iris (subject left). */
export const EYES = {
  left: { outer: 33, inner: 133, upper: 159, lower: 145, iris: 468 },
  right: { outer: 263, inner: 362, upper: 386, lower: 374, iris: 473 },
};

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Iris offset within one eye opening, expressed as -1..1 on both axes.
 * Scaled against stable eye width so measurement is independent of blinking or squinting.
 * @param {Array<{x: number, y: number, z?: number}>} points
 * @param {{outer: number, inner: number, upper: number, lower: number, iris: number}} eye
 * @returns {{x: number, y: number, ear: number} | null}
 */
export function measureEye(points, eye) {
  const outer = points[eye.outer];
  const inner = points[eye.inner];
  const upper = points[eye.upper];
  const lower = points[eye.lower];
  const iris = points[eye.iris];
  if (!outer || !inner || !upper || !lower || !iris) return null;

  const width = Math.hypot(inner.x - outer.x, inner.y - outer.y);
  const height = Math.hypot(lower.x - upper.x, lower.y - upper.y);
  if (width < 1e-6) return null;

  const centreX = (inner.x + outer.x) / 2;
  const centreY = (inner.y + outer.y) / 2;

  // Normalised against stable inter-corner eye width → independent of eyelid opening / squinting.
  // Candidate's left is toward camera-right (positive image-X), so invert sign for candidate-relative X.
  const x = clamp(-((iris.x - centreX) / width) * H_SCALE, -1, 1);
  // Image-Y increases downwards (down is positive, up is negative).
  const y = clamp(((iris.y - centreY) / width) * V_SCALE, -1, 1);

  return { x, y, ear: height / width };
}

/**
 * Approximate head pose from stable face-mesh geometry.
 * @param {Array<{x: number, y: number, z?: number}>} points
 * @returns {{pose: {yaw: number, pitch: number, roll: number}, faceWidth: number} | null}
 */
export function measureHead(points) {
  const nose = points[NOSE_TIP];
  const leftEye = points[EYES.left.outer];
  const rightEye = points[EYES.right.outer];
  const chin = points[CHIN];
  const forehead = points[FOREHEAD];
  if (!nose || !leftEye || !rightEye) return null;

  const faceWidth = Math.abs(rightEye.x - leftEye.x);
  if (faceWidth < 1e-6) return null;

  const eyeMidX = (leftEye.x + rightEye.x) / 2;
  const eyeMidY = (leftEye.y + rightEye.y) / 2;

  // Yaw: nose displacement from the eye midpoint, relative to face width.
  const yaw = clamp(((nose.x - eyeMidX) / faceWidth) * 4, -2, 2);

  // Pitch: nose height between eyes and chin, centred on a neutral ~0.28 ratio.
  const faceHeight = chin && forehead ? Math.abs(chin.y - forehead.y) : faceWidth * 1.6;
  const pitch = clamp(((nose.y - eyeMidY) / Math.max(faceHeight, 1e-6) - 0.28) * 4, -2, 2);

  // Roll: tilt of the inter-eye line.
  const roll = clamp(
    Math.atan2(rightEye.y - leftEye.y, rightEye.x - leftEye.x) / (Math.PI / 4),
    -2,
    2
  );

  return { pose: { yaw, pitch, roll }, faceWidth };
}

/**
 * Measure one detected face.
 * @param {Array<{x: number, y: number, z?: number}>} points
 * @returns {{
 *   gazeX: number,
 *   gazeY: number,
 *   head: {yaw: number, pitch: number, roll: number},
 *   reliability: number,
 *   blinking: boolean,
 *   ear: number,
 *   valid: boolean
 * }}
 */
export function measureFace(points) {
  const empty = {
    gazeX: 0,
    gazeY: 0,
    head: { yaw: 0, pitch: 0, roll: 0 },
    reliability: 0,
    blinking: false,
    ear: 0,
    valid: false,
  };

  if (!points || !Array.isArray(points) || points.length === 0) {
    return empty;
  }

  const head = measureHead(points);
  if (!head) return empty;

  const left = measureEye(points, EYES.left);
  const right = measureEye(points, EYES.right);
  const eyes = [left, right].filter((e) => e !== null);
  if (eyes.length === 0) {
    return { ...empty, head: head.pose, reliability: 0.15, valid: false };
  }

  const ear = eyes.reduce((s, e) => s + e.ear, 0) / eyes.length;
  const open = eyes.filter((e) => e.ear >= BLINK_EAR_THRESHOLD);
  if (open.length === 0) {
    return { ...empty, head: head.pose, ear, reliability: 0.2, blinking: true, valid: false };
  }

  const gazeX = open.reduce((s, e) => s + e.x, 0) / open.length;
  const gazeY = open.reduce((s, e) => s + e.y, 0) / open.length;

  // ---- Reliability -------------------------------------------------------
  let reliability = 1;
  // Both eyes usable is the best case.
  if (open.length < 2) reliability -= 0.3;
  // Eyes disagreeing strongly means the iris estimate is not trustworthy.
  if (left && right) {
    const disagreement = Math.abs(left.x - right.x) + Math.abs(left.y - right.y) * 0.5;
    if (disagreement > EYE_DISAGREEMENT_LIMIT) reliability -= 0.45;
    else reliability -= (disagreement / EYE_DISAGREEMENT_LIMIT) * 0.2;
  }
  // Face too small / too far for reliable iris geometry.
  if (head.faceWidth < MIN_FACE_WIDTH) reliability -= 0.4;
  // Face partially outside the frame.
  const outside = points.some(
    (p, i) => i < 468 && p && (p.x < -0.02 || p.x > 1.02 || p.y < -0.02 || p.y > 1.02)
  );
  if (outside) reliability -= 0.3;
  // Squinting / half-closed lids degrade the iris centre smoothly.
  if (ear < BLINK_EAR_THRESHOLD * 1.3) {
    const squintSeverity = Math.max(0, (BLINK_EAR_THRESHOLD * 1.3 - ear) / (BLINK_EAR_THRESHOLD * 0.3));
    reliability -= squintSeverity * 0.2;
  }
  // Extreme head rotation makes the 2D iris offset ambiguous.
  if (Math.abs(head.pose.yaw) > 1.1 || Math.abs(head.pose.pitch) > 1.1) reliability -= 0.3;

  return {
    gazeX,
    gazeY,
    head: head.pose,
    reliability: clamp(reliability, 0, 1),
    blinking: false,
    ear,
    valid: true,
  };
}

/**
 * Exponential moving average used for temporal smoothing.
 * @param {number | null} previous
 * @param {number} next
 * @param {number} alpha
 * @returns {number}
 */
export function ema(previous, next, alpha) {
  return previous === null ? next : previous + alpha * (next - previous);
}

/**
 * Descriptive label from the continuous, calibration-corrected coordinates.
 * @param {number} gazeX
 * @param {number} gazeY
 * @param {number} toleranceX
 * @param {number} toleranceY
 * @returns {string}
 */
export function describeGaze(gazeX, gazeY, toleranceX, toleranceY) {
  const horizontal = Math.abs(gazeX) > toleranceX;
  const vertical = Math.abs(gazeY) > toleranceY;

  if (!horizontal && !vertical) return "center";
  if (horizontal && vertical) {
    if (gazeY < 0) return gazeX < 0 ? "upper-left" : "upper-right";
    return gazeX < 0 ? "lower-left" : "lower-right";
  }
  if (horizontal) {
    const strong = Math.abs(gazeX) >= GAZE_STRONG_X;
    if (gazeX < 0) return strong ? "strong-left" : "slight-left";
    return strong ? "strong-right" : "slight-right";
  }
  const strong = Math.abs(gazeY) >= GAZE_STRONG_Y;
  if (gazeY < 0) return strong ? "strong-up" : "slight-up";
  return strong ? "strong-down" : "slight-down";
}

/**
 * Check if the descriptive direction corresponds to center camera attention.
 * @param {string} direction
 * @returns {boolean}
 */
export const isTowardCamera = (direction) => direction === "center";

// Global browser window export if available
if (typeof window !== "undefined") {
  window.InterviewGaze = {
    BLINK_EAR_THRESHOLD,
    EYE_DISAGREEMENT_LIMIT,
    GAZE_STRONG_X,
    GAZE_STRONG_Y,
    MIN_FACE_WIDTH,
    H_SCALE,
    V_SCALE,
    NOSE_TIP,
    CHIN,
    FOREHEAD,
    EYES,
    clamp,
    measureEye,
    measureHead,
    measureFace,
    ema,
    describeGaze,
    isTowardCamera,
  };
}

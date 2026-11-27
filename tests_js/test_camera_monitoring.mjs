/**
 * Automated test suite for Vanilla JS Camera, Gaze, and FaceMonitor modules.
 * Verifies exact mathematical outputs, state transitions, grace periods,
 * cooldown timers, and zero-exfiltration privacy constraints.
 */

import assert from "node:assert/strict";
import { CameraController } from "../public/js/interview/camera.js";
import {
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
} from "../public/js/interview/gaze.js";
import {
  FaceMonitor,
  LOOK_AWAY_GRACE_MS,
  NO_FACE_GRACE_MS,
  WARNING_COOLDOWN_MS,
  MONITOR_INTERVAL_MS,
  CALIBRATION_DURATION_MS,
  CALIBRATION_MIN_SAMPLES,
  AWAY_GRACE_MS,
  RECOVERY_MS,
  GAZE_TOLERANCE_X,
  GAZE_TOLERANCE_Y,
  HEAD_YAW_TOLERANCE,
  HEAD_PITCH_TOLERANCE,
  SMOOTHING_ALPHA,
  RELIABILITY_THRESHOLD,
  createEmptyStats,
  createZeroBaseline,
} from "../public/js/interview/face-monitor.js";
import fs from "node:fs";

console.log("Starting Step 7 Vanilla JS Unit Tests...");

// ==========================================
// 1. GAZE.JS MATHEMATICAL ENGINE TESTS
// ==========================================
console.log("\n--- Testing gaze.js Constants & Functions ---");

assert.equal(H_SCALE, 7.5, "H_SCALE must be 7.5");
assert.equal(V_SCALE, 8.0, "V_SCALE must be 8.0");
assert.equal(BLINK_EAR_THRESHOLD, 0.15, "BLINK_EAR_THRESHOLD must be 0.15");
assert.equal(EYE_DISAGREEMENT_LIMIT, 0.9, "EYE_DISAGREEMENT_LIMIT must be 0.9");
assert.equal(GAZE_STRONG_X, 0.6, "GAZE_STRONG_X must be 0.6");
assert.equal(GAZE_STRONG_Y, 0.6, "GAZE_STRONG_Y must be 0.6");
assert.equal(MIN_FACE_WIDTH, 0.055, "MIN_FACE_WIDTH must be 0.055");

// Clamp
assert.equal(clamp(5, 0, 10), 5);
assert.equal(clamp(-5, 0, 10), 0);
assert.equal(clamp(15, 0, 10), 10);
console.log("✓ clamp() passed");

// EMA smoothing
assert.equal(ema(null, 10, 0.35), 10, "First EMA sample should equal initial value");
const smoothed = ema(10, 20, 0.35);
assert.equal(Math.round(smoothed * 100) / 100, 13.5, "EMA calculation should match 10 + 0.35 * (20 - 10) = 13.5");
console.log("✓ ema() passed");

// Describe gaze directions
assert.equal(describeGaze(0, 0, 0.34, 0.36), "center");
assert.equal(describeGaze(-0.4, 0, 0.34, 0.36), "slight-left");
assert.equal(describeGaze(-0.7, 0, 0.34, 0.36), "strong-left");
assert.equal(describeGaze(0.4, 0, 0.34, 0.36), "slight-right");
assert.equal(describeGaze(0.7, 0, 0.34, 0.36), "strong-right");
assert.equal(describeGaze(0, -0.4, 0.34, 0.36), "slight-up");
assert.equal(describeGaze(0, -0.7, 0.34, 0.36), "strong-up");
assert.equal(describeGaze(0, 0.4, 0.34, 0.36), "slight-down");
assert.equal(describeGaze(0, 0.7, 0.34, 0.36), "strong-down");
assert.equal(describeGaze(-0.5, -0.5, 0.34, 0.36), "upper-left");
assert.equal(describeGaze(0.5, -0.5, 0.34, 0.36), "upper-right");
assert.equal(describeGaze(-0.5, 0.5, 0.34, 0.36), "lower-left");
assert.equal(describeGaze(0.5, 0.5, 0.34, 0.36), "lower-right");
console.log("✓ describeGaze() all 12 zones passed");

// isTowardCamera
assert.equal(isTowardCamera("center"), true);
assert.equal(isTowardCamera("slight-left"), false);
assert.equal(isTowardCamera("upper-right"), false);
console.log("✓ isTowardCamera() passed");

// Helper to construct synthetic 478 MediaPipe landmarks
function makeSyntheticLandmarks(opts = {}) {
  const points = new Array(478).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));

  // Head keypoints
  points[NOSE_TIP] = { x: opts.noseX ?? 0.5, y: opts.noseY ?? 0.54, z: 0 };
  points[CHIN] = { x: 0.5, y: 0.75, z: 0 };
  points[FOREHEAD] = { x: 0.5, y: 0.25, z: 0 };

  // Left eye (indices: outer 33, inner 133, upper 159, lower 145, iris 468)
  const leftOuterX = opts.leftEyeOuterX ?? 0.40;
  const leftInnerX = opts.leftEyeInnerX ?? 0.46;
  const leftMidX = (leftOuterX + leftInnerX) / 2;
  const leftWidth = Math.abs(leftInnerX - leftOuterX);
  points[33] = { x: leftOuterX, y: 0.45, z: 0 };
  points[133] = { x: leftInnerX, y: 0.45, z: 0 };
  points[159] = { x: leftMidX, y: 0.45 - (opts.leftEyeOpening ?? 0.015), z: 0 };
  points[145] = { x: leftMidX, y: 0.45 + (opts.leftEyeOpening ?? 0.015), z: 0 };
  points[468] = { x: opts.leftIrisX ?? leftMidX, y: opts.leftIrisY ?? 0.45, z: 0 };

  // Right eye (indices: outer 263, inner 362, upper 386, lower 374, iris 473)
  const rightOuterX = opts.rightEyeOuterX ?? 0.60;
  const rightInnerX = opts.rightEyeInnerX ?? 0.54;
  const rightMidX = (rightOuterX + rightInnerX) / 2;
  const rightWidth = Math.abs(rightOuterX - rightInnerX);
  points[263] = { x: rightOuterX, y: 0.45, z: 0 };
  points[362] = { x: rightInnerX, y: 0.45, z: 0 };
  points[386] = { x: rightMidX, y: 0.45 - (opts.rightEyeOpening ?? 0.015), z: 0 };
  points[374] = { x: rightMidX, y: 0.45 + (opts.rightEyeOpening ?? 0.015), z: 0 };
  points[473] = { x: opts.rightIrisX ?? rightMidX, y: opts.rightIrisY ?? 0.45, z: 0 };

  return points;
}

// Synthetic neutral measurement
const neutralPoints = makeSyntheticLandmarks();
const neutralFrame = measureFace(neutralPoints);
assert.equal(neutralFrame.valid, true, "Neutral face should be valid");
assert.equal(neutralFrame.blinking, false, "Neutral face should not be blinking");
assert.ok(neutralFrame.reliability >= 0.8, `Neutral reliability should be high (${neutralFrame.reliability})`);
assert.ok(Math.abs(neutralFrame.gazeX) < 0.1, `Neutral gazeX should be near 0 (${neutralFrame.gazeX})`);
assert.ok(Math.abs(neutralFrame.gazeY) < 0.1, `Neutral gazeY should be near 0 (${neutralFrame.gazeY})`);
console.log("✓ measureFace() neutral geometry passed");

// Blink detection
const blinkingPoints = makeSyntheticLandmarks({ leftEyeOpening: 0.001, rightEyeOpening: 0.001 });
const blinkingFrame = measureFace(blinkingPoints);
assert.equal(blinkingFrame.blinking, true, "Closed eyes should register blinking=true");
assert.equal(blinkingFrame.valid, false, "Blinking frame should have valid=false");
console.log("✓ measureFace() blink detection passed");

// ==========================================
// 2. CAMERA CONTROLLER TESTS
// ==========================================
console.log("\n--- Testing camera.js Lifecycle & Error Mapping ---");

const camera = new CameraController();
assert.equal(camera.status, "idle");
assert.equal(camera.error, null);
assert.equal(camera.isActive, false);

let statusEvents = [];
camera.addEventListener("statuschange", (e) => statusEvents.push(e.detail.status));

// Simulate camera error mapping
// In node environment without navigator.mediaDevices, start() should fail with error
const startResult = await camera.start();
assert.equal(startResult, false, "Camera start in headless node without mediaDevices should return false");
assert.equal(camera.status, "error");
assert.ok(camera.error !== null);
assert.ok(statusEvents.includes("requesting"));
assert.ok(statusEvents.includes("error"));

camera.stop();
assert.equal(camera.status, "idle");
assert.equal(camera.error, null);
console.log("✓ CameraController lifecycle & error dispatch passed");

// ==========================================
// 3. FACE MONITOR STATE MACHINE TESTS
// ==========================================
console.log("\n--- Testing face-monitor.js State Machine & Cooldowns ---");

assert.equal(LOOK_AWAY_GRACE_MS, 3000);
assert.equal(NO_FACE_GRACE_MS, 3000);
assert.equal(WARNING_COOLDOWN_MS, 8000);
assert.equal(MONITOR_INTERVAL_MS, 100);
assert.equal(CALIBRATION_DURATION_MS, 4000);
assert.equal(CALIBRATION_MIN_SAMPLES, 12);
assert.equal(AWAY_GRACE_MS, 3000);
assert.equal(RECOVERY_MS, 1200);

// Test Warning Cooldown
const warningsReceived = [];
const monitor = new FaceMonitor({
  onWarning: (msg, key, kind) => {
    warningsReceived.push({ msg, key, kind, time: Date.now() });
  },
});

// Emit warning 1
const emitted1 = monitor.emitWarning("test_key", "Warning message 1", "face");
assert.equal(emitted1, true, "First warning should be emitted");
assert.equal(warningsReceived.length, 1);

// Immediately emit warning 2 with same key -> should be suppressed by cooldown
const emitted2 = monitor.emitWarning("test_key", "Warning message 2", "face");
assert.equal(emitted2, false, "Repeated warning with same key within 8000ms must be suppressed");
assert.equal(warningsReceived.length, 1);

// Different key -> should be permitted
const emitted3 = monitor.emitWarning("different_key", "Warning message 3", "attention");
assert.equal(emitted3, true, "Warning with different key should be permitted");
assert.equal(warningsReceived.length, 2);
console.log("✓ Warning cooldown (8000ms) logic passed");

// Mock Landmarker for deterministic state machine testing
class MockLandmarker {
  constructor(framesToReturn = []) {
    this.frames = framesToReturn;
    this.index = 0;
  }
  detectForVideo() {
    if (this.index < this.frames.length) {
      return this.frames[this.index++];
    }
    return this.frames[this.frames.length - 1] || { faceLandmarks: [] };
  }
  close() {}
}

// Test multi-face detection & debouncing
const multiFaceLandmarker = new MockLandmarker([
  { faceLandmarks: [neutralPoints, neutralPoints] }, // frame 1
  { faceLandmarks: [neutralPoints, neutralPoints] }, // frame 2
]);

const multiMonitor = new FaceMonitor({
  customLandmarker: multiFaceLandmarker,
});

let warnedMulti = false;
multiMonitor.addEventListener("warning", (e) => {
  if (e.detail.key === "multi") warnedMulti = true;
});

await multiMonitor.start({});
// Frame 1: transient detection, held by debounce
multiMonitor._processFrame();
assert.equal(multiMonitor.faceStatus, "none", "Transient single-frame multi-face should be debounced");
assert.equal(warnedMulti, false, "Single-frame multi-face should not immediately warn");

// Frame 2: confirmed multi-face (>= 2 consecutive frames)
multiMonitor._processFrame();
assert.equal(multiMonitor.faceStatus, "multiple", "Status should be 'multiple' on confirmed multi-face");
assert.equal(multiMonitor.attentionState, "multiple-faces", "Attention state should be 'multiple-faces'");
assert.equal(multiMonitor.monitoringState, "MULTIPLE_FACES", "Monitoring state should be 'MULTIPLE_FACES'");
assert.equal(warnedMulti, true, "Multiple faces warning should be raised on confirmed multi-face");
multiMonitor.stop();
console.log("✓ Multi-face debouncing & confirmed warning passed");

// Test transient no-face debouncing
const noFaceLandmarker = new MockLandmarker([
  { faceLandmarks: [] }, // frame 1
  { faceLandmarks: [] }, // frame 2
  { faceLandmarks: [] }, // frame 3
]);
const noFaceMonitor = new FaceMonitor({
  customLandmarker: noFaceLandmarker,
});
await noFaceMonitor.start({});
noFaceMonitor._processFrame(); // frame 1
assert.equal(noFaceMonitor.stats.noFaceEvents, 0, "Frame 1 drop should not increment noFaceEvents");
noFaceMonitor._processFrame(); // frame 2
assert.equal(noFaceMonitor.stats.noFaceEvents, 0, "Frame 2 drop should not increment noFaceEvents");
noFaceMonitor._processFrame(); // frame 3 (confirmed >= 300ms)
assert.equal(noFaceMonitor.faceStatus, "none", "Confirmed no-face should set faceStatus='none'");
assert.equal(noFaceMonitor.stats.noFaceEvents, 1, "Confirmed no-face should increment noFaceEvents");
assert.equal(noFaceMonitor.monitoringState, "NO_FACE", "Monitoring state should be 'NO_FACE'");
noFaceMonitor.stop();
console.log("✓ No-face debouncing & confirmed transition passed");

// Test calibration flow (success case)
const calibFrames = [];
for (let i = 0; i < 25; i++) {
  calibFrames.push({ faceLandmarks: [neutralPoints] });
}

const calibMonitor = new FaceMonitor({
  customLandmarker: new MockLandmarker(calibFrames),
});
await calibMonitor.start({});

// Before duration expires
calibMonitor._calibrationStart = Date.now() - 1000;
calibMonitor._processFrame();
assert.equal(calibMonitor.attentionState, "calibrating");
assert.equal(calibMonitor.calibrationStatus, "calibrating");
assert.equal(calibMonitor.calibrated, false);
assert.equal(calibMonitor.monitoringState, "CALIBRATING");

// Collect sufficient samples (>= 12)
for (let i = 0; i < 15; i++) {
  calibMonitor._processFrame();
}
// Expire 4000ms window
calibMonitor._calibrationStart = Date.now() - 4100;
calibMonitor._processFrame();
assert.equal(calibMonitor.calibrated, true, "Calibration should succeed after 4000ms with >= 12 samples");
assert.equal(calibMonitor.calibrationStatus, "calibrated", "Calibration status should be 'calibrated'");
assert.equal(calibMonitor.attentionState, "toward-camera", "State should transition out of calibrating to toward-camera");
assert.equal(calibMonitor.monitoringState, "NORMAL", "Monitoring state should be 'NORMAL'");
assert.ok(calibMonitor.baseline !== null, "Baseline should be established");
calibMonitor.stop();
console.log("✓ Calibration completion & status state transition passed");

// Test calibration fallback (insufficient reliable samples)
const calibFallbackMonitor = new FaceMonitor({
  customLandmarker: new MockLandmarker([
    { faceLandmarks: [neutralPoints] }, // only 1 sample
    { faceLandmarks: [neutralPoints] },
  ]),
});
await calibFallbackMonitor.start({});
calibFallbackMonitor._calibrationStart = Date.now() - 4100;
calibFallbackMonitor._processFrame();
assert.equal(calibFallbackMonitor.calibrated, false, "Calibrated should be false on fallback");
assert.equal(calibFallbackMonitor.calibrationStatus, "fallback", "Calibration status should be 'fallback'");
assert.equal(calibFallbackMonitor.attentionState, "toward-camera", "Fallback should transition out of calibrating");
calibFallbackMonitor.stop();
console.log("✓ Calibration fallback & safe neutral baseline passed");

// Test brief gaze movement vs sustained gaze away
// Look away points (gazeX = -0.5, beyond GAZE_TOLERANCE_X = 0.34)
const lookAwayPoints = makeSyntheticLandmarks({ leftIrisX: 0.35, rightIrisX: 0.50 });
let attentionWarned = false;
const gazeMonitor = new FaceMonitor({
  customLandmarker: new MockLandmarker([
    { faceLandmarks: [lookAwayPoints] },
  ]),
});
gazeMonitor.addEventListener("warning", (e) => {
  if (e.detail.key === "attention") attentionWarned = true;
});
await gazeMonitor.start({});
// Fast-forward calibration to completed
gazeMonitor._calibratedRef = true;
gazeMonitor._calibrationStatus = "calibrated";
gazeMonitor._calibrated = true;

// Brief gaze away (1000ms < AWAY_GRACE_MS = 3000ms)
gazeMonitor._awaySince = Date.now() - 1000;
gazeMonitor._processFrame();
assert.equal(gazeMonitor.attentionState, "away");
assert.equal(gazeMonitor.monitoringState, "LOOKING_AWAY");
assert.equal(attentionWarned, false, "Brief gaze away (<3000ms) should NOT trigger warning");

// Sustained gaze away (> 3000ms)
gazeMonitor._awaySince = Date.now() - 3100;
gazeMonitor._processFrame();
assert.equal(attentionWarned, true, "Sustained gaze away (>3000ms) MUST trigger warning");
assert.equal(gazeMonitor.warningLevel, 1, "Warning level should escalate to 1");

// Return attention & test recovery decay
const attentiveRecoveryMonitor = new FaceMonitor({
  customLandmarker: new MockLandmarker([
    { faceLandmarks: [neutralPoints] },
  ]),
});
await attentiveRecoveryMonitor.start({});
attentiveRecoveryMonitor._calibratedRef = true;
attentiveRecoveryMonitor._calibrationStatus = "calibrated";
attentiveRecoveryMonitor._calibrated = true;
attentiveRecoveryMonitor._warningLevel = 2; // start at level 2

// Attentive for 6000ms - warning level must stay persistent (2/2) and not decay
attentiveRecoveryMonitor._recoveryProgressMs = 6000;
attentiveRecoveryMonitor._lastTick = Date.now() - 100;
attentiveRecoveryMonitor._attentiveSince = Date.now() - 6000;
attentiveRecoveryMonitor._processFrame();
assert.equal(attentiveRecoveryMonitor.warningLevel, 2, "Warning level should remain persistent at 2 when looking back");
attentiveRecoveryMonitor.stop();
gazeMonitor.stop();
console.log("✓ Brief vs sustained gaze and persistent warning level retention passed");

// ==========================================
// 4. PRIVACY & ZERO EXFILTRATION ASSERTION
// ==========================================
console.log("\n--- Testing Privacy & Network Isolation ---");

const cameraCode = fs.readFileSync("public/js/interview/camera.js", "utf8");
const gazeCode = fs.readFileSync("public/js/interview/gaze.js", "utf8");
const monitorCode = fs.readFileSync("public/js/interview/face-monitor.js", "utf8");

const forbiddenTerms = [
  "/api/interview/video",
  "/api/interview/camera",
  "/api/interview/frame",
  "fetch(",
  "XMLHttpRequest",
  "WebSocket",
  "navigator.sendBeacon",
];

for (const term of forbiddenTerms) {
  assert.ok(!cameraCode.includes(term), `camera.js must not contain network exfiltration: ${term}`);
  assert.ok(!gazeCode.includes(term), `gaze.js must not contain network exfiltration: ${term}`);
  assert.ok(!monitorCode.includes(term), `face-monitor.js must not contain network exfiltration: ${term}`);
}
console.log("✓ Zero network calls or exfiltration in all client-side interview monitoring modules");

console.log("\n==========================================");
console.log("ALL VANILLA JS UNIT TESTS PASSED (100%)");
console.log("==========================================\n");

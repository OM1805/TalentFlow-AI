/**
 * Vanilla JS Face Monitor
 *
 * Local camera monitoring: face presence/count, approximate head pose,
 * continuous 2D gaze estimation, temporal behaviour tracking and two
 * non-blocking warning levels.
 *
 * Privacy & Safety Guarantee:
 * - 100% Client-side execution in WebAssembly / GPU context.
 * - Zero frames, crops, landmarks, or coordinates are transmitted over the network.
 * - No biometric identification, no emotion inference, no cheating judgement.
 */

import {
  describeGaze,
  ema,
  isTowardCamera,
  measureFace,
} from "./gaze.js";

export const LOOK_AWAY_GRACE_MS = 3000;
export const NO_FACE_GRACE_MS = 3000;
export const WARNING_COOLDOWN_MS = 8000;
export const MONITOR_INTERVAL_MS = 100;
export const CALIBRATION_DURATION_MS = 4000;
export const CALIBRATION_MIN_SAMPLES = 12;
export const AWAY_GRACE_MS = 3000;
export const RECOVERY_MS = 1200;

export const GAZE_TOLERANCE_X = 0.34;
export const GAZE_TOLERANCE_Y = 0.36;
export const HEAD_YAW_TOLERANCE = 0.42;
export const HEAD_PITCH_TOLERANCE = 0.40;

export const SMOOTHING_ALPHA = 0.35;
export const RELIABILITY_THRESHOLD = 0.45;

export const RAPID_GAZE_THRESHOLD = 3.5;
export const RAPID_SHIFT_WINDOW_MS = 4000;
export const RAPID_SHIFT_REPEAT_COUNT = 4;
export const EXTENDED_CLOSURE_THRESHOLD_MS = 1500;
export const WARNING_DECAY_MS = 6000;

export const ATTENTION_WARNINGS = [
  "Please keep your attention toward the camera.",
  "Please return your attention toward the camera.",
];

export const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/wasm";
export const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export function createEmptyStats() {
  return {
    samples: 0,
    facingSamples: 0,
    monitoredMs: 0,
    validMs: 0,
    attentionMs: 0,
    awayMs: 0,
    uncertainMs: 0,
    attentionAwayEvents: 0,
    longestAwayMs: 0,
    warning1Count: 0,
    warning2Count: 0,
    blinkCount: 0,
    extendedClosureEvents: 0,
    rapidShiftCount: 0,
    repeatedShiftEvents: 0,
    noFaceEvents: 0,
    multipleFaceEvents: 0,
    faceWarnings: 0,
    warnings: 0,
  };
}

export function createZeroBaseline() {
  return { gazeX: 0, gazeY: 0, yaw: 0, pitch: 0, roll: 0 };
}

export class FaceMonitor extends EventTarget {
  constructor(options = {}) {
    super();
    this.options = options;
    this._active = false;
    this._cancelled = false;
    this._timer = null;
    this._landmarker = null;
    this._videoElement = null;

    // States
    this._faceStatus = "loading"; // "loading" | "unavailable" | "none" | "one" | "multiple"
    this._engagement = "unknown"; // "unknown" | "facing" | "away"
    this._attentionState = "calibrating"; // "unavailable" | "calibrating" | "uncertain" | "toward-camera" | "away" | "no-face" | "multiple-faces"
    this._gazeDirection = "unknown";
    this._warningLevel = 0; // 0 | 1 | 2
    this._calibrated = false;
    this._calibrationStatus = "calibrating"; // "calibrating" | "calibrated" | "fallback"

    // Numerical stats
    this._stats = createEmptyStats();

    // Internal trackers
    this._smoothX = null;
    this._smoothY = null;
    this._smoothYaw = null;
    this._smoothPitch = null;
    this._smoothRoll = null;
    this._smoothReliability = null;

    this._baseline = createZeroBaseline();
    this._calibrationSamples = [];
    this._calibrationStart = null;
    this._calibratedRef = false;

    this._lastTick = Date.now();
    this._lastFaceAt = Date.now();
    this._lastFacingAt = Date.now();
    this._lastWarnAt = {};

    this._awaySince = null;
    this._attentiveSince = null;
    this._awayEventActive = false;
    this._currentAwayMs = 0;
    this._recoveryProgressMs = 0;
    this._inattentiveTicksDuringRecovery = 0;

    this._eyesClosedSince = null;
    this._closureCounted = false;
    this._rapidShiftTimes = [];
    this._repeatedShiftActive = false;
    this._faceMissing = false;
    this._multiFaceActive = false;
    this._consecutiveNoFaceTicks = 0;
    this._consecutiveMultiTicks = 0;
  }

  get faceStatus() {
    return this._faceStatus;
  }

  get engagement() {
    return this._engagement;
  }

  get attentionState() {
    return this._attentionState;
  }

  get gazeDirection() {
    return this._gazeDirection;
  }

  get warningLevel() {
    return this._warningLevel;
  }

  get calibrated() {
    return this._calibrated;
  }

  get calibrationStatus() {
    return this._calibrationStatus;
  }

  get monitoringState() {
    if (this._faceStatus === "unavailable") return "CAMERA_ERROR";
    if (!this._active) return "IDLE";
    if (this._faceStatus === "none") return "NO_FACE";
    if (this._faceStatus === "multiple") return "MULTIPLE_FACES";
    if (!this._calibratedRef) return "CALIBRATING";
    if (this._attentionState === "away") return "LOOKING_AWAY";
    if (this._attentionState === "uncertain") return "UNCERTAIN";
    if (this._attentionState === "toward-camera") return "NORMAL";
    return "NORMAL";
  }

  get stats() {
    return { ...this._stats };
  }

  get baseline() {
    return { ...this._baseline };
  }

  getState() {
    return {
      monitoringState: this.monitoringState,
      calibrationStatus: this._calibrationStatus,
      calibrated: this._calibrated,
      faceStatus: this._faceStatus,
      engagement: this._engagement,
      attentionState: this._attentionState,
      gazeDirection: this._gazeDirection,
      warningLevel: this._warningLevel,
      stats: this.stats,
    };
  }

  _setLevel(level) {
    if (this._warningLevel === level) return;
    this._warningLevel = level;
    this.dispatchEvent(
      new CustomEvent("warninglevelchange", { detail: { warningLevel: level } })
    );
  }

  /**
   * Cooldown-gated warning emitter. Purely informational — never blocking.
   * @param {string} key
   * @param {string} message
   * @param {"face" | "attention"} kind
   * @returns {boolean} True if warning was emitted, false if suppressed by cooldown
   */
  emitWarning(key, message, kind) {
    const now = Date.now();
    if (now - (this._lastWarnAt[key] ?? 0) < WARNING_COOLDOWN_MS) return false;
    this._lastWarnAt[key] = now;

    if (kind === "face") {
      this._stats.faceWarnings += 1;
    }
    this._stats.warnings += 1;

    this.dispatchEvent(
      new CustomEvent("warning", {
        detail: { key, message, kind, timestamp: now },
      })
    );

    if (typeof this.options.onWarning === "function") {
      this.options.onWarning(message, key, kind);
    }

    return true;
  }

  _dispatchStatus() {
    this.dispatchEvent(
      new CustomEvent("status", {
        detail: this.getState(),
      })
    );
    if (typeof this.options.onStatus === "function") {
      this.options.onStatus(this.getState());
    }
  }

  _publishStats() {
    this.dispatchEvent(
      new CustomEvent("stats", {
        detail: { stats: this.stats },
      })
    );
    if (typeof this.options.onStats === "function") {
      this.options.onStats(this.stats);
    }
  }

  /**
   * Initialize MediaPipe FaceLandmarker or use custom mock detector for testing.
   */
  async _initLandmarker() {
    if (this.options.customLandmarker) {
      this._landmarker = this.options.customLandmarker;
      return;
    }

    let vision = null;
    if (typeof window !== "undefined" && window.FilesetResolver && window.FaceLandmarker) {
      vision = { FilesetResolver: window.FilesetResolver, FaceLandmarker: window.FaceLandmarker };
    } else {
      try {
        vision = await import("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.0.1/+esm");
      } catch {
        vision = await import("@mediapipe/tasks-vision");
      }
    }

    const wasmBase = this.options.wasmBase || WASM_BASE;
    const modelUrl = this.options.modelUrl || MODEL_URL;

    const fileset = await vision.FilesetResolver.forVisionTasks(wasmBase);
    this._landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: modelUrl,
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numFaces: 2,
    });
  }

  /**
   * Start face monitoring loop.
   * @param {HTMLVideoElement} videoElement
   */
  async start(videoElement) {
    if (this._active) return;
    this._active = true;
    this._cancelled = false;
    this._videoElement = videoElement;

    // Full reset: every run starts from clean metrics
    this.reset();

    try {
      await this._initLandmarker();
      if (this._cancelled) {
        if (this._landmarker && typeof this._landmarker.close === "function") {
          this._landmarker.close();
        }
        return;
      }

      this._faceStatus = "none";
      const now = Date.now();
      this._lastTick = now;
      this._lastFaceAt = now;
      this._lastFacingAt = now;
      this._dispatchStatus();

      this._timer = setInterval(() => {
        this._processFrame();
      }, MONITOR_INTERVAL_MS);
    } catch (err) {
      if (!this._cancelled) {
        this._faceStatus = "unavailable";
        this._attentionState = "unavailable";
        this._dispatchStatus();
        this.dispatchEvent(new CustomEvent("error", { detail: { error: err } }));
      }
    }
  }

  /**
   * Process a single video frame / detection tick.
   */
  _processFrame() {
    const video = this._videoElement;
    const now = Date.now();
    const dt = Math.min(now - this._lastTick, MONITOR_INTERVAL_MS * 5);
    this._lastTick = now;

    if (!video) return;
    // When using custom detector in tests or video ready
    const isMock = !!this.options.customLandmarker;
    if (!isMock && (video.readyState < 2 || video.videoWidth === 0)) return;

    let result;
    try {
      result = this._landmarker.detectForVideo(video, performance.now());
    } catch {
      return;
    }

    const faces = result?.faceLandmarks ?? [];
    const s = this._stats;
    s.samples += 1;
    s.monitoredMs += dt;

    // ---------- Face presence ----------
    if (faces.length === 0) {
      this._consecutiveNoFaceTicks += 1;
      this._consecutiveMultiTicks = 0;

      // Debounce transient 1-2 frame detection drops before declaring no-face
      if (this._consecutiveNoFaceTicks >= 3) {
        this._faceStatus = "none";
        this._engagement = "unknown";
        this._attentionState = "no-face";
        this._gazeDirection = "unknown";
        s.uncertainMs += dt;
        this._multiFaceActive = false;

        if (!this._faceMissing) {
          this._faceMissing = true;
          s.noFaceEvents += 1;
        }

        if (now - this._lastFaceAt > NO_FACE_GRACE_MS) {
          this.emitWarning("noface", "No face detected. Please return to the camera.", "face");
        }
      } else {
        s.uncertainMs += dt;
      }

      if (s.samples % 5 === 0) {
        this._publishStats();
      }
      this._dispatchStatus();
      return;
    }

    if (faces.length > 1) {
      this._consecutiveNoFaceTicks = 0;
      this._consecutiveMultiTicks += 1;

      // Debounce transient multi-face detection (requires >= 2 consecutive frames)
      if (this._consecutiveMultiTicks >= 2) {
        this._faceStatus = "multiple";
        this._attentionState = "multiple-faces";
        this._gazeDirection = "unknown";
        this._lastFaceAt = now;
        s.uncertainMs += dt;

        if (!this._multiFaceActive) {
          this._multiFaceActive = true;
          s.multipleFaceEvents += 1;
        }

        this.emitWarning(
          "multi",
          "Multiple faces detected. Please ensure only you are visible.",
          "face"
        );
      } else {
        s.uncertainMs += dt;
      }

      if (s.samples % 5 === 0) {
        this._publishStats();
      }
      this._dispatchStatus();
      return;
    }

    this._consecutiveNoFaceTicks = 0;
    this._consecutiveMultiTicks = 0;
    this._faceMissing = false;
    this._multiFaceActive = false;
    this._faceStatus = "one";
    this._lastFaceAt = now;

    // ---------- Measurement ----------
    const frame = measureFace(faces[0]);

    // Blink / extended closure (never an inattention warning source)
    if (frame.blinking) {
      if (this._eyesClosedSince === null) {
        this._eyesClosedSince = now;
        this._closureCounted = false;
        s.blinkCount += 1;
      } else if (
        !this._closureCounted &&
        now - this._eyesClosedSince > EXTENDED_CLOSURE_THRESHOLD_MS
      ) {
        this._closureCounted = true;
        s.extendedClosureEvents += 1;
      }
    } else {
      this._eyesClosedSince = null;
      this._closureCounted = false;
    }

    // Head engagement
    const rawYaw = frame.head.yaw;
    const rawPitch = frame.head.pitch;
    const facing =
      Math.abs(rawYaw - this._baseline.yaw) <= HEAD_YAW_TOLERANCE &&
      Math.abs(rawPitch - this._baseline.pitch) <= HEAD_PITCH_TOLERANCE;
    this._engagement = facing ? "facing" : "away";

    if (facing) {
      this._lastFacingAt = now;
      s.facingSamples += 1;
    } else if (now - this._lastFacingAt > LOOK_AWAY_GRACE_MS) {
      const warned = this.emitWarning("head", "Please face the camera.", "face");
      if (warned) {
        // Coordinate with attention warnings to avoid duplicate alerts for the same head turn
        this._awaySince = null;
      }
    }

    if (!frame.valid) {
      // Blink or unusable landmarks: hold the last stable state, no warning
      s.uncertainMs += dt;
      if (!frame.blinking) {
        this._attentionState = "uncertain";
      }
      if (s.samples % 5 === 0) {
        this._publishStats();
      }
      this._dispatchStatus();
      return;
    }

    // ---------- Temporal smoothing (EMA) ----------
    const prevX = this._smoothX;
    const prevY = this._smoothY;
    this._smoothX = ema(prevX, frame.gazeX, SMOOTHING_ALPHA);
    this._smoothY = ema(prevY, frame.gazeY, SMOOTHING_ALPHA);
    this._smoothYaw = ema(this._smoothYaw, rawYaw, SMOOTHING_ALPHA);
    this._smoothPitch = ema(this._smoothPitch, rawPitch, SMOOTHING_ALPHA);
    this._smoothRoll = ema(this._smoothRoll, frame.head.roll, SMOOTHING_ALPHA);
    this._smoothReliability = ema(this._smoothReliability, frame.reliability, 0.25);

    // ---------- Rapid gaze shift ----------
    if (prevX !== null && prevY !== null && dt > 0) {
      const dx = this._smoothX - prevX;
      const dy = this._smoothY - prevY;
      const speed = (Math.hypot(dx, dy) / dt) * 1000;
      if (speed > RAPID_GAZE_THRESHOLD) {
        s.rapidShiftCount += 1;
        this._rapidShiftTimes.push(now);
      }
    }
    this._rapidShiftTimes = this._rapidShiftTimes.filter(
      (t) => now - t <= RAPID_SHIFT_WINDOW_MS
    );
    if (this._rapidShiftTimes.length >= RAPID_SHIFT_REPEAT_COUNT) {
      if (!this._repeatedShiftActive) {
        this._repeatedShiftActive = true;
        s.repeatedShiftEvents += 1;
      }
    } else {
      this._repeatedShiftActive = false;
    }

    // ---------- Calibration (local, temporary) ----------
    if (!this._calibratedRef) {
      if (this._calibrationStart === null) {
        this._calibrationStart = now;
      }
      this._calibrationStatus = "calibrating";
      this._attentionState = "calibrating";

      if (frame.reliability >= RELIABILITY_THRESHOLD) {
        this._calibrationSamples.push({
          gazeX: frame.gazeX,
          gazeY: frame.gazeY,
          yaw: rawYaw,
          pitch: rawPitch,
          roll: frame.head.roll,
        });
      }

      if (now - this._calibrationStart >= CALIBRATION_DURATION_MS) {
        const list = this._calibrationSamples;
        if (list.length >= CALIBRATION_MIN_SAMPLES) {
          const mean = (pick) =>
            list.reduce((sum, b) => sum + pick(b), 0) / list.length;
          this._baseline = {
            gazeX: mean((b) => b.gazeX),
            gazeY: mean((b) => b.gazeY),
            yaw: mean((b) => b.yaw),
            pitch: mean((b) => b.pitch),
            roll: mean((b) => b.roll),
          };
          this._calibrated = true;
          this._calibrationStatus = "calibrated";
        } else {
          // Calibration fallback: safe default neutral baseline without punishing candidate
          this._baseline = createZeroBaseline();
          this._calibrated = false;
          this._calibrationStatus = "fallback";
          this.emitWarning(
            "calib",
            "Attention calibration was not reliable. Monitoring continues with default settings.",
            "face"
          );
        }
        this._calibratedRef = true;
        this._calibrationSamples = [];
        this._attentiveSince = now;
        this._recoveryProgressMs = 0;
        this._attentionState = "toward-camera";
      }

      if (s.samples % 5 === 0) {
        this._publishStats();
      }
      this._dispatchStatus();
      return;
    }

    // ---------- Calibrated, continuous attention decision ----------
    const gx = this._smoothX - this._baseline.gazeX;
    // In fallback mode (uncalibrated), account for normal camera-above-screen geometry
    // so resting vertical gaze is not falsely reported as looking away
    const tolY = this._calibrationStatus === "fallback" ? 0.44 : GAZE_TOLERANCE_Y;
    const tolX = GAZE_TOLERANCE_X;
    const gy = this._smoothY - this._baseline.gazeY;
    const yawOffset = (this._smoothYaw ?? 0) - this._baseline.yaw;
    const pitchOffset = (this._smoothPitch ?? 0) - this._baseline.pitch;
    const reliability = this._smoothReliability ?? 0;

    const direction = describeGaze(gx, gy, tolX, tolY);
    this._gazeDirection = direction;

    if (reliability < RELIABILITY_THRESHOLD) {
      // Poor tracking never produces a gaze warning
      s.uncertainMs += dt;
      this._attentionState = "uncertain";
      this._awaySince = null;
      this._currentAwayMs = 0;
      if (s.samples % 5 === 0) {
        this._publishStats();
      }
      this._dispatchStatus();
      return;
    }

    s.validMs += dt;
    const headOk =
      Math.abs(yawOffset) <= HEAD_YAW_TOLERANCE &&
      Math.abs(pitchOffset) <= HEAD_PITCH_TOLERANCE;
    // Attention combines eyes and head
    const attentive = isTowardCamera(direction) && headOk;

    if (attentive) {
      s.attentionMs += dt;
      this._attentionState = "toward-camera";
      this._inattentiveTicksDuringRecovery = 0;
      this._recoveryProgressMs += dt;

      if (this._attentiveSince === null) {
        this._attentiveSince = now;
      }
      this._awaySince = null;
      this._currentAwayMs = 0;

      if (this._recoveryProgressMs >= RECOVERY_MS) {
        this._awayEventActive = false;
      }
    } else {
      s.awayMs += dt;
      this._attentionState = "away";
      this._attentiveSince = null;
      this._inattentiveTicksDuringRecovery += 1;
      // Only reset recovery accumulator if inattentive for sustained period (> 400ms)
      if (this._inattentiveTicksDuringRecovery > 4) {
        this._recoveryProgressMs = 0;
      }

      if (this._awaySince === null) {
        this._awaySince = now;
      }
      this._currentAwayMs = now - this._awaySince;
      if (this._currentAwayMs > s.longestAwayMs) {
        s.longestAwayMs = this._currentAwayMs;
      }

      if (!this._awayEventActive && this._currentAwayMs > AWAY_GRACE_MS) {
        this._awayEventActive = true;
        s.attentionAwayEvents += 1;
        const next = Math.min(this._warningLevel + 1, 2);

        // De-duplicate: if head turned warning recently fired (< 4000ms), avoid redundant simultaneous warning
        const headWarnRecent = (now - (this._lastWarnAt["head"] ?? 0)) < 4000;
        if (!headWarnRecent) {
          const shown = this.emitWarning(
            "attention",
            ATTENTION_WARNINGS[Math.min(next, ATTENTION_WARNINGS.length) - 1],
            "attention"
          );
          if (shown) {
            if (next === 1) s.warning1Count += 1;
            else s.warning2Count += 1;
            this._setLevel(next);
          }
        } else {
          this._setLevel(next);
        }
      }
    }

    if (s.samples % 5 === 0) {
      this._publishStats();
    }
    this._dispatchStatus();
  }

  /**
   * Reset all internal monitoring states and statistics.
   */
  reset() {
    this._stats = createEmptyStats();
    this._smoothX = null;
    this._smoothY = null;
    this._smoothYaw = null;
    this._smoothPitch = null;
    this._smoothRoll = null;
    this._smoothReliability = null;
    this._baseline = createZeroBaseline();
    this._calibrationSamples = [];
    this._calibrationStart = null;
    this._calibratedRef = false;
    this._awaySince = null;
    this._attentiveSince = null;
    this._awayEventActive = false;
    this._currentAwayMs = 0;
    this._eyesClosedSince = null;
    this._closureCounted = false;
    this._rapidShiftTimes = [];
    this._repeatedShiftActive = false;
    this._faceMissing = false;
    this._multiFaceActive = false;
    this._lastWarnAt = {};
    this._warningLevel = 0;
    this._calibrated = false;
    this._calibrationStatus = "calibrating";
    this._consecutiveNoFaceTicks = 0;
    this._consecutiveMultiTicks = 0;
    this._recoveryProgressMs = 0;
    this._inattentiveTicksDuringRecovery = 0;
    this._attentionState = "calibrating";
    this._gazeDirection = "unknown";
    this._engagement = "unknown";
  }

  /**
   * Stop the face monitoring loop and release resources.
   */
  stop() {
    this._active = false;
    this._cancelled = true;

    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }

    if (this._landmarker && typeof this._landmarker.close === "function") {
      try {
        this._landmarker.close();
      } catch {
        // ignore
      }
      this._landmarker = null;
    }

    this._videoElement = null;
    this._faceStatus = "none";
    this._attentionState = "calibrating";
    this.dispatchEvent(new CustomEvent("stop"));
  }
}

// Global browser window export if available
if (typeof window !== "undefined") {
  window.FaceMonitor = FaceMonitor;
}

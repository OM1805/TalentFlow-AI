/**
 * Vanilla JS Camera Controller
 * Manages webcam lifecycle for Mock Interview.
 * Video is displayed live only and never recorded, saved, or transmitted.
 */

export class CameraController extends EventTarget {
  constructor() {
    super();
    this._stream = null;
    this._videoElement = null;
    this._status = "idle"; // "idle" | "requesting" | "active" | "error"
    this._error = null;
  }

  get stream() {
    return this._stream;
  }

  get videoElement() {
    return this._videoElement;
  }

  get status() {
    return this._status;
  }

  get error() {
    return this._error;
  }

  get isActive() {
    return this._status === "active" && this._stream !== null;
  }

  _setStatus(status, error = null) {
    this._status = status;
    this._error = error;
    this.dispatchEvent(
      new CustomEvent("statuschange", {
        detail: { status: this._status, error: this._error },
      })
    );
  }

  /**
   * Start webcam capture with exact dimensions and constraints.
   * @param {HTMLVideoElement} [videoElement] Optional video element to bind stream to.
   * @returns {Promise<boolean>} True if started successfully, false otherwise.
   */
  async start(videoElement = null) {
    if (this._stream) {
      if (videoElement && videoElement !== this._videoElement) {
        this.attachVideoElement(videoElement);
      }
      return true;
    }

    if (videoElement) {
      this._videoElement = videoElement;
    }

    this._setStatus("requesting", null);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("MediaDevices API is not supported in this browser");
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: "user",
        },
      });

      this._stream = stream;

      if (this._videoElement) {
        this._videoElement.srcObject = stream;
        await this._videoElement.play().catch(() => undefined);
      }

      this._setStatus("active", null);
      this.dispatchEvent(new CustomEvent("active", { detail: { stream } }));
      return true;
    } catch (err) {
      const name = err && err.name;
      let errorMessage = "The camera could not be started. Please check that no other app is using it.";

      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        errorMessage =
          "Camera access was denied. The camera is required for this interview — allow it in your browser settings and try again.";
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        errorMessage = "No camera was found. Please connect a camera and try again.";
      }

      this._setStatus("error", errorMessage);
      this.dispatchEvent(new CustomEvent("error", { detail: { error: errorMessage, rawError: err } }));
      return false;
    }
  }

  /**
   * Bind an active stream to an HTMLVideoElement.
   * @param {HTMLVideoElement} videoElement
   */
  attachVideoElement(videoElement) {
    this._videoElement = videoElement;
    if (this._videoElement && this._stream) {
      this._videoElement.srcObject = this._stream;
      this._videoElement.play().catch(() => undefined);
    }
  }

  /**
   * Detach video element and stop all media tracks.
   */
  stop() {
    if (this._stream) {
      this._stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      this._stream = null;
    }

    if (this._videoElement) {
      try {
        this._videoElement.srcObject = null;
      } catch {
        // ignore
      }
      this._videoElement = null;
    }

    this._setStatus("idle", null);
    this.dispatchEvent(new CustomEvent("stop"));
  }

  /**
   * Restart the camera stream.
   * @param {HTMLVideoElement} [videoElement]
   * @returns {Promise<boolean>}
   */
  async restart(videoElement = null) {
    this.stop();
    return await this.start(videoElement || this._videoElement);
  }
}

// Global browser window export if available
if (typeof window !== "undefined") {
  window.CameraController = CameraController;
}

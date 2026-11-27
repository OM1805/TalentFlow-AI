/**
 * Mock Interview Application Controller (Vanilla JS)
 *
 * STEP 8B — MOCK INTERVIEW ROOM:
 * 1. Setup UI (Role-based & Resume-based selection)
 * 2. Question generation requests to FastAPI backend (Groq AI)
 * 3. Frontend interview state management (Questions 1–5, answers, transcripts, evaluations)
 * 4. Real Camera Lifecycle & MediaPipe FaceMonitor integration (client-side only)
 * 5. MediaRecorder in-memory audio recording with browser MIME detection & elapsed timer
 * 6. In-memory Groq Whisper Speech-to-Text via FastAPI (`POST /api/interview/transcribe`)
 * 7. Groq 6-Category Answer Evaluation via FastAPI (`POST /api/interview/evaluate`)
 * 8. Next Question transition support (Question 1 -> Question 2)
 *
 * Pure Vanilla JS, ES Modules, no frameworks.
 */

import { CameraController } from "./camera.js";
import { FaceMonitor } from "./face-monitor.js";
import { fetchWithAuth, getAuthToken, getCurrentUser, getAuthSession, renderNavigation, requireAuth, getApiBaseUrl } from "../auth.js?v=2";

// FastAPI Backend Base URL (adapts dynamically to active port)
const API_BASE_URL = getApiBaseUrl();

/**
 * Global Interview State
 */
export const interviewState = {
  interviewType: "role", // "role" | "resume"
  role: "Frontend Developer",
  experienceLevel: "Mid-Level",
  resumeText: "",
  sessionId: null,
  questions: [], // Array of question objects { index, text, category, slot }
  currentQuestionIndex: 0,
  isLoading: false,
  error: null,

  // Step 8B Additions
  cameraActive: false,
  microphoneActive: false,
  isRecording: false,
  isTranscribing: false,
  isEvaluating: false,
  transcript: "",
  evaluation: null,
  answers: [], // Array storing recorded answers per question index
};

if (typeof window !== "undefined") {
  window.interviewState = interviewState;
}

// Module singletons
let cameraController = null;
let faceMonitor = null;
let mediaRecorder = null;
let recordedAudioChunks = [];
let recordingTimerInterval = null;
let recordingStartTime = 0;
let supportedAudioMimeType = "";

/**
 * Detect a supported audio MIME type for browser MediaRecorder
 */
function detectSupportedAudioMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  const types = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/wav",
  ];
  for (const type of types) {
    if (MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return "";
}

/**
 * Format milliseconds to MM:SS string
 */
function formatTime(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`;
}

/**
 * Initialize Interview Application once DOM is ready
 */
export async function initInterviewApp() {
  // 0. Guard page: Require authentication
  const user = await requireAuth();
  if (!user) return;

  renderNavigation("interview").catch((err) => console.warn(err));

  // Setup Elements
  const tabRole = document.getElementById("tab-role");
  const tabResume = document.getElementById("tab-resume");
  const roleFields = document.getElementById("role-fields");
  const resumeFields = document.getElementById("resume-fields");

  const roleSelect = document.getElementById("role-select");
  const otherRoleGroup = document.getElementById("other-role-group");
  const customRoleInput = document.getElementById("custom-role-input");
  const experienceSelect = document.getElementById("experience-select");
  const resumeTextarea = document.getElementById("resume-text");

  const startBtn = document.getElementById("start-interview-btn");
  const loadingIndicator = document.getElementById("loading-indicator");
  const errorMessage = document.getElementById("error-message");

  const setupSection = document.getElementById("setup-section");
  const interviewSection = document.getElementById("interview-section");

  // Question Card Elements
  const questionBadge = document.getElementById("question-badge");
  const questionCategory = document.getElementById("question-category");
  const questionText = document.getElementById("question-text");
  const questionMetaRole = document.getElementById("meta-role");
  const questionMetaExp = document.getElementById("meta-exp");

  // Camera Panel Elements
  const webcamVideo = document.getElementById("webcam-video");
  const videoWrapper = document.getElementById("video-wrapper");
  const camStatusPill = document.getElementById("cam-status-pill");
  const camStatusText = document.getElementById("cam-status-text");
  const valMonitoringState = document.getElementById("val-monitoring-state");
  const valFaceStatus = document.getElementById("val-face-status");
  const valHeadOrientation = document.getElementById("val-head-orientation");
  const valGazeDirection = document.getElementById("val-gaze-direction");
  const valAttention = document.getElementById("val-attention");
  const valCalibration = document.getElementById("val-calibration");
  const valWarningState = document.getElementById("val-warning-state");
  const statusPill = document.getElementById("statusPill");
  const statusPillText = document.getElementById("statusPillText");
  const calibPill = document.getElementById("calibPill");
  const monitorNotice = document.getElementById("monitor-notice");

  // Recording & Answer Elements
  const recordBtn = document.getElementById("record-btn");
  const recordingTimer = document.getElementById("recording-timer");
  const recordingDot = document.getElementById("recording-dot");
  const recordingBtnText = document.getElementById("record-btn-text");
  const recordingStatusText = document.getElementById("recording-status-text");

  // Transcript & Evaluation Sections
  const transcriptSection = document.getElementById("transcript-section");
  const transcriptTextEl = document.getElementById("transcript-text");
  const evalSection = document.getElementById("eval-section");
  const evalScoresGrid = document.getElementById("eval-scores-grid");
  const evalScoreOverall = document.getElementById("eval-score-overall");
  const evalVerdictContainer = document.getElementById("eval-verdict-container");
  const evalVerdictText = document.getElementById("eval-verdict-text");
  const evalDeliveryContainer = document.getElementById("eval-delivery-container");
  const evalDeliveryScore = document.getElementById("eval-delivery-score");
  const evalDeliveryMeta = document.getElementById("eval-delivery-meta");
  const evalKeywordsSection = document.getElementById("eval-keywords-section");
  const evalKeywordsList = document.getElementById("eval-keywords-list");
  const evalMissingSection = document.getElementById("eval-missing-section");
  const evalMissingPoints = document.getElementById("eval-missing-points");
  const evalStrengths = document.getElementById("eval-strengths");
  const evalImprovements = document.getElementById("eval-improvements");
  const evalBetterAnswer = document.getElementById("eval-better-answer");

  const actionControls = document.getElementById("action-controls");
  const nextQuestionBtn = document.getElementById("next-question-btn");
  const interviewErrorBanner = document.getElementById("interview-error-banner");

  // Final Report Section Elements
  const reportSection = document.getElementById("report-section");
  const reportSubtitle = document.getElementById("report-subtitle");
  const reportOverallVerdict = document.getElementById("report-overall-verdict");
  const reportOverallScore = document.getElementById("report-overall-score");
  const reportOverallRating = document.getElementById("report-overall-rating");
  const reportDimensionsGrid = document.getElementById("report-dimensions-grid");
  const reportAiSummary = document.getElementById("report-ai-summary");
  const reportStrengthsList = document.getElementById("report-strengths-list");
  const reportImprovementsList = document.getElementById("report-improvements-list");
  const reportNextStepsList = document.getElementById("report-next-steps-list");
  const reportQuestionsList = document.getElementById("report-questions-list");
  const reportRestartBtn = document.getElementById("report-restart-btn");
  const reportPrintBtn = document.getElementById("report-print-btn");
  const reportSaveStatus = document.getElementById("report-save-status");
  const reportAttentionStatusPill = document.getElementById("report-attention-status-pill");
  const reportAttentionPercentage = document.getElementById("report-attention-percentage");
  const reportLookawayIncidents = document.getElementById("report-lookaway-incidents");
  const reportWarningCount = document.getElementById("report-warning-count");
  const reportAttentionStatusText = document.getElementById("report-attention-status-text");
  const reportDeliveryStatusPill = document.getElementById("report-delivery-status-pill");
  const reportDeliveryScore = document.getElementById("report-delivery-score");
  const reportAvgWpm = document.getElementById("report-avg-wpm");
  const reportTotalFillers = document.getElementById("report-total-fillers");

  // Detect supported audio MIME type
  supportedAudioMimeType = detectSupportedAudioMimeType();

  // Initialize CameraController and listen for status changes matching test-camera.html
  if (!cameraController) {
    cameraController = new CameraController();
    cameraController.addEventListener("statuschange", (e) => {
      const { status, error } = e.detail;
      if (status === "requesting") {
        if (camStatusText) camStatusText.textContent = "Requesting Access";
        if (camStatusPill) camStatusPill.className = "badge-pill status-blue";
        if (statusPillText) statusPillText.textContent = "Requesting...";
        if (statusPill) statusPill.className = "badge-pill status-blue";
      } else if (status === "error") {
        if (camStatusText) camStatusText.textContent = "Camera Error";
        if (camStatusPill) camStatusPill.className = "badge-pill status-red";
        if (statusPillText) statusPillText.textContent = "Error";
        if (statusPill) statusPill.className = "badge-pill status-red";
        showInterviewError(error || "Camera access could not be started. You can still proceed with audio recording.");
      } else if (status === "idle") {
        if (camStatusText) camStatusText.textContent = "Session Idle";
        if (camStatusPill) camStatusPill.className = "badge-pill status-gray";
        if (statusPillText) statusPillText.textContent = "Idle";
        if (statusPill) statusPill.className = "badge-pill status-gray";
        if (calibPill) {
          calibPill.textContent = "Not Calibrated";
          calibPill.className = "badge-pill status-gray";
        }
      }
    });
  }

  // Tab switching: Role vs Resume
  const resumeAutoloadNotice = document.getElementById("resume-autoload-notice");
  const resumeAutoloadText = document.getElementById("resume-autoload-text");
  const resumeClearBtn = document.getElementById("resume-clear-btn");

  /**
   * Auto-populate resume text from the most recent analysis for the CURRENT user
   */
  async function loadRecentAnalyzedResume(force = false) {
    if (!resumeTextarea) return;

    // Do not overwrite user's manual edits unless forced
    if (!force && resumeTextarea.value.trim().length > 0) {
      return;
    }

    const session = await getAuthSession();
    const currentUserId = session?.user?.id;

    let record = null;

    // 1. Try sessionStorage first (fastest, current session's analysis)
    try {
      const raw = sessionStorage.getItem("latest_resume_analysis");
      if (raw) {
        const parsed = JSON.parse(raw);
        // Only accept if not belonging to a different user
        if (parsed && (!parsed.userId || !currentUserId || parsed.userId === currentUserId)) {
          if (parsed.originalResumeText || parsed.parsedResumeText || parsed.resume_text || parsed.text) {
            record = parsed;
          }
        }
      }
    } catch (e) {
      console.warn("Could not parse latest_resume_analysis from sessionStorage:", e);
    }

    // 2. Fallback to user-scoped localStorage proofread_resume_history_${currentUserId}
    if (!record && currentUserId) {
      try {
        const rawHistory = localStorage.getItem(`proofread_resume_history_${currentUserId}`) || localStorage.getItem("proofread_resume_history");
        if (rawHistory) {
          const historyArr = JSON.parse(rawHistory);
          if (Array.isArray(historyArr) && historyArr.length > 0) {
            const found = historyArr.find((item) => item && (!item.userId || item.userId === currentUserId) && (item.originalResumeText || item.parsedResumeText || item.resume_text || item.text));
            if (found) {
              record = found;
            }
          }
        }
      } catch (e) {
        console.warn("Could not read proofread_resume_history from localStorage:", e);
      }
    }

    // 3. Fallback to API /api/resume/history to get user's genuine saved resume from Supabase
    if (!record && currentUserId) {
      try {
        const hRes = await fetchWithAuth(`${API_BASE_URL}/api/resume/history`);
        if (hRes && hRes.ok) {
          const hData = await hRes.json();
          if (hData && Array.isArray(hData.analyses) && hData.analyses.length > 0) {
            const latestSummary = hData.analyses[0];
            const detailRes = await fetchWithAuth(`${API_BASE_URL}/api/resume/analysis/${encodeURIComponent(latestSummary.id)}`);
            if (detailRes && detailRes.ok) {
              const dJson = await detailRes.json();
              const extracted = dJson.resumes?.extracted_text || dJson.improved_resume_text || "";
              if (extracted) {
                record = {
                  fileName: dJson.resumes?.file_name || latestSummary.file_name || "analyzed resume",
                  originalResumeText: extracted,
                  targetRole: dJson.resumes?.target_role || latestSummary.target_role,
                  userId: currentUserId,
                };
              }
            }
          }
        }
      } catch (err) {
        console.warn("Could not fetch user resume from backend:", err);
      }
    }

    if (record) {
      const parsedText = record.originalResumeText || record.parsedResumeText || record.resume_text || record.text || "";
      if (typeof parsedText === "string" && parsedText.trim().length > 0) {
        resumeTextarea.value = parsedText;
        interviewState.resumeText = parsedText;

        // Display the auto-load notice badge
        if (resumeAutoloadNotice) {
          if (resumeAutoloadText) {
            const fileName = record.fileName || record.file_name || "analyzed resume";
            resumeAutoloadText.textContent = `Auto-loaded parsed resume from: ${fileName}`;
          }
          if (resumeClearBtn) resumeClearBtn.style.display = "inline-block";
          resumeAutoloadNotice.style.display = "flex";
        }

        // Align target role if present
        const targetRole = record.targetRole || record.target_role;
        if (targetRole && roleSelect) {
          const options = Array.from(roleSelect.options).map((opt) => opt.value);
          if (options.includes(targetRole)) {
            roleSelect.value = targetRole;
            if (otherRoleGroup) otherRoleGroup.style.display = "none";
          } else {
            roleSelect.value = "Other";
            if (otherRoleGroup) otherRoleGroup.style.display = "block";
            if (customRoleInput) customRoleInput.value = targetRole;
          }
          interviewState.role = targetRole;
        }
        return;
      }
    }

    // No analyzed resume exists for this user: show clean helpful notice
    if (resumeAutoloadNotice && resumeAutoloadText) {
      resumeAutoloadText.innerHTML = `You have not analyzed a resume yet. <a href="/resume-analyzer.html" style="color: #60a5fa; text-decoration: underline; font-weight: 600; margin-left: 0.25rem;">Analyze a resume first</a> to unlock grounded questions, or paste your text below.`;
      if (resumeClearBtn) resumeClearBtn.style.display = "none";
      resumeAutoloadNotice.style.display = "flex";
    }
  }

  // Clear button on notice
  if (resumeClearBtn) {
    resumeClearBtn.addEventListener("click", () => {
      if (resumeTextarea) {
        resumeTextarea.value = "";
        interviewState.resumeText = "";
        resumeTextarea.focus();
      }
      if (resumeAutoloadNotice) {
        resumeAutoloadNotice.style.display = "none";
      }
    });
  }

  // Sync manual textarea edits with interviewState
  if (resumeTextarea) {
    resumeTextarea.addEventListener("input", () => {
      interviewState.resumeText = resumeTextarea.value;
      if (!resumeTextarea.value.trim() && resumeAutoloadNotice) {
        resumeAutoloadNotice.style.display = "none";
      }
    });
  }

  if (tabRole && tabResume) {
    tabRole.addEventListener("click", () => {
      interviewState.interviewType = "role";
      tabRole.classList.add("active");
      tabResume.classList.remove("active");
      if (roleFields) roleFields.style.display = "block";
      if (resumeFields) resumeFields.style.display = "none";
      clearError();
    });

    tabResume.addEventListener("click", () => {
      interviewState.interviewType = "resume";
      tabResume.classList.add("active");
      tabRole.classList.remove("active");
      if (roleFields) roleFields.style.display = "none";
      if (resumeFields) resumeFields.style.display = "block";
      clearError();
      loadRecentAnalyzedResume();
    });
  }

  // Show / hide custom role input when "Other" is selected
  if (roleSelect && otherRoleGroup) {
    roleSelect.addEventListener("change", () => {
      if (roleSelect.value === "Other") {
        otherRoleGroup.style.display = "block";
      } else {
        otherRoleGroup.style.display = "none";
      }
    });
  }

  function showError(msg) {
    if (errorMessage) {
      errorMessage.textContent = msg;
      errorMessage.style.display = "block";
    }
  }

  function clearError() {
    if (errorMessage) {
      errorMessage.textContent = "";
      errorMessage.style.display = "none";
    }
  }

  function showInterviewError(msg) {
    if (interviewErrorBanner) {
      interviewErrorBanner.textContent = msg;
      interviewErrorBanner.style.display = "block";
    }
  }

  function clearInterviewError() {
    if (interviewErrorBanner) {
      interviewErrorBanner.textContent = "";
      interviewErrorBanner.style.display = "none";
    }
  }

  function setLoading(loading, message = "Generating your interview questions...") {
    interviewState.isLoading = loading;
    if (startBtn) {
      startBtn.disabled = loading;
    }
    if (loadingIndicator) {
      if (loading) {
        const textSpan = loadingIndicator.querySelector(".loading-text");
        if (textSpan) textSpan.textContent = message;
        loadingIndicator.style.display = "flex";
      } else {
        loadingIndicator.style.display = "none";
      }
    }
  }

  /**
   * Initialize Camera & MediaPipe Face Monitoring
   * Uses the SAME camera + MediaPipe + gaze + face-monitor pipeline as test-camera.html.
   */
  async function startCameraAndMonitor() {
    if (!cameraController) {
      cameraController = new CameraController();
    }

    try {
      const ok = await cameraController.start(webcamVideo);
      if (!ok) {
        interviewState.cameraActive = false;
        return;
      }

      interviewState.cameraActive = true;
      if (camStatusText) camStatusText.textContent = "Camera Active";
      if (camStatusPill) camStatusPill.className = "badge-pill status-green";

      if (statusPillText) statusPillText.textContent = "Loading Model...";
      if (statusPill) statusPill.className = "badge-pill status-blue";

      // Initialize/start FaceMonitor using the exact sequence as test-camera.html
      if (faceMonitor) {
        faceMonitor.stop();
        faceMonitor = null;
      }

      faceMonitor = new FaceMonitor({
        onWarning: (msg, key, kind) => {
          if (monitorNotice) {
            monitorNotice.textContent = `[${key.toUpperCase()}] ${msg}`;
            monitorNotice.className = "monitor-notice visible warning";
            setTimeout(() => {
              if (monitorNotice) monitorNotice.className = "monitor-notice";
            }, 4000);
          }
        },
        onStatus: (state) => {
          // Live display matching test-camera.html:
          // 1. Face Count
          if (valFaceStatus) {
            valFaceStatus.textContent =
              state.faceStatus === "one" ? "1 Face" :
              state.faceStatus === "multiple" ? "Multiple" : "None";
          }
          // 2. Monitoring State
          if (valMonitoringState) {
            valMonitoringState.textContent = state.monitoringState || "NORMAL";
          }
          // 3. Head Orientation
          if (valHeadOrientation) {
            valHeadOrientation.textContent =
              state.engagement === "facing" ? "Facing" :
              state.engagement === "away" ? "Turned Away" : "Unknown";
          }
          // 4. Gaze Direction
          if (valGazeDirection) {
            valGazeDirection.textContent = state.gazeDirection || "unknown";
          }
          // 5. Attention
          if (valAttention) {
            valAttention.textContent = state.attentionState || "calibrating";
          }
          // 6. Calibration State
          if (valCalibration) {
            if (state.calibrationStatus === "calibrating") {
              valCalibration.textContent = "Calibrating...";
            } else if (state.calibrationStatus === "calibrated") {
              valCalibration.textContent = "Calibrated";
            } else {
              valCalibration.textContent = "Default Baseline";
            }
          }
          if (calibPill) {
            if (state.calibrationStatus === "calibrating") {
              calibPill.textContent = "Calibrating...";
              calibPill.className = "badge-pill status-blue";
            } else if (state.calibrationStatus === "calibrated") {
              calibPill.textContent = "Calibrated";
              calibPill.className = "badge-pill status-green";
            } else {
              calibPill.textContent = "Default Baseline";
              calibPill.className = "badge-pill status-gray";
            }
          }
          // 7. Warning State
          if (valWarningState) {
            valWarningState.textContent = `${state.warningLevel || 0} / 2`;
          }
          if (videoWrapper) {
            videoWrapper.className = `video-wrapper warning-level-${state.warningLevel || 0}`;
          }

          // Overlay status pill
          if (statusPill && statusPillText) {
            const mState = state.monitoringState;
            if (mState === "NORMAL") {
              statusPillText.textContent = "Attentive";
              statusPill.className = "badge-pill status-green";
            } else if (mState === "LOOKING_AWAY") {
              statusPillText.textContent = "Looking Away";
              statusPill.className = "badge-pill status-yellow";
            } else if (mState === "CALIBRATING") {
              statusPillText.textContent = "Calibrating";
              statusPill.className = "badge-pill status-blue";
            } else if (mState === "NO_FACE") {
              statusPillText.textContent = "No Face";
              statusPill.className = "badge-pill status-red";
            } else if (mState === "MULTIPLE_FACES") {
              statusPillText.textContent = "Multiple Faces";
              statusPill.className = "badge-pill status-red";
            } else if (mState === "UNCERTAIN") {
              statusPillText.textContent = "Uncertain";
              statusPill.className = "badge-pill status-gray";
            } else {
              statusPillText.textContent = mState || "Active";
              statusPill.className = "badge-pill status-green";
            }
          }
        },
      });

      await faceMonitor.start(webcamVideo);
    } catch (err) {
      console.warn("Camera start failure:", err);
      showInterviewError("Camera could not be started. You can still proceed with audio recording.");
      if (camStatusText) camStatusText.textContent = "Unavailable";
      if (camStatusPill) camStatusPill.className = "badge-pill status-gray";
      interviewState.cameraActive = false;
    }
  }

  /**
   * Render Question by Index
   */
  function renderCurrentQuestion() {
    const idx = interviewState.currentQuestionIndex;
    const questions = interviewState.questions;

    if (!questions || questions.length < 5 || idx >= questions.length) {
      showInterviewError("Interview questions not loaded properly.");
      return;
    }

    const currentQ = questions[idx];

    // Update Question Card DOM
    if (questionBadge) {
      questionBadge.textContent = `Question ${idx + 1} of ${questions.length}`;
    }
    if (questionCategory) {
      questionCategory.textContent = currentQ.category || `Category ${idx + 1}`;
    }
    if (questionText) {
      questionText.textContent = currentQ.text || "";
    }

    if (questionMetaRole) {
      questionMetaRole.textContent = interviewState.role;
    }
    if (questionMetaExp) {
      questionMetaExp.textContent = interviewState.experienceLevel;
    }

    // Update Next Question button text for last question vs previous questions
    if (nextQuestionBtn) {
      if (idx === questions.length - 1) {
        nextQuestionBtn.innerHTML = `
          Complete Interview & View Report
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
        `;
        nextQuestionBtn.classList.add("btn-complete");
      } else {
        nextQuestionBtn.innerHTML = `
          Next Question
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M5 13h11.86l-5.43 5.43 1.42 1.42L21.14 12l-8.29-8.29-1.42 1.42L16.86 11H5v2z"/></svg>
        `;
        nextQuestionBtn.classList.remove("btn-complete");
      }
    }

    // Reset Answer & Evaluation View for new question
    resetRecordingUI();
    if (transcriptSection) transcriptSection.style.display = "none";
    if (evalSection) evalSection.style.display = "none";
    if (actionControls) actionControls.style.display = "none";
    clearInterviewError();
  }

  /**
   * Display Question 1 and initiate camera
   */
  function displayQuestionOne() {
    interviewState.currentQuestionIndex = 0;
    interviewState.answers = [];
    interviewState.transcript = "";
    interviewState.evaluation = null;
    renderCurrentQuestion();

    // Switch view from setup to interview room
    if (setupSection) setupSection.style.display = "none";
    if (reportSection) reportSection.style.display = "none";
    if (interviewSection) interviewSection.style.display = "block";

    // Start real camera and face monitor
    startCameraAndMonitor();
  }

  /**
   * Reset Recording UI Elements
   */
  function resetRecordingUI() {
    interviewState.isRecording = false;
    interviewState.isTranscribing = false;
    interviewState.isEvaluating = false;

    if (recordingTimerInterval) {
      clearInterval(recordingTimerInterval);
      recordingTimerInterval = null;
    }

    if (recordBtn) {
      recordBtn.disabled = false;
      recordBtn.className = "record-btn record-idle";
    }
    if (recordingDot) {
      recordingDot.style.display = "none";
    }
    if (recordingBtnText) {
      recordingBtnText.textContent = "Start Answer";
    }
    if (recordingTimer) {
      recordingTimer.textContent = "00:00";
      recordingTimer.style.display = "none";
    }
    if (recordingStatusText) {
      recordingStatusText.textContent = "Click 'Start Answer' and speak clearly into your microphone.";
    }
  }

  /**
   * Calculate Estimated Delivery & Confidence Metrics
   * Deterministically combines speech pace (WPM), filler density, visual attention, and fluency.
   */
  function calculateDeliveryConfidence(transcript, durationSec, faceStats, fluencyScore) {
    const raw = (transcript || "").trim();
    const words = raw.split(/\s+/).filter((w) => w && !/^[\.,!?;:\-_'"`~@#$%^&*()+=\[\]{}|\\/<>]+$/.test(w));
    const wordCount = words.length;
    const durationSeconds = Math.max(1, durationSec || (wordCount > 0 ? Math.max(3, wordCount * 0.45) : 5));
    const durationMinutes = durationSeconds / 60;
    const wpm = Math.round(wordCount / durationMinutes);

    // Detect filler words / verbal ticks
    const fillerRegex = /\b(um|uh|er|ah|like|you know|basically|actually|sort of|kind of|i mean|right)\b/gi;
    const fillers = raw.match(fillerRegex) || [];
    const fillerCount = fillers.length;
    const fillerRatio = wordCount > 0 ? (fillerCount / wordCount) : 0;

    // Visual attention percentage
    let attentionPct = 100;
    if (faceStats && faceStats.monitoredMs > 0) {
      attentionPct = Math.max(0, Math.min(100, Math.round((faceStats.attentionMs / faceStats.monitoredMs) * 100)));
    }

    // Pace rating & score (Optimal: 110 - 165 WPM)
    let paceScore = 100;
    let paceRating = "Optimal Pace";
    if (wpm === 0) {
      paceScore = 0;
      paceRating = "No Speech";
    } else if (wpm < 80) {
      paceScore = Math.max(30, Math.round(40 + (wpm / 80) * 40));
      paceRating = "Deliberate / Slow";
    } else if (wpm < 110) {
      paceScore = 85;
      paceRating = "Moderate Pace";
    } else if (wpm <= 165) {
      paceScore = 100;
      paceRating = "Optimal Pace";
    } else if (wpm <= 190) {
      paceScore = 85;
      paceRating = "Fast Pace";
    } else {
      paceScore = Math.max(40, Math.round(100 - (wpm - 190) * 1.5));
      paceRating = "Rapid Pace";
    }

    // Filler control score (0% -> 100, 5% -> 75, 10%+ -> <=50)
    let fillerScore = 100;
    if (wordCount > 0) {
      fillerScore = Math.max(25, Math.round(100 - (fillerRatio * 500)));
    }

    // Fluency score
    const fluency = typeof fluencyScore === "number" ? fluencyScore : 75;

    // Composite Delivery Score (0-100)
    let deliveryScore = 0;
    if (wordCount > 0) {
      deliveryScore = Math.round((paceScore * 0.30) + (fillerScore * 0.25) + (attentionPct * 0.20) + (fluency * 0.25));
      deliveryScore = Math.min(100, Math.max(0, deliveryScore));
    }

    return {
      score: deliveryScore,
      wpm,
      wordCount,
      durationSec: durationSeconds,
      fillerCount,
      fillerWords: Array.from(new Set(fillers.map((f) => f.toLowerCase()))),
      attentionPct,
      paceRating,
    };
  }

  let lastRecordingDurationSec = 0;

  /**
   * Start Microphone Audio Recording
   */
  async function startRecording() {
    clearInterviewError();
    recordedAudioChunks = [];

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error("Microphone recording is not supported in this browser.");
      }

      if (typeof MediaRecorder === "undefined") {
        throw new Error("MediaRecorder API is not available in this browser.");
      }

      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      interviewState.microphoneActive = true;

      const options = supportedAudioMimeType ? { mimeType: supportedAudioMimeType } : {};
      mediaRecorder = new MediaRecorder(audioStream, options);

      mediaRecorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          recordedAudioChunks.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        // Stop audio tracks so mic indicator turns off
        audioStream.getTracks().forEach((track) => track.stop());
        interviewState.microphoneActive = false;

        const blobMime = supportedAudioMimeType || "audio/webm";
        const audioBlob = new Blob(recordedAudioChunks, { type: blobMime });

        if (audioBlob.size === 0) {
          showInterviewError("The recording was empty. Please click 'Start Answer' to try again.");
          resetRecordingUI();
          return;
        }

        // Process audio: Transcribe with Groq Whisper then Evaluate with Groq
        await processAnswerAudio(audioBlob, lastRecordingDurationSec);
      };

      mediaRecorder.start(250); // Collect in 250ms chunks
      interviewState.isRecording = true;

      // Update UI for recording
      if (recordBtn) {
        recordBtn.className = "record-btn record-active";
      }
      if (recordingDot) {
        recordingDot.style.display = "inline-block";
      }
      if (recordingBtnText) {
        recordingBtnText.textContent = "Stop Answer";
      }
      if (recordingTimer) {
        recordingTimer.style.display = "inline-block";
        recordingTimer.textContent = "00:00";
      }
      if (recordingStatusText) {
        recordingStatusText.textContent = "Recording in progress... Speak your answer now.";
      }

      recordingStartTime = Date.now();
      recordingTimerInterval = setInterval(() => {
        const elapsed = Date.now() - recordingStartTime;
        if (recordingTimer) {
          recordingTimer.textContent = formatTime(elapsed);
        }
      }, 500);

    } catch (err) {
      console.warn("Microphone access failure:", err);
      const name = err && err.name;
      let userMsg = "Microphone access was denied or unavailable. Please check browser permissions.";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        userMsg = "Microphone permission was denied. Please allow microphone access in your browser settings.";
      } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        userMsg = "No microphone found. Please connect a microphone and try again.";
      }
      showInterviewError(userMsg);
      resetRecordingUI();
    }
  }

  /**
   * Stop Audio Recording
   */
  function stopRecording() {
    lastRecordingDurationSec = Math.max(1, Math.round((Date.now() - recordingStartTime) / 1000));
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
    if (recordingTimerInterval) {
      clearInterval(recordingTimerInterval);
      recordingTimerInterval = null;
    }
    if (recordBtn) {
      recordBtn.disabled = true;
    }
    if (recordingStatusText) {
      recordingStatusText.textContent = "Processing your spoken audio with Groq Whisper...";
    }
  }

  /**
   * Submit Transcript to Groq Evaluation Endpoint & Update State
   */
  async function evaluateAndStoreTranscript(transcriptText, targetIndex = null, targetQ = null, durationSec = 0) {
    const qIndex = (typeof targetIndex === "number" && targetIndex >= 0) ? targetIndex : interviewState.currentQuestionIndex;
    const activeQ = targetQ || (interviewState.questions && interviewState.questions[qIndex]);

    if (!activeQ || !activeQ.text) {
      throw new Error("Cannot evaluate answer: current question is not loaded.");
    }

    let transcript = (transcriptText || "").trim();
    if (!transcript) {
      transcript = ".";
    }

    interviewState.transcript = transcript;
    interviewState.isTranscribing = false;

    // Display Transcript in UI
    if (transcriptSection) transcriptSection.style.display = "block";
    if (transcriptTextEl) {
      const isPunctuationOnly = !transcript.replace(/[\s\.,!?;:\-_'"`~@#$%^&*()+=\[\]{}|\\/<>]/g, "");
      transcriptTextEl.textContent = isPunctuationOnly ? `(No substantive answer detected)` : `"${transcript}"`;
    }

    // Submit to Groq Evaluation Endpoint
    interviewState.isEvaluating = true;
    if (recordingStatusText) {
      recordingStatusText.textContent = "Evaluating your answer across 6 dimensions with Groq AI...";
    }

    const evalPayload = {
      role: interviewState.role,
      difficulty: interviewState.experienceLevel === "Senior" ? "Advanced" : (interviewState.experienceLevel === "Fresher" || interviewState.experienceLevel === "Junior" ? "Beginner" : "Intermediate"),
      question: activeQ.text,
      transcript: transcript,
      questionIndex: qIndex + 1,
      questionSlot: activeQ.slot || `slot_${qIndex + 1}`,
      interview_mode: interviewState.interviewType === "resume" ? "resume" : "role",
      resume_context: interviewState.interviewType === "resume" ? (interviewState.resumeText || null) : null,
    };

    try {
      const evalRes = await fetchWithAuth(`${API_BASE_URL}/api/interview/evaluate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(evalPayload),
      });

      if (!evalRes.ok) {
        let errDetail = "Evaluation service failed. Please try again.";
        try {
          const errJson = await evalRes.json();
          if (errJson && errJson.detail) errDetail = errJson.detail;
        } catch (_) {}
        throw new Error(errDetail);
      }

      const evalData = await evalRes.json();
      interviewState.evaluation = evalData;
      interviewState.isEvaluating = false;

      // Calculate estimated delivery & confidence metrics
      const faceStats = faceMonitor ? faceMonitor.stats : null;
      const fluencyScore = (evalData.scores && (evalData.scores.sentenceFormation || evalData.scores.clarity)) || 75;
      const delivery = calculateDeliveryConfidence(transcript, durationSec || lastRecordingDurationSec, faceStats, fluencyScore);

      // Store in answers array for future reporting
      const isFinalQuestion = qIndex >= interviewState.questions.length - 1;
      interviewState.answers[qIndex] = {
        questionNumber: qIndex + 1,
        question: activeQ.text,
        category: activeQ.category,
        slot: activeQ.slot,
        transcript: transcript,
        scores: evalData.scores,
        answerScore: evalData.answerScore,
        verdict: evalData.verdict || "",
        detectedKeywords: evalData.detectedKeywords || [],
        missingPoints: evalData.missingPoints || [],
        strengths: evalData.strengths || [],
        improvements: evalData.improvements || [],
        betterAnswer: evalData.betterAnswer || "",
        delivery: delivery,
        evaluation: evalData,
        status: "answered",
      };

      // Display Evaluation
      renderEvaluation(evalData, delivery);

      // Re-enable record button (for re-try if desired) and show Next Question button
      if (recordBtn) {
        recordBtn.disabled = false;
        recordBtn.className = "record-btn record-idle";
      }
      if (recordingBtnText) {
        recordingBtnText.textContent = "Re-Record Answer";
      }
      if (recordingStatusText) {
        recordingStatusText.textContent = isFinalQuestion
          ? "Question 5 evaluation complete! Click 'Complete Interview & View Report' to see your comprehensive summary."
          : "Evaluation complete! Review your feedback or continue to the next question.";
      }
      if (nextQuestionBtn) {
        if (isFinalQuestion) {
          nextQuestionBtn.innerHTML = `
            Complete Interview & View Report
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>
          `;
          nextQuestionBtn.classList.add("btn-complete");
        } else {
          nextQuestionBtn.innerHTML = `
            Next Question
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M5 13h11.86l-5.43 5.43 1.42 1.42L21.14 12l-8.29-8.29-1.42 1.42L16.86 11H5v2z"/></svg>
          `;
          nextQuestionBtn.classList.remove("btn-complete");
        }
      }
      if (actionControls) {
        actionControls.style.display = "flex";
      }

      return evalData;
    } catch (err) {
      interviewState.isEvaluating = false;
      throw err;
    }
  }

  if (typeof window !== "undefined") {
    window.__submitTranscript = evaluateAndStoreTranscript;
  }

  /**
   * Transcribe Audio and Evaluate Answer
   */
  async function processAnswerAudio(audioBlob, durationSec = 0) {
    if (interviewState.isTranscribing || interviewState.isEvaluating) {
      console.warn("Audio processing or evaluation already in progress. Ignoring duplicate trigger.");
      return;
    }

    const targetIndex = interviewState.currentQuestionIndex;
    const targetQuestion = interviewState.questions ? interviewState.questions[targetIndex] : null;

    if (!targetQuestion) {
      showInterviewError("Cannot process answer: active question not found.");
      resetRecordingUI();
      return;
    }

    interviewState.isTranscribing = true;
    if (recordingStatusText) {
      recordingStatusText.textContent = "Transcribing your answer via Groq Whisper...";
    }

    let transcript = "";

    try {
      // 1. Submit Audio to Whisper Endpoint
      const formData = new FormData();
      const ext = supportedAudioMimeType.includes("mp4") ? "mp4" : "webm";
      formData.append("file", audioBlob, `answer.${ext}`);

      const transcribeRes = await fetchWithAuth(`${API_BASE_URL}/api/interview/transcribe`, {
        method: "POST",
        body: formData,
      });

      if (!transcribeRes.ok) {
        let errDetail = "Transcription service failed. Please try answering again.";
        try {
          const errJson = await transcribeRes.json();
          if (errJson && errJson.detail) errDetail = errJson.detail;
        } catch (_) {}
        throw new Error(errDetail);
      }

      const transcribeData = await transcribeRes.json();
      transcript = (transcribeData.text || "").trim();
      await evaluateAndStoreTranscript(transcript, targetIndex, targetQuestion, durationSec);
    } catch (err) {
      console.error("Answer processing failure:", err);
      interviewState.isTranscribing = false;
      interviewState.isEvaluating = false;
      showInterviewError(err.message || "An error occurred while processing your answer.");
      resetRecordingUI();
      if (recordBtn) {
        recordBtn.disabled = false;
        if (recordingBtnText) recordingBtnText.textContent = "Start Answer";
      }
    }
  }

  /**
   * Render Evaluation Results Card
   */
  function renderEvaluation(evalData, deliveryData = null) {
    if (!evalSection || !evalData) return;

    evalSection.style.display = "block";

    if (evalScoreOverall) {
      evalScoreOverall.textContent = `${evalData.answerScore ?? 0} / 100`;
    }

    // Interviewer Verdict
    if (evalVerdictContainer && evalVerdictText) {
      if (evalData.verdict) {
        evalVerdictText.textContent = evalData.verdict;
        evalVerdictContainer.style.display = "flex";
      } else {
        evalVerdictContainer.style.display = "none";
      }
    }

    // Estimated Delivery & Confidence Banner
    if (evalDeliveryContainer && evalDeliveryScore) {
      if (deliveryData && typeof deliveryData.score === "number") {
        evalDeliveryScore.textContent = `${deliveryData.score}%`;
        if (evalDeliveryMeta) {
          evalDeliveryMeta.innerHTML = `
            <span>${deliveryData.wpm} WPM (${deliveryData.paceRating})</span>
            <span>${deliveryData.fillerCount} Fillers</span>
            <span>${deliveryData.attentionPct}% Gaze Attention</span>
          `;
        }
        evalDeliveryContainer.style.display = "flex";
      } else {
        evalDeliveryContainer.style.display = "none";
      }
    }

    // Detected Keywords / Technologies
    if (evalKeywordsSection && evalKeywordsList) {
      const kws = Array.isArray(evalData.detectedKeywords) ? evalData.detectedKeywords : [];
      if (kws.length > 0) {
        evalKeywordsList.innerHTML = kws.map((k) => `<span class="keyword-chip"><span style="color:#38bdf8;">•</span> ${k}</span>`).join("");
        evalKeywordsSection.style.display = "block";
      } else {
        evalKeywordsSection.style.display = "none";
      }
    }

    // 6-Category Scores
    if (evalScoresGrid && evalData.scores) {
      const categoryLabels = {
        englishQuality: "English Quality",
        grammar: "Grammar",
        sentenceFormation: "Sentence Formation",
        clarity: "Clarity",
        relevance: "Relevance",
        answerQuality: "Answer Quality",
      };

      evalScoresGrid.innerHTML = "";
      for (const [key, label] of Object.entries(categoryLabels)) {
        const scoreVal = evalData.scores[key] ?? 0;
        const box = document.createElement("div");
        box.className = "eval-score-item";
        box.innerHTML = `
          <div class="score-label">${label}</div>
          <div class="score-val">${scoreVal}<span class="score-max">/100</span></div>
          <div class="score-bar-bg"><div class="score-bar-fill" style="width: ${Math.min(scoreVal, 100)}%;"></div></div>
        `;
        evalScoresGrid.appendChild(box);
      }
    }

    // Strengths
    if (evalStrengths && Array.isArray(evalData.strengths)) {
      evalStrengths.innerHTML = evalData.strengths.map((s) => `<li>${s}</li>`).join("");
    }

    // Missing Points / Gaps
    if (evalMissingSection && evalMissingPoints) {
      const gaps = Array.isArray(evalData.missingPoints) ? evalData.missingPoints : [];
      if (gaps.length > 0) {
        evalMissingPoints.innerHTML = gaps.map((g) => `<li>${g}</li>`).join("");
        evalMissingSection.style.display = "block";
      } else {
        evalMissingSection.style.display = "none";
      }
    }

    // Improvements
    if (evalImprovements && Array.isArray(evalData.improvements)) {
      evalImprovements.innerHTML = evalData.improvements.map((i) => `<li>${i}</li>`).join("");
    }

    // Better Answer
    if (evalBetterAnswer && evalData.betterAnswer) {
      evalBetterAnswer.textContent = evalData.betterAnswer;
    }
  }

  // Answer Record Button Click
  if (recordBtn) {
    recordBtn.addEventListener("click", () => {
      if (!interviewState.isRecording) {
        startRecording();
      } else {
        stopRecording();
      }
    });
  }

  /**
   * Complete Stop & Teardown of Camera, Face Monitoring, and Microphone
   */
  function stopAllMedia() {
    if (faceMonitor) {
      try {
        faceMonitor.stop();
      } catch (_) {}
      faceMonitor = null;
    }
    if (cameraController) {
      try {
        cameraController.stop();
      } catch (_) {}
    }
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try {
        mediaRecorder.stop();
      } catch (_) {}
    }
    if (webcamVideo && webcamVideo.srcObject) {
      try {
        const stream = webcamVideo.srcObject;
        if (stream && stream.getTracks) {
          stream.getTracks().forEach((track) => track.stop());
        }
        webcamVideo.srcObject = null;
      } catch (_) {}
    }
    interviewState.cameraActive = false;
    interviewState.microphoneActive = false;
    interviewState.isRecording = false;
  }

  /**
   * Display Final Interview Report
   * Teardown all media, compute deterministic metrics, fetch Groq summary, render report.
   */
  async function showFinalReport() {
    // 1. Capture attention telemetry before teardown
    const faceStats = faceMonitor ? faceMonitor.stats : null;
    const finalWarningLevel = faceMonitor ? faceMonitor.warningLevel : 0;

    // Immediately terminate camera, mic, and face monitoring
    stopAllMedia();

    // 2. Hide interview room and show report section
    if (interviewSection) interviewSection.style.display = "none";
    if (setupSection) setupSection.style.display = "none";
    if (reportSection) reportSection.style.display = "flex";
    window.scrollTo({ top: 0, behavior: "smooth" });

    // Compute attention and delivery metrics
    let attentionPercentage = 100;
    let lookAwayIncidents = 0;
    if (faceStats && faceStats.monitoredMs > 0) {
      attentionPercentage = Math.max(0, Math.min(100, Math.round((faceStats.attentionMs / faceStats.monitoredMs) * 100)));
      lookAwayIncidents = faceStats.attentionAwayEvents || 0;
    }
    const warningCountStr = `${finalWarningLevel}/2`;
    const attentionStatus = (attentionPercentage >= 80 && finalWarningLevel === 0) ? "Good" : "Needs Attention";

    if (reportAttentionPercentage) reportAttentionPercentage.textContent = `${attentionPercentage}%`;

    // 3. Update subtitle
    if (reportSubtitle) {
      reportSubtitle.textContent = `Role: ${interviewState.role} • Experience: ${interviewState.experienceLevel}`;
    }

    // 4. Compute deterministic scoring & delivery telemetry
    const catKeys = [
      { key: "englishQuality", label: "English Quality", color: "#38bdf8" },
      { key: "grammar", label: "Grammar", color: "#818cf8" },
      { key: "sentenceFormation", label: "Sentence Formation", color: "#a78bfa" },
      { key: "clarity", label: "Clarity", color: "#34d399" },
      { key: "relevance", label: "Relevance", color: "#fbbf24" },
      { key: "answerQuality", label: "Answer Quality", color: "#f472b6" },
    ];

    const allAnswers = interviewState.answers.filter(Boolean);
    const evaluatedAnswers = allAnswers.filter((a) => a.status !== "skipped" && a.scores);

    let overallScore = null;
    const categoryScores = {};

    let totalWpm = 0;
    let totalFillers = 0;
    let totalDeliveryScore = 0;
    let deliveryCount = 0;

    if (evaluatedAnswers.length > 0) {
      for (const cat of catKeys) {
        const vals = evaluatedAnswers.map((a) => Number(a.scores[cat.key]) || 0);
        categoryScores[cat.key] = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
      }

      const perQuestionScores = evaluatedAnswers.map((a) => {
        if (typeof a.answerScore === "number") return a.answerScore;
        const vals = catKeys.map((c) => Number(a.scores[c.key]) || 0);
        return Math.round(vals.reduce((s, v) => s + v, 0) / 6);
      });

      overallScore = Math.round(perQuestionScores.reduce((s, v) => s + v, 0) / perQuestionScores.length);

      evaluatedAnswers.forEach((a) => {
        if (a.delivery) {
          totalWpm += (a.delivery.wpm || 0);
          totalFillers += (a.delivery.fillerCount || 0);
          totalDeliveryScore += (a.delivery.score || 0);
          deliveryCount++;
        }
      });
    }

    const avgWpm = deliveryCount > 0 ? Math.round(totalWpm / deliveryCount) : 0;
    const avgDeliveryScore = deliveryCount > 0 ? Math.round(totalDeliveryScore / deliveryCount) : (overallScore || 0);

    if (reportDeliveryScore) reportDeliveryScore.textContent = `${avgDeliveryScore}%`;
    if (reportAvgWpm) reportAvgWpm.textContent = `${avgWpm} WPM`;
    if (reportTotalFillers) reportTotalFillers.textContent = `${totalFillers} detected`;
    if (reportDeliveryStatusPill) {
      const deliveryStatus = avgDeliveryScore >= 80 ? "High Confidence" : (avgDeliveryScore >= 60 ? "Moderate Delivery" : "Needs Delivery Polish");
      reportDeliveryStatusPill.textContent = deliveryStatus;
      reportDeliveryStatusPill.className = `badge-pill ${avgDeliveryScore >= 75 ? "status-green" : "status-yellow"}`;
    }

    // Render Overall Score & Rating
    if (reportOverallScore) {
      reportOverallScore.textContent = overallScore !== null ? overallScore : "N/A";
    }

    if (reportOverallRating) {
      if (overallScore === null) {
        reportOverallRating.textContent = "No Evaluated Answers";
        reportOverallRating.className = "score-rating-pill status-gray";
      } else if (overallScore >= 85) {
        reportOverallRating.textContent = "Strong Hire Recommendation";
        reportOverallRating.className = "score-rating-pill status-green";
      } else if (overallScore >= 70) {
        reportOverallRating.textContent = "Hire / Strong Fit";
        reportOverallRating.className = "score-rating-pill status-green";
      } else if (overallScore >= 50) {
        reportOverallRating.textContent = "Developing / Potential";
        reportOverallRating.className = "score-rating-pill status-yellow";
      } else {
        reportOverallRating.textContent = "Needs More Preparation";
        reportOverallRating.className = "score-rating-pill status-red";
      }
    }

    // Render 6 Dimensions Breakdown Grid
    if (reportDimensionsGrid) {
      reportDimensionsGrid.innerHTML = "";
      for (const cat of catKeys) {
        const val = categoryScores[cat.key] ?? (overallScore !== null ? 0 : 0);
        const item = document.createElement("div");
        item.className = "dimension-item";
        item.innerHTML = `
          <div class="dim-header">
            <span>${cat.label}</span>
            <span class="dim-val">${overallScore !== null ? val : "N/A"}<span style="font-size:0.75rem;font-weight:normal;color:var(--text-dim);"> / 100</span></span>
          </div>
          <div class="dim-bar-track">
            <div class="dim-bar-fill" style="width: ${overallScore !== null ? Math.min(val, 100) : 0}%; background: ${cat.color};"></div>
          </div>
        `;
        reportDimensionsGrid.appendChild(item);
      }
    }

    // Render Question-by-Question Detailed Review
    if (reportQuestionsList) {
      reportQuestionsList.innerHTML = "";
      interviewState.questions.forEach((q, idx) => {
        const ans = interviewState.answers[idx];
        const card = document.createElement("div");
        card.className = "question-review-card";

        const qScore = ans && typeof ans.answerScore === "number" ? `${ans.answerScore} / 100` : "Not Answered";
        const qScoreColor = ans && ans.answerScore >= 70 ? "status-green" : (ans && ans.answerScore >= 50 ? "status-yellow" : (ans ? "status-red" : "status-gray"));
        const transcriptDisplay = ans && ans.transcript && ans.transcript.trim()
          ? `"${ans.transcript.trim()}"`
          : (ans ? `(No substantive answer detected)` : `Question not answered`);

        let verdictBox = "";
        if (ans && ans.verdict) {
          verdictBox = `
            <div style="background: rgba(37, 99, 235, 0.08); border-left: 3px solid var(--info-blue); padding: 0.5rem 0.75rem; border-radius: 0 0.4rem 0.4rem 0; font-size: 0.88rem; color: #e0f2fe; margin-top: 0.35rem;">
              <strong>Interviewer Verdict:</strong> ${ans.verdict}
            </div>
          `;
        }

        let keywordsCloud = "";
        if (ans && Array.isArray(ans.detectedKeywords) && ans.detectedKeywords.length > 0) {
          keywordsCloud = `
            <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.35rem;">
              ${ans.detectedKeywords.map((k) => `<span class="keyword-chip" style="font-size: 0.7rem; padding: 0.15rem 0.45rem;">• ${k}</span>`).join("")}
            </div>
          `;
        }

        let scoresStrip = "";
        if (ans && ans.scores) {
          const delText = ans.delivery ? `<span class="score-mini-pill" style="border-color: rgba(56,189,248,0.3); color: #7dd3fc;">Delivery: <strong>${ans.delivery.score}% (${ans.delivery.wpm} WPM)</strong></span>` : "";
          scoresStrip = `
            <div class="q-review-scores-strip">
              <span class="score-mini-pill">English: <strong>${ans.scores.englishQuality ?? 0}</strong></span>
              <span class="score-mini-pill">Grammar: <strong>${ans.scores.grammar ?? 0}</strong></span>
              <span class="score-mini-pill">Structure: <strong>${ans.scores.sentenceFormation ?? 0}</strong></span>
              <span class="score-mini-pill">Clarity: <strong>${ans.scores.clarity ?? 0}</strong></span>
              <span class="score-mini-pill">Relevance: <strong>${ans.scores.relevance ?? 0}</strong></span>
              <span class="score-mini-pill">Quality: <strong>${ans.scores.answerQuality ?? 0}</strong></span>
              ${delText}
            </div>
          `;
        }

        const strengthsBullets = ans && Array.isArray(ans.strengths) && ans.strengths.length
          ? ans.strengths.map((s) => `<li>${s}</li>`).join("")
          : `<li>No specific strengths recorded.</li>`;

        const missingPointsBullets = ans && Array.isArray(ans.missingPoints) && ans.missingPoints.length
          ? ans.missingPoints.map((m) => `<li style="color: #fca5a5;">${m}</li>`).join("")
          : "";

        const improvementsBullets = ans && Array.isArray(ans.improvements) && ans.improvements.length
          ? ans.improvements.map((i) => `<li>${i}</li>`).join("")
          : `<li>No improvements recorded.</li>`;

        const betterAnswerBox = ans && ans.betterAnswer
          ? `
            <div class="q-review-better-answer">
              <div class="q-review-better-title">Model Spoken Answer Example:</div>
              <div>${ans.betterAnswer}</div>
            </div>
          `
          : "";

        card.innerHTML = `
          <div class="q-review-top">
            <div class="q-review-badges">
              <span class="badge-pill status-blue" style="font-size:0.75rem;">Question ${idx + 1} of 5</span>
              <span class="badge-pill status-gray" style="font-size:0.75rem;">${q.category || `Category ${idx + 1}`}</span>
            </div>
            <span class="badge-pill ${qScoreColor}">${qScore}</span>
          </div>
          <div class="q-review-text">${q.text}</div>
          <div class="q-review-transcript-box">${transcriptDisplay}</div>
          ${verdictBox}
          ${keywordsCloud}
          ${scoresStrip}
          <div class="q-review-feedback">
            <div class="q-review-col">
              <div class="q-review-col-title green">Strengths</div>
              <ul class="report-list">${strengthsBullets}</ul>
            </div>
            <div class="q-review-col">
              <div class="q-review-col-title yellow">Areas for Improvement</div>
              <ul class="report-list">${improvementsBullets}</ul>
              ${missingPointsBullets ? `<div class="q-review-col-title" style="color: #f87171; margin-top: 0.4rem;">Missing Concepts</div><ul class="report-list">${missingPointsBullets}</ul>` : ""}
            </div>
          </div>
          ${betterAnswerBox}
        `;
        reportQuestionsList.appendChild(card);
      });
    }

    // Default immediate client-side aggregation for strengths and improvements
    const clientStrengths = [];
    const clientImprovements = [];
    allAnswers.forEach((a) => {
      if (a && Array.isArray(a.strengths)) {
        a.strengths.forEach((s) => {
          if (s && !s.includes("No substantive") && !clientStrengths.includes(s)) {
            clientStrengths.push(s);
          }
        });
      }
      if (a && Array.isArray(a.improvements)) {
        a.improvements.forEach((i) => {
          if (i && !clientImprovements.includes(i)) {
            clientImprovements.push(i);
          }
        });
      }
    });

    if (reportStrengthsList) {
      const sToShow = clientStrengths.length > 0 ? clientStrengths.slice(0, 4) : ["Answers submitted during interview."];
      reportStrengthsList.innerHTML = sToShow.map((s) => `<li>${s}</li>`).join("");
    }
    if (reportImprovementsList) {
      const iToShow = clientImprovements.length > 0 ? clientImprovements.slice(0, 4) : ["Continue practicing answers with structured examples."];
      reportImprovementsList.innerHTML = iToShow.map((i) => `<li>${i}</li>`).join("");
    }

    // 5. Call Backend POST /api/interview/report for Groq AI Performance Summary & Verdict
    if (reportAiSummary) {
      reportAiSummary.textContent = "Analyzing full interview session with Groq AI...";
    }
    if (reportOverallVerdict) {
      reportOverallVerdict.textContent = "Generating comprehensive interviewer verdict...";
    }

    let reportVerdictText = "";

    try {
      const difficultyMap = {
        "Fresher": "Beginner",
        "Junior": "Beginner",
        "Mid-Level": "Intermediate",
        "Senior": "Advanced",
      };
      const backendDifficulty = difficultyMap[interviewState.experienceLevel] || "Intermediate";

      const reportPayload = {
        role: interviewState.role,
        difficulty: backendDifficulty,
        interview_mode: interviewState.interviewType === "resume" ? "resume" : "role",
        resume_context: interviewState.interviewType === "resume" ? (interviewState.resumeText || null) : null,
        answers: interviewState.questions.map((q, idx) => {
          const a = interviewState.answers[idx];
          return {
            question: q.text,
            transcript: a ? (a.transcript || "") : "",
            status: a ? (a.status || "answered") : "skipped",
            scores: a && a.scores ? {
              englishQuality: a.scores.englishQuality,
              grammar: a.scores.grammar,
              sentenceFormation: a.scores.sentenceFormation,
              clarity: a.scores.clarity,
              relevance: a.scores.relevance,
              answerQuality: a.scores.answerQuality,
            } : null,
            strengths: a ? (a.strengths || []) : [],
            improvements: a ? (a.improvements || []) : [],
            verdict: a ? (a.verdict || "") : "",
            betterAnswer: a ? (a.betterAnswer || "") : "",
          };
        }),
      };

      const res = await fetchWithAuth(`${API_BASE_URL}/api/interview/report`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reportPayload),
      });

      if (res.ok) {
        const repData = await res.json();
        if (repData.overallVerdict && reportOverallVerdict) {
          reportVerdictText = repData.overallVerdict;
          reportOverallVerdict.textContent = repData.overallVerdict;
        }
        if (reportAiSummary && repData.summary) {
          reportAiSummary.textContent = repData.summary;
        }
        if (reportStrengthsList && Array.isArray(repData.overallStrengths) && repData.overallStrengths.length) {
          reportStrengthsList.innerHTML = repData.overallStrengths.map((s) => `<li>${s}</li>`).join("");
        }
        if (reportImprovementsList && Array.isArray(repData.overallImprovements) && repData.overallImprovements.length) {
          reportImprovementsList.innerHTML = repData.overallImprovements.map((i) => `<li>${i}</li>`).join("");
        }
        if (reportNextStepsList && Array.isArray(repData.nextSteps) && repData.nextSteps.length) {
          reportNextStepsList.innerHTML = repData.nextSteps.map((n) => `<li>${n}</li>`).join("");
        }
      } else {
        throw new Error("Report service returned non-200");
      }
    } catch (err) {
      console.warn("Groq report API call failed or timed out, using client fallback:", err);
      if (reportAiSummary) {
        if (overallScore !== null) {
          reportAiSummary.textContent = `Completed 5-question interview for ${interviewState.role} (${interviewState.experienceLevel}) with an overall score of ${overallScore}/100. Review the detailed category metrics and question-by-question model answers below to strengthen technical articulation and clarity.`;
        } else {
          reportAiSummary.textContent = "All interview questions were completed without substantive spoken answers. Practice speaking clearly with structured responses to receive detailed evaluation.";
        }
      }
      if (reportOverallVerdict) {
        reportVerdictText = overallScore >= 70 ? "Strong performance across evaluated technical areas with good communication." : "Solid foundation shown; practice articulating technical depth and trade-offs.";
        reportOverallVerdict.textContent = reportVerdictText;
      }
      if (reportNextStepsList) {
        reportNextStepsList.innerHTML = [
          "Practice articulating project achievements using the STAR method (Situation, Task, Action, Result).",
          "Review the provided model answers for each question to see industry-standard depth.",
          "Re-run mock interview practice to improve answer delivery under timer constraints."
        ].map((n) => `<li>${n}</li>`).join("");
      }
    }

    // 6. Supabase Persistence: Save completed session
    if (reportSaveStatus) {
      reportSaveStatus.style.display = "inline-block";
      reportSaveStatus.textContent = "Saving to History...";
      reportSaveStatus.className = "badge-pill status-blue";
    }

    try {
      const difficultyMap = {
        "Fresher": "Beginner",
        "Junior": "Beginner",
        "Mid-Level": "Intermediate",
        "Senior": "Advanced",
      };
      const backendDifficulty = difficultyMap[interviewState.experienceLevel] || "Intermediate";

      const finalReportData = {
        summary: reportAiSummary ? reportAiSummary.textContent : "",
        overallVerdict: reportVerdictText || (reportOverallVerdict ? reportOverallVerdict.textContent : ""),
        overallStrengths: reportStrengthsList ? Array.from(reportStrengthsList.querySelectorAll("li")).map((l) => l.textContent) : [],
        overallImprovements: reportImprovementsList ? Array.from(reportImprovementsList.querySelectorAll("li")).map((l) => l.textContent) : [],
        nextSteps: reportNextStepsList ? Array.from(reportNextStepsList.querySelectorAll("li")).map((l) => l.textContent) : [],
        attention: {
          attentionPercentage,
          lookAwayIncidents,
          finalWarningCount: warningCountStr,
          attentionStatus,
          avgWpm,
          totalFillers,
          avgDeliveryScore,
          monitoredMs: faceStats ? faceStats.monitoredMs : 0,
          attentionMs: faceStats ? faceStats.attentionMs : 0,
          awayMs: faceStats ? faceStats.awayMs : 0,
          blinkCount: faceStats ? faceStats.blinkCount : 0,
        },
        answeredCount: evaluatedAnswers.length,
        skippedCount: allAnswers.length - evaluatedAnswers.length,
        totalQuestions: 5,
        allSkipped: evaluatedAnswers.length === 0,
      };

      const savePayload = {
        interview_type: interviewState.interviewType === "resume" ? "resume_based" : "role_based",
        role: interviewState.role,
        difficulty: backendDifficulty,
        overall_score: overallScore,
        category_scores: categoryScores,
        questions: interviewState.questions.map((q, idx) => {
          const a = interviewState.answers[idx];
          return {
            questionNumber: idx + 1,
            questionText: q.text,
            candidateAnswer: a ? (a.transcript || "") : "",
            status: a ? (a.status || "answered") : "skipped",
            answerScore: a && typeof a.answerScore === "number" ? a.answerScore : null,
            evaluation: a && a.scores ? {
              scores: a.scores,
              verdict: a.verdict || "",
              detectedKeywords: a.detectedKeywords || [],
              missingPoints: a.missingPoints || [],
              strengths: a.strengths || [],
              improvements: a.improvements || [],
              betterAnswer: a.betterAnswer || "",
              delivery: a.delivery || null,
            } : null,
          };
        }),
        final_report: finalReportData,
        attention: finalReportData.attention,
      };

      const saveRes = await fetchWithAuth(`${API_BASE_URL}/api/interview/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(savePayload),
      });

      if (saveRes.ok) {
        const savedResult = await saveRes.json();
        interviewState.sessionId = savedResult.id;
        if (reportSaveStatus) {
          reportSaveStatus.textContent = "Saved to History ✓";
          reportSaveStatus.className = "badge-pill status-green";
        }
        try {
          const newUrl = `${window.location.pathname}?sessionId=${encodeURIComponent(savedResult.id)}`;
          window.history.replaceState(null, "", newUrl);
        } catch (_) {}

        // Cache locally for instant table access in history strictly scoped to user
        try {
          const session = await getAuthSession();
          const uid = session?.user?.id;
          if (uid) {
            const storageKey = `proofread_interview_history_${uid}`;
            const localHistory = JSON.parse(localStorage.getItem(storageKey) || "[]");
            localHistory.unshift({
              id: savedResult.id,
              userId: uid,
              interview_type: savePayload.interview_type,
              role: savePayload.role,
              difficulty: savePayload.difficulty,
              overall_score: savePayload.overall_score,
              created_at: new Date().toISOString(),
              category_scores: savePayload.category_scores,
              attention: finalReportData.attention,
              questions: savePayload.questions,
              final_report: finalReportData,
            });
            localStorage.setItem(storageKey, JSON.stringify(localHistory.slice(0, 50)));
          }
        } catch (_) {}
      } else {
        if (reportSaveStatus) {
          reportSaveStatus.textContent = "Could not save to history";
          reportSaveStatus.className = "badge-pill status-red";
        }
      }
    } catch (err) {
      console.warn("Could not save interview session to Supabase:", err);
      if (reportSaveStatus) {
        reportSaveStatus.textContent = "Session Complete";
        reportSaveStatus.className = "badge-pill status-gray";
      }
    }
  }

  /**
   * Render a Saved Report without calling AI or turning on camera/microphone
   */
  function renderSavedReport(sessionData) {
    stopAllMedia();

    if (setupSection) setupSection.style.display = "none";
    if (interviewSection) interviewSection.style.display = "none";
    if (reportSection) reportSection.style.display = "flex";
    window.scrollTo({ top: 0, behavior: "smooth" });

    if (reportSubtitle) {
      reportSubtitle.textContent = `Role: ${sessionData.role || "Technical Role"} • Experience: ${sessionData.difficulty || "Intermediate"}`;
    }

    if (reportSaveStatus) {
      reportSaveStatus.style.display = "inline-block";
      reportSaveStatus.textContent = "Saved Report Loaded ✓";
      reportSaveStatus.className = "badge-pill status-green";
    }

    // Overall score
    const overall = sessionData.overall_score !== null && sessionData.overall_score !== undefined ? Math.round(sessionData.overall_score) : null;
    if (reportOverallScore) {
      reportOverallScore.textContent = overall !== null ? overall : "N/A";
    }
    if (reportOverallRating) {
      if (overall === null) {
        reportOverallRating.textContent = "No Evaluated Answers";
        reportOverallRating.className = "score-rating-pill status-gray";
      } else if (overall >= 80) {
        reportOverallRating.textContent = "Exceptional Performance";
        reportOverallRating.className = "score-rating-pill status-green";
      } else if (overall >= 65) {
        reportOverallRating.textContent = "Strong Performance";
        reportOverallRating.className = "score-rating-pill status-green";
      } else {
        reportOverallRating.textContent = "Developing Performance";
        reportOverallRating.className = "score-rating-pill status-yellow";
      }
    }

    // 6 Performance Dimensions
    const catKeys = [
      { key: "englishQuality", label: "English Quality", color: "#38bdf8" },
      { key: "grammar", label: "Grammar", color: "#818cf8" },
      { key: "sentenceFormation", label: "Sentence Formation", color: "#a78bfa" },
      { key: "clarity", label: "Clarity", color: "#34d399" },
      { key: "relevance", label: "Relevance", color: "#fbbf24" },
      { key: "answerQuality", label: "Answer Quality", color: "#f472b6" },
    ];
    if (reportDimensionsGrid) {
      reportDimensionsGrid.innerHTML = "";
      const catScores = sessionData.category_scores || {};
      for (const cat of catKeys) {
        const val = catScores[cat.key] ?? (overall !== null ? overall : 0);
        const item = document.createElement("div");
        item.className = "dimension-item";
        item.innerHTML = `
          <div class="dim-header">
            <span>${cat.label}</span>
            <span class="dim-val">${val}<span style="font-size:0.75rem;font-weight:normal;color:var(--text-dim);"> / 100</span></span>
          </div>
          <div class="dim-bar-track">
            <div class="dim-bar-fill" style="width: ${Math.min(val, 100)}%; background: ${cat.color};"></div>
          </div>
        `;
        reportDimensionsGrid.appendChild(item);
      }
    }

    // Attention & Delivery Metrics
    const finalRep = sessionData.final_report || {};
    const att = finalRep.attention || sessionData.attention || {};
    const attPercent = att.attentionPercentage !== undefined ? att.attentionPercentage : 100;
    const avgWpmVal = att.avgWpm !== undefined ? att.avgWpm : 125;
    const totalFillersVal = att.totalFillers !== undefined ? att.totalFillers : 0;
    const delScoreVal = att.avgDeliveryScore !== undefined ? att.avgDeliveryScore : (overall || 80);

    if (reportAttentionPercentage) reportAttentionPercentage.textContent = `${attPercent}%`;
    if (reportDeliveryScore) reportDeliveryScore.textContent = `${delScoreVal}%`;
    if (reportAvgWpm) reportAvgWpm.textContent = `${avgWpmVal} WPM`;
    if (reportTotalFillers) reportTotalFillers.textContent = `${totalFillersVal} detected`;
    if (reportDeliveryStatusPill) {
      reportDeliveryStatusPill.textContent = delScoreVal >= 75 ? "High Confidence" : "Moderate Delivery";
      reportDeliveryStatusPill.className = `badge-pill ${delScoreVal >= 75 ? "status-green" : "status-yellow"}`;
    }

    // Overall Verdict
    if (reportOverallVerdict) {
      reportOverallVerdict.textContent = finalRep.overallVerdict || "Completed mock interview session with evaluated responses.";
    }

    // AI Summary & Feedback
    if (reportAiSummary) {
      reportAiSummary.textContent = finalRep.summary || "Completed mock interview session.";
    }
    if (reportStrengthsList) {
      const sList = Array.isArray(finalRep.overallStrengths) && finalRep.overallStrengths.length ? finalRep.overallStrengths : ["Demonstrated technical capability."];
      reportStrengthsList.innerHTML = sList.map((s) => `<li>${s}</li>`).join("");
    }
    if (reportImprovementsList) {
      const iList = Array.isArray(finalRep.overallImprovements) && finalRep.overallImprovements.length ? finalRep.overallImprovements : ["Continue refining answer delivery."];
      reportImprovementsList.innerHTML = iList.map((i) => `<li>${i}</li>`).join("");
    }
    if (reportNextStepsList) {
      const nList = Array.isArray(finalRep.nextSteps) && finalRep.nextSteps.length ? finalRep.nextSteps : [
        "Practice articulating project achievements using the STAR method.",
        "Review the provided model answers for each question.",
        "Re-run mock interview practice to improve answer delivery under timer constraints."
      ];
      reportNextStepsList.innerHTML = nList.map((n) => `<li>${n}</li>`).join("");
    }

    // Questions Review
    if (reportQuestionsList && Array.isArray(sessionData.questions)) {
      reportQuestionsList.innerHTML = "";
      sessionData.questions.forEach((q, idx) => {
        const card = document.createElement("div");
        card.className = "question-review-card";

        const qText = q.questionText || q.question || `Question ${idx + 1}`;
        const candidateAns = q.candidateAnswer || q.transcript || "[No answer provided]";
        const qScore = typeof q.answerScore === "number" ? `${q.answerScore} / 100` : (q.status === "skipped" ? "Skipped" : "Not Scored");
        const qScoreColor = q.answerScore >= 70 ? "status-green" : (q.answerScore >= 50 ? "status-yellow" : "status-red");

        const ev = q.evaluation || {};
        let verdictBox = "";
        if (ev.verdict) {
          verdictBox = `
            <div style="background: rgba(37, 99, 235, 0.08); border-left: 3px solid var(--info-blue); padding: 0.5rem 0.75rem; border-radius: 0 0.4rem 0.4rem 0; font-size: 0.88rem; color: #e0f2fe; margin-top: 0.35rem;">
              <strong>Interviewer Verdict:</strong> ${ev.verdict}
            </div>
          `;
        }

        let keywordsCloud = "";
        if (Array.isArray(ev.detectedKeywords) && ev.detectedKeywords.length > 0) {
          keywordsCloud = `
            <div style="display: flex; flex-wrap: wrap; gap: 0.35rem; margin-top: 0.35rem;">
              ${ev.detectedKeywords.map((k) => `<span class="keyword-chip" style="font-size: 0.7rem; padding: 0.15rem 0.45rem;">• ${k}</span>`).join("")}
            </div>
          `;
        }

        let scoresStrip = "";
        if (ev.scores) {
          const delText = ev.delivery ? `<span class="score-mini-pill" style="border-color: rgba(56,189,248,0.3); color: #7dd3fc;">Delivery: <strong>${ev.delivery.score}% (${ev.delivery.wpm} WPM)</strong></span>` : "";
          scoresStrip = `
            <div class="q-review-scores-strip">
              <span class="score-mini-pill">English: <strong>${ev.scores.englishQuality ?? 0}</strong></span>
              <span class="score-mini-pill">Grammar: <strong>${ev.scores.grammar ?? 0}</strong></span>
              <span class="score-mini-pill">Structure: <strong>${ev.scores.sentenceFormation ?? 0}</strong></span>
              <span class="score-mini-pill">Clarity: <strong>${ev.scores.clarity ?? 0}</strong></span>
              <span class="score-mini-pill">Relevance: <strong>${ev.scores.relevance ?? 0}</strong></span>
              <span class="score-mini-pill">Quality: <strong>${ev.scores.answerQuality ?? 0}</strong></span>
              ${delText}
            </div>
          `;
        }

        const strengthsBullets = Array.isArray(ev.strengths) && ev.strengths.length
          ? ev.strengths.map((s) => `<li>${s}</li>`).join("")
          : `<li>Responses addressed interview requirements.</li>`;

        const missingPointsBullets = Array.isArray(ev.missingPoints) && ev.missingPoints.length
          ? ev.missingPoints.map((m) => `<li style="color: #fca5a5;">${m}</li>`).join("")
          : "";

        const improvementsBullets = Array.isArray(ev.improvements) && ev.improvements.length
          ? ev.improvements.map((i) => `<li>${i}</li>`).join("")
          : `<li>Practice structured responses with concrete examples.</li>`;

        const betterAnswerBox = ev.betterAnswer
          ? `
            <div class="q-review-better-answer">
              <div class="q-review-better-title">Model Spoken Answer Example:</div>
              <div>${ev.betterAnswer}</div>
            </div>
          `
          : "";

        card.innerHTML = `
          <div class="q-review-top">
            <div class="q-review-badges">
              <span class="badge-pill status-blue" style="font-size:0.75rem;">Question ${idx + 1} of 5</span>
              <span class="badge-pill status-gray" style="font-size:0.75rem;">${q.category || `Category ${idx + 1}`}</span>
            </div>
            <span class="badge-pill ${qScoreColor}">${qScore}</span>
          </div>
          <div class="q-review-text">${qText}</div>
          <div class="q-review-transcript-box">"${candidateAns}"</div>
          ${verdictBox}
          ${keywordsCloud}
          ${scoresStrip}
          <div class="q-review-feedback">
            <div class="q-review-col">
              <div class="q-review-col-title green">Strengths</div>
              <ul class="report-list">${strengthsBullets}</ul>
            </div>
            <div class="q-review-col">
              <div class="q-review-col-title yellow">Areas for Improvement</div>
              <ul class="report-list">${improvementsBullets}</ul>
              ${missingPointsBullets ? `<div class="q-review-col-title" style="color: #f87171; margin-top: 0.4rem;">Missing Concepts</div><ul class="report-list">${missingPointsBullets}</ul>` : ""}
            </div>
          </div>
          ${betterAnswerBox}
        `;
        reportQuestionsList.appendChild(card);
      });
    }
  }

  // Next Question / Complete Interview Button Click
  if (nextQuestionBtn) {
    nextQuestionBtn.addEventListener("click", () => {
      if (interviewState.currentQuestionIndex < interviewState.questions.length - 1) {
        interviewState.currentQuestionIndex += 1;
        interviewState.transcript = "";
        interviewState.evaluation = null;
        renderCurrentQuestion();
      } else {
        showFinalReport();
      }
    });
  }

  // Restart Interview Button from Report
  if (reportRestartBtn) {
    reportRestartBtn.addEventListener("click", () => {
      stopAllMedia();
      interviewState.currentQuestionIndex = 0;
      interviewState.answers = [];
      interviewState.questions = [];
      interviewState.transcript = "";
      interviewState.evaluation = null;
      interviewState.sessionId = null;
      resetRecordingUI();

      if (reportSection) reportSection.style.display = "none";
      if (interviewSection) interviewSection.style.display = "none";
      if (setupSection) setupSection.style.display = "block";
      clearError();
      clearInterviewError();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  // Print Report Button
  if (reportPrintBtn) {
    reportPrintBtn.addEventListener("click", () => {
      window.print();
    });
  }

  // Start Interview Button (Setup submission)
  if (startBtn) {
    startBtn.addEventListener("click", async () => {
      if (interviewState.isLoading) return;
      clearError();

      // Read values based on active tab
      if (interviewState.interviewType === "role") {
        let selectedRole = roleSelect ? roleSelect.value : "Frontend Developer";
        if (selectedRole === "Other" && customRoleInput) {
          selectedRole = customRoleInput.value.trim() || "Software Engineer";
        }
        const selectedExp = experienceSelect ? experienceSelect.value : "Mid-Level";

        interviewState.role = selectedRole;
        interviewState.experienceLevel = selectedExp;

        const difficultyMap = {
          "Fresher": "Beginner",
          "Junior": "Beginner",
          "Mid-Level": "Intermediate",
          "Senior": "Advanced",
        };
        const backendDifficulty = difficultyMap[selectedExp] || "Intermediate";

        setLoading(true, "Generating 5 role-based questions with Groq AI...");

        try {
          const response = await fetchWithAuth(`${API_BASE_URL}/api/interview/questions/role`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              role: selectedRole,
              difficulty: backendDifficulty,
            }),
          });

          if (!response.ok) {
            let errorDetail = "Failed to generate interview questions. Please try again.";
            try {
              const errJson = await response.json();
              if (errJson && errJson.detail) {
                errorDetail = typeof errJson.detail === "string" ? errJson.detail : JSON.stringify(errJson.detail);
              }
            } catch (_) {}
            throw new Error(errorDetail);
          }

          const data = await response.json();

          if (!data || !Array.isArray(data.questions) || data.questions.length < 5) {
            throw new Error("Received fewer than 5 questions from the server. Please try again.");
          }

          const details = Array.isArray(data.details) ? data.details : [];
          const categoryFallbacks = [
            "Introduction",
            "Fundamental Technical",
            "Practical Technical",
            "Problem Solving",
            "Behavioral & Collaboration",
          ];

          interviewState.questions = data.questions.slice(0, 5).map((qText, idx) => {
            const detailItem = details[idx] || {};
            return {
              index: idx + 1,
              text: typeof qText === "string" ? qText : (detailItem.text || ""),
              category: detailItem.category || categoryFallbacks[idx] || `Question ${idx + 1}`,
              slot: detailItem.slot || `slot_${idx + 1}`,
            };
          });

          interviewState.sessionId = data.session_id || null;
          setLoading(false);
          displayQuestionOne();
        } catch (err) {
          setLoading(false);
          showError(err.message || "Could not connect to the interview service. Please verify FastAPI is running.");
        }
      } else {
        // Resume-based Interview
        const resumeRaw = resumeTextarea ? resumeTextarea.value.trim() : "";
        if (resumeRaw.length < 10) {
          showError("Please analyze a resume in Resume Analyzer first or paste at least 10 characters of resume text to generate grounded questions.");
          return;
        }

        const selectedRole = roleSelect ? (roleSelect.value === "Other" ? (customRoleInput?.value.trim() || "Software Engineer") : roleSelect.value) : "Software Engineer";
        const selectedExp = experienceSelect ? experienceSelect.value : "Mid-Level";
        const difficultyMap = {
          "Fresher": "Beginner",
          "Junior": "Beginner",
          "Mid-Level": "Intermediate",
          "Senior": "Advanced",
        };
        const backendDifficulty = difficultyMap[selectedExp] || "Intermediate";

        interviewState.resumeText = resumeRaw;
        interviewState.role = selectedRole;
        interviewState.experienceLevel = selectedExp;

        setLoading(true, "Analyzing resume & generating grounded questions with Groq AI...");

        try {
          const response = await fetchWithAuth(`${API_BASE_URL}/api/interview/questions/resume`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              resumeText: resumeRaw,
              targetRole: selectedRole,
              difficulty: backendDifficulty,
            }),
          });

          if (!response.ok) {
            let errorDetail = "Failed to generate resume-based questions. Please try again.";
            try {
              const errJson = await response.json();
              if (errJson && errJson.detail) {
                errorDetail = typeof errJson.detail === "string" ? errJson.detail : JSON.stringify(errJson.detail);
              }
            } catch (_) {}
            throw new Error(errorDetail);
          }

          const data = await response.json();

          if (!data || !Array.isArray(data.questions) || data.questions.length < 5) {
            throw new Error("Received fewer than 5 questions from the server. Please try again.");
          }

          const details = Array.isArray(data.details) ? data.details : [];
          const categoryFallbacks = [
            "Introduction & Background",
            "Core Experience & Fundamentals",
            "Project Deep Dive & Practical",
            "Technical Problem Solving",
            "Leadership & Behavioral",
          ];

          interviewState.questions = data.questions.slice(0, 5).map((qText, idx) => {
            const detailItem = details[idx] || {};
            return {
              index: idx + 1,
              text: typeof qText === "string" ? qText : (detailItem.text || ""),
              category: detailItem.category || categoryFallbacks[idx] || `Question ${idx + 1}`,
              slot: detailItem.slot || `slot_${idx + 1}`,
            };
          });

          interviewState.sessionId = data.session_id || null;
          setLoading(false);
          displayQuestionOne();
        } catch (err) {
          setLoading(false);
          showError(err.message || "Could not connect to the interview service. Please verify FastAPI is running.");
        }
      }
    });
  }

  // Check if opening historical session by URL parameter (?sessionId=...) or resume mode (?mode=resume)
  if (typeof window !== "undefined" && window.location && window.location.search) {
    const urlParams = new URLSearchParams(window.location.search);
    const requestedSessionId = urlParams.get("sessionId");
    const requestedMode = urlParams.get("mode");

    if (requestedMode === "resume" && !requestedSessionId) {
      interviewState.interviewType = "resume";
      if (tabResume) tabResume.classList.add("active");
      if (tabRole) tabRole.classList.remove("active");
      if (roleFields) roleFields.style.display = "none";
      if (resumeFields) resumeFields.style.display = "block";
      loadRecentAnalyzedResume(true);
    }

    if (requestedSessionId) {
      (async () => {
        try {
          setLoading(true, "Loading saved interview report from Supabase...");
          const res = await fetchWithAuth(`${API_BASE_URL}/api/interview/session/${encodeURIComponent(requestedSessionId)}`);
          if (res.ok) {
            const sessionData = await res.json();
            setLoading(false);
            renderSavedReport(sessionData);
            return;
          }
        } catch (err) {
          console.warn("Could not fetch session from API:", err);
        }

        // Check local storage fallback for offline / cached sessions
        try {
          const session = await getAuthSession();
          const uid = session?.user?.id;
          const storageKeys = uid
            ? [`proofread_interview_history_${uid}`, "proofread_interview_history"]
            : ["proofread_interview_history"];
          for (const key of storageKeys) {
            const localHistory = JSON.parse(localStorage.getItem(key) || "[]");
            const match = localHistory.find((s) => s.id === requestedSessionId);
            if (match) {
              setLoading(false);
              renderSavedReport(match);
              return;
            }
          }
        } catch (_) {}

        setLoading(false);
        showError("Could not load the requested interview session from history.");
      })();
    }
  }

  // Cleanup media on window unload
  window.addEventListener("beforeunload", () => {
    stopAllMedia();
  });
}

// Auto-run on DOMContentLoaded if loaded in a browser document
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initInterviewApp);
  } else {
    initInterviewApp();
  }
}

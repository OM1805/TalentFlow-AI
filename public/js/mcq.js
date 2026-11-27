/**
 * Skill Multiple-Choice Assessment (Aptitude & Technical MCQ)
 *
 * Handles:
 * 1. Test Setup View: Aptitude vs Technical tabs, difficulty selection, role specification.
 * 2. Authenticated Generation: Calls POST /api/mcq/aptitude or POST /api/mcq/technical.
 * 3. Test Screen: Single-option selection, 10-question rendering, next/previous navigation,
 *    progress tracking, question jump indicators, strict hiding of correct answers during test.
 * 4. Submission & Review: In-memory evaluation, score calculation, detailed educational review
 *    card displaying user answer, correct answer, and AI explanation.
 */

import { fetchWithAuth, renderNavigation, requireAuth } from "./auth.js?v=2";
import { showToast } from "./toast.js?v=2";

// ==============================================================================
// State
// ==============================================================================
const state = {
  testType: "aptitude", // "aptitude" | "technical"
  aptitudeDifficulty: "Intermediate",
  technicalDifficulty: "Intermediate",
  technicalRole: "Software Engineer",
  technicalCustomRole: "",
  technicalDescription: "",
  questions: [],
  currentIndex: 0,
  userAnswers: {}, // { [questionIndex]: optionText }
  isLoading: false,
};

const OPTION_LETTERS = ["A", "B", "C", "D"];

// ==============================================================================
// DOM Element References
// ==============================================================================
const views = {
  setup: document.getElementById("mcq-setup-view"),
  loading: document.getElementById("mcq-loading-view"),
  test: document.getElementById("mcq-test-view"),
  summary: document.getElementById("mcq-summary-view"),
};

// Alert Elements
const errorAlert = document.getElementById("mcq-error-alert");
const errorTitle = document.getElementById("mcq-error-title");
const errorMsg = document.getElementById("mcq-error-msg");
const errorDismiss = document.getElementById("mcq-error-dismiss");

// Setup View Elements
const tabAptitude = document.getElementById("tab-aptitude");
const tabTechnical = document.getElementById("tab-technical");
const aptitudeSection = document.getElementById("aptitude-form-section");
const technicalSection = document.getElementById("technical-form-section");
const startAptitudeBtn = document.getElementById("start-aptitude-btn");
const startTechnicalBtn = document.getElementById("start-technical-btn");
const technicalRoleSelect = document.getElementById("technical-role-select");
const technicalRoleCustom = document.getElementById("technical-role-custom");
const technicalDescriptionInput = document.getElementById("technical-description-input");

// Test Screen Elements
const testTypeBadge = document.getElementById("test-type-badge");
const testRoleBadge = document.getElementById("test-role-badge");
const testDiffBadge = document.getElementById("test-diff-badge");
const currentQNum = document.getElementById("current-q-num");
const testProgressBar = document.getElementById("test-progress-bar");
const questionCategory = document.getElementById("question-category");
const answeredStatusIndicator = document.getElementById("answered-status-indicator");
const questionTextEl = document.getElementById("question-text");
const optionsContainer = document.getElementById("options-container");
const prevQuestionBtn = document.getElementById("prev-question-btn");
const nextQuestionBtn = document.getElementById("next-question-btn");
const submitTestBtn = document.getElementById("submit-test-btn");
const questionJumpDots = document.getElementById("question-jump-dots");
const quitTestBtn = document.getElementById("quit-test-btn");

// Summary View Elements
const finalScoreNum = document.getElementById("final-score-num");
const summaryVerdictTitle = document.getElementById("summary-verdict-title");
const summaryVerdictDesc = document.getElementById("summary-verdict-desc");
const correctCountText = document.getElementById("correct-count-text");
const percentageScoreText = document.getElementById("percentage-score-text");
const statCorrectCount = document.getElementById("stat-correct-count");
const statIncorrectCount = document.getElementById("stat-incorrect-count");
const statSkippedCount = document.getElementById("stat-skipped-count");
const summaryRetakeBtn = document.getElementById("summary-retake-btn");
const summaryNewTestBtn = document.getElementById("summary-new-test-btn");
const reviewListContainer = document.getElementById("review-list-container");

// ==============================================================================
// View Helpers
// ==============================================================================
function showView(targetViewKey) {
  Object.keys(views).forEach((key) => {
    if (views[key]) {
      views[key].style.display = key === targetViewKey ? "block" : "none";
    }
  });
  // Scroll to top of main container
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function showError(title, message) {
  if (errorAlert) {
    if (errorTitle) errorTitle.textContent = title || "Error:";
    if (errorMsg) errorMsg.textContent = message || "An unexpected error occurred.";
    errorAlert.style.display = "flex";
  }
  showToast(message || "An error occurred", "destructive");
}

function hideError() {
  if (errorAlert) {
    errorAlert.style.display = "none";
  }
}

function formatApiError(errData) {
  if (!errData) return "Request failed. Please try again.";
  if (typeof errData === "string") return errData;
  if (typeof errData.detail === "string") return errData.detail;
  if (Array.isArray(errData.detail)) {
    return errData.detail.map((e) => e.msg || e.message || JSON.stringify(e)).join("; ");
  }
  if (errData.message) return errData.message;
  return JSON.stringify(errData);
}

function escapeHtml(str) {
  if (!str) return "";
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ==============================================================================
// Setup Tab & Option Handlers
// ==============================================================================
function switchTab(type) {
  state.testType = type;
  hideError();

  if (type === "aptitude") {
    tabAptitude.classList.add("active");
    tabAptitude.setAttribute("aria-selected", "true");
    tabTechnical.classList.remove("active");
    tabTechnical.setAttribute("aria-selected", "false");
    aptitudeSection.style.display = "block";
    technicalSection.style.display = "none";
  } else {
    tabTechnical.classList.add("active");
    tabTechnical.setAttribute("aria-selected", "true");
    tabAptitude.classList.remove("active");
    tabAptitude.setAttribute("aria-selected", "false");
    aptitudeSection.style.display = "none";
    technicalSection.style.display = "block";
  }
}

function setupDifficultyPills(containerId, stateKey) {
  const container = document.getElementById(containerId);
  if (!container) return;

  const pills = container.querySelectorAll(".difficulty-pill");
  pills.forEach((pill) => {
    pill.addEventListener("click", () => {
      pills.forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      const diff = pill.getAttribute("data-difficulty") || "Intermediate";
      state[stateKey] = diff;
    });
  });
}

function setupEventListeners() {
  // Tabs
  if (tabAptitude) tabAptitude.addEventListener("click", () => switchTab("aptitude"));
  if (tabTechnical) tabTechnical.addEventListener("click", () => switchTab("technical"));

  // Difficulty pills
  setupDifficultyPills("aptitude-form-section", "aptitudeDifficulty");
  setupDifficultyPills("technical-form-section", "technicalDifficulty");

  // Technical role select
  if (technicalRoleSelect) {
    technicalRoleSelect.addEventListener("change", () => {
      if (technicalRoleSelect.value === "custom") {
        technicalRoleCustom.style.display = "block";
        technicalRoleCustom.focus();
      } else {
        technicalRoleCustom.style.display = "none";
        state.technicalRole = technicalRoleSelect.value;
      }
    });
  }

  if (technicalRoleCustom) {
    technicalRoleCustom.addEventListener("input", (e) => {
      state.technicalCustomRole = e.target.value;
    });
  }

  if (technicalDescriptionInput) {
    technicalDescriptionInput.addEventListener("input", (e) => {
      state.technicalDescription = e.target.value;
    });
  }

  // Dismiss Error
  if (errorDismiss) {
    errorDismiss.addEventListener("click", hideError);
  }

  // Start Buttons
  if (startAptitudeBtn) {
    startAptitudeBtn.addEventListener("click", () => startTest("aptitude"));
  }
  if (startTechnicalBtn) {
    startTechnicalBtn.addEventListener("click", () => startTest("technical"));
  }

  // Question Navigation
  if (prevQuestionBtn) {
    prevQuestionBtn.addEventListener("click", () => navigateQuestion(state.currentIndex - 1));
  }
  if (nextQuestionBtn) {
    nextQuestionBtn.addEventListener("click", () => navigateQuestion(state.currentIndex + 1));
  }
  if (submitTestBtn) {
    submitTestBtn.addEventListener("click", submitTest);
  }
  if (quitTestBtn) {
    quitTestBtn.addEventListener("click", confirmQuitTest);
  }

  // Summary Actions
  if (summaryRetakeBtn) {
    summaryRetakeBtn.addEventListener("click", retakeCurrentTest);
  }
  if (summaryNewTestBtn) {
    summaryNewTestBtn.addEventListener("click", returnToSetup);
  }
}

// ==============================================================================
// Test Initialization & Backend API
// ==============================================================================
async function startTest(testType) {
  hideError();

  let endpoint = "";
  let payload = {};
  let displayRole = "";
  let displayDiff = "";

  if (testType === "aptitude") {
    endpoint = "/api/mcq/aptitude";
    displayDiff = state.aptitudeDifficulty;
    payload = {
      difficulty: state.aptitudeDifficulty,
    };
  } else {
    endpoint = "/api/mcq/technical";
    let effectiveRole = technicalRoleSelect ? technicalRoleSelect.value : "Software Engineer";
    if (effectiveRole === "custom") {
      effectiveRole = (technicalRoleCustom?.value || "").trim();
      if (!effectiveRole) {
        showError("Missing Role:", "Please enter a custom job role title to continue.");
        technicalRoleCustom?.focus();
        return;
      }
    }
    displayRole = effectiveRole;
    state.technicalRole = effectiveRole;
    displayDiff = state.technicalDifficulty;
    payload = {
      role: effectiveRole,
      difficulty: state.technicalDifficulty,
      roleDescription: state.technicalDescription ? state.technicalDescription.trim() : null,
    };
  }

  // Show Loading View
  state.isLoading = true;
  showView("loading");

  try {
    const res = await fetchWithAuth(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const msg = formatApiError(errJson);
      throw new Error(msg || `API returned status ${res.status}`);
    }

    const data = await res.json();

    // Protect against empty or invalid responses
    if (!data || !Array.isArray(data.questions) || data.questions.length !== 10) {
      throw new Error("Invalid response from server: Expected exactly 10 questions.");
    }

    // Initialize Test State
    state.questions = data.questions;
    state.currentIndex = 0;
    state.userAnswers = {};

    // Configure Test Screen Badges
    if (testType === "aptitude") {
      testTypeBadge.textContent = "Aptitude Assessment";
      testTypeBadge.className = "badge badge-blue";
      testRoleBadge.style.display = "none";
    } else {
      testTypeBadge.textContent = "Technical MCQ";
      testTypeBadge.className = "badge badge-purple";
      testRoleBadge.textContent = displayRole || data.role || "Technical Role";
      testRoleBadge.style.display = "inline-flex";
    }
    testDiffBadge.textContent = displayDiff || data.difficulty || "Intermediate";

    // Render Navigation Dots and first Question
    renderQuestionJumpDots();
    renderActiveQuestion();
    showView("test");
  } catch (err) {
    console.error("Failed to start MCQ test:", err);
    showError("Could Not Generate Test:", err.message || "Failed to load questions from server.");
    showView("setup");
  } finally {
    state.isLoading = false;
  }
}

// ==============================================================================
// Question Rendering & Interaction
// ==============================================================================
function renderQuestionJumpDots() {
  if (!questionJumpDots) return;
  questionJumpDots.innerHTML = "";

  for (let i = 0; i < state.questions.length; i++) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "q-dot";
    dot.textContent = String(i + 1);
    dot.setAttribute("aria-label", `Jump to question ${i + 1}`);

    if (i === state.currentIndex) {
      dot.classList.add("active");
    }
    if (state.userAnswers[i] !== undefined) {
      dot.classList.add("answered");
    }

    dot.addEventListener("click", () => navigateQuestion(i));
    questionJumpDots.appendChild(dot);
  }
}

function updateJumpDotsState() {
  if (!questionJumpDots) return;
  const dots = questionJumpDots.querySelectorAll(".q-dot");
  dots.forEach((dot, i) => {
    dot.classList.toggle("active", i === state.currentIndex);
    dot.classList.toggle("answered", state.userAnswers[i] !== undefined);
  });
}

function renderActiveQuestion() {
  const q = state.questions[state.currentIndex];
  if (!q) return;

  // Header & Counter
  if (currentQNum) currentQNum.textContent = String(state.currentIndex + 1);
  if (questionCategory) {
    questionCategory.textContent = q.category || (state.testType === "aptitude" ? "General Aptitude" : "Technical Domain");
  }

  // Answered Status Indicator
  const isCurrentAnswered = state.userAnswers[state.currentIndex] !== undefined;
  if (answeredStatusIndicator) {
    if (isCurrentAnswered) {
      answeredStatusIndicator.textContent = "Answered";
      answeredStatusIndicator.style.color = "var(--success)";
    } else {
      answeredStatusIndicator.textContent = "Unanswered";
      answeredStatusIndicator.style.color = "var(--text-dim)";
    }
  }

  // Progress Bar
  if (testProgressBar) {
    const pct = ((state.currentIndex + 1) / state.questions.length) * 100;
    testProgressBar.style.width = `${pct}%`;
  }

  // Question Text
  if (questionTextEl) {
    questionTextEl.textContent = q.question;
  }

  // Render 4 Options (CRITICAL: Never show whether correct or incorrect during test!)
  if (optionsContainer) {
    optionsContainer.innerHTML = "";

    const currentSelected = state.userAnswers[state.currentIndex];

    q.options.forEach((optText, optIdx) => {
      const optionBtn = document.createElement("button");
      optionBtn.type = "button";
      optionBtn.className = "option-item";
      optionBtn.setAttribute("role", "radio");
      const isSelected = currentSelected === optText;
      optionBtn.setAttribute("aria-checked", isSelected ? "true" : "false");
      if (isSelected) {
        optionBtn.classList.add("selected");
      }

      const letter = OPTION_LETTERS[optIdx] || String(optIdx + 1);

      optionBtn.innerHTML = `
        <span class="option-key">${letter}</span>
        <span class="option-label">${escapeHtml(optText)}</span>
      `;

      // Single-selection handler: selecting one immediately updates state and enforces single selection
      optionBtn.addEventListener("click", () => {
        selectOption(optText);
      });

      optionsContainer.appendChild(optionBtn);
    });
  }

  // Update Navigation Buttons
  if (prevQuestionBtn) {
    prevQuestionBtn.disabled = state.currentIndex === 0;
  }

  const isLastQuestion = state.currentIndex === state.questions.length - 1;
  if (nextQuestionBtn) {
    nextQuestionBtn.style.display = isLastQuestion ? "none" : "inline-flex";
  }
  if (submitTestBtn) {
    submitTestBtn.style.display = isLastQuestion ? "inline-flex" : "none";
  }

  updateJumpDotsState();
}

function selectOption(optText) {
  // Store user's selected choice in memory
  state.userAnswers[state.currentIndex] = optText;

  // Update DOM active classes for options
  if (optionsContainer) {
    const buttons = optionsContainer.querySelectorAll(".option-item");
    buttons.forEach((btn) => {
      const label = btn.querySelector(".option-label");
      if (label && label.textContent === optText) {
        btn.classList.add("selected");
        btn.setAttribute("aria-checked", "true");
      } else {
        btn.classList.remove("selected");
        btn.setAttribute("aria-checked", "false");
      }
    });
  }

  // Update answered status indicator
  if (answeredStatusIndicator) {
    answeredStatusIndicator.textContent = "Answered";
    answeredStatusIndicator.style.color = "var(--success)";
  }

  updateJumpDotsState();
}

function navigateQuestion(newIndex) {
  if (newIndex < 0 || newIndex >= state.questions.length) return;
  state.currentIndex = newIndex;
  renderActiveQuestion();
}

function confirmQuitTest() {
  const answeredCount = Object.keys(state.userAnswers).length;
  if (answeredCount > 0) {
    const leave = window.confirm("Are you sure you want to exit? Your current test progress will be lost.");
    if (!leave) return;
  }
  returnToSetup();
}

// ==============================================================================
// Submission & Scoring Summary
// ==============================================================================
function submitTest() {
  const total = state.questions.length;
  const answeredCount = Object.keys(state.userAnswers).length;

  if (answeredCount < total) {
    const proceed = window.confirm(
      `You have answered ${answeredCount} of ${total} questions. Are you sure you want to submit?`
    );
    if (!proceed) return;
  }

  // In-memory evaluation
  let correctCount = 0;
  let skippedCount = 0;

  state.questions.forEach((q, idx) => {
    const userAns = state.userAnswers[idx];
    if (userAns === undefined || userAns === null) {
      skippedCount++;
    } else {
      // Compare string equality (case-insensitive & trimmed for robustness)
      const cleanUser = String(userAns).trim().toLowerCase();
      const cleanCorrect = String(q.correct_answer).trim().toLowerCase();
      if (cleanUser === cleanCorrect) {
        correctCount++;
      }
    }
  });

  const incorrectCount = total - correctCount - skippedCount;
  const percentage = Math.round((correctCount / total) * 100);

  // Update Score Card
  if (finalScoreNum) finalScoreNum.textContent = String(correctCount);
  if (correctCountText) correctCountText.textContent = String(correctCount);
  if (percentageScoreText) percentageScoreText.textContent = `${percentage}%`;

  if (statCorrectCount) statCorrectCount.textContent = String(correctCount);
  if (statIncorrectCount) statIncorrectCount.textContent = String(incorrectCount);
  if (statSkippedCount) statSkippedCount.textContent = String(skippedCount);

  // Verdict Title & Tone
  if (summaryVerdictTitle && summaryVerdictDesc) {
    if (percentage >= 90) {
      summaryVerdictTitle.textContent = "Exceptional Mastery!";
      summaryVerdictDesc.textContent = `Outstanding performance! You scored ${percentage}%, demonstrating thorough domain knowledge and sharp problem-solving skills.`;
    } else if (percentage >= 70) {
      summaryVerdictTitle.textContent = "Great Job!";
      summaryVerdictDesc.textContent = `Solid result! You scored ${percentage}%, showing strong command over fundamental and practical concepts.`;
    } else if (percentage >= 50) {
      summaryVerdictTitle.textContent = "Good Effort!";
      summaryVerdictDesc.textContent = `You scored ${percentage}%. Review the questions below to strengthen the areas where you missed answers.`;
    } else {
      summaryVerdictTitle.textContent = "Needs More Practice";
      summaryVerdictDesc.textContent = `You scored ${percentage}%. Take some time to review the detailed explanations below and try another test!`;
    }
  }

  // Render Detailed Question Review
  renderQuestionReviews();
  showView("summary");

  // Persist result to Supabase (after submission, without calling Groq)
  saveTestResult(correctCount, percentage);
}

async function saveTestResult(score, percentage) {
  try {
    const payload = {
      testType: state.testType,
      role: state.testType === "technical" ? (state.technicalRole || "Software Engineer") : null,
      difficulty: state.testType === "aptitude" ? state.aptitudeDifficulty : state.technicalDifficulty,
      questions: state.questions,
      selectedAnswers: state.userAnswers,
      score: Number(score),
      percentage: Number(percentage),
    };

    const res = await fetchWithAuth("/api/mcq/save", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    let savedId = null;
    if (res.ok) {
      const data = await res.json();
      if (data && data.id) {
        savedId = data.id;
        state.savedId = data.id;
        const newUrl = `/mcq.html?attemptId=${encodeURIComponent(data.id)}`;
        window.history.replaceState({ attemptId: data.id }, "", newUrl);
      }
    } else {
      console.warn("Could not persist MCQ result to database:", res.status);
    }

    // Cache attempt locally for instant refresh survival and offline recovery
    const idToUse = savedId || state.savedId || `local_mcq_${Date.now()}`;
    const attemptRecord = {
      id: idToUse,
      test_type: state.testType,
      testType: state.testType,
      role: state.testType === "technical" ? (state.technicalRole || "Software Engineer") : null,
      difficulty: state.testType === "aptitude" ? state.aptitudeDifficulty : state.technicalDifficulty,
      questions: state.questions,
      selected_answers: state.userAnswers,
      selectedAnswers: state.userAnswers,
      score: Number(score),
      percentage: Number(percentage),
      total_questions: state.questions.length,
      totalQuestions: state.questions.length,
      completed_at: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    try {
      localStorage.setItem(`proofread_mcq_attempt_${idToUse}`, JSON.stringify(attemptRecord));
      const userSession = await getAuthSession();
      const uid = userSession?.user?.id;
      const histKey = uid ? `proofread_mcq_history_${uid}` : "proofread_mcq_history";
      const existingHist = JSON.parse(localStorage.getItem(histKey) || "[]");
      const updatedHist = [attemptRecord, ...existingHist.filter((x) => x.id !== idToUse)];
      localStorage.setItem(histKey, JSON.stringify(updatedHist));
    } catch (cacheErr) {
      console.warn("Could not cache MCQ attempt to localStorage:", cacheErr);
    }
  } catch (err) {
    console.warn("Failed to persist MCQ result:", err);
  }
}

function renderQuestionReviews() {
  if (!reviewListContainer) return;
  reviewListContainer.innerHTML = "";

  state.questions.forEach((q, idx) => {
    const userAns = state.userAnswers[idx];
    const hasAnswered = userAns !== undefined && userAns !== null;
    const isCorrect =
      hasAnswered && String(userAns).trim().toLowerCase() === String(q.correct_answer).trim().toLowerCase();

    const reviewItem = document.createElement("div");
    reviewItem.className = `review-item ${isCorrect ? "is-correct" : "is-incorrect"}`;

    let statusBadge = "";
    if (isCorrect) {
      statusBadge = `<span class="badge badge-green">✓ Correct</span>`;
    } else if (hasAnswered) {
      statusBadge = `<span class="badge badge-red">✗ Incorrect</span>`;
    } else {
      statusBadge = `<span class="badge badge-gray">○ Skipped</span>`;
    }

    const categoryText = q.category ? `<span class="question-category-tag" style="margin-right: 0.5rem;">${escapeHtml(q.category)}</span>` : "";

    reviewItem.innerHTML = `
      <div class="review-header">
        <div>
          ${categoryText}
          <span style="font-size: 0.85rem; font-weight: 700; color: var(--text-muted);">Question ${idx + 1} of 10</span>
          <div class="review-q-title" style="margin-top: 0.4rem;">${escapeHtml(q.question)}</div>
        </div>
        <div>
          ${statusBadge}
        </div>
      </div>

      <div class="review-answers">
        <div>
          <span style="font-size: 0.78rem; color: var(--text-dim); text-transform: uppercase; font-weight: 700; display: block; margin-bottom: 0.2rem;">Your Answer:</span>
          <span style="color: ${isCorrect ? "var(--success)" : (hasAnswered ? "var(--destructive)" : "var(--warning)")}; font-weight: 500;">
            ${hasAnswered ? escapeHtml(userAns) : "<em>Not answered</em>"}
          </span>
        </div>
        <div>
          <span style="font-size: 0.78rem; color: var(--text-dim); text-transform: uppercase; font-weight: 700; display: block; margin-bottom: 0.2rem;">Correct Answer:</span>
          <span style="color: var(--success); font-weight: 600;">
            ${escapeHtml(q.correct_answer)}
          </span>
        </div>
      </div>

      <div class="review-explanation">
        <strong style="color: var(--info-blue); display: block; margin-bottom: 0.2rem;">Explanation:</strong>
        ${escapeHtml(q.explanation)}
      </div>
    `;

    reviewListContainer.appendChild(reviewItem);
  });
}

function retakeCurrentTest() {
  state.userAnswers = {};
  state.currentIndex = 0;
  renderQuestionJumpDots();
  renderActiveQuestion();
  showView("test");
}

function returnToSetup() {
  state.questions = [];
  state.currentIndex = 0;
  state.userAnswers = {};
  state.savedId = null;
  hideError();
  // Clear attemptId query param if present
  if (window.location.search) {
    window.history.replaceState({}, "", "/mcq.html");
  }
  showView("setup");
}

async function loadSavedAttempt(attemptId) {
  showView("loading");
  const loadTitle = document.getElementById("loading-title");
  const loadDesc = document.getElementById("loading-desc");
  if (loadTitle) loadTitle.textContent = "Loading Saved Assessment...";
  if (loadDesc) loadDesc.textContent = "Retrieving your saved test review from the database...";

  try {
    let data = null;
    try {
      const res = await fetchWithAuth(`/api/mcq/attempt/${encodeURIComponent(attemptId)}`);
      if (res.ok) {
        data = await res.json();
      }
    } catch (netErr) {
      console.warn("Could not fetch attempt from API, checking local storage:", netErr);
    }

    if (!data) {
      // Local fallback for offline/test environments
      try {
        const cached = localStorage.getItem(`proofread_mcq_attempt_${attemptId}`);
        if (cached) {
          data = JSON.parse(cached);
        }
      } catch (cacheErr) {
        console.warn("Error reading cached attempt:", cacheErr);
      }
    }

    if (!data) {
      throw new Error("Could not find or load saved MCQ attempt.");
    }

    state.testType = data.testType || data.test_type || "aptitude";
    state.technicalRole = data.role || "Software Engineer";
    state.difficulty = data.difficulty || "Intermediate";
    if (state.testType === "aptitude") {
      state.aptitudeDifficulty = data.difficulty || "Intermediate";
    } else {
      state.technicalDifficulty = data.difficulty || "Intermediate";
    }
    state.questions = data.questions || [];
    state.userAnswers = data.selectedAnswers || data.selected_answers || {};
    state.savedId = data.id || attemptId;

    // Configure Test Screen Badges in case of retake
    if (state.testType === "aptitude") {
      testTypeBadge.textContent = "Aptitude Assessment";
      testTypeBadge.className = "badge badge-blue";
      testRoleBadge.style.display = "none";
    } else {
      testTypeBadge.textContent = "Technical MCQ";
      testTypeBadge.className = "badge badge-purple";
      testRoleBadge.textContent = state.technicalRole || "Technical Role";
      testRoleBadge.style.display = "inline-flex";
    }
    testDiffBadge.textContent = state.difficulty;

    // Render Score & Summary stats
    const total = state.questions.length || 10;
    const correctCount = Math.round(data.score);
    const percentage = Math.round(data.percentage);
    const answeredCount = Object.keys(state.userAnswers).length;
    const skippedCount = total - answeredCount;
    const incorrectCount = total - correctCount - skippedCount;

    if (finalScoreNum) finalScoreNum.textContent = String(correctCount);
    if (correctCountText) correctCountText.textContent = String(correctCount);
    if (percentageScoreText) percentageScoreText.textContent = `${percentage}%`;

    if (statCorrectCount) statCorrectCount.textContent = String(correctCount);
    if (statIncorrectCount) statIncorrectCount.textContent = String(Math.max(0, incorrectCount));
    if (statSkippedCount) statSkippedCount.textContent = String(Math.max(0, skippedCount));

    if (summaryVerdictTitle && summaryVerdictDesc) {
      if (percentage >= 90) {
        summaryVerdictTitle.textContent = "Exceptional Mastery!";
        summaryVerdictDesc.textContent = `Outstanding performance! You scored ${percentage}%, demonstrating thorough domain knowledge and sharp problem-solving skills.`;
      } else if (percentage >= 70) {
        summaryVerdictTitle.textContent = "Great Job!";
        summaryVerdictDesc.textContent = `Solid result! You scored ${percentage}%, showing strong command over fundamental and practical concepts.`;
      } else if (percentage >= 50) {
        summaryVerdictTitle.textContent = "Good Effort!";
        summaryVerdictDesc.textContent = `You scored ${percentage}%. Review the questions below to strengthen the areas where you missed answers.`;
      } else {
        summaryVerdictTitle.textContent = "Needs More Practice";
        summaryVerdictDesc.textContent = `You scored ${percentage}%. Take some time to review the detailed explanations below and try another test!`;
      }
    }

    renderQuestionReviews();
    showView("summary");
  } catch (err) {
    console.error("Failed to load saved attempt:", err);
    showError("Could Not Load Result:", err.message || "Failed to load saved assessment.");
    showView("setup");
  }
}

// ==============================================================================
// Page Initialization & Auth Protection
// ==============================================================================
async function init() {
  try {
    // 1. Guard route: requires Supabase authentication
    const user = await requireAuth();
    if (!user) return; // Redirecting to login

    // 2. Render standard top navigation
    await renderNavigation("mcq");

    // 3. Setup event listeners
    setupEventListeners();

    // 4. Check for deep-link attemptId parameter
    const urlParams = new URLSearchParams(window.location.search);
    const attemptId = urlParams.get("attemptId");

    if (attemptId) {
      await loadSavedAttempt(attemptId);
      return;
    }

    // Default to setup view
    showView("setup");
  } catch (err) {
    console.error("Initialization error in mcq.js:", err);
  }
}

// Initialize on DOM ready
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}

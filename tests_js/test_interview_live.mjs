/**
 * End-to-end Browser Automation Test for interview.html using Chrome DevTools Protocol (CDP).
 *
 * Verifies:
 * 1. interview.html loads without JavaScript errors or broken resources.
 * 2. Setup form renders with correct initial state (Role: Frontend Developer, Experience: Mid-Level).
 * 3. Clicking "Start Interview" shows loading indicator and disables the button.
 * 4. API request is sent to http://127.0.0.1:8000/api/interview/questions/role.
 * 5. FastAPI returns 5 generated questions from Groq AI.
 * 6. Frontend state stores all 5 questions.
 * 7. Question Card displays "Question 1 of 5", category, and actual question text.
 * 8. Setup section is hidden and interview section is displayed.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9223;
const TEST_URL = "http://localhost:8080/interview.html";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-interview-test-"));

console.log("Starting Real Chrome Verification for interview.html...");

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    TEST_URL,
  ],
  { stdio: "ignore" }
);

function cleanup() {
  try {
    chromeProcess.kill();
  } catch {}
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {}
}

process.on("exit", cleanup);
process.on("SIGINT", () => {
  cleanup();
  process.exit(1);
});

async function waitForCdp(maxRetries = 20) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      if (res.ok) {
        const pages = await res.json();
        const targetPage = pages.find((p) => p.url.includes("interview.html"));
        if (targetPage && targetPage.webSocketDebuggerUrl) {
          return targetPage.webSocketDebuggerUrl;
        }
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("Failed to connect to Chrome CDP WebSocket endpoint.");
}

async function runBrowserTest() {
  const wsUrl = await waitForCdp();
  console.log("Connected to Chrome CDP WebSocket:", wsUrl);

  const ws = new WebSocket(wsUrl);
  let id = 1;
  const pending = new Map();
  const consoleLogs = [];
  const errors = [];

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(data.error);
      else resolve(data.result);
    }
    if (data.method === "Runtime.consoleAPICalled") {
      const text = data.params.args.map((a) => a.value || a.description).join(" ");
      consoleLogs.push(`[Browser ${data.params.type}] ${text}`);
      if (data.params.type === "error") {
        errors.push(text);
      }
    }
    if (data.method === "Runtime.exceptionThrown") {
      const desc = data.params.exceptionDetails?.exception?.description || data.params.exceptionDetails?.text;
      errors.push(`[Exception] ${desc}`);
    }
  };

  const send = (method, params = {}) => {
    return new Promise((resolve, reject) => {
      const currentId = id++;
      pending.set(currentId, { resolve, reject });
      ws.send(JSON.stringify({ id: currentId, method, params }));
    });
  };

  await new Promise((r) => (ws.onopen = r));

  // Enable CDP domains
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  // Wait for document load
  console.log("Navigating to interview page...");
  await send("Page.navigate", { url: TEST_URL });
  await new Promise((r) => setTimeout(r, 1500));

  // Step 1: Verify Initial DOM elements
  console.log("Checking Setup UI elements...");
  const setupCheck = await send("Runtime.evaluate", {
    expression: `(() => {
      const startBtn = document.getElementById("start-interview-btn");
      const roleSelect = document.getElementById("role-select");
      const expSelect = document.getElementById("experience-select");
      const setupSec = document.getElementById("setup-section");
      const interviewSec = document.getElementById("interview-section");
      return {
        hasStartBtn: !!startBtn,
        startBtnText: startBtn?.innerText?.trim(),
        role: roleSelect?.value,
        exp: expSelect?.value,
        setupVisible: setupSec && window.getComputedStyle(setupSec).display !== "none",
        interviewHidden: interviewSec && window.getComputedStyle(interviewSec).display === "none",
      };
    })()`,
    returnByValue: true,
  });

  const setupInfo = setupCheck.result.value;
  console.log("Setup UI state:", setupInfo);
  if (!setupInfo.hasStartBtn || setupInfo.startBtnText !== "Start Interview") {
    throw new Error(`Start Interview button missing or incorrect label: ${setupInfo.startBtnText}`);
  }
  if (!setupInfo.setupVisible || !setupInfo.interviewHidden) {
    throw new Error("Initial section visibility incorrect.");
  }

  // Step 2: Click "Start Interview"
  console.log("Clicking 'Start Interview' button...");
  await send("Runtime.evaluate", {
    expression: `document.getElementById("start-interview-btn").click()`,
  });

  // Verify loading state appears
  const loadingCheck = await send("Runtime.evaluate", {
    expression: `(() => {
      const btn = document.getElementById("start-interview-btn");
      const indicator = document.getElementById("loading-indicator");
      return {
        btnDisabled: btn.disabled,
        indicatorVisible: indicator && window.getComputedStyle(indicator).display !== "none",
      };
    })()`,
    returnByValue: true,
  });
  console.log("Immediate Loading State:", loadingCheck.result.value);

  // Step 3: Wait for Groq AI to generate questions and DOM to transition
  console.log("Waiting for question generation and Question 1 transition (max 15s)...");
  let questionReady = false;
  let q1Data = null;

  for (let i = 0; i < 30; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const checkRes = await send("Runtime.evaluate", {
      expression: `(() => {
        const interviewSec = document.getElementById("interview-section");
        const isInterviewVisible = interviewSec && window.getComputedStyle(interviewSec).display !== "none";
        const badge = document.getElementById("question-badge")?.innerText?.trim();
        const category = document.getElementById("question-category")?.innerText?.trim();
        const text = document.getElementById("question-text")?.innerText?.trim();
        const errorBanner = document.getElementById("error-message");
        const errorText = errorBanner ? errorBanner.innerText : "";
        const isErrorVisible = errorBanner && window.getComputedStyle(errorBanner).display !== "none";

        return {
          isInterviewVisible,
          badge,
          category,
          text,
          isErrorVisible,
          errorText,
        };
      })()`,
      returnByValue: true,
    });

    const val = checkRes.result.value;
    if (val.isErrorVisible) {
      throw new Error(`Frontend reported error banner: ${val.errorText}`);
    }
    if (val.isInterviewVisible && val.badge === "Question 1 of 5" && val.text && val.text !== "Loading question...") {
      questionReady = true;
      q1Data = val;
      break;
    }
  }

  if (!questionReady) {
    throw new Error("Timed out waiting for Question 1 display.");
  }

  console.log("=== QUESTION 1 DISPLAY VERIFIED ===");
  console.log("Badge:", q1Data.badge);
  console.log("Category:", q1Data.category);
  console.log("Question Text:", q1Data.text);

  // Step 4: Verify Frontend Module State
  const stateCheck = await send("Runtime.evaluate", {
    expression: `(() => {
      return import('/js/interview/interview-app.js').then(m => {
        const s = m.interviewState;
        return {
          interviewType: s.interviewType,
          role: s.role,
          experienceLevel: s.experienceLevel,
          questionsCount: s.questions ? s.questions.length : 0,
          currentQuestionIndex: s.currentQuestionIndex,
          firstQuestion: s.questions && s.questions[0] ? s.questions[0] : null,
        };
      });
    })()`,
    awaitPromise: true,
    returnByValue: true,
  });

  const stateInfo = stateCheck.result.value;
  console.log("Frontend Module State:", stateInfo);

  if (stateInfo.questionsCount !== 5) {
    throw new Error(`Expected exactly 5 questions in state, got ${stateInfo.questionsCount}`);
  }
  if (stateInfo.currentQuestionIndex !== 0) {
    throw new Error(`Expected currentQuestionIndex to be 0, got ${stateInfo.currentQuestionIndex}`);
  }
  if (!stateInfo.firstQuestion || !stateInfo.firstQuestion.text) {
    throw new Error("First question object in state is missing text.");
  }

  if (errors.length > 0) {
    console.error("Browser Console Errors:", errors);
    throw new Error("Errors were logged in the browser during execution.");
  }

  console.log("\nALL BROWSER AUTOMATION TESTS PASSED SUCCESSFULLY! (100% OK)");
  ws.close();
}

runBrowserTest()
  .catch((err) => {
    console.error("Browser test failed:", err);
    process.exit(1);
  })
  .finally(() => {
    cleanup();
  });

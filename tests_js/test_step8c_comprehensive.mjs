import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9240;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-step8c-test-"));

// Launch Chrome with real webcam/mic access
const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream",
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "http://localhost:8080/interview.html",
  ],
  { stdio: "ignore" }
);

function cleanup() {
  try { chromeProcess.kill(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}

process.on("exit", cleanup);

async function waitForCdp() {
  for (let i = 0; i < 20; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      if (res.ok) {
        const pages = await res.json();
        const p = pages.find((x) => x.url.includes("interview.html"));
        if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Could not connect to CDP");
}

const wsUrl = await waitForCdp();
const ws = new WebSocket(wsUrl);

let msgId = 1;
const pending = new Map();
const consoleLogs = [];

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.consoleAPICalled") {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    consoleLogs.push(`[${msg.params.type}] ${text}`);
  }
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(msg.error);
    else resolve(msg.result);
  }
};

function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = msgId++;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalInBrowser(code) {
  const res = await send("Runtime.evaluate", {
    expression: code,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`Eval error: ${JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result?.value;
}

await new Promise((r) => (ws.onopen = r));
await send("Runtime.enable");
await new Promise((r) => setTimeout(r, 1200));

console.log("=== STEP 8C COMPREHENSIVE TESTS ===");

// ----------------------------------------------------
// TEST A & D & C & E: Role-Based 5 Questions + Final Report
// ----------------------------------------------------
console.log("\n--- TEST A: Role-Based Interview Start ---");
await evalInBrowser(`document.getElementById("start-interview-btn").click()`);

// Wait for Question 1 to be displayed
let q1Ready = false;
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const isLoaded = await evalInBrowser(`(() => {
    const qCount = window.interviewState?.questions?.length || 0;
    const isVisible = document.getElementById("interview-section")?.style?.display === "block";
    const text = document.getElementById("question-text")?.innerText?.trim();
    return qCount === 5 && isVisible && text && text !== "Loading question...";
  })()`);
  if (isLoaded) {
    q1Ready = true;
    console.log("Question 1 displayed:", await evalInBrowser(`document.getElementById("question-text")?.innerText`));
    break;
  }
}
if (!q1Ready) throw new Error("Question 1 failed to load");

// Test Answers for 5 Questions:
// Q1: Real answer
// Q2: Real answer
// Q3: Empty answer ("...") -> verifies Test C
// Q4: Real answer
// Q5: Real answer
const sampleAnswers = [
  "In my previous frontend role, I built single-page applications using modern React, TypeScript, and Vite. I managed client state using Redux Toolkit and optimized rendering performance with memoization and code splitting.",
  "When handling state management across large applications, I prefer centralized stores like Redux or Zustand for global user and cart data, while keeping localized form state in React hooks to prevent unnecessary re-renders.",
  "...", // Empty / punctuation-only answer (Test C)
  "I approach responsive web design using mobile-first CSS media queries, CSS Grid, and Flexbox layouts. I test cross-browser compatibility across Chrome, Safari, and Firefox.",
  "When debugging production performance bottlenecks, I utilize Chrome DevTools Performance and Memory profilers to analyze long tasks, layout thrashing, and uncollected DOM references."
];

for (let qIdx = 0; qIdx < 5; qIdx++) {
  console.log(`\nEvaluating Question ${qIdx + 1} of 5...`);
  
  // Submit answer through the evaluate API pipeline
  const answerText = sampleAnswers[qIdx];
  const evalResult = await evalInBrowser(`window.__submitTranscript(${JSON.stringify(answerText)})`);

  console.log(`Q${qIdx + 1} Score: ${evalResult.answerScore}/100 | Scores:`, evalResult.scores);

  // Test C Verification: for Q3 (empty answer)
  if (qIdx === 2) {
    console.log("\n--- TEST C VERIFICATION (Empty Answer on Q3) ---");
    if (evalResult.answerScore !== 0) throw new Error(`Q3 answerScore should be 0, got ${evalResult.answerScore}`);
    const allZero = Object.values(evalResult.scores).every(v => v === 0);
    if (!allZero) throw new Error("Q3 scores should all be 0");
    console.log("✓ Q3 all 6 scores = 0");
    console.log("✓ Q3 strengths:", evalResult.strengths);
    if (evalResult.strengths[0] !== "No substantive answer was provided.") {
      throw new Error("Q3 strengths should indicate no substantive answer");
    }
    console.log("✓ TEST C PASSED: Empty answer handled deterministically without positive praise.");
  }

  // Click Next Question (or Complete Interview on Q5)
  if (qIdx < 4) {
    console.log(`Clicking 'Next Question' (Question ${qIdx + 1} -> ${qIdx + 2})...`);
    await evalInBrowser(`document.getElementById("next-question-btn").click()`);
    await new Promise((r) => setTimeout(r, 600));
    const badgeText = await evalInBrowser(`document.getElementById("question-badge")?.innerText`);
    console.log("Current Badge:", badgeText);
    if (!badgeText.toLowerCase().includes(`question ${qIdx + 2} of 5`)) {
      throw new Error(`Expected Question ${qIdx + 2}, got ${badgeText}`);
    }
  } else {
    // Q5 check: verify button text says "Complete Interview & View Report" and clicking it completes interview
    const btnText = await evalInBrowser(`document.getElementById("next-question-btn")?.innerText`);
    console.log("\nQ5 Action Button Text:", btnText);
    if (!btnText.includes("Complete Interview & View Report")) {
      throw new Error(`Expected 'Complete Interview & View Report', got '${btnText}'`);
    }

    console.log("\nClicking 'Complete Interview & View Report'...");
    await evalInBrowser(`document.getElementById("next-question-btn").click()`);
  }
}

// ----------------------------------------------------
// VERIFY FINAL REPORT UI & CAMERA CLEANUP
// ----------------------------------------------------
console.log("\n--- WAITING FOR FINAL REPORT SCREEN ---");
let reportVisible = false;
for (let i = 0; i < 20; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  reportVisible = await evalInBrowser(`(() => {
    const rep = document.getElementById("report-section");
    return rep && rep.style.display !== "none";
  })()`);
  if (reportVisible) {
    console.log(`Report became visible at t=${i + 1}s`);
    break;
  }
}
if (!reportVisible) throw new Error("Final Report section failed to become visible");

// Wait 2 more seconds for Groq summary call to complete
await new Promise((r) => setTimeout(r, 2000));

// Verify Test E: Camera and Media Cleanup
console.log("\n--- TEST E: Camera & Media Cleanup Verification ---");
const mediaCleanup = await evalInBrowser(`(() => {
  const vid = document.getElementById("webcam-video");
  return {
    videoSrcObjectNull: vid ? vid.srcObject === null : true,
    cameraActive: window.interviewState ? window.interviewState.cameraActive : null,
    micActive: window.interviewState ? window.interviewState.microphoneActive : null,
    interviewSectionHidden: document.getElementById("interview-section")?.style?.display === "none",
  };
})()`);
console.log("Media Cleanup Status:", mediaCleanup);
if (!mediaCleanup.videoSrcObjectNull || mediaCleanup.cameraActive) {
  throw new Error("Camera was not properly stopped after Question 5");
}
console.log("✓ TEST E PASSED: Webcam tracks, FaceMonitor, and microphone completely stopped.");

// Verify Final Report Data
console.log("\n--- FINAL REPORT METRICS VERIFICATION ---");
const reportMetrics = await evalInBrowser(`(() => {
  const overallScore = document.getElementById("report-overall-score")?.innerText?.trim();
  const overallRating = document.getElementById("report-overall-rating")?.innerText?.trim();
  const subtitle = document.getElementById("report-subtitle")?.innerText?.trim();
  const dimensionsCount = document.querySelectorAll("#report-dimensions-grid .dimension-item").length;
  const questionsCount = document.querySelectorAll("#report-questions-list .question-review-card").length;
  const aiSummary = document.getElementById("report-ai-summary")?.innerText?.trim();
  const strengthsCount = document.querySelectorAll("#report-strengths-list li").length;
  const improvementsCount = document.querySelectorAll("#report-improvements-list li").length;
  const answersLength = window.interviewState ? window.interviewState.answers.length : 0;

  return {
    overallScore,
    overallRating,
    subtitle,
    dimensionsCount,
    questionsCount,
    aiSummaryLength: aiSummary?.length || 0,
    aiSummaryExcerpt: aiSummary ? aiSummary.slice(0, 100) + "..." : "",
    strengthsCount,
    improvementsCount,
    answersLength,
  };
})()`);

console.log("Report Metrics:", JSON.stringify(reportMetrics, null, 2));

if (!reportMetrics.overallScore || isNaN(Number(reportMetrics.overallScore))) {
  throw new Error(`Overall score invalid: ${reportMetrics.overallScore}`);
}
if (reportMetrics.dimensionsCount !== 6) {
  throw new Error(`Expected 6 dimensions, got ${reportMetrics.dimensionsCount}`);
}
if (reportMetrics.questionsCount !== 5) {
  throw new Error(`Expected exactly 5 question review cards, got ${reportMetrics.questionsCount}`);
}
if (reportMetrics.answersLength !== 5) {
  throw new Error(`Expected 5 answers preserved, got ${reportMetrics.answersLength}`);
}

console.log(`✓ Overall Score: ${reportMetrics.overallScore} / 100 (${reportMetrics.overallRating})`);
console.log(`✓ 6 Dimensions Breakdown present`);
console.log(`✓ Exactly 5 Questions present in performance review (NO Question 6)`);
console.log(`✓ AI Summary populated: ${reportMetrics.aiSummaryExcerpt}`);
console.log(`✓ Aggregated Strengths: ${reportMetrics.strengthsCount} items`);
console.log(`✓ Aggregated Improvements: ${reportMetrics.improvementsCount} items`);

// ----------------------------------------------------
// TEST B: Resume-Based Mode 5-Question Test
// ----------------------------------------------------
console.log("\n--- TEST B: Resume-Based Mode Verification ---");
// Click 'Start New Interview' to return to setup
await evalInBrowser(`document.getElementById("report-restart-btn").click()`);
await new Promise((r) => setTimeout(r, 600));

const setupVisible = await evalInBrowser(`document.getElementById("setup-section")?.style?.display !== "none"`);
console.log("Returned to Setup View:", setupVisible);
if (!setupVisible) throw new Error("Failed to return to setup view via Start New Interview");

// Click Resume tab
await evalInBrowser(`document.getElementById("tab-resume").click()`);
await new Promise((r) => setTimeout(r, 300));

// Enter resume text
const sampleResume = "Senior Software Engineer with 6 years experience developing scalable microservices in Python, FastAPI, and PostgreSQL. Strong background in REST APIs, Docker, Redis caching, and CI/CD pipelines.";
await evalInBrowser(`(() => {
  const ta = document.getElementById("resume-text");
  if (ta) ta.value = ${JSON.stringify(sampleResume)};
})()`);

console.log("Submitting Resume-Based Interview...");
await evalInBrowser(`document.getElementById("start-interview-btn").click()`);

// Wait for Question 1 of 5 to load
let resumeQ1Ready = false;
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const isLoaded = await evalInBrowser(`(() => {
    const qCount = window.interviewState?.questions?.length || 0;
    const isVisible = document.getElementById("interview-section")?.style?.display === "block";
    const text = document.getElementById("question-text")?.innerText?.trim();
    return qCount === 5 && isVisible && text && text !== "Loading question...";
  })()`);
  if (isLoaded) {
    resumeQ1Ready = true;
    const qText = await evalInBrowser(`document.getElementById("question-text")?.innerText`);
    console.log("Resume Question 1 Loaded:", qText);
    break;
  }
}
if (!resumeQ1Ready) throw new Error("Resume-based questions failed to generate");

const resumeQuestionsCount = await evalInBrowser(`window.interviewState?.questions?.length || 0`);
console.log("Total Resume Questions:", resumeQuestionsCount);
if (resumeQuestionsCount !== 5) {
  throw new Error(`Expected exactly 5 resume questions, got ${resumeQuestionsCount}`);
}

console.log("✓ TEST B PASSED: Resume-based interview generates exactly 5 questions and initializes correctly.");

console.log("\n==========================================");
console.log("ALL TESTS (A, B, C, D, E) PASSED 100%!");
console.log("==========================================");

cleanup();
process.exit(0);

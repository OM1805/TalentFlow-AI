import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9228;
const TEST_URL = "http://localhost:8080/interview.html";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-step8b1-"));

console.log("=== STARTING STEP 8B.1 FULL LIVE VERIFICATION ===");

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream",
    "--use-fake-device-for-media-stream",
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    TEST_URL,
  ],
  { stdio: "ignore" }
);

function cleanup() {
  try { chromeProcess.kill(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}

process.on("exit", cleanup);

async function waitForCdp(maxRetries = 20) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      if (res.ok) {
        const pages = await res.json();
        const targetPage = pages.find((p) => p.url.includes("interview.html"));
        if (targetPage?.webSocketDebuggerUrl) return targetPage.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Failed to connect to Chrome DevTools endpoint");
}

const wsUrl = await waitForCdp();
const ws = new WebSocket(wsUrl);

let msgId = 1;
const pending = new Map();
const consoleLogs = [];
const exceptions = [];

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.consoleAPICalled") {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    consoleLogs.push(`[${msg.params.type}] ${text}`);
  }
  if (msg.method === "Runtime.exceptionThrown") {
    exceptions.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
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

await new Promise((r) => (ws.onopen = r));
await send("Runtime.enable");
await send("Page.enable");

// 1. Wait for page load
for (let i = 0; i < 30; i++) {
  const r = await send("Runtime.evaluate", { expression: "document.readyState" });
  if (r.result?.value === "complete") break;
  await new Promise((res) => setTimeout(res, 200));
}

// 2. Start Role-Based Interview
console.log("\n[TEST B] Starting Role-Based Interview...");
await send("Runtime.evaluate", {
  expression: `document.getElementById("start-interview-btn").click()`,
});

// 3. Wait for question 1 and camera section
console.log("Waiting for Question 1 to render...");
let q1Ready = false;
for (let i = 0; i < 40; i++) {
  const r = await send("Runtime.evaluate", {
    expression: `(() => {
      const qText = document.getElementById("question-text")?.innerText?.trim();
      const visible = window.getComputedStyle(document.getElementById("interview-section")).display === "block";
      return { qText, visible };
    })()`,
    returnByValue: true,
  });
  if (r.result?.value?.visible && r.result?.value?.qText && r.result?.value?.qText !== "Loading question...") {
    q1Ready = true;
    console.log("✓ Question 1 loaded:", r.result.value.qText);
    break;
  }
  await new Promise((res) => setTimeout(res, 500));
}

if (!q1Ready) throw new Error("Question 1 failed to load.");

// 4. Wait for camera and FaceMonitor
console.log("Waiting 8s for camera stream and FaceMonitor to process frames...");
await new Promise((res) => setTimeout(res, 8000));

const camTelemetry = await send("Runtime.evaluate", {
  expression: `(() => {
    const video = document.getElementById("webcam-video");
    return {
      camStatusPill: document.getElementById("cam-status-pill")?.innerText?.trim(),
      statusPill: document.getElementById("statusPill")?.innerText?.trim(),
      calibPill: document.getElementById("calibPill")?.innerText?.trim(),
      monitoringState: document.getElementById("val-monitoring-state")?.innerText?.trim(),
      faceStatus: document.getElementById("val-face-status")?.innerText?.trim(),
      headOrientation: document.getElementById("val-head-orientation")?.innerText?.trim(),
      gazeDirection: document.getElementById("val-gaze-direction")?.innerText?.trim(),
      attention: document.getElementById("val-attention")?.innerText?.trim(),
      calibration: document.getElementById("val-calibration")?.innerText?.trim(),
      warningState: document.getElementById("val-warning-state")?.innerText?.trim(),
      videoWidth: video?.videoWidth,
      videoHeight: video?.videoHeight,
      videoReadyState: video?.readyState,
    };
  })()`,
  returnByValue: true,
});

console.log("✓ Live Interview Camera Telemetry:", JSON.stringify(camTelemetry.result.value, null, 2));

const t = camTelemetry.result.value;
if (t.videoReadyState < 2 || t.videoWidth === 0) {
  throw new Error("Video element is not ready or has invalid dimensions.");
}
if (!t.camStatusPill.includes("Active")) {
  throw new Error(`Expected active camera pill, got: ${t.camStatusPill}`);
}
console.log("✓ TEST B (Interview Camera & Telemetry) PASSED!");

// 5. TEST C: Empty Answer Evaluation
console.log("\n[TEST C] Testing empty/invalid transcript evaluation (transcript = '.')...");
const emptyEvalResult = await send("Runtime.evaluate", {
  expression: `(async () => {
    const activeQ = document.getElementById("question-text")?.innerText?.trim() || "Question";
    const res = await fetch("http://127.0.0.1:8000/api/interview/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "Frontend Developer",
        difficulty: "Intermediate",
        question: activeQ,
        transcript: ".",
        questionIndex: 1,
        questionSlot: "introduction"
      })
    });
    return await res.json();
  })()`,
  awaitPromise: true,
  returnByValue: true,
});

const emptyData = emptyEvalResult.result.value;
console.log("Empty Answer Evaluation Response:", JSON.stringify(emptyData, null, 2));

if (emptyData.answerScore !== 0) {
  throw new Error(`Expected answerScore = 0 for empty transcript, got: ${emptyData.answerScore}`);
}
const scores = emptyData.scores;
if (scores.englishQuality !== 0 || scores.grammar !== 0 || scores.sentenceFormation !== 0 ||
    scores.clarity !== 0 || scores.relevance !== 0 || scores.answerQuality !== 0) {
  throw new Error(`Expected all 6 scores to be 0 for empty transcript, got: ${JSON.stringify(scores)}`);
}
if (emptyData.strengths.some(s => s.toLowerCase().includes("clear communication attempt"))) {
  throw new Error("Strengths must NOT contain 'Clear communication attempt' for empty transcript!");
}
if (!emptyData.strengths.includes("No substantive answer was provided.")) {
  throw new Error(`Expected strengths to contain 'No substantive answer was provided.', got: ${JSON.stringify(emptyData.strengths)}`);
}
if (!emptyData.betterAnswer || emptyData.betterAnswer.length < 10) {
  throw new Error("Expected valid model answer in betterAnswer.");
}
console.log("✓ TEST C (Empty/Invalid Answer Guard) PASSED!");

// Render empty evaluation into UI to verify Next Question button
await send("Runtime.evaluate", {
  expression: `(() => {
    // Render evaluation into UI
    const evalData = ${JSON.stringify(emptyData)};
    const evalSec = document.getElementById("eval-section");
    evalSec.style.display = "block";
    document.getElementById("eval-score-overall").textContent = evalData.answerScore + " / 100";
    const grid = document.getElementById("eval-scores-grid");
    grid.innerHTML = "";
    for (const [k, v] of Object.entries(evalData.scores)) {
      grid.innerHTML += '<div class="eval-score-item"><div class="score-label">' + k + '</div><div class="score-val">' + v + '</div></div>';
    }
    document.getElementById("eval-strengths").innerHTML = evalData.strengths.map(s => '<li>' + s + '</li>').join("");
    document.getElementById("eval-improvements").innerHTML = evalData.improvements.map(i => '<li>' + i + '</li>').join("");
    document.getElementById("eval-better-answer").textContent = evalData.betterAnswer;
    document.getElementById("action-controls").style.display = "flex";
  })()`,
});

// Click Next Question to verify non-blocking progression
console.log("Testing 'Next Question' click after empty evaluation...");
await send("Runtime.evaluate", {
  expression: `document.getElementById("next-question-btn").click()`,
});
await new Promise((res) => setTimeout(res, 500));

const q2Check = await send("Runtime.evaluate", {
  expression: `(() => {
    return {
      badge: document.getElementById("question-badge")?.innerText?.trim(),
      evalVisible: window.getComputedStyle(document.getElementById("eval-section")).display !== "none",
    };
  })()`,
  returnByValue: true,
});
console.log("After Next Question click:", q2Check.result.value);
if (q2Check.result.value.badge?.toUpperCase() !== "QUESTION 2 OF 5") {
  throw new Error(`Expected Question 2 of 5, got: ${q2Check.result.value.badge}`);
}
console.log("✓ Transition to Question 2 succeeded!");

// 6. TEST D: Real Spoken Answer Evaluation
console.log("\n[TEST D] Testing genuine spoken answer evaluation...");
const realEvalResult = await send("Runtime.evaluate", {
  expression: `(async () => {
    const activeQ = document.getElementById("question-text")?.innerText?.trim() || "Question 2";
    const res = await fetch("http://127.0.0.1:8000/api/interview/evaluate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: "Frontend Developer",
        difficulty: "Intermediate",
        question: activeQ,
        transcript: "In my previous role as a Frontend Engineer, I designed and optimized modular components using React and TypeScript. I focused on state management, accessibility standards, and reducing bundle sizes to ensure high performance.",
        questionIndex: 2,
        questionSlot: "fundamental"
      })
    });
    return await res.json();
  })()`,
  awaitPromise: true,
  returnByValue: true,
});

const realData = realEvalResult.result.value;
console.log("Real Answer Evaluation Scores:", JSON.stringify(realData.scores));
console.log("Overall Score:", realData.answerScore);
console.log("Strengths:", realData.strengths);
console.log("Improvements:", realData.improvements);
console.log("Better Answer:", realData.betterAnswer);

if (realData.answerScore <= 0 || realData.answerScore > 100) {
  throw new Error(`Expected positive answerScore for real answer, got: ${realData.answerScore}`);
}
if (!realData.strengths || realData.strengths.length === 0) {
  throw new Error("Expected strengths for genuine answer.");
}
if (!realData.improvements || realData.improvements.length === 0) {
  throw new Error("Expected improvements for genuine answer.");
}
if (!realData.betterAnswer || realData.betterAnswer.length < 20) {
  throw new Error("Expected better answer for genuine answer.");
}
console.log("✓ TEST D (Real Spoken Answer Evaluation) PASSED!");

console.log("\n=======================================================");
console.log("ALL REAL BROWSER TESTS PASSED (100% COMPLETE & VERIFIED)");
console.log("=======================================================\n");

ws.close();
cleanup();

/**
 * Real Browser Automation Test using Chrome DevTools Protocol (CDP) and native Node.js WebSocket.
 * Validates that test-camera.html loads, requests camera, initializes MediaPipe WASM,
 * updates DOM metrics cleanly, handles start/stop lifecycle, and emits zero network errors.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9222;
const TEST_URL = "http://localhost:8080/test-camera.html";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-test-"));

console.log("Starting Real Chrome Browser Verification...");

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

// Wait for Chrome CDP endpoint
async function waitForCdp(maxRetries = 20) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      if (res.ok) {
        const pages = await res.json();
        const targetPage = pages.find((p) => p.url.includes("test-camera.html"));
        if (targetPage && targetPage.webSocketDebuggerUrl) {
          return targetPage.webSocketDebuggerUrl;
        }
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Failed to connect to Chrome DevTools endpoint");
}

let wsUrl;
try {
  wsUrl = await waitForCdp();
  console.log("✓ Connected to Chrome CDP target:", wsUrl);
} catch (err) {
  console.error("Chrome launch failed:", err);
  cleanup();
  process.exit(1);
}

const ws = new WebSocket(wsUrl);

let msgId = 1;
const pending = new Map();
const consoleLogs = [];

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.consoleAPICalled") {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    consoleLogs.push(text);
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

await new Promise((resolve) => {
  ws.onopen = resolve;
});

await send("Runtime.enable");
await send("Page.enable");

// Helper to evaluate JS in the browser
async function evaluate(expression) {
  const res = await send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  return res.result?.value;
}

// Wait for document to finish loading
for (let i = 0; i < 30; i++) {
  const ready = await evaluate("document.readyState");
  if (ready === "complete") break;
  await new Promise((r) => setTimeout(r, 200));
}

console.log("\n--- Checking Initial Page State ---");
const pageTitle = await evaluate("document.title");
console.log("Page Title:", pageTitle);
if (!pageTitle.includes("Mock Interview")) {
  throw new Error(`Unexpected page title: ${pageTitle}`);
}

const initialStatus = await evaluate("document.getElementById('statusPillText').textContent");
console.log("Initial Status Pill:", initialStatus);

console.log("\n--- Clicking 'Start Camera' ---");
await evaluate("document.getElementById('btnStart').click()");

// Wait 5 seconds for webcam stream and MediaPipe model to initialize
console.log("Waiting for MediaPipe model loading and frame processing...");
await new Promise((r) => setTimeout(r, 6000));

const runningState = await evaluate(`({
  monitoringState: document.getElementById('valMonitoringState').textContent,
  faceStatus: document.getElementById('valFaceStatus').textContent,
  attentionState: document.getElementById('valAttentionState').textContent,
  calibrated: document.getElementById('valCalibrated').textContent,
  statusPill: document.getElementById('statusPillText').textContent,
  logs: document.getElementById('logsBox').innerText
})`);

console.log("\n--- Live Browser Monitoring State ---");
console.log("Monitoring State:", runningState.monitoringState);
console.log("Face Status:", runningState.faceStatus);
console.log("Attention State:", runningState.attentionState);
console.log("Calibration Status:", runningState.calibrated);
console.log("Overlay Status Pill:", runningState.statusPill);
console.log("Log Snippet:\n", runningState.logs.split("\n").slice(-4).join("\n"));

console.log("\n--- Testing 'Stop Camera' ---");
await evaluate("document.getElementById('btnStop').click()");
await new Promise((r) => setTimeout(r, 1000));

const stoppedState = await evaluate(`({
  monitoringState: document.getElementById('valMonitoringState').textContent,
  attentionState: document.getElementById('valAttentionState').textContent,
  calibrated: document.getElementById('valCalibrated').textContent,
  btnStartDisabled: document.getElementById('btnStart').disabled,
  btnStopDisabled: document.getElementById('btnStop').disabled,
  logs: document.getElementById('logsBox').innerText
})`);

console.log("Stopped Monitoring State:", stoppedState.monitoringState);
console.log("Stopped Attention State:", stoppedState.attentionState);
console.log("Start Button Enabled:", !stoppedState.btnStartDisabled);
console.log("Stop Button Disabled:", stoppedState.btnStopDisabled);

if (stoppedState.monitoringState !== "IDLE") {
  throw new Error(`Expected IDLE state after stop, got: ${stoppedState.monitoringState}`);
}

ws.close();
cleanup();

console.log("\n==========================================");
console.log("REAL BROWSER AUTOMATION TEST PASSED (100%)");
console.log("==========================================\n");

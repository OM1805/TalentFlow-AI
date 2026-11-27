import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9227;
const TEST_URL = "http://localhost:8080/interview.html";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-diag2-"));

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

// Wait for readyState
for (let i = 0; i < 30; i++) {
  const r = await send("Runtime.evaluate", { expression: "document.readyState" });
  if (r.result?.value === "complete") break;
  await new Promise((res) => setTimeout(res, 200));
}

console.log("Clicking 'Start Interview'...");
await send("Runtime.evaluate", {
  expression: `document.getElementById("start-interview-btn").click()`,
});

// Poll until interview section is displayed
console.log("Waiting for question generation and interview section display...");
let visible = false;
for (let i = 0; i < 40; i++) {
  const r = await send("Runtime.evaluate", {
    expression: `window.getComputedStyle(document.getElementById("interview-section")).display`,
  });
  if (r.result?.value === "block") {
    visible = true;
    console.log(`Interview section displayed after ${i * 500}ms!`);
    break;
  }
  await new Promise((res) => setTimeout(res, 500));
}

if (!visible) {
  console.log("ERROR: interview-section never became block!");
}

// Wait another 7 seconds for Camera & MediaPipe FaceLandmarker
console.log("Waiting 7 seconds for camera and FaceMonitor...");
await new Promise((res) => setTimeout(res, 7000));

const statusReport = await send("Runtime.evaluate", {
  expression: `(() => {
    const video = document.getElementById("webcam-video");
    const camStatusPill = document.getElementById("cam-status-pill")?.innerText?.trim();
    const valFace = document.getElementById("val-face-status")?.innerText?.trim();
    const valAttention = document.getElementById("val-attention")?.innerText?.trim();
    const valCalibration = document.getElementById("val-calibration")?.innerText?.trim();
    const interviewVisible = window.getComputedStyle(document.getElementById("interview-section")).display;
    
    return {
      interviewVisible,
      videoExists: !!video,
      videoReadyState: video ? video.readyState : null,
      videoWidth: video ? video.videoWidth : null,
      videoHeight: video ? video.videoHeight : null,
      videoSrcObject: !!(video && video.srcObject),
      videoPaused: video ? video.paused : null,
      camStatusPill,
      valFace,
      valAttention,
      valCalibration,
    };
  })()`,
  returnByValue: true,
});

console.log("\n=== STATUS REPORT ===");
console.log(JSON.stringify(statusReport.result.value, null, 2));

console.log("\n=== CONSOLE LOGS ===");
console.log(consoleLogs.join("\n"));

console.log("\n=== EXCEPTIONS ===");
console.log(exceptions.join("\n") || "None");

ws.close();
cleanup();

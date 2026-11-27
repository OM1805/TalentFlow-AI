import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9231;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-real-testcam-"));

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream", // auto-allow camera permission
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "http://localhost:8080/test-camera.html",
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
        const p = pages.find((x) => x.url.includes("test-camera.html"));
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
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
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

// Click Start Camera
await send("Runtime.evaluate", {
  expression: `document.getElementById("btnStart").click()`,
});

// Wait 8 seconds for real camera + MediaPipe model + calibration
console.log("Waiting 8s for test-camera with real webcam...");
await new Promise((r) => setTimeout(r, 8000));

const status = await send("Runtime.evaluate", {
  expression: `(() => {
    return {
      sessionStatus: document.getElementById("sessionStatus")?.innerText?.trim(),
      statusPillText: document.getElementById("statusPillText")?.innerText?.trim(),
      calibPill: document.getElementById("calibPill")?.innerText?.trim(),
      monitoringState: document.getElementById("valMonitoringState")?.innerText?.trim(),
      faceStatus: document.getElementById("valFaceStatus")?.innerText?.trim(),
      engagement: document.getElementById("valEngagement")?.innerText?.trim(),
      gaze: document.getElementById("valGaze")?.innerText?.trim(),
      attentionState: document.getElementById("valAttentionState")?.innerText?.trim(),
      calibrated: document.getElementById("valCalibrated")?.innerText?.trim(),
      warningLevel: document.getElementById("valWarningLevel")?.innerText?.trim(),
    };
  })()`,
  returnByValue: true,
});

console.log("test-camera.html REAL WEBCAM STATUS:", JSON.stringify(status.result.value, null, 2));

ws.close();
cleanup();

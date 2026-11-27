import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9236;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-real-interview-"));

// Launch with REAL webcam: NO fake device flag
const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream", // auto-allow camera & mic permission dialog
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

await new Promise((r) => (ws.onopen = r));
await send("Runtime.enable");

// Wait 1.5s for page and module scripts to be fully initialized
await new Promise((r) => setTimeout(r, 1500));

console.log("Clicking 'Start Interview' on interview.html with real webcam...");
await send("Runtime.evaluate", {
  expression: `document.getElementById("start-interview-btn").click()`,
});

// Poll every second for 15 seconds
for (let i = 1; i <= 15; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const res = await send("Runtime.evaluate", {
    expression: `(() => {
      return {
        setupVisible: document.getElementById("setup-section")?.style?.display !== "none",
        interviewVisible: document.getElementById("interview-section")?.style?.display === "block",
        camStatusText: document.getElementById("cam-status-text")?.innerText?.trim(),
        statusPill: document.getElementById("statusPillText")?.innerText?.trim(),
        calibPill: document.getElementById("calibPill")?.innerText?.trim(),
        monitoringState: document.getElementById("val-monitoring-state")?.innerText?.trim(),
        faceStatus: document.getElementById("val-face-status")?.innerText?.trim(),
        headOrientation: document.getElementById("val-head-orientation")?.innerText?.trim(),
        gaze: document.getElementById("val-gaze-direction")?.innerText?.trim(),
        attention: document.getElementById("val-attention")?.innerText?.trim(),
        calibration: document.getElementById("val-calibration")?.innerText?.trim(),
        warningState: document.getElementById("val-warning-state")?.innerText?.trim(),
      };
    })()`,
    returnByValue: true,
  });

  console.log(`[t=${i}s]`, JSON.stringify(res.result?.value));
}

if (consoleLogs.length > 0) {
  console.log("\nRecent Browser Console Logs:\n" + consoleLogs.slice(-10).join("\n"));
}

cleanup();
process.exit(0);

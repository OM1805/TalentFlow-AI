import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9232;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-real-testcam2-"));

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream",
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

// Wait for document complete
for (let i = 0; i < 30; i++) {
  const r = await send("Runtime.evaluate", { expression: "document.readyState" });
  if (r?.value === "complete") break;
  await new Promise((res) => setTimeout(res, 200));
}

// Click Start Camera
console.log("Clicking btnStart...");
const clickRes = await send("Runtime.evaluate", {
  expression: `(() => {
    const b = document.getElementById("btnStart");
    if (!b) return "No btnStart";
    b.click();
    return "Clicked";
  })()`,
  returnByValue: true,
});
console.log("Click result:", clickRes?.value);

// Poll for status
for (let i = 0; i < 15; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  const s = await send("Runtime.evaluate", {
    expression: `(() => {
      const logs = document.getElementById("logsBox")?.innerText;
      return {
        sessionStatus: document.getElementById("sessionStatus")?.innerText?.trim(),
        statusPill: document.getElementById("statusPillText")?.innerText?.trim(),
        calibPill: document.getElementById("calibPill")?.innerText?.trim(),
        monitoringState: document.getElementById("valMonitoringState")?.innerText?.trim(),
        faceStatus: document.getElementById("valFaceStatus")?.innerText?.trim(),
        engagement: document.getElementById("valEngagement")?.innerText?.trim(),
        gaze: document.getElementById("valGaze")?.innerText?.trim(),
        logsSnippet: logs ? logs.split("\n").slice(-3).join(" | ") : "",
      };
    })()`,
    returnByValue: true,
  });
  console.log(`[t=${i+1}s]`, JSON.stringify(s?.value));
  if (s?.value?.sessionStatus === "Camera Error") break;
}

console.log("Console logs:\n", consoleLogs.join("\n"));

ws.close();
cleanup();

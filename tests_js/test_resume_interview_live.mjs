/**
 * Browser verification test for resume-based interview flow in interview.html
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9224;
const TEST_URL = "http://localhost:8080/interview.html";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-resume-test-"));

console.log("Starting Real Chrome Verification for Resume-Based interview...");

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
  const ws = new WebSocket(wsUrl);
  let id = 1;
  const pending = new Map();

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);
    if (data.id && pending.has(data.id)) {
      const { resolve, reject } = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) reject(data.error);
      else resolve(data.result);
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
  await send("Page.enable");
  await send("Runtime.enable");

  await send("Page.navigate", { url: TEST_URL });
  await new Promise((r) => setTimeout(r, 1500));

  // Switch to Resume tab and enter text
  console.log("Switching to Resume-based tab...");
  await send("Runtime.evaluate", {
    expression: `(() => {
      document.getElementById("tab-resume").click();
      document.getElementById("resume-text").value = "Experienced Frontend Engineer with 5 years in TypeScript, React, Next.js, and CSS Architecture. Architected design systems and led accessibility compliance initiatives.";
      document.getElementById("start-interview-btn").click();
    })()`,
  });

  console.log("Waiting for resume-grounded question generation (max 15s)...");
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
        return { isInterviewVisible, badge, category, text };
      })()`,
      returnByValue: true,
    });

    const val = checkRes.result.value;
    if (val.isInterviewVisible && val.badge === "Question 1 of 5" && val.text && val.text !== "Loading question...") {
      questionReady = true;
      q1Data = val;
      break;
    }
  }

  if (!questionReady) {
    throw new Error("Timed out waiting for Resume Question 1 display.");
  }

  console.log("=== RESUME-BASED QUESTION 1 DISPLAY VERIFIED ===");
  console.log("Badge:", q1Data.badge);
  console.log("Category:", q1Data.category);
  console.log("Question Text:", q1Data.text);

  ws.close();
}

runBrowserTest()
  .catch((err) => {
    console.error("Resume browser test failed:", err);
    process.exit(1);
  })
  .finally(() => {
    cleanup();
  });

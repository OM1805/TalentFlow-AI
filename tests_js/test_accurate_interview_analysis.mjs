/**
 * E2E Browser Test for Accurate Mock Interview Answer Analysis
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9225;
const TEST_URL = "http://localhost:8080/interview.html";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-eval-test-"));

console.log("Starting Accurate Interview Analysis E2E Test...");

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

async function run() {
  const wsUrl = await waitForCdp();
  console.log("Connected to Chrome CDP WebSocket:", wsUrl);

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
    if (data.method === "Runtime.consoleAPICalled") {
      const text = data.params.args.map((a) => a.value || a.description).join(" ");
      console.log(`[Browser ${data.params.type}] ${text}`);
    }
    if (data.method === "Runtime.exceptionThrown") {
      const desc = data.params.exceptionDetails?.exception?.description || data.params.exceptionDetails?.text;
      console.error(`[Browser Exception] ${desc}`);
    }
  };

  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const msgId = id++;
      pending.set(msgId, { resolve, reject });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  }

  await new Promise((resolve) => {
    if (ws.readyState === WebSocket.OPEN) resolve();
    else ws.onopen = resolve;
  });

  await send("Runtime.enable");
  await send("Page.enable");

  // Mock authenticated session
  console.log("Setting mock authentication session in localStorage...");
  await send("Page.navigate", { url: TEST_URL });
  await new Promise((r) => setTimeout(r, 1000));

  await send("Runtime.evaluate", {
    expression: `
      (() => {
        const futureExp = Math.floor(Date.now() / 1000) + 7200;
        const payload = btoa(JSON.stringify({
          sub: "test-user-e2e-id",
          email: "test@proofread.career",
          exp: futureExp
        }));
        const mockJwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." + payload + ".mock_sig";
        const sessionObj = {
          access_token: mockJwt,
          token_type: "bearer",
          expires_in: 7200,
          expires_at: futureExp,
          refresh_token: "mock_refresh_token",
          user: {
            id: "test-user-e2e-id",
            email: "test@proofread.career",
            user_metadata: { full_name: "Test Engineer" }
          }
        };
        localStorage.setItem("sb-ivbiqfxnzsmndcffvgzn-auth-token", JSON.stringify(sessionObj));
        localStorage.setItem("proofread_auth_token", mockJwt);
        return true;
      })()
    `,
  });

  // Reload page so initInterviewApp runs with authenticated state
  await send("Page.navigate", { url: TEST_URL });
  await new Promise((r) => setTimeout(r, 2000));

  console.log("Waiting for window.interviewState...");
  for (let i = 0; i < 10; i++) {
    const check = await send("Runtime.evaluate", {
      expression: "Boolean(window.interviewState && window.__submitTranscript)",
      returnByValue: true
    });
    if (check.result?.value) break;
    await new Promise((r) => setTimeout(r, 300));
  }

  console.log("Configuring role-based interview state...");
  const setupResult = await send("Runtime.evaluate", {
    expression: `
      (() => {
        window.interviewState.role = "Backend Developer";
        window.interviewState.experienceLevel = "Mid-Level";
        window.interviewState.questions = [
          { index: 1, text: "How do you design and structure a high-performance REST API in FastAPI?", category: "Technical Architecture", slot: "slot_1" },
          { index: 2, text: "Explain database indexing and connection pooling with PostgreSQL and SQLAlchemy.", category: "Database & ORM", slot: "slot_2" },
          { index: 3, text: "How do you handle asynchronous background processing and caching?", category: "Async & Caching", slot: "slot_3" },
          { index: 4, text: "Describe how you secure APIs using JWT authentication and role-based access control.", category: "Security & Auth", slot: "slot_4" },
          { index: 5, text: "Tell me about a time you resolved a production performance bottleneck.", category: "Behavioral & Problem Solving", slot: "slot_5" }
        ];
        window.interviewState.currentQuestionIndex = 0;
        
        document.getElementById("setup-section").style.display = "none";
        document.getElementById("interview-section").style.display = "block";
        document.getElementById("question-text").textContent = window.interviewState.questions[0].text;
        document.getElementById("question-badge").textContent = "Question 1 of 5";
        document.getElementById("question-category").textContent = "Technical Architecture";
        return true;
      })()
    `,
    returnByValue: true,
  });

  console.log("State configured:", setupResult.result?.value);

  // Spoken transcript with specific technologies and fillers
  const candidateSpokenAnswer = "Basically, I use FastAPI with Pydantic for request validation and dependency injection for database sessions. For data persistence, I use PostgreSQL with SQLAlchemy ORM and asyncpg driver. I implement connection pooling with pool size of 20. For background jobs, I use Celery with Redis broker.";

  console.log("Evaluating spoken answer through real evaluate endpoint...");
  const evalResult = await send("Runtime.evaluate", {
    expression: `
      (async () => {
        const transcript = ${JSON.stringify(candidateSpokenAnswer)};
        return await window.__submitTranscript(transcript, 0, window.interviewState.questions[0], 28);
      })()
    `,
    awaitPromise: true,
    returnByValue: true,
  });

  console.log("Evaluation Result from Groq:", JSON.stringify(evalResult.result?.value, null, 2));

  // Verify DOM rendering
  const domCheck = await send("Runtime.evaluate", {
    expression: `
      (() => {
        const verdictBox = document.getElementById("eval-verdict-container");
        const verdictText = document.getElementById("eval-verdict-text")?.textContent;
        const deliveryBox = document.getElementById("eval-delivery-container");
        const deliveryScore = document.getElementById("eval-delivery-score")?.textContent;
        const deliveryMeta = document.getElementById("eval-delivery-meta")?.textContent;
        const keywordsSection = document.getElementById("eval-keywords-section");
        const keywordsList = document.getElementById("eval-keywords-list")?.textContent;
        const strengths = Array.from(document.querySelectorAll("#eval-strengths li")).map(l => l.textContent);
        const missing = Array.from(document.querySelectorAll("#eval-missing-points li")).map(l => l.textContent);
        const improvements = Array.from(document.querySelectorAll("#eval-improvements li")).map(l => l.textContent);
        const betterAnswer = document.getElementById("eval-better-answer")?.textContent;

        return {
          verdictVisible: verdictBox && verdictBox.style.display !== "none",
          verdictText,
          deliveryVisible: deliveryBox && deliveryBox.style.display !== "none",
          deliveryScore,
          deliveryMeta,
          keywordsVisible: keywordsSection && keywordsSection.style.display !== "none",
          keywordsList,
          strengthsCount: strengths.length,
          strengths,
          missingCount: missing.length,
          missing,
          improvementsCount: improvements.length,
          improvements,
          betterAnswerLength: betterAnswer ? betterAnswer.length : 0,
          betterAnswer
        };
      })()
    `,
    returnByValue: true,
  });

  console.log("DOM Verification Result:", JSON.stringify(domCheck.result?.value, null, 2));

  const val = domCheck.result?.value;
  if (!val.verdictVisible || !val.verdictText) {
    throw new Error("Verdict container is not visible or has no text.");
  }
  if (!val.deliveryVisible || !val.deliveryScore) {
    throw new Error("Delivery container is not visible or has no score.");
  }
  if (!val.keywordsVisible || !val.keywordsList) {
    throw new Error("Keywords container is not visible or has no detected keywords.");
  }
  if (val.strengthsCount === 0) {
    throw new Error("Strengths list is empty.");
  }
  if (val.improvementsCount === 0) {
    throw new Error("Improvements list is empty.");
  }
  if (val.betterAnswerLength < 20) {
    throw new Error("Better answer is missing or too short.");
  }

  console.log("ALL VERIFICATION CHECKS PASSED SUCCESSFULLY!");
  cleanup();
  process.exit(0);
}

run().catch((err) => {
  console.error("Test failed:", err);
  cleanup();
  process.exit(1);
});

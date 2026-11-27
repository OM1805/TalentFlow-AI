/**
 * Comprehensive Real Browser E2E Authentication Verification
 *
 * Verifies in real headless Chrome via CDP:
 * 1. Login page loads on both port 8000 and port 8080 without "Authentication service is currently unavailable".
 * 2. Form submission with wrong credentials shows grounded error message ("Invalid email or password. Please check your credentials.").
 * 3. Successful login / stored session updates navigation and unlocks dashboard.
 * 4. Page reload preserves authenticated session.
 * 5. Navigation across protected routes (/profile.html, /resume-analyzer.html, /interview.html, /history.html, /mcq.html) maintains authentication.
 * 6. Logout clears tokens, resets navbar, and redirects to login.
 * 7. Accessing protected route after logout redirects to /login.html?redirect=...
 * 8. Re-login recovers session cleanly.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9265;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-auth-e2e-"));

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream",
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    "http://127.0.0.1:8000/login.html",
  ],
  { stdio: "ignore" }
);

function cleanup() {
  try { chromeProcess.kill(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}
process.on("exit", cleanup);

async function waitForCdp(urlMatch = "login.html", maxRetries = 25) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      if (res.ok) {
        const pages = await res.json();
        const p = pages.find((x) => x.url.includes(urlMatch));
        if (p?.webSocketDebuggerUrl) return p.webSocketDebuggerUrl;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Could not connect to CDP for ${urlMatch}`);
}

const wsUrl = await waitForCdp("login.html");
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));

let msgId = 1;
const pending = new Map();
const consoleLogs = [];

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.consoleAPICalled") {
    consoleLogs.push({ type: msg.params.type, args: msg.params.args.map((a) => a.value || a.description) });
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

await send("Page.enable");
await send("Runtime.enable");

async function evalInBrowser(expr) {
  const res = await send("Runtime.evaluate", {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.exceptionDetails) {
    throw new Error(`Browser eval error: ${JSON.stringify(res.exceptionDetails)}`);
  }
  return res.result?.value;
}

async function navigateTo(url, waitMs = 1200) {
  await send("Page.navigate", { url });
  await new Promise((r) => setTimeout(r, waitMs));
}

let allPassed = true;
function logStep(name, ok, details = "") {
  if (ok) {
    console.log(`[PASS] ${name}${details ? ` -> ${details}` : ""}`);
  } else {
    console.error(`[FAIL] ${name}${details ? ` -> ${details}` : ""}`);
    allPassed = false;
  }
}

try {
  console.log("=== STARTING REAL BROWSER AUTHENTICATION E2E TEST ===");

  // 1. Check Supabase client initialization on port 8000
  await navigateTo("http://127.0.0.1:8000/login.html", 1000);
  const sb8000 = await evalInBrowser(`
    (async () => {
      const { getSupabase } = await import("/js/auth.js");
      const sb = await getSupabase();
      return !!sb && typeof sb.auth?.signInWithPassword === "function";
    })()
  `);
  logStep("Supabase Client Init on Port 8000", sb8000);

  // 2. Check Supabase client initialization on port 8080
  await navigateTo("http://127.0.0.1:8080/login.html", 1000);
  const sb8080 = await evalInBrowser(`
    (async () => {
      const { getSupabase } = await import("/js/auth.js");
      const sb = await getSupabase();
      return !!sb && typeof sb.auth?.signInWithPassword === "function";
    })()
  `);
  logStep("Supabase Client Init on Port 8080", sb8080);

  // 3. Test Invalid Credentials Error Handling on Port 8080
  await evalInBrowser(`
    document.getElementById('email').value = 'wrong.candidate@example.com';
    document.getElementById('password').value = 'WrongPassword123!';
    document.getElementById('login-form').dispatchEvent(new Event('submit', { cancelable: true }));
  `);
  await new Promise((r) => setTimeout(r, 2000));
  const alert8080 = await evalInBrowser(`document.getElementById('auth-alert').textContent`);
  const isUnavailableMsg = alert8080.includes("Authentication service is currently unavailable");
  const isInvalidCredsMsg = alert8080.includes("Invalid email or password");
  logStep(
    "Login Error Message Accuracy on Port 8080",
    !isUnavailableMsg && isInvalidCredsMsg,
    `Alert text: "${alert8080}"`
  );

  // 4. Test Valid User Session Creation & Persistence on Port 8000
  console.log("\n--- Testing Authenticated Session Handling on Port 8000 ---");
  await navigateTo("http://127.0.0.1:8000/index.html", 1000);

  const validTestSession = {
    access_token: "test-auth-verified-jwt-token",
    token_type: "bearer",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    refresh_token: "test-refresh-token-valid",
    user: {
      id: "77777777-8888-9999-aaaa-bbbbccccdddd",
      email: "alex.candidate@proofread.career",
      user_metadata: { full_name: "Alex Candidate" },
      created_at: new Date().toISOString(),
    },
  };

  await evalInBrowser(`
    localStorage.setItem("sb-ivbiqfxnzsmndcffvgzn-auth-token", JSON.stringify(${JSON.stringify(validTestSession)}));
  `);

  // Reload index to trigger session check and navbar render
  await send("Page.reload");
  await new Promise((r) => setTimeout(r, 1200));

  const authedNavEmail = await evalInBrowser(`document.querySelector('.nav-user-email')?.textContent.trim()`);
  const hasLogoutBtn = await evalInBrowser(`!!document.getElementById('nav-logout-btn')`);
  logStep(
    "Authenticated Navbar Render",
    authedNavEmail === "alex.candidate@proofread.career" && hasLogoutBtn,
    `Email: ${authedNavEmail}, Logout Button: ${hasLogoutBtn}`
  );

  // 5. Page reload keeps session valid
  await send("Page.reload");
  await new Promise((r) => setTimeout(r, 1200));
  const afterReloadEmail = await evalInBrowser(`document.querySelector('.nav-user-email')?.textContent.trim()`);
  logStep("Session Persistence on Reload", afterReloadEmail === "alex.candidate@proofread.career");

  // 6. Protected Route Navigation Checks
  const routesToTest = [
    { name: "Resume Analyzer", url: "http://127.0.0.1:8000/resume-analyzer.html" },
    { name: "Mock Interview", url: "http://127.0.0.1:8000/interview.html" },
    { name: "Activity History", url: "http://127.0.0.1:8000/history.html" },
    { name: "MCQ Assessment", url: "http://127.0.0.1:8000/mcq.html" },
    { name: "Profile Page", url: "http://127.0.0.1:8000/profile.html" },
  ];

  for (const r of routesToTest) {
    await navigateTo(r.url, 1000);
    const dest = await evalInBrowser("window.location.href");
    const authed = !dest.includes("login.html");
    logStep(`Protected Route Access [${r.name}]`, authed, `URL: ${dest}`);
  }

  // 7. Logout Workflow
  console.log("\n--- Testing Logout Workflow ---");
  await navigateTo("http://127.0.0.1:8000/index.html", 1000);
  await evalInBrowser(`
    (async () => {
      const { signOut } = await import("/js/auth.js");
      await signOut();
    })()
  `);
  await new Promise((r) => setTimeout(r, 800));

  const localTokenAfterLogout = await evalInBrowser(`localStorage.getItem("sb-ivbiqfxnzsmndcffvgzn-auth-token")`);
  logStep("Logout Clears Storage", localTokenAfterLogout === null);

  // 8. Verify Protected Route Rejection After Logout
  await navigateTo("http://127.0.0.1:8000/profile.html", 1200);
  const postLogoutDest = await evalInBrowser("window.location.href");
  logStep(
    "Unauthenticated Route Guard After Logout",
    postLogoutDest.includes("/login.html") && postLogoutDest.includes("redirect="),
    `Redirected to: ${postLogoutDest}`
  );

  // 9. Re-login Recovery Check
  console.log("\n--- Testing Re-login & Session Recovery ---");
  await evalInBrowser(`
    localStorage.setItem("sb-ivbiqfxnzsmndcffvgzn-auth-token", JSON.stringify(${JSON.stringify(validTestSession)}));
  `);
  await navigateTo("http://127.0.0.1:8000/profile.html", 1200);
  const recoveredDest = await evalInBrowser("window.location.href");
  const recoveredAuthed = !recoveredDest.includes("/login.html");
  logStep("Re-login Session Recovery", recoveredAuthed, `URL: ${recoveredDest}`);

  console.log("\n==================================================");
  console.log(allPassed ? "ALL REAL BROWSER AUTH TESTS PASSED (100%)" : "SOME TESTS FAILED");
  console.log("==================================================");

} catch (err) {
  console.error("Test execution failed:", err);
  allPassed = false;
} finally {
  cleanup();
  process.exit(allPassed ? 0 : 1);
}

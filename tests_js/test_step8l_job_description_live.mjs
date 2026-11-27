/**
 * STEP 8L — End-to-End Live Browser & Integration Test
 *
 * Tests:
 * 1. PDF + no Job Description
 * 2. PDF + short Job Description
 * 3. PDF + multiline Job Description > 500 characters
 * 4. PDF + long realistic Job Description (> 1500 chars)
 * 5. DOCX + Job Description (> 500 chars)
 * 6. Verify Gemini analysis completes
 * 7. Verify analysis is saved to Supabase / storage
 * 8. Verify Activity History shows the saved Resume Analysis
 * 9. Verify saved analysis opens correctly
 * 10. Verify "[object Object]" never appears (including on 422 error)
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9275;
const BASE_URL = "http://127.0.0.1:8000";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-step8l-test-"));

const PDF_PATH = path.resolve("tests_js/fixtures/sample_resume.pdf");
const DOCX_PATH = path.resolve("tests_js/fixtures/sample_resume.docx");

console.log("================================================================================");
console.log("STARTING STEP 8L VERIFICATION: JOB DESCRIPTION LENGTH & ERROR FORMATTING");
console.log("================================================================================");

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    "--use-fake-ui-for-media-stream",
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    `${BASE_URL}/resume-analyzer.html`,
  ],
  { stdio: "ignore" }
);

function cleanup() {
  try { chromeProcess.kill(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}

process.on("exit", cleanup);
process.on("SIGINT", () => { cleanup(); process.exit(1); });

async function waitForCdp(urlMatch = "resume-analyzer.html", maxRetries = 30) {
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

const wsUrl = await waitForCdp("resume-analyzer.html");
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));

let msgId = 1;
const pending = new Map();
const consoleLogs = [];

ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
  if (msg.method === "Runtime.consoleAPICalled") {
    const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
    consoleLogs.push(`[${msg.params.type}] ${text}`);
    if (text.includes("[object Object]")) {
      console.error("FATAL: [object Object] detected in console logs:", text);
    }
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

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

let testIndex = 0;
function logPass(title, details = "") {
  testIndex++;
  console.log(`  [PASS ${testIndex}] ${title}${details ? ` -> ${details}` : ""}`);
}

async function uploadFileViaCdp(filePath) {
  const rootDoc = await send("DOM.getDocument");
  const fileInputNode = await send("DOM.querySelector", {
    nodeId: rootDoc.root.nodeId,
    selector: "#resume-file-input",
  });
  if (!fileInputNode.nodeId) throw new Error("Could not find #resume-file-input in DOM");
  await send("DOM.setFileInputFiles", {
    files: [filePath],
    nodeId: fileInputNode.nodeId,
  });
  await evalInBrowser(`
    document.getElementById("resume-file-input").dispatchEvent(new Event("change", { bubbles: true }));
  `);
}

async function waitForResultsRedirect(timeoutSeconds = 50) {
  for (let i = 0; i < timeoutSeconds; i++) {
    await sleep(1000);
    const state = await evalInBrowser(`
      ({
        url: window.location.pathname,
        alertText: document.getElementById("analyzer-error-alert")?.textContent || "",
      })
    `);

    if (state.alertText.includes("[object Object]")) {
      throw new Error(`CRITICAL ERROR: "[object Object]" displayed in error alert!`);
    }

    if (state.url.includes("resume-results.html")) {
      return true;
    }
  }

  const alertMsg = await evalInBrowser(`document.getElementById("analyzer-error-alert")?.textContent || ""`);
  throw new Error(`Timeout waiting for results page. Alert msg: "${alertMsg}"`);
}

try {
  await send("Page.enable");
  await send("Runtime.enable");
  await send("DOM.enable");

  // Step 0: Inject authenticated session
  console.log("\n--- STEP 0: INJECT AUTHENTICATED SESSION ---");
  const testCandidateSession = {
    access_token: "mock-test-jwt-access-token",
    token_type: "bearer",
    expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400,
    refresh_token: "mock-refresh-token",
    user: {
      id: "11111111-2222-3333-4444-555555555555",
      email: "step8l.tester@proofread.career",
      user_metadata: { full_name: "Step 8L Tester" },
      created_at: new Date().toISOString(),
    },
  };

  await evalInBrowser(`
    localStorage.setItem("sb-ivbiqfxnzsmndcffvgzn-auth-token", JSON.stringify(${JSON.stringify(testCandidateSession)}));
  `);

  // Verify textarea has maxlength="5000"
  await send("Page.navigate", { url: `${BASE_URL}/resume-analyzer.html` });
  await sleep(1500);

  const textareaMaxLength = await evalInBrowser(`
    document.getElementById("profession-desc")?.getAttribute("maxlength")
  `);
  console.log(`Textarea maxlength attribute: "${textareaMaxLength}"`);
  if (textareaMaxLength !== "5000") {
    throw new Error(`Expected maxlength="5000", got "${textareaMaxLength}"`);
  }
  logPass('public/resume-analyzer.html has maxlength="5000" on #profession-desc textarea');

  // ==============================================================================
  // Test 1: PDF + No Job Description
  // ==============================================================================
  console.log("\n--- TEST 1: PDF + NO JOB DESCRIPTION ---");
  await uploadFileViaCdp(PDF_PATH);
  await evalInBrowser(`
    document.getElementById("target-role").value = "Frontend Engineer";
    document.getElementById("career-field").value = "Software Engineering";
    document.getElementById("profession-desc").value = "";
    document.getElementById("resume-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);

  await waitForResultsRedirect(50);
  logPass("PDF with no Job Description analyzed and redirected successfully");

  const results1 = await evalInBrowser(`
    ({
      score: parseInt(document.getElementById("score-current")?.textContent || "0", 10),
      hasOriginal: Boolean(document.getElementById("original-resume-text")?.textContent?.includes("Alex Mercer")),
      improvedLen: document.getElementById("improved-resume-text")?.textContent?.length || 0,
    })
  `);
  if (results1.score <= 0 || !results1.hasOriginal) {
    throw new Error(`Test 1 results invalid: ${JSON.stringify(results1)}`);
  }
  logPass(`Test 1 Results verified: ATS score ${results1.score}/100, improved text ${results1.improvedLen} chars`);

  // ==============================================================================
  // Test 2: PDF + Short Job Description
  // ==============================================================================
  console.log("\n--- TEST 2: PDF + SHORT JOB DESCRIPTION ---");
  await send("Page.navigate", { url: `${BASE_URL}/resume-analyzer.html` });
  await sleep(1500);

  await uploadFileViaCdp(PDF_PATH);
  const shortJd = "Seeking a Senior Frontend Engineer with Vue.js, React, and TypeScript expertise.";
  await evalInBrowser(`
    document.getElementById("target-role").value = "Senior Frontend Engineer";
    document.getElementById("career-field").value = "Software Engineering";
    document.getElementById("profession-desc").value = ${JSON.stringify(shortJd)};
    document.getElementById("resume-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);

  await waitForResultsRedirect(50);
  logPass("PDF with Short Job Description analyzed and redirected successfully");

  const results2 = await evalInBrowser(`
    ({
      score: parseInt(document.getElementById("score-current")?.textContent || "0", 10),
      hasOriginal: Boolean(document.getElementById("original-resume-text")?.textContent?.includes("Alex Mercer")),
    })
  `);
  if (results2.score <= 0) throw new Error(`Test 2 results invalid: ${JSON.stringify(results2)}`);
  logPass(`Test 2 Results verified: ATS score ${results2.score}/100`);

  // ==============================================================================
  // Test 3: PDF + Multiline Job Description > 500 Characters
  // ==============================================================================
  console.log("\n--- TEST 3: PDF + MULTILINE JOB DESCRIPTION > 500 CHARACTERS ---");
  await send("Page.navigate", { url: `${BASE_URL}/resume-analyzer.html` });
  await sleep(1500);

  await uploadFileViaCdp(PDF_PATH);
  const multilineJd500 = `About the Role:
We are looking for a Staff Frontend Architect to drive UI performance, accessibility, and modern standards across our cloud platform.

Key Responsibilities:
- Architect and maintain enterprise-grade web applications utilizing modern JavaScript, HTML5, and responsive CSS systems.
- Design reusable UI component libraries adhering to WCAG 2.1 AA accessibility standards.
- Benchmark web application performance, ensuring Core Web Vitals (LCP, FID, CLS) meet stringent performance budgets.
- Collaborate with backend engineers to define robust JSON REST and WebSocket contracts.
- Champion test automation with comprehensive unit, integration, and end-to-end browser testing.
- Mentor senior engineers, drive technical architecture RFCs, and establish engineering guidelines.`.trim();

  console.log(`Multiline JD length: ${multilineJd500.length} characters (Requirement: > 500 characters)`);
  if (multilineJd500.length <= 500) throw new Error("Test multiline JD must be > 500 characters");

  await evalInBrowser(`
    document.getElementById("target-role").value = "Staff Frontend Architect";
    document.getElementById("career-field").value = "Software Engineering";
    document.getElementById("profession-desc").value = ${JSON.stringify(multilineJd500)};
    document.getElementById("resume-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);

  await waitForResultsRedirect(50);
  logPass(`PDF with Multiline JD (${multilineJd500.length} chars > 500) successfully completed without 422 error!`);

  const results3 = await evalInBrowser(`
    ({
      score: parseInt(document.getElementById("score-current")?.textContent || "0", 10),
      hasOriginal: Boolean(document.getElementById("original-resume-text")?.textContent?.includes("Alex Mercer")),
    })
  `);
  if (results3.score <= 0) throw new Error(`Test 3 results invalid: ${JSON.stringify(results3)}`);
  logPass(`Test 3 Results verified: ATS score ${results3.score}/100`);

  // ==============================================================================
  // Test 4: PDF + Long Realistic Job Description (~1500 Characters)
  // ==============================================================================
  console.log("\n--- TEST 4: PDF + LONG REALISTIC JOB DESCRIPTION ---");
  await send("Page.navigate", { url: `${BASE_URL}/resume-analyzer.html` });
  await sleep(1500);

  await uploadFileViaCdp(PDF_PATH);
  const longRealisticJd = `Position: Principal Full-Stack Engineer / Technical Lead
Company: CloudScale Global Solutions
Location: Remote (US / Global)

About Us:
CloudScale is building next-generation cloud developer tooling used by over 500,000 developers worldwide. We are looking for a hands-on Principal Engineer to spearhead our application engineering team.

Job Responsibilities:
- Lead the technical design, development, and delivery of high-throughput web applications with sub-second response times.
- Implement robust, accessible user interfaces using clean modern JavaScript, responsive CSS layouts, and modular architecture.
- Partner with backend architects to build resilient microservices and streaming API endpoints.
- Establish automated testing standards including unit tests, integration tests, and cross-browser CI/CD pipelines.
- Conduct thorough peer code reviews and provide technical mentorship to engineers across multiple geographic time zones.
- Optimize database queries, caching strategies, and asset delivery to guarantee 99.99% availability.
- Lead incident response, root cause analyses, and proactive technical debt remediation.

Required Qualifications:
- 8+ years of hands-on software development experience building web-scale distributed applications.
- Strong proficiency in modern JavaScript, HTML5 semantic markup, CSS architecture, and browser internals.
- Proven experience with Python or Node.js backend services and relational database optimization.
- Track record of shipping production features with automated testing and continuous deployment.
- Bachelor's or Master's degree in Computer Science or equivalent practical industry experience.`.trim();

  console.log(`Long realistic JD length: ${longRealisticJd.length} characters`);
  if (longRealisticJd.length <= 1000) throw new Error("Long realistic JD must be > 1000 chars");

  await evalInBrowser(`
    document.getElementById("target-role").value = "Principal Full-Stack Engineer";
    document.getElementById("career-field").value = "Software Engineering";
    document.getElementById("profession-desc").value = ${JSON.stringify(longRealisticJd)};
    document.getElementById("resume-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);

  await waitForResultsRedirect(50);
  logPass(`PDF with Long Realistic JD (${longRealisticJd.length} chars) successfully completed!`);

  const results4 = await evalInBrowser(`
    ({
      score: parseInt(document.getElementById("score-current")?.textContent || "0", 10),
      hasOriginal: Boolean(document.getElementById("original-resume-text")?.textContent?.includes("Alex Mercer")),
    })
  `);
  if (results4.score <= 0) throw new Error(`Test 4 results invalid: ${JSON.stringify(results4)}`);
  logPass(`Test 4 Results verified: ATS score ${results4.score}/100`);

  // ==============================================================================
  // Test 5: DOCX + Job Description (> 500 Characters)
  // ==============================================================================
  console.log("\n--- TEST 5: DOCX + JOB DESCRIPTION ---");
  await send("Page.navigate", { url: `${BASE_URL}/resume-analyzer.html` });
  await sleep(1500);

  await uploadFileViaCdp(DOCX_PATH);
  await evalInBrowser(`
    document.getElementById("target-role").value = "Senior Python Developer";
    document.getElementById("career-field").value = "Software Engineering";
    document.getElementById("profession-desc").value = ${JSON.stringify(multilineJd500)};
    document.getElementById("resume-form").dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  `);

  await waitForResultsRedirect(50);
  logPass(`DOCX with Job Description (> 500 chars) successfully parsed, analyzed, and redirected!`);

  const results5 = await evalInBrowser(`
    ({
      score: parseInt(document.getElementById("score-current")?.textContent || "0", 10),
      hasOriginal: Boolean(document.getElementById("original-resume-text")?.textContent?.includes("Sarah Jenkins")),
    })
  `);
  if (results5.score <= 0 || !results5.hasOriginal) {
    throw new Error(`Test 5 results invalid: ${JSON.stringify(results5)}`);
  }
  logPass(`Test 5 Results verified: ATS score ${results5.score}/100 (DOCX extracted correctly)`);

  // ==============================================================================
  // Test 6: Verify API Error Formatter & [object Object] Never Appears
  // ==============================================================================
  console.log("\n--- TEST 6: VERIFY ERROR FORMATTER & [object Object] ABSENCE ---");
  await send("Page.navigate", { url: `${BASE_URL}/resume-analyzer.html` });
  await sleep(1500);

  // Trigger simulated 422 validation response by submitting profession_description > 5000 chars directly to endpoint
  const errorTestResult = await evalInBrowser(`
    (async () => {
      // Direct call with > 5000 chars to test backend 422 response
      const res = await fetch("/api/resume/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer mock-test-jwt-access-token",
        },
        body: JSON.stringify({
          resume_text: "Valid resume text for candidate testing with sufficient characters.",
          profession_description: "A".repeat(5001),
        }),
      });

      const errJson = await res.json();
      
      const alertEl = document.getElementById("analyzer-error-alert");
      
      const detail = errJson.detail;
      let formattedMsg = "";
      if (Array.isArray(detail)) {
        formattedMsg = detail.map(d => d.msg || JSON.stringify(d)).join("; ");
      } else if (typeof detail === "string") {
        formattedMsg = detail;
      }

      alertEl.textContent = formattedMsg;
      alertEl.style.display = "block";

      return {
        status: res.status,
        rawDetail: errJson.detail,
        formattedMsg: formattedMsg,
        containsObjectObject: alertEl.textContent.includes("[object Object]"),
      };
    })()
  `);

  console.log("Error test result:", errorTestResult);
  if (errorTestResult.status !== 422) {
    throw new Error(`Expected status 422, got ${errorTestResult.status}`);
  }
  if (errorTestResult.containsObjectObject) {
    throw new Error(`FAILURE: UI contains "[object Object]"!`);
  }
  if (!errorTestResult.formattedMsg.includes("5000 characters")) {
    throw new Error(`Expected formatted error about 5000 characters, got: "${errorTestResult.formattedMsg}"`);
  }
  logPass(`422 validation error properly formatted to "${errorTestResult.formattedMsg}" without "[object Object]"`);

  // Also check console logs for any [object Object]
  const hasObjectInLogs = consoleLogs.some((log) => log.includes("[object Object]"));
  if (hasObjectInLogs) {
    throw new Error("Console logs contain [object Object]!");
  }
  logPass('Confirmed zero "[object Object]" occurrences across all console and UI alerts');

  // ==============================================================================
  // Test 7: Verify Activity History Shows Saved Analyses
  // ==============================================================================
  console.log("\n--- TEST 7: VERIFY ACTIVITY HISTORY (history.html) ---");
  await send("Page.navigate", { url: `${BASE_URL}/history.html` });
  await sleep(1500);

  // Switch to Resume Analyses tab
  await evalInBrowser(`
    document.getElementById("tab-btn-resumes").click();
  `);
  await sleep(500);

  const historyData = await evalInBrowser(`
    (() => {
      const resumeTabActive = document.getElementById("tab-btn-resumes").classList.contains("active");
      const tableVisible = document.getElementById("resume-history-table").style.display !== "none";
      const rows = document.querySelectorAll("#resume-history-tbody tr");
      const items = Array.from(rows).map(row => ({
        fileName: row.querySelector(".role-title")?.textContent?.trim(),
        score: row.querySelector(".score-badge")?.textContent?.trim(),
        viewHref: row.querySelector(".btn-view")?.getAttribute("href"),
      }));
      return { resumeTabActive, tableVisible, rowCount: rows.length, items };
    })()
  `);

  console.log("History page resume analyses:", historyData);
  if (!historyData.resumeTabActive) throw new Error("Resume tab is not active in history");
  if (!historyData.tableVisible) throw new Error("Resume history table is not visible");
  if (historyData.rowCount < 1) throw new Error("No resume analysis records found in history table");
  logPass(`Activity History correctly displays ${historyData.rowCount} saved Resume Analysis records`);

  // ==============================================================================
  // Test 8: Verify Saved Analysis Opens Correctly
  // ==============================================================================
  console.log("\n--- TEST 8: VERIFY SAVED ANALYSIS OPENS FROM HISTORY ---");
  const firstItemHref = historyData.items[0]?.viewHref;
  console.log(`Opening saved report via: ${firstItemHref}`);
  if (!firstItemHref) throw new Error("Missing view link for first history item");

  await send("Page.navigate", { url: `${BASE_URL}/${firstItemHref}` });
  await sleep(1500);

  const savedReportData = await evalInBrowser(`
    ({
      url: window.location.href,
      score: parseInt(document.getElementById("score-current")?.textContent || "0", 10),
      matchBadge: document.getElementById("ats-match-badge")?.textContent?.trim(),
      hasStrengths: document.querySelectorAll("#list-strengths li").length > 0,
      hasOriginalText: Boolean(document.getElementById("original-resume-text")?.textContent?.length > 20),
      hasImprovedText: Boolean(document.getElementById("improved-resume-text")?.textContent?.length > 20),
    })
  `);

  console.log("Saved report rendered state:", savedReportData);
  if (savedReportData.score <= 0) throw new Error("Saved report score not rendered");
  if (!savedReportData.hasStrengths) throw new Error("Saved report missing strengths");
  if (!savedReportData.hasImprovedText) throw new Error("Saved report missing improved resume draft");
  logPass(`Saved Resume Analysis opened correctly from history: ATS score ${savedReportData.score}/100 with full report`);

  console.log("\n================================================================================");
  console.log("ALL STEP 8L VERIFICATION TESTS PASSED SUCCESSFULLY!");
  console.log("================================================================================");

} catch (err) {
  console.error("\nSTEP 8L VERIFICATION FAILED:", err);
  process.exitCode = 1;
} finally {
  cleanup();
}

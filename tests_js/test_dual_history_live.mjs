/**
 * Browser E2E Verification for Dual Activity History (Mock Interviews + Resume Analyses).
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9260;
const BASE_URL = "http://127.0.0.1:8000";
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-dual-history-test-"));

console.log("=== STARTING BROWSER VERIFICATION: DUAL ACTIVITY HISTORY (INTERVIEWS + RESUMES) ===");

const chromeProcess = spawn(
  CHROME_PATH,
  [
    `--remote-debugging-port=${PORT}`,
    "--headless=new",
    `--user-data-dir=${tempDir}`,
    "--no-first-run",
    "--no-default-browser-check",
    `${BASE_URL}/history.html`,
  ],
  { stdio: "ignore" }
);

function cleanup() {
  try { chromeProcess.kill(); } catch {}
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
}

process.on("exit", cleanup);

async function waitForCdp(urlMatch = "history.html", maxRetries = 30) {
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

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.callbacks = new Map();
  }

  async connect() {
    return new Promise((resolve, reject) => {
      const WebSocket = globalThis.WebSocket;
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (msg) => {
        const data = JSON.parse(msg.data);
        if (data.id && this.callbacks.has(data.id)) {
          const cb = this.callbacks.get(data.id);
          this.callbacks.delete(data.id);
          if (data.error) cb.reject(data.error);
          else cb.resolve(data.result);
        }
      };
    });
  }

  async send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.callbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      throw new Error(`Eval error: ${JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }
}

async function run() {
  try {
    const wsUrl = await waitForCdp("history.html");
    const cdp = new CDPClient(wsUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");

    // Ensure we are navigated to the proper origin
    await cdp.send("Page.navigate", { url: `${BASE_URL}/history.html` });
    await new Promise((r) => setTimeout(r, 1500));

    // Track console errors
    const consoleErrors = [];
    cdp.ws.addEventListener("message", (msg) => {
      const data = JSON.parse(msg.data);
      if (data.method === "Runtime.consoleAPICalled" && data.params.type === "error") {
        consoleErrors.push(data.params.args.map((a) => a.value || a.description).join(" "));
      }
    });

    console.log("[1] Setting mock storage items for interviews and resume analyses...");
    await cdp.eval(`(() => {
      localStorage.setItem("proofread_interview_history", JSON.stringify([
        {
          id: "int-session-001",
          interview_type: "role_based",
          role: "Senior Staff Engineer",
          difficulty: "Advanced",
          overall_score: 87,
          created_at: new Date().toISOString(),
          attention: { attentionPercentage: 92 }
        },
        {
          id: "int-session-002",
          interview_type: "resume_based",
          role: "Full-Stack Developer",
          difficulty: "Intermediate",
          overall_score: 75,
          created_at: new Date(Date.now() - 86400000).toISOString()
        }
      ]));

      localStorage.setItem("proofread_resume_history", JSON.stringify([
        {
          id: "analysis-rec-001",
          analysisId: "analysis-rec-001",
          fileName: "Alex_Rivera_Senior_Resume.pdf",
          targetRole: "Lead Cloud Architect",
          careerField: "Cloud Infrastructure",
          ats_score: 72,
          improved_ats_score: 91,
          createdAt: new Date().toISOString(),
          score_breakdown: {
            keywordMatch: 75,
            skillsAlignment: 80,
            experienceRelevance: 78,
            summaryQuality: 85,
            quantifiableAchievements: 70,
            atsReadability: 90
          },
          strengths: ["Strong AWS multi-region design", "Quantified 40% cost reduction"],
          mistakes: ["Missing Kubernetes certification", "Passive summary phrasing"],
          suggestions: ["Add EKS cluster management keywords", "Lead with impact metrics"],
          missing_keywords: [
            { keyword: "Terraform", status: "SUPPORTED", recommendation: "Highlight IaC automation." },
            { keyword: "Datadog", status: "POTENTIAL", recommendation: "Add only if experienced." }
          ],
          what_ai_improved: ["Restructured into single-column layout", "Aligned terminology with Cloud Architect role"],
          improved_resume_text: "ALEX RIVERA\\nLead Cloud Architect\\nSummary: Experienced architect...",
          fact_check: { status: "PASS", isFactSafe: true, notes: "All claims verified." }
        }
      ]));
    })()`);

    // Reload page to parse stored state
    console.log("[2] Reloading /history.html to load dual data...");
    await cdp.send("Page.reload");
    await new Promise((r) => setTimeout(r, 1500));

    // 1. Check title and heading
    const title = await cdp.eval("document.title");
    console.log(`- Document title: "${title}"`);
    if (!title.includes("History")) throw new Error("Title does not contain History");

    const pageHeading = await cdp.eval("document.querySelector('.page-title')?.textContent");
    console.log(`- Page heading: "${pageHeading}"`);
    if (!pageHeading.includes("History")) throw new Error("Heading does not contain History");

    // 2. Check tab elements and counts
    const interviewCount = await cdp.eval("document.getElementById('interview-count-badge')?.textContent");
    const resumeCount = await cdp.eval("document.getElementById('resume-count-badge')?.textContent");
    console.log(`- Tabs found: Mock Interviews (${interviewCount}), Resume Analyses (${resumeCount})`);
    if (interviewCount !== "2") throw new Error(`Expected 2 interviews, found ${interviewCount}`);
    if (resumeCount !== "1") throw new Error(`Expected 1 resume, found ${resumeCount}`);

    // 3. Verify Mock Interview table renders
    const interviewRows = await cdp.eval("document.querySelectorAll('#history-tbody tr').length");
    console.log(`- Interview rows rendered: ${interviewRows}`);
    if (interviewRows !== 2) throw new Error(`Expected 2 interview rows, found ${interviewRows}`);

    const firstInterviewRole = await cdp.eval("document.querySelector('#history-tbody tr .role-title')?.textContent");
    console.log(`- First interview role: "${firstInterviewRole}"`);
    if (!firstInterviewRole.includes("Senior Staff Engineer")) throw new Error("Role mismatch on interview 1");

    // Check attention pill
    const hasAttention = await cdp.eval("document.querySelector('#history-tbody tr .badge.status-green')?.textContent");
    console.log(`- Attention badge found: "${hasAttention}"`);
    if (!hasAttention || !hasAttention.includes("92%")) throw new Error("Attention pill missing or incorrect");

    // 4. Test search on interviews tab
    console.log("[3] Testing search filter on interviews tab...");
    await cdp.eval(`(() => {
      const input = document.getElementById('search-input');
      input.value = 'Full-Stack';
      input.dispatchEvent(new Event('input'));
    })()`);
    await new Promise((r) => setTimeout(r, 200));
    const filteredInterviews = await cdp.eval("document.querySelectorAll('#history-tbody tr').length");
    console.log(`- Filtered interview rows for 'Full-Stack': ${filteredInterviews}`);
    if (filteredInterviews !== 1) throw new Error(`Expected 1 filtered row, found ${filteredInterviews}`);

    // Clear search
    await cdp.eval(`(() => {
      const input = document.getElementById('search-input');
      input.value = '';
      input.dispatchEvent(new Event('input'));
    })()`);
    await new Promise((r) => setTimeout(r, 200));

    // 5. Switch to Resume Analyses Tab
    console.log("[4] Switching to Resume Analyses tab...");
    await cdp.eval("document.getElementById('tab-btn-resumes').click()");
    await new Promise((r) => setTimeout(r, 400));

    const isResumeTabActive = await cdp.eval("document.getElementById('tab-btn-resumes').classList.contains('active')");
    console.log(`- Resume tab is active: ${isResumeTabActive}`);
    if (!isResumeTabActive) throw new Error("Resume tab did not become active");

    const resumeTableDisplay = await cdp.eval("document.getElementById('resume-history-table').style.display");
    console.log(`- Resume table display style: "${resumeTableDisplay}"`);
    if (resumeTableDisplay === "none") throw new Error("Resume table is hidden");

    const resumeRows = await cdp.eval("document.querySelectorAll('#resume-history-tbody tr').length");
    console.log(`- Resume analysis rows rendered: ${resumeRows}`);
    if (resumeRows !== 1) throw new Error(`Expected 1 resume row, found ${resumeRows}`);

    const resumeFileName = await cdp.eval("document.querySelector('#resume-history-tbody tr .role-title')?.textContent");
    const resumeAtsScore = await cdp.eval("document.querySelector('#resume-history-tbody tr .score-badge')?.textContent");
    const resumeDiff = await cdp.eval("document.querySelector('#resume-history-tbody tr .score-diff')?.textContent");
    console.log(`- Resume item: File="${resumeFileName}", ATS Score=${resumeAtsScore}, Diff=${resumeDiff}`);

    if (!resumeFileName.includes("Alex_Rivera_Senior_Resume.pdf")) throw new Error("Resume filename mismatch");
    if (!resumeAtsScore.includes("72/100")) throw new Error("Resume initial ATS score mismatch");
    if (!resumeDiff.includes("+19 pts")) throw new Error("Resume score improvement diff mismatch");

    // 6. Test search on resume analyses tab
    console.log("[5] Testing search filter on resume tab...");
    await cdp.eval(`(() => {
      const input = document.getElementById('search-input');
      input.value = 'Cloud';
      input.dispatchEvent(new Event('input'));
    })()`);
    await new Promise((r) => setTimeout(r, 200));
    const filteredResumes = await cdp.eval("document.querySelectorAll('#resume-history-tbody tr').length");
    console.log(`- Filtered resume rows for 'Cloud': ${filteredResumes}`);
    if (filteredResumes !== 1) throw new Error(`Expected 1 filtered resume row, found ${filteredResumes}`);

    // Search non-existent to verify empty state on resume tab
    await cdp.eval(`(() => {
      const input = document.getElementById('search-input');
      input.value = 'NonExistentXYZ';
      input.dispatchEvent(new Event('input'));
    })()`);
    await new Promise((r) => setTimeout(r, 200));
    const emptyResumeDisplay = await cdp.eval("document.getElementById('empty-state-resumes').style.display");
    console.log(`- Empty state display when 0 matches: "${emptyResumeDisplay}"`);
    if (emptyResumeDisplay === "none") throw new Error("Empty state was not displayed when no matches");

    // Reset search
    await cdp.eval(`(() => {
      const input = document.getElementById('search-input');
      input.value = '';
      input.dispatchEvent(new Event('input'));
    })()`);
    await new Promise((r) => setTimeout(r, 200));

    // 7. Click 'View Results' and verify navigation to /resume-results.html
    console.log("[6] Clicking 'View Results' to verify navigation to resume results...");
    const targetHref = await cdp.eval("document.querySelector('#resume-history-tbody tr .btn-view').getAttribute('href')");
    console.log(`- View Results link target: ${targetHref}`);
    if (!targetHref.includes("analysisId=analysis-rec-001")) throw new Error("View Results link missing analysisId");

    // Trigger click
    await cdp.eval("document.querySelector('#resume-history-tbody tr .btn-view').click()");
    await new Promise((r) => setTimeout(r, 1500));

    // Verify current URL and results render
    const resultsUrl = await cdp.eval("window.location.href");
    console.log(`- Navigated to: ${resultsUrl}`);
    if (!resultsUrl.includes("resume-results.html")) throw new Error("Did not navigate to resume-results.html");

    const renderedAtsScore = await cdp.eval("document.getElementById('score-current')?.textContent");
    console.log(`- Rendered ATS score on results page: "${renderedAtsScore}"`);
    if (renderedAtsScore !== "72") throw new Error(`Expected ATS score 72, got ${renderedAtsScore}`);

    const subtitleText = await cdp.eval("document.getElementById('page-subtitle')?.textContent");
    console.log(`- Rendered subtitle on results page: "${subtitleText}"`);
    if (!subtitleText.includes("Lead Cloud Architect")) throw new Error("Target role mismatch on results page");

    // 8. Verify console errors
    console.log(`[7] Checking console errors (${consoleErrors.length} detected)...`);
    if (consoleErrors.length > 0) {
      console.warn("Console errors detected:", consoleErrors);
    }

    console.log("=== ALL LIVE CDP BROWSER ASSERTIONS PASSED SUCCESSFULLY! ===");
    process.exit(0);
  } catch (err) {
    console.error("TEST FAILED:", err);
    process.exit(1);
  }
}

run();

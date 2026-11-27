/**
 * End-to-End Browser Test for Both User-Requested Fixes:
 *
 * 1. RESUME ANALYZER RESULT PAGE
 *    - After successful Resume Analysis, result page displays "Mock Interview" and "MCQ Test"
 *    - "Mock Interview" opens the existing Mock Interview setup (#setup-section)
 *    - "MCQ Test" opens the existing MCQ setup (#mcq-setup-view)
 *
 * 2. HISTORY -> SKILL MCQ TESTS
 *    - Empty state correctly shows 0 assessments when there are no attempts.
 *    - Completed MCQ test is saved via /api/mcq/save.
 *    - History count updates.
 *    - Saved attempt appears in the table.
 *    - "View Review" opens the saved attempt.
 *    - Refresh preserves the saved attempt.
 *    - Reopening a saved attempt does not call Groq.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = "http://127.0.0.1:8000";

function generateMockQuestions() {
  return Array.from({ length: 10 }, (_, i) => ({
    index: i + 1,
    question: `Sample Question ${i + 1}: What is ${(i + 1) * 2} divided by 2?`,
    options: [String(i + 1), String(i + 2), String(i + 3), String(i + 4)],
    correct_answer: String(i + 1),
    explanation: `Because ${(i + 1) * 2} / 2 = ${i + 1}.`,
    category: "Problem Solving",
  }));
}

const mockAnalysis = {
  id: "test-analysis-uuid-101",
  analysisId: "test-analysis-uuid-101",
  userId: "candidate-user-uuid-1234",
  fileName: "Jane_Doe_Resume.pdf",
  fileType: "application/pdf",
  targetRole: "Senior Frontend Engineer",
  careerField: "Software Engineering",
  ats_score: 82,
  improved_ats_score: 94,
  score_breakdown: {
    keyword_match: 85,
    skills_alignment: 80,
    experience_relevance: 88,
    summary_quality: 78,
    achievements_metrics: 82,
    formatting_readability: 90,
  },
  strengths: ["Strong modern TypeScript architecture", "Proven production React delivery"],
  mistakes: ["Could quantify user scale in bullet 3"],
  missing_information: ["No CI/CD pipeline mention"],
  suggestions: ["Include GitHub Actions deployment metrics"],
  missing_keywords: [{ keyword: "CI/CD", status: "SUPPORTED", context: "Found in experience" }],
  what_ai_improved: ["Added action verbs to project descriptions"],
  improved_resume_text: "Jane Doe - Senior Frontend Engineer with 6 years experience building web apps...",
  originalResumeText: "Jane Doe - Frontend Engineer with some experience...",
  fact_check: { status: "PASS", isFactSafe: true, notes: "Verified facts." },
};

async function main() {
  const browser = await chromium.launch({
    executablePath: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    headless: true,
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  page.on("console", (msg) => console.log(`  [BROWSER ${msg.type()}]:`, msg.text()));
  page.on("pageerror", (err) => console.error("  [BROWSER ERROR]:", err));

  let groqGenerationCallCount = 0;
  let mcqSaveCallCount = 0;
  let mcqSavedRecord = null;
  let mcqAttemptsDatabase = [];

  // Intercept API routes
  await page.route("**/api/**", async (route) => {
    const url = route.request().url();
    const method = route.request().method();

    if (url.includes("/api/mcq/aptitude") || url.includes("/api/mcq/technical")) {
      groqGenerationCallCount++;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          testType: url.includes("technical") ? "technical" : "aptitude",
          role: "Frontend Engineer",
          difficulty: "Intermediate",
          totalQuestions: 10,
          questions: generateMockQuestions(),
        }),
      });
    }

    if (url.includes("/api/mcq/save") && method === "POST") {
      mcqSaveCallCount++;
      const postData = JSON.parse(route.request().postData() || "{}");
      const savedId = "mcq-attempt-saved-9999";
      mcqSavedRecord = {
        id: savedId,
        userId: "candidate-user-uuid-1234",
        test_type: postData.testType || postData.test_type || "aptitude",
        role: postData.role || "General Aptitude",
        difficulty: postData.difficulty || "Intermediate",
        score: postData.score || 10,
        percentage: postData.percentage || 100,
        total_questions: 10,
        questions: postData.questions,
        selected_answers: postData.selectedAnswers,
        completed_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
      mcqAttemptsDatabase.push(mcqSavedRecord);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: savedId,
          status: "saved",
          persisted: true,
          message: "MCQ test result successfully recorded",
        }),
      });
    }

    if (url.includes("/api/mcq/attempt/")) {
      const parts = url.split("/attempt/");
      const reqId = parts[1]?.split("?")[0];
      const found = mcqAttemptsDatabase.find((x) => x.id === reqId) || mcqSavedRecord;
      if (found) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            id: found.id,
            userId: "candidate-user-uuid-1234",
            testType: found.test_type,
            role: found.role,
            difficulty: found.difficulty,
            score: found.score,
            percentage: found.percentage,
            totalQuestions: found.total_questions || 10,
            questions: found.questions,
            selectedAnswers: found.selected_answers,
            completedAt: found.completed_at,
          }),
        });
      }
      return route.fulfill({ status: 404, body: JSON.stringify({ detail: "Not found" }) });
    }

    if (url.includes("/api/mcq/history")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          attempts: mcqAttemptsDatabase.map((m) => ({
            id: m.id,
            testType: m.test_type,
            role: m.role,
            difficulty: m.difficulty,
            score: m.score,
            percentage: m.percentage,
            totalQuestions: m.total_questions || 10,
            completedAt: m.completed_at,
          })),
          total: mcqAttemptsDatabase.length,
        }),
      });
    }

    if (url.includes("/api/interview/history")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ sessions: [], total: 0 }),
      });
    }

    if (url.includes("/api/resume/analysis/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(mockAnalysis),
      });
    }

    if (url.includes("/api/resume/history")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ analyses: [], total: 0 }),
      });
    }

    return route.continue();
  });

  const authSession = {
    access_token: "test.header.payload.signature",
    token_type: "bearer",
    expires_in: 86400,
    expires_at: Math.floor(Date.now() / 1000) + 86400,
    user: {
      id: "candidate-user-uuid-1234",
      email: "candidate@proofread.career",
      user_metadata: { full_name: "Test Candidate" },
    },
  };

  try {
    console.log("================================================================================");
    console.log("🧪 RUNNING E2E TESTS: RESUME RESULTS ACTIONS & MCQ HISTORY FLOW");
    console.log("================================================================================");

    // Set auth session in browser
    await page.goto(`${BASE_URL}/index.html`);
    await page.evaluate((sess) => {
      localStorage.setItem("sb-test-auth-token", JSON.stringify(sess));
      sessionStorage.setItem("sb-test-auth-token", JSON.stringify(sess));
    }, authSession);

    // ============================================================================
    // ISSUE 1: RESUME ANALYZER RESULT PAGE MUST SHOW MOCK INTERVIEW AND MCQ TEST
    // ============================================================================
    console.log("\n[TEST 1] Testing Resume Analyzer Result Page shows Mock Interview & MCQ Test...");
    await page.evaluate((ana) => {
      sessionStorage.setItem("latest_resume_analysis", JSON.stringify(ana));
    }, mockAnalysis);

    await page.goto(`${BASE_URL}/resume-results.html?analysisId=${mockAnalysis.id}`);
    await page.waitForSelector("#results-content", { state: "visible", timeout: 8000 });

    // 1.1 Verify header action buttons exist
    const headerMockInterview = await page.$("#header-mock-interview-btn");
    const headerMcqTest = await page.$("#header-mcq-test-btn");
    if (!headerMockInterview) throw new Error("Header action bar is missing '#header-mock-interview-btn'");
    if (!headerMcqTest) throw new Error("Header action bar is missing '#header-mcq-test-btn'");
    console.log("✓ Header action bar contains both 'Mock Interview' and 'MCQ Test' links.");

    // 1.2 Verify bottom callout buttons exist
    const bottomMockInterview = await page.$("#btn-start-mock-interview");
    const bottomMcqTest = await page.$("#btn-start-mcq-test");
    if (!bottomMockInterview) throw new Error("Bottom callout is missing '#btn-start-mock-interview'");
    if (!bottomMcqTest) throw new Error("Bottom callout is missing '#btn-start-mcq-test'");

    const bottomInterviewText = (await bottomMockInterview.textContent()).trim();
    const bottomMcqText = (await bottomMcqTest.textContent()).trim();
    if (!bottomInterviewText.includes("Mock Interview")) throw new Error(`Expected 'Mock Interview' text, got: "${bottomInterviewText}"`);
    if (!bottomMcqText.includes("MCQ Test")) throw new Error(`Expected 'MCQ Test' text, got: "${bottomMcqText}"`);
    console.log("✓ Bottom callout contains both 'Mock Interview' and 'MCQ Test' buttons.");

    // 1.3 Verify Mock Interview button opens the existing Mock Interview setup
    console.log("\n[TEST 2] Testing that 'Mock Interview' opens the existing Mock Interview setup...");
    await bottomMockInterview.click();
    await page.waitForURL("**/interview.html*", { timeout: 5000 });
    await page.waitForSelector("#setup-section", { state: "visible", timeout: 5000 });
    const hasRoleSelect = await page.isVisible("#role-select");
    const hasExpSelect = await page.isVisible("#experience-select");
    const hasStartBtn = await page.isVisible("#start-interview-btn");
    if (!hasRoleSelect || !hasExpSelect || !hasStartBtn) {
      throw new Error("Mock Interview setup section is incomplete or did not open setup controls");
    }
    console.log("✓ 'Mock Interview' successfully opened the existing Mock Interview setup view.");

    // 1.4 Verify MCQ Test button opens the existing MCQ setup
    console.log("\n[TEST 3] Testing that 'MCQ Test' opens the existing MCQ setup...");
    await page.goto(`${BASE_URL}/resume-results.html?analysisId=${mockAnalysis.id}`);
    await page.waitForSelector("#btn-start-mcq-test", { state: "visible", timeout: 5000 });
    await page.click("#btn-start-mcq-test");
    await page.waitForURL("**/mcq.html*", { timeout: 5000 });
    await page.waitForSelector("#mcq-setup-view", { state: "visible", timeout: 5000 });
    const hasAptitudeTab = await page.isVisible("#tab-aptitude");
    const hasTechnicalTab = await page.isVisible("#tab-technical");
    const hasStartAptitude = await page.isVisible("#start-aptitude-btn");
    if (!hasAptitudeTab || !hasTechnicalTab || !hasStartAptitude) {
      throw new Error("MCQ setup section is incomplete or did not open setup controls");
    }
    console.log("✓ 'MCQ Test' successfully opened the existing MCQ setup view.");

    // ============================================================================
    // ISSUE 2: HISTORY -> SKILL MCQ TESTS
    // ============================================================================

    // 2.1 Empty state correctly shows 0 assessments when there are no attempts
    console.log("\n[TEST 4] Testing History empty state correctly shows 0 assessments when no attempts...");
    await page.goto(`${BASE_URL}/history.html?tab=mcq`);
    await page.waitForSelector("#loading-container", { state: "hidden", timeout: 8000 });
    await page.waitForSelector("#mcq-count-badge", { timeout: 5000 });

    const initialTabCount = await page.textContent("#mcq-count-badge");
    const initialSessionBadge = await page.textContent("#session-count-badge");
    const emptyStateVisible = await page.isVisible("#empty-state-mcq");
    const tableVisible = await page.isVisible("#mcq-history-table");

    if (initialTabCount !== "0") throw new Error(`Expected #mcq-count-badge to be '0', got '${initialTabCount}'`);
    if (!initialSessionBadge.includes("0 assessments")) throw new Error(`Expected '0 assessments', got '${initialSessionBadge}'`);
    if (!emptyStateVisible) throw new Error("Expected #empty-state-mcq to be visible when attempts are empty");
    if (tableVisible) throw new Error("Expected #mcq-history-table to be hidden when attempts are empty");
    console.log("✓ Empty state verified: #mcq-count-badge is '0', #session-count-badge is '0 assessments', empty state displayed.");

    // 2.2 Complete an MCQ test and verify it is saved
    console.log("\n[TEST 5] Testing completing and saving an MCQ test...");
    await page.goto(`${BASE_URL}/mcq.html`);
    await page.waitForSelector("#start-aptitude-btn", { state: "visible" });
    await page.click("#start-aptitude-btn");

    await page.waitForSelector("#mcq-test-view", { state: "visible", timeout: 8000 });
    if (groqGenerationCallCount !== 1) {
      throw new Error(`Expected exactly 1 Groq generation call, got ${groqGenerationCallCount}`);
    }

    // Step through 10 questions selecting option A
    for (let q = 1; q <= 10; q++) {
      await page.waitForSelector(".option-item", { state: "visible" });
      const firstOpt = await page.$(".option-item:first-child");
      await firstOpt.click();

      if (q < 10) {
        await page.click("#next-question-btn");
      } else {
        await page.click("#submit-test-btn");
      }
    }

    // Wait for Summary Review View
    await page.waitForSelector("#mcq-summary-view", { state: "visible", timeout: 8000 });
    if (mcqSaveCallCount !== 1) {
      throw new Error(`Expected 1 call to /api/mcq/save, got ${mcqSaveCallCount}`);
    }

    const currentUrl = page.url();
    if (!currentUrl.includes("attemptId=mcq-attempt-saved-9999")) {
      throw new Error(`Expected URL to update with attemptId, current URL: ${currentUrl}`);
    }
    const scoreVal = await page.textContent("#final-score-num");
    const pctVal = await page.textContent("#percentage-score-text");
    console.log(`✓ MCQ test completed and saved to /api/mcq/save. URL updated: ${currentUrl} (Score: ${scoreVal}/10, ${pctVal})`);

    // 2.3 Refresh preserves the saved attempt without calling Groq
    console.log("\n[TEST 6] Testing refresh preserves saved attempt without calling Groq...");
    const groqCallsBeforeRefresh = groqGenerationCallCount;
    await page.reload();
    await page.waitForSelector("#mcq-summary-view", { state: "visible", timeout: 8000 });

    if (groqGenerationCallCount !== groqCallsBeforeRefresh) {
      throw new Error(`Groq was called during page refresh! Calls before: ${groqCallsBeforeRefresh}, now: ${groqGenerationCallCount}`);
    }
    const refreshedScore = await page.textContent("#final-score-num");
    if (refreshedScore !== scoreVal) {
      throw new Error(`Refreshed score mismatch: expected ${scoreVal}, got ${refreshedScore}`);
    }
    console.log("✓ Page refresh preserved saved attempt identically without triggering any Groq calls.");

    // 2.4 History count updates and saved attempt appears in table
    console.log("\n[TEST 7] Testing History count updates and saved attempt appears in table...");
    await page.goto(`${BASE_URL}/history.html?tab=mcq`);
    await page.waitForSelector("#mcq-history-table", { state: "visible", timeout: 8000 });

    const updatedTabCount = await page.textContent("#mcq-count-badge");
    const updatedSessionBadge = await page.textContent("#session-count-badge");
    if (updatedTabCount !== "1") throw new Error(`Expected #mcq-count-badge to be '1', got '${updatedTabCount}'`);
    if (!updatedSessionBadge.includes("1 assessment")) throw new Error(`Expected '1 assessment', got '${updatedSessionBadge}'`);

    const rowCount = await page.$$eval("#mcq-history-tbody tr", (rows) => rows.length);
    if (rowCount !== 1) throw new Error(`Expected 1 row in table, found ${rowCount}`);

    const rowText = await page.textContent("#mcq-history-tbody tr:first-child");
    if (!rowText.includes("Aptitude") || !rowText.includes("10/10")) {
      throw new Error(`Row text missing expected attempt details: "${rowText}"`);
    }
    console.log(`✓ History updated: 1 assessment displayed in table (${rowText.replace(/\s+/g, ' ').trim()}).`);

    // 2.5 View Review opens the saved attempt without calling Groq
    console.log("\n[TEST 8] Testing 'View Review' opens saved attempt without calling Groq...");
    const groqCallsBeforeView = groqGenerationCallCount;
    const viewBtn = await page.$("#mcq-history-tbody tr:first-child .btn-view");
    if (!viewBtn) throw new Error("Missing 'View Review' button in history row");

    await viewBtn.click();
    await page.waitForURL("**/mcq.html?attemptId=mcq-attempt-saved-9999*", { timeout: 5000 });
    await page.waitForSelector("#mcq-summary-view", { state: "visible", timeout: 8000 });

    if (groqGenerationCallCount !== groqCallsBeforeView) {
      throw new Error(`Groq was called when opening saved review! Count: ${groqGenerationCallCount}`);
    }

    const reviewItems = await page.$$eval(".review-item", (items) => items.length);
    if (reviewItems !== 10) throw new Error(`Expected 10 review items, got ${reviewItems}`);
    console.log(`✓ 'View Review' opened saved review with 10 questions accurately. Zero Groq calls triggered.`);

    console.log("\n================================================================================");
    console.log("🎉 ALL E2E VERIFICATION CHECKS PASSED FOR BOTH ISSUES (8/8)!");
    console.log("================================================================================");

    await browser.close();
    process.exit(0);
  } catch (err) {
    console.error("\n❌ TEST FAILED:", err);
    await browser.close();
    process.exit(1);
  }
}

main();

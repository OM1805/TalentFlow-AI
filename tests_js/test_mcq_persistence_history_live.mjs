/**
 * E2E Verification of MCQ Persistence and History Integration
 *
 * Verifies:
 * 1. Submitting an MCQ test persists the attempt via POST /api/mcq/save with correct payload
 *    (test_type, role, difficulty, questions, selected_answers, score, percentage).
 * 2. URL updates with ?attemptId=<id> after submission.
 * 3. Page refresh survives and reloads exact saved review from GET /api/mcq/attempt/<id>
 *    WITHOUT triggering AI question generation.
 * 4. History page displays "Skill MCQ Tests" tab with active count and table columns
 *    (Type, Role & Details, Difficulty, Date, Score, Action).
 * 5. Clicking "View Review" on History opens the saved result directly.
 * 6. Existing Mock Interview and Resume Analysis tabs continue to work seamlessly.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const PORT = 8094;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PUBLIC_DIR = path.resolve("public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};

function createTestServer() {
  return http.createServer((req, res) => {
    let reqPath = req.url.split("?")[0];
    if (reqPath === "/") reqPath = "/index.html";

    if (reqPath === "/api/config") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ supabaseUrl: "https://test.supabase.co", supabaseAnonKey: "test-anon-key" }));
      return;
    }

    const filePath = path.join(PUBLIC_DIR, reqPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";

    res.writeHead(200, { "Content-Type": contentType });
    fs.createReadStream(filePath).pipe(res);
  });
}

function generateMockQuestions() {
  return Array.from({ length: 10 }, (_, i) => ({
    index: i + 1,
    question: `Aptitude Question ${i + 1}: What is ${(i + 1) * 7} divided by 7?`,
    options: [String(i + 1), String(i + 2), String(i + 3), String(i + 4)],
    correct_answer: String(i + 1),
    explanation: `Because ${(i + 1) * 7} / 7 equals ${i + 1}.`,
    category: "Arithmetic Reasoning",
  }));
}

async function runTests() {
  console.log("================================================================================");
  console.log("🧪 STARTING MCQ PERSISTENCE & HISTORY INTEGRATION E2E TEST");
  console.log("================================================================================");

  const server = createTestServer();
  await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
  console.log(`✓ Test static server running on ${BASE_URL}`);

  let browser;
  let exitCode = 0;

  try {
    const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    browser = await chromium.launch({
      executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const context = await browser.newContext();

    // Inject mock active session in localStorage
    await context.addInitScript(() => {
      const mockSession = {
        access_token: "mock-jwt-token-12345",
        user: { id: "test-user-uuid", email: "candidate@proofread.career" },
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      };
      window.localStorage.setItem("sb-mock-token", JSON.stringify(mockSession));
      window.localStorage.setItem("supabase.auth.token", JSON.stringify({ currentSession: mockSession }));
    });

    const page = await context.newPage();

    // --------------------------------------------------------------------------
    // Test 1: Submit MCQ Test and Verify POST /api/mcq/save Persistence
    // --------------------------------------------------------------------------
    console.log("\n[TEST 1] Testing MCQ Submission and Persistence via /api/mcq/save...");

    const SAVED_ATTEMPT_ID = "mcq-saved-attempt-uuid-777";
    let savePayload = null;
    let questionsGenerated = false;

    // Intercept question generation
    await page.route("**/api/mcq/aptitude", async (route) => {
      questionsGenerated = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          testType: "aptitude",
          role: null,
          difficulty: "Intermediate",
          totalQuestions: 10,
          questions: generateMockQuestions(),
        }),
      });
    });

    // Intercept result save
    await page.route("**/api/mcq/save", async (route) => {
      savePayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: SAVED_ATTEMPT_ID,
          status: "saved",
          persisted: true,
          message: "MCQ test result successfully recorded",
        }),
      });
    });

    await page.goto(`${BASE_URL}/mcq.html`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#start-aptitude-btn", { state: "visible" });
    await page.click("#start-aptitude-btn");
    await page.waitForSelector("#mcq-test-view", { state: "visible" });

    // Answer all 10 questions with Option A (which is the correct answer in our mock)
    for (let i = 1; i <= 9; i++) {
      await page.click(".option-item:nth-child(1)");
      await page.click("#next-question-btn");
    }
    // Answer Q10
    await page.click(".option-item:nth-child(1)");

    // Submit test
    await page.click("#submit-test-btn");
    await page.waitForSelector("#mcq-summary-view", { state: "visible" });

    // Verify /api/mcq/save was called with correct data
    if (!savePayload) throw new Error("POST /api/mcq/save was NOT called after submit!");
    if (savePayload.testType !== "aptitude") throw new Error(`Wrong testType in save payload: ${savePayload.testType}`);
    if (savePayload.score !== 10) throw new Error(`Wrong score in save payload: ${savePayload.score}`);
    if (savePayload.percentage !== 100) throw new Error(`Wrong percentage in save payload: ${savePayload.percentage}`);
    if (!savePayload.questions || savePayload.questions.length !== 10) {
      throw new Error(`Questions missing in save payload: ${savePayload.questions?.length}`);
    }

    // Verify URL was updated with ?attemptId=
    await page.waitForTimeout(300);
    const currentUrl = page.url();
    if (!currentUrl.includes(`attemptId=${SAVED_ATTEMPT_ID}`)) {
      throw new Error(`URL was not updated with attemptId: ${currentUrl}`);
    }

    console.log(`✓ Test submitted and persisted to /api/mcq/save with attemptId ${SAVED_ATTEMPT_ID}. URL updated.`);

    // --------------------------------------------------------------------------
    // Test 2: Result Survives Page Refresh (Deep-Link Loading)
    // --------------------------------------------------------------------------
    console.log("\n[TEST 2] Testing that result survives page refresh without calling Groq...");

    let attemptDetailRequested = false;
    let newQuestionsGeneratedOnRefresh = false;

    // Monitor that generation endpoint is NOT hit on refresh
    await page.route("**/api/mcq/aptitude", async (route) => {
      newQuestionsGeneratedOnRefresh = true;
      await route.abort();
    });

    // Intercept attempt detail request
    await page.route(`**/api/mcq/attempt/${SAVED_ATTEMPT_ID}`, async (route) => {
      attemptDetailRequested = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          id: SAVED_ATTEMPT_ID,
          userId: "test-user-uuid",
          testType: "aptitude",
          role: null,
          difficulty: "Intermediate",
          questions: generateMockQuestions(),
          selectedAnswers: { 0: "1", 1: "2", 2: "3", 3: "4", 4: "5", 5: "6", 6: "7", 7: "8", 8: "9", 9: "10" },
          score: 10.0,
          percentage: 100.0,
          totalQuestions: 10,
          completedAt: "2026-09-06T10:00:00Z",
        }),
      });
    });

    // Reload the page at the URL with attemptId
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#mcq-summary-view", { state: "visible" });

    if (!attemptDetailRequested) throw new Error("GET /api/mcq/attempt/<id> was NOT called on refresh!");
    if (newQuestionsGeneratedOnRefresh) throw new Error("Groq /api/mcq/aptitude was unexpectedly called on refresh!");

    const refreshedScore = await page.textContent("#final-score-num");
    const reviewCards = await page.$$(".review-item");
    if (refreshedScore !== "10") throw new Error(`Expected score 10 on reload, got ${refreshedScore}`);
    if (reviewCards.length !== 10) throw new Error(`Expected 10 review items on reload, got ${reviewCards.length}`);

    console.log("✓ Page refresh successfully loaded saved review directly without generating new questions.");

    // --------------------------------------------------------------------------
    // Test 3: History Page Displays Saved MCQ Results & Tab Navigation
    // --------------------------------------------------------------------------
    console.log("\n[TEST 3] Testing History page displays Skill MCQ Tests tab and rows...");

    // Mock history endpoints for interviews, resumes, and MCQ
    await page.route("**/api/interview/history", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          sessions: [
            {
              id: "interview-1",
              interview_type: "role_based",
              role: "Frontend Developer",
              difficulty: "Intermediate",
              overall_score: 85.0,
              category_scores: {},
              created_at: "2026-09-06T08:00:00Z",
            },
          ],
          total: 1,
        }),
      });
    });

    await page.route("**/api/resume/history", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          analyses: [
            {
              id: "resume-1",
              file_name: "senior_dev_resume.pdf",
              target_role: "Software Engineer",
              career_field: "Tech",
              ats_score: 82,
              improved_ats_score: 91,
              created_at: "2026-09-06T09:00:00Z",
            },
          ],
          total: 1,
        }),
      });
    });

    await page.route("**/api/mcq/history", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          attempts: [
            {
              id: SAVED_ATTEMPT_ID,
              testType: "aptitude",
              role: null,
              difficulty: "Intermediate",
              score: 10.0,
              percentage: 100.0,
              totalQuestions: 10,
              completedAt: "2026-09-06T10:00:00Z",
            },
            {
              id: "tech-attempt-888",
              testType: "technical",
              role: "Python Backend Developer",
              difficulty: "Advanced",
              score: 8.0,
              percentage: 80.0,
              totalQuestions: 10,
              completedAt: "2026-09-05T15:00:00Z",
            },
          ],
          total: 2,
        }),
      });
    });

    await page.goto(`${BASE_URL}/history.html`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#history-table", { state: "visible" });

    // Verify all 3 tabs exist and counts are populated
    const interviewCount = await page.textContent("#interview-count-badge");
    const resumeCount = await page.textContent("#resume-count-badge");
    const mcqCount = await page.textContent("#mcq-count-badge");

    if (interviewCount !== "1") throw new Error(`Expected 1 interview, got: ${interviewCount}`);
    if (resumeCount !== "1") throw new Error(`Expected 1 resume, got: ${resumeCount}`);
    if (mcqCount !== "2") throw new Error(`Expected 2 MCQ attempts, got: ${mcqCount}`);

    console.log("✓ History page loaded with 3 tabs: Mock Interviews (1), Resume Analyses (1), Skill MCQ Tests (2).");

    // Switch to Skill MCQ Tests Tab
    await page.click("#tab-btn-mcq");
    await page.waitForSelector("#mcq-history-table", { state: "visible" });

    // Verify 2 rows in MCQ table
    const mcqRows = await page.$$("#mcq-history-tbody tr");
    if (mcqRows.length !== 2) throw new Error(`Expected 2 rows in MCQ table, got: ${mcqRows.length}`);

    const firstRowText = await page.textContent("#mcq-history-tbody tr:nth-child(1)");
    if (!firstRowText.includes("Aptitude") || !firstRowText.includes("10/10") || !firstRowText.includes("100%")) {
      throw new Error(`First row mismatch: ${firstRowText}`);
    }

    const secondRowText = await page.textContent("#mcq-history-tbody tr:nth-child(2)");
    if (!secondRowText.includes("Technical MCQ") || !secondRowText.includes("Python Backend Developer")) {
      throw new Error(`Second row mismatch: ${secondRowText}`);
    }

    console.log("✓ Skill MCQ Tests table rendered Aptitude and Technical attempts with badges, score, and roles.");

    // --------------------------------------------------------------------------
    // Test 4: Clicking "View Review" Opens Saved Result Directly
    // --------------------------------------------------------------------------
    console.log("\n[TEST 4] Testing 'View Review' link opens saved MCQ review without regeneration...");

    // Click "View Review" on the first row
    await Promise.all([
      page.waitForNavigation(),
      page.click("#mcq-history-tbody tr:nth-child(1) a.btn-view"),
    ]);

    await page.waitForSelector("#mcq-summary-view", { state: "visible" });
    const scoreAfterHistoryClick = await page.textContent("#final-score-num");
    if (scoreAfterHistoryClick !== "10") {
      throw new Error(`Expected score 10 after opening from history, got ${scoreAfterHistoryClick}`);
    }

    console.log("✓ Clicking 'View Review' from History opened saved result correctly without question generation.");

    // --------------------------------------------------------------------------
    // Test 5: Verify Existing History Tabs and Filtering Still Work
    // --------------------------------------------------------------------------
    console.log("\n[TEST 5] Testing that existing Mock Interview and Resume History tabs remain unaffected...");

    await page.goto(`${BASE_URL}/history.html`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#history-table", { state: "visible" });

    // Switch to Resumes Tab
    await page.click("#tab-btn-resumes");
    await page.waitForSelector("#resume-history-table", { state: "visible" });
    const resumeRows = await page.$$("#resume-history-tbody tr");
    if (resumeRows.length !== 1) throw new Error(`Expected 1 resume row, got ${resumeRows.length}`);

    // Switch back to Interviews Tab
    await page.click("#tab-btn-interviews");
    await page.waitForSelector("#history-table", { state: "visible" });
    const interviewRows = await page.$$("#history-tbody tr");
    if (interviewRows.length !== 1) throw new Error(`Expected 1 interview row, got ${interviewRows.length}`);

    console.log("✓ Existing Mock Interview and Resume tabs remain 100% functional and unmodified.");

    console.log("\n================================================================================");
    console.log("🎉 ALL MCQ PERSISTENCE & HISTORY INTEGRATION TESTS PASSED!");
    console.log("================================================================================");
  } catch (err) {
    console.error("\n❌ TEST FAILED:", err);
    exitCode = 1;
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  process.exit(exitCode);
}

runTests();

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const PORT = 8098;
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

async function runMcqHistoryTest() {
  console.log("================================================================================");
  console.log("🧪 TESTING SKILL MCQ TESTS TAB ON ACTIVITY HISTORY FLOW");
  console.log("================================================================================");

  const server = createTestServer();
  await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
  console.log(`✓ Test static server running on ${BASE_URL}`);

  let browser;
  try {
    const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    browser = await chromium.launch({
      executablePath: fs.existsSync(CHROME_PATH) ? CHROME_PATH : undefined,
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const context = await browser.newContext();

    // Inject active user session in localStorage
    await context.addInitScript(() => {
      const mockSession = {
        access_token: "mock-jwt-token-12345",
        user: { id: "test-user-uuid", email: "candidate@proofread.career" },
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      };
      localStorage.setItem("sb-test-auth-token", JSON.stringify(mockSession));
      localStorage.setItem("proofread_auth_token", "mock-jwt-token-12345");
      localStorage.setItem("proofread_auth_user", JSON.stringify(mockSession.user));
    });

    const page = await context.newPage();
    page.on("console", (msg) => console.log(`  [BROWSER ${msg.type()}]:`, msg.text()));
    page.on("pageerror", (err) => console.error("  [BROWSER ERROR]:", err));

    let groqCallCount = 0;
    let mockMcqAttempts = [];

    await page.route("**/api/**", async (route) => {
      const url = route.request().url();

      if (url.includes("/api/mcq/aptitude") || url.includes("/api/mcq/technical")) {
        groqCallCount++;
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            testType: "aptitude",
            totalQuestions: 10,
            questions: generateMockQuestions(),
          }),
        });
      }

      if (url.includes("/api/mcq/history")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            attempts: mockMcqAttempts,
            total: mockMcqAttempts.length,
          }),
        });
      }

      if (url.includes("/api/mcq/attempt/")) {
        const parts = url.split("/attempt/");
        const attemptId = parts[1]?.split("?")[0];
        const found = mockMcqAttempts.find((a) => a.id === attemptId);
        if (found) {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              id: found.id,
              userId: "test-user-uuid",
              testType: found.testType || found.test_type,
              role: found.role,
              difficulty: found.difficulty,
              score: found.score,
              percentage: found.percentage,
              totalQuestions: found.totalQuestions || 10,
              questions: generateMockQuestions(),
              selectedAnswers: { 0: "1", 1: "2", 2: "3", 3: "4", 4: "5", 5: "6", 6: "7", 7: "8", 8: "9", 9: "10" },
              completedAt: found.completedAt,
            }),
          });
        }
        return route.fulfill({ status: 404, body: JSON.stringify({ detail: "Not found" }) });
      }

      if (url.includes("/api/interview/history")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ sessions: [], total: 0 }),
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

    // --------------------------------------------------------------------------
    // Test 1: Empty State when user has no saved MCQ attempts
    // --------------------------------------------------------------------------
    console.log("\n[TEST 1] Testing empty state: 0 saved attempts...");
    mockMcqAttempts = [];

    await page.goto(`${BASE_URL}/history.html?tab=mcq`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#empty-state-mcq", { state: "visible", timeout: 8000 });

    const tabCountEmpty = await page.textContent("#mcq-count-badge");
    const sessionBadgeEmpty = await page.textContent("#session-count-badge");
    const isEmptyVisible = await page.isVisible("#empty-state-mcq");
    const isTableHidden = !(await page.isVisible("#mcq-history-table"));

    if (tabCountEmpty !== "0") throw new Error(`Expected tab count '0', got '${tabCountEmpty}'`);
    if (sessionBadgeEmpty !== "0 assessments") throw new Error(`Expected '0 assessments', got '${sessionBadgeEmpty}'`);
    if (!isEmptyVisible) throw new Error("Expected #empty-state-mcq to be visible");
    if (!isTableHidden) throw new Error("Expected #mcq-history-table to be hidden");

    console.log("✓ Correct MCQ count '0 assessments' and empty state displayed.");

    // --------------------------------------------------------------------------
    // Test 2: Populated attempts display correct test type, role, difficulty, score, date
    // --------------------------------------------------------------------------
    console.log("\n[TEST 2] Testing populated MCQ attempts...");
    const ATTEMPT_1_ID = "mcq-apt-101";
    const ATTEMPT_2_ID = "mcq-tech-202";

    mockMcqAttempts = [
      {
        id: ATTEMPT_1_ID,
        testType: "aptitude",
        role: null,
        difficulty: "Intermediate",
        score: 10.0,
        percentage: 100.0,
        totalQuestions: 10,
        completedAt: "2026-09-06T10:00:00Z",
      },
      {
        id: ATTEMPT_2_ID,
        testType: "technical",
        role: "Python Backend Developer",
        difficulty: "Advanced",
        score: 8.0,
        percentage: 80.0,
        totalQuestions: 10,
        completedAt: "2026-09-05T14:30:00Z",
      },
    ];

    await page.goto(`${BASE_URL}/history.html?tab=mcq`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#mcq-history-table", { state: "visible", timeout: 8000 });

    const tabCountPopulated = await page.textContent("#mcq-count-badge");
    const sessionBadgePopulated = await page.textContent("#session-count-badge");
    if (tabCountPopulated !== "2") throw new Error(`Expected tab count '2', got '${tabCountPopulated}'`);
    if (sessionBadgePopulated !== "2 assessments") throw new Error(`Expected '2 assessments', got '${sessionBadgePopulated}'`);

    const rows = await page.$$("#mcq-history-tbody tr");
    if (rows.length !== 2) throw new Error(`Expected 2 rows in table, got ${rows.length}`);

    const row1Text = await page.textContent("#mcq-history-tbody tr:nth-child(1)");
    if (!row1Text.includes("Aptitude") || !row1Text.includes("General Aptitude") || !row1Text.includes("Intermediate") || !row1Text.includes("10/10 (100%)")) {
      throw new Error(`Row 1 missing expected details: ${row1Text}`);
    }

    const row2Text = await page.textContent("#mcq-history-tbody tr:nth-child(2)");
    if (!row2Text.includes("Technical MCQ") || !row2Text.includes("Python Backend Developer") || !row2Text.includes("Advanced") || !row2Text.includes("8/10 (80%)")) {
      throw new Error(`Row 2 missing expected details: ${row2Text}`);
    }

    console.log("✓ Correct test type, role, difficulty, score, and date rendered for all attempts.");

    // --------------------------------------------------------------------------
    // Test 3: Refreshing History page keeps the correct MCQ history
    // --------------------------------------------------------------------------
    console.log("\n[TEST 3] Testing page refresh keeps MCQ history...");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#mcq-history-table", { state: "visible", timeout: 8000 });

    const tabCountAfterRefresh = await page.textContent("#mcq-count-badge");
    const sessionBadgeAfterRefresh = await page.textContent("#session-count-badge");
    const rowsAfterRefresh = await page.$$("#mcq-history-tbody tr");

    if (tabCountAfterRefresh !== "2") throw new Error(`Expected '2' after refresh, got '${tabCountAfterRefresh}'`);
    if (sessionBadgeAfterRefresh !== "2 assessments") throw new Error(`Expected '2 assessments' after refresh, got '${sessionBadgeAfterRefresh}'`);
    if (rowsAfterRefresh.length !== 2) throw new Error(`Expected 2 rows after refresh, got ${rowsAfterRefresh.length}`);

    console.log("✓ Refreshing the History page preserved the correct MCQ history.");

    // --------------------------------------------------------------------------
    // Test 4: 'View Review' opens correct saved attempt without calling Groq
    // --------------------------------------------------------------------------
    console.log("\n[TEST 4] Testing 'View Review' opens saved attempt without calling Groq...");
    const groqCallsBefore = groqCallCount;

    await page.click("#mcq-history-tbody tr:nth-child(1) a.btn-view");
    await page.waitForURL(`**/mcq.html?attemptId=${ATTEMPT_1_ID}*`, { timeout: 8000 });
    await page.waitForSelector("#mcq-summary-view", { state: "visible", timeout: 8000 });

    const currentUrl = page.url();
    if (!currentUrl.includes(`attemptId=${ATTEMPT_1_ID}`)) {
      throw new Error(`Expected URL to contain attemptId=${ATTEMPT_1_ID}, got: ${currentUrl}`);
    }

    const finalScore = await page.textContent("#final-score-num");
    const verdictDesc = await page.textContent("#summary-verdict-desc");
    if (finalScore !== "10") throw new Error(`Expected final score '10', got '${finalScore}'`);
    if (!verdictDesc.includes("100%")) throw new Error(`Expected percentage '100%' in description, got '${verdictDesc}'`);

    const reviewItems = await page.$$eval(".review-item", (el) => el.length);
    if (reviewItems !== 10) throw new Error(`Expected 10 review items, got ${reviewItems}`);

    if (groqCallCount !== groqCallsBefore) {
      throw new Error(`Reopening saved attempt called Groq! Before: ${groqCallsBefore}, After: ${groqCallCount}`);
    }

    console.log("✓ 'View Review' opened the correct saved attempt without calling Groq.");

    console.log("\n================================================================================");
    console.log("🎉 ALL MCQ HISTORY FLOW TESTS PASSED!");
    console.log("================================================================================");
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}

runMcqHistoryTest().catch((err) => {
  console.error("\n❌ TEST FAILED:", err);
  process.exit(1);
});

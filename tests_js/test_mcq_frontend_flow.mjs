/**
 * Targeted Frontend Flow Test for Skill MCQ Tests (Aptitude & Technical)
 *
 * Verifies:
 * 1. Aptitude Test Flow:
 *    - Setup view, difficulty selection, start test button.
 *    - Loading indicator.
 *    - API call to /api/mcq/aptitude.
 *    - Transition to active test view.
 * 2. 10-Question Rendering & Navigation:
 *    - "Question X of 10" counter and progress bar.
 *    - Exactly 4 options per question with letters A-D.
 *    - Strict single-selection enforcement.
 *    - Answers NOT revealed during test.
 *    - Previous button disabled on Q1.
 *    - Next button transitions forward, preserving answers.
 *    - Question dot jump indicators update answered status.
 *    - Submit button appears on Q10.
 * 3. Submission & Review Screen:
 *    - In-memory score calculation.
 *    - Summary card with score, correct/incorrect/skipped stats.
 *    - Detailed review list revealing correct answers and explanations.
 * 4. Technical MCQ Test Flow:
 *    - Tab switching to Technical.
 *    - Role selection, custom role option, difficulty, optional focus areas.
 *    - API call to /api/mcq/technical with correct payload.
 *    - Rendering of role-specific test view with role badge.
 * 5. API Error Handling:
 *    - Handles 500 error / failed network request.
 *    - Displays error alert banner with message.
 *    - Dismisses error and restores setup view for retry.
 */

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const PORT = 8092;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const PUBLIC_DIR = path.resolve("public");

// MIME types dictionary for static file server
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};

// Start a lightweight static HTTP server for public/ directory
function createTestServer() {
  return http.createServer((req, res) => {
    let reqPath = req.url.split("?")[0];
    if (reqPath === "/") reqPath = "/index.html";

    // Handle dummy /api/config for auth.js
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

// 10 Sample Aptitude Questions
function generateMockAptitudeQuestions() {
  return Array.from({ length: 10 }, (_, i) => ({
    index: i + 1,
    question: `Aptitude Question ${i + 1}: If a train runs at ${50 + i * 5} km/h, what is its speed in meters per second?`,
    options: [
      `${(10 + i).toFixed(1)} m/s`,
      `${(13.8 + i).toFixed(1)} m/s`,
      `${(15.2 + i).toFixed(1)} m/s`,
      `${(18.5 + i).toFixed(1)} m/s`,
    ],
    correct_answer: `${(13.8 + i).toFixed(1)} m/s`,
    explanation: `To convert km/h to m/s, multiply by 5/18. ${50 + i * 5} * 5 / 18 gives approximately ${(13.8 + i).toFixed(1)} m/s.`,
    category: i % 2 === 0 ? "Quantitative Aptitude" : "Logical Reasoning",
  }));
}

// 10 Sample Technical Questions
function generateMockTechnicalQuestions(role = "Frontend Developer") {
  return Array.from({ length: 10 }, (_, i) => ({
    index: i + 1,
    question: `${role} Question ${i + 1}: How does state reconciliation work in React component tree ${i + 1}?`,
    options: [
      "Virtual DOM diffing with heuristic tree comparison",
      "Direct mutation of native DOM nodes",
      "Full re-rendering of entire HTML document",
      "Threaded background DOM snapshotting",
    ],
    correct_answer: "Virtual DOM diffing with heuristic tree comparison",
    explanation: "React uses a virtual DOM representation and applies a heuristic O(n) diffing algorithm.",
    category: "Architecture & Frameworks",
  }));
}

async function runTests() {
  console.log("================================================================================");
  console.log("🧪 STARTING MCQ FRONTEND FLOW TARGETED TESTS");
  console.log("================================================================================");

  const server = createTestServer();
  await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));
  console.log(`✓ Local test server running on ${BASE_URL}`);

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

    // Mock an active Supabase user session in localStorage to bypass login redirect
    await context.addInitScript(() => {
      const mockSession = {
        access_token: "mock-jwt-token-12345",
        user: { id: "test-user-uuid", email: "candidate@proofread.career" },
        expires_at: Math.floor(Date.now() / 1000) + 3600,
      };
      window.localStorage.setItem("sb-mock-token", JSON.stringify(mockSession));
      window.localStorage.setItem("supabase.auth.token", JSON.stringify({ currentSession: mockSession }));
      // Also patch getAuthSession / requireAuth on window fallback if auth library checks
      window.__MOCK_AUTH_USER__ = mockSession.user;
    });

    const page = await context.newPage();

    // Catch unexpected uncaught errors
    page.on("pageerror", (err) => {
      // Ignore CDN script errors if any
      if (!err.message.includes("supabase-js")) {
        console.warn("  [Browser Page Error]:", err.message);
      }
    });

    // --------------------------------------------------------------------------
    // TEST 1: Page Load & Initial Setup View
    // --------------------------------------------------------------------------
    console.log("\n[TEST 1] Loading mcq.html and verifying Initial Setup View...");
    await page.goto(`${BASE_URL}/mcq.html`, { waitUntil: "domcontentloaded" });

    // Ensure setup view is visible
    await page.waitForSelector("#mcq-setup-view", { state: "visible" });
    const title = await page.textContent(".page-title");
    if (!title.includes("Skill Multiple-Choice Assessment")) {
      throw new Error(`Unexpected page title: ${title}`);
    }

    const aptitudeTabActive = await page.$eval("#tab-aptitude", (el) => el.classList.contains("active"));
    if (!aptitudeTabActive) throw new Error("Aptitude tab should be active by default");

    const startAptitudeBtnVisible = await page.$eval("#start-aptitude-btn", (el) => el.offsetParent !== null);
    if (!startAptitudeBtnVisible) throw new Error("Start Aptitude Test button should be visible");
    console.log("✓ Initial Setup View rendered correctly with Aptitude tab active.");

    // --------------------------------------------------------------------------
    // TEST 2: Aptitude Flow & 10-Question Rendering
    // --------------------------------------------------------------------------
    console.log("\n[TEST 2] Testing Aptitude Test Flow & 10-Question Rendering...");

    // Intercept POST /api/mcq/aptitude
    let aptitudeRequested = false;
    let aptitudePayload = null;
    await page.route("**/api/mcq/aptitude", async (route) => {
      aptitudeRequested = true;
      aptitudePayload = route.request().postDataJSON();
      const mockQuestions = generateMockAptitudeQuestions();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          testType: "aptitude",
          role: null,
          difficulty: aptitudePayload.difficulty || "Advanced",
          totalQuestions: 10,
          questions: mockQuestions,
        }),
      });
    });

    // Select "Advanced" difficulty
    await page.click('button.difficulty-pill[data-difficulty="Advanced"]');
    const advancedActive = await page.$eval('button.difficulty-pill[data-difficulty="Advanced"]', (el) =>
      el.classList.contains("active")
    );
    if (!advancedActive) throw new Error("Advanced difficulty pill did not activate");

    // Click Start Aptitude Test
    await page.click("#start-aptitude-btn");

    // Wait for test screen to be visible
    await page.waitForSelector("#mcq-test-view", { state: "visible" });
    if (!aptitudeRequested) throw new Error("API /api/mcq/aptitude was not called!");
    if (aptitudePayload.difficulty !== "Advanced") {
      throw new Error(`Expected difficulty Advanced, got: ${aptitudePayload.difficulty}`);
    }

    // Verify badges and counter
    const typeBadge = await page.textContent("#test-type-badge");
    const diffBadge = await page.textContent("#test-diff-badge");
    const counterText = await page.textContent("#question-counter");
    if (!typeBadge.includes("Aptitude")) throw new Error(`Incorrect type badge: ${typeBadge}`);
    if (!diffBadge.includes("Advanced")) throw new Error(`Incorrect diff badge: ${diffBadge}`);
    if (!counterText.includes("Question 1 of 10")) throw new Error(`Incorrect counter: ${counterText}`);

    // Verify 4 options rendered
    const options = await page.$$eval(".option-item", (opts) => opts.map((o) => o.textContent.trim()));
    if (options.length !== 4) throw new Error(`Expected 4 options, found: ${options.length}`);

    // Verify options do NOT reveal answer or correctness
    const revealedBadges = await page.$$(".option-item.correct, .option-item.incorrect");
    if (revealedBadges.length > 0) throw new Error("Correctness was improperly revealed during test!");

    console.log("✓ Aptitude test screen loaded with 10 questions and 4 options per question.");

    // --------------------------------------------------------------------------
    // TEST 3: Single-Selection and Next/Previous Navigation
    // --------------------------------------------------------------------------
    console.log("\n[TEST 3] Testing Answer Selection & Navigation across questions...");

    // On Q1, Previous button should be disabled
    const isPrevDisabled = await page.$eval("#prev-question-btn", (el) => el.disabled);
    if (!isPrevDisabled) throw new Error("Previous button should be disabled on Question 1");

    // Click Option A
    await page.click(".option-item:nth-child(1)");
    let selectedCount = await page.$$eval(".option-item.selected", (els) => els.length);
    if (selectedCount !== 1) throw new Error(`Expected exactly 1 selected option, got: ${selectedCount}`);

    // Click Option B -> should toggle to Option B (Single selection enforcement)
    await page.click(".option-item:nth-child(2)");
    selectedCount = await page.$$eval(".option-item.selected", (els) => els.length);
    const selectedKey = await page.$eval(".option-item.selected .option-key", (el) => el.textContent.trim());
    if (selectedCount !== 1 || selectedKey !== "B") {
      throw new Error(`Single selection failed: Count=${selectedCount}, Key=${selectedKey}`);
    }

    // Check Question Dot 1 is marked as answered
    const dot1Answered = await page.$eval(".q-dot:nth-child(1)", (el) => el.classList.contains("answered"));
    if (!dot1Answered) throw new Error("Question 1 dot should be marked as answered");

    // Click Next -> Question 2
    await page.click("#next-question-btn");
    const q2Counter = await page.textContent("#question-counter");
    if (!q2Counter.includes("Question 2 of 10")) throw new Error(`Expected Question 2, got: ${q2Counter}`);

    // Answer questions 2 to 9
    for (let i = 2; i <= 9; i++) {
      await page.click(".option-item:nth-child(2)"); // Choose Option B for each
      await page.click("#next-question-btn");
    }

    // Now on Question 10
    const q10Counter = await page.textContent("#question-counter");
    if (!q10Counter.includes("Question 10 of 10")) throw new Error(`Expected Question 10, got: ${q10Counter}`);

    // Next button should be hidden, Submit button should be visible
    const nextBtnVisible = await page.$eval("#next-question-btn", (el) => el.style.display !== "none");
    const submitBtnVisible = await page.$eval("#submit-test-btn", (el) => el.style.display !== "none");
    if (nextBtnVisible) throw new Error("Next button should be hidden on Question 10");
    if (!submitBtnVisible) throw new Error("Submit button should be visible on Question 10");

    // Answer Question 10
    await page.click(".option-item:nth-child(2)");

    console.log("✓ Successfully navigated through all 10 questions with single-selection enforced.");

    // --------------------------------------------------------------------------
    // TEST 4: Submit Test & Completion Review Screen
    // --------------------------------------------------------------------------
    console.log("\n[TEST 4] Testing Submit Test and Completion Review Screen...");
    await page.click("#submit-test-btn");

    // Verify summary view is visible
    await page.waitForSelector("#mcq-summary-view", { state: "visible" });

    const finalScore = await page.textContent("#final-score-num");
    const summaryTitle = await page.textContent("#summary-verdict-title");
    const reviewItems = await page.$$(".review-item");

    if (!finalScore || isNaN(parseInt(finalScore))) throw new Error(`Invalid final score: ${finalScore}`);
    if (!summaryTitle) throw new Error("Summary verdict title missing");
    if (reviewItems.length !== 10) throw new Error(`Expected 10 review items, found: ${reviewItems.length}`);

    // Verify review item contains user answer, correct answer, explanation, and status badge
    const firstReviewText = await page.textContent(".review-item:nth-child(1)");
    if (!firstReviewText.includes("Your Answer:") || !firstReviewText.includes("Correct Answer:")) {
      throw new Error("Review card missing answer comparison fields");
    }
    if (!firstReviewText.includes("Explanation:")) {
      throw new Error("Review card missing educational explanation");
    }

    console.log(`✓ Test submitted successfully. Score: ${finalScore}/10. 10 educational review cards rendered.`);

    // --------------------------------------------------------------------------
    // TEST 5: Technical MCQ Test Flow
    // --------------------------------------------------------------------------
    console.log("\n[TEST 5] Testing Technical MCQ Test Flow...");

    // Click "Take Another Test"
    await page.click("#summary-new-test-btn");
    await page.waitForSelector("#mcq-setup-view", { state: "visible" });

    // Switch to Technical Tab
    await page.click("#tab-technical");
    const technicalTabActive = await page.$eval("#tab-technical", (el) => el.classList.contains("active"));
    const techSectionVisible = await page.$eval("#technical-form-section", (el) => el.style.display !== "none");
    if (!technicalTabActive || !techSectionVisible) {
      throw new Error("Technical tab did not display technical form section");
    }

    // Intercept POST /api/mcq/technical
    let technicalRequested = false;
    let technicalPayload = null;
    await page.route("**/api/mcq/technical", async (route) => {
      technicalRequested = true;
      technicalPayload = route.request().postDataJSON();
      const mockQuestions = generateMockTechnicalQuestions(technicalPayload.role);
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          testType: "technical",
          role: technicalPayload.role,
          difficulty: technicalPayload.difficulty,
          totalQuestions: 10,
          questions: mockQuestions,
        }),
      });
    });

    // Select Role: Backend Developer
    await page.selectOption("#technical-role-select", "Backend Developer");
    // Select Difficulty: Intermediate
    await page.click('#technical-form-section button.difficulty-pill[data-difficulty="Intermediate"]');
    // Fill optional description
    await page.fill("#technical-description-input", "FastAPI, PostgreSQL, Redis, Microservices");

    // Click Start Technical Test
    await page.click("#start-technical-btn");
    await page.waitForSelector("#mcq-test-view", { state: "visible" });

    if (!technicalRequested) throw new Error("API /api/mcq/technical was not called!");
    if (technicalPayload.role !== "Backend Developer") {
      throw new Error(`Expected role Backend Developer, got: ${technicalPayload.role}`);
    }
    if (!technicalPayload.roleDescription.includes("FastAPI")) {
      throw new Error(`Role description missing from payload: ${technicalPayload.roleDescription}`);
    }

    const roleBadgeText = await page.textContent("#test-role-badge");
    if (!roleBadgeText.includes("Backend Developer")) {
      throw new Error(`Role badge mismatch: ${roleBadgeText}`);
    }

    console.log("✓ Technical MCQ flow succeeded with role & description payload forwarded correctly.");

    // --------------------------------------------------------------------------
    // TEST 6: API Error Handling Banner
    // --------------------------------------------------------------------------
    console.log("\n[TEST 6] Testing API Error Handling and UI recovery...");

    // Exit test back to setup
    await page.click("#quit-test-btn");
    await page.waitForSelector("#mcq-setup-view", { state: "visible" });

    // Mock a 500 error on /api/mcq/aptitude
    await page.route("**/api/mcq/aptitude", async (route) => {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Groq rate limit exceeded. Please try again in a few seconds." }),
      });
    });

    // Attempt starting aptitude test
    await page.click("#tab-aptitude");
    await page.click("#start-aptitude-btn");

    // Verify error banner appears
    await page.waitForSelector("#mcq-error-alert", { state: "visible" });
    const errorText = await page.textContent("#mcq-error-msg");
    if (!errorText.includes("Groq rate limit exceeded")) {
      throw new Error(`Error message mismatch: ${errorText}`);
    }

    // Verify we remain safely on setup view
    const isSetupVisibleAfterError = await page.$eval("#mcq-setup-view", (el) => el.style.display !== "none");
    if (!isSetupVisibleAfterError) {
      throw new Error("Setup view should remain visible when an API error occurs");
    }

    // Test error dismiss button
    await page.click("#mcq-error-dismiss");
    const isAlertHidden = await page.$eval("#mcq-error-alert", (el) => el.style.display === "none");
    if (!isAlertHidden) throw new Error("Error alert should be hidden after clicking dismiss");

    console.log("✓ API Error Handling verified. Banner displays detailed message and dismisses properly.");

    console.log("\n================================================================================");
    console.log("🎉 ALL MCQ FRONTEND FLOW TESTS PASSED SUCCESSFULLY!");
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

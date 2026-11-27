import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = 9232;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-warning-test-"));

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
  for (let i = 0; i < 25; i++) {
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
ws.onmessage = (event) => {
  const msg = JSON.parse(event.data);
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

console.log("=== Real Browser Warning Counter Sequence Test ===");

// Execute comprehensive browser-side test simulating the exact look-away and look-back sequence in real browser context
const testResult = await send("Runtime.evaluate", {
  expression: `(async () => {
    const { FaceMonitor, RECOVERY_MS } = await import("./js/interview/face-monitor.js");
    const { NOSE_TIP, CHIN, FOREHEAD } = await import("./js/interview/gaze.js");
    
    function makeLandmarks(opts = {}) {
      const points = new Array(478).fill(null).map(() => ({ x: 0.5, y: 0.5, z: 0 }));
      points[NOSE_TIP] = { x: opts.noseX ?? 0.5, y: opts.noseY ?? 0.54, z: 0 };
      points[CHIN] = { x: 0.5, y: 0.75, z: 0 };
      points[FOREHEAD] = { x: 0.5, y: 0.25, z: 0 };

      const leftOuterX = 0.40;
      const leftInnerX = 0.46;
      const leftMidX = (leftOuterX + leftInnerX) / 2;
      points[33] = { x: leftOuterX, y: 0.45, z: 0 };
      points[133] = { x: leftInnerX, y: 0.45, z: 0 };
      points[159] = { x: leftMidX, y: 0.45 - 0.015, z: 0 };
      points[145] = { x: leftMidX, y: 0.45 + 0.015, z: 0 };
      points[468] = { x: opts.leftIrisX ?? leftMidX, y: 0.45, z: 0 };

      const rightOuterX = 0.60;
      const rightInnerX = 0.54;
      const rightMidX = (rightOuterX + rightInnerX) / 2;
      points[263] = { x: rightOuterX, y: 0.45, z: 0 };
      points[362] = { x: rightInnerX, y: 0.45, z: 0 };
      points[386] = { x: rightMidX, y: 0.45 - 0.015, z: 0 };
      points[374] = { x: rightMidX, y: 0.45 + 0.015, z: 0 };
      points[473] = { x: opts.rightIrisX ?? rightMidX, y: 0.45, z: 0 };

      return points;
    }

    const neutralPoints = makeLandmarks();
    const lookAwayPoints = makeLandmarks({ leftIrisX: 0.35, rightIrisX: 0.50 });

    let currentLandmarks = neutralPoints;

    class TestLandmarker {
      detectForVideo() {
        return { faceLandmarks: [currentLandmarks] };
      }
      close() {}
    }

    const events = [];
    const monitor = new FaceMonitor({
      customLandmarker: new TestLandmarker(),
      onWarning: (msg, key, kind) => events.push({ type: "warning", msg, key, kind }),
    });

    const steps = [];

    // STEP 1: New interview starts -> 0/2
    await monitor.start({});
    monitor._calibratedRef = true;
    monitor._calibrationStatus = "calibrated";
    monitor._calibrated = true;
    monitor._warningLevel = 0;
    // Process initial frame
    monitor._lastTick = Date.now() - 100;
    monitor._processFrame();
    steps.push({ step: "1. Start new interview", warningLevel: monitor.warningLevel, expected: 0 });

    // STEP 2: First look-away incident (> 3000ms grace) -> 1/2
    currentLandmarks = lookAwayPoints;
    monitor._awaySince = Date.now() - 3100; // > AWAY_GRACE_MS
    monitor._lastTick = Date.now() - 100;
    monitor._processFrame();
    steps.push({ step: "2. First confirmed look-away incident", warningLevel: monitor.warningLevel, expected: 1 });

    // STEP 3: Looking back at camera for sustained duration (6500ms > previous 6000ms decay) -> stays 1/2
    currentLandmarks = neutralPoints;
    monitor._recoveryProgressMs = 6500;
    monitor._attentiveSince = Date.now() - 6500;
    monitor._lastTick = Date.now() - 100;
    monitor._processFrame();
    steps.push({ step: "3. Looking back at camera (sustained)", warningLevel: monitor.warningLevel, expected: 1 });

    // STEP 4: Second look-away incident (> 3000ms grace, after previous recovery reset awayEventActive) -> 2/2
    currentLandmarks = lookAwayPoints;
    monitor._awaySince = Date.now() - 3100;
    monitor._lastTick = Date.now() - 100;
    monitor._lastWarnAt = {}; // Allow next warning
    monitor._processFrame();
    steps.push({ step: "4. Second confirmed look-away incident", warningLevel: monitor.warningLevel, expected: 2 });

    // STEP 5: Looking back at camera again (sustained 6500ms) -> stays 2/2
    currentLandmarks = neutralPoints;
    monitor._recoveryProgressMs = 6500;
    monitor._attentiveSince = Date.now() - 6500;
    monitor._lastTick = Date.now() - 100;
    monitor._processFrame();
    steps.push({ step: "5. Looking back at camera again (sustained)", warningLevel: monitor.warningLevel, expected: 2 });

    // STEP 6: Further look-away (never exceeds 2/2) -> stays 2/2
    currentLandmarks = lookAwayPoints;
    monitor._awaySince = Date.now() - 3100;
    monitor._lastTick = Date.now() - 100;
    monitor._lastWarnAt = {};
    monitor._processFrame();
    steps.push({ step: "6. Third look-away (cap at 2/2)", warningLevel: monitor.warningLevel, expected: 2 });

    // STEP 7: Reset when completely new interview starts -> resets to 0/2
    monitor.reset();
    steps.push({ step: "7. Completely new interview starts (reset)", warningLevel: monitor.warningLevel, expected: 0 });

    monitor.stop();

    return { success: true, steps, events };
  })()`,
  returnByValue: true,
  awaitPromise: true,
});

console.log("Browser Evaluation Result:");
console.log(JSON.stringify(testResult.result.value, null, 2));

const { steps } = testResult.result.value;
for (const s of steps) {
  assert.equal(
    s.warningLevel,
    s.expected,
    `Step '${s.step}' failed: expected warning level ${s.expected}, got ${s.warningLevel}`
  );
  console.log(`✓ ${s.step}: warningLevel = ${s.warningLevel}/2 (Matches expected: ${s.expected}/2)`);
}

console.log("\n=======================================================");
console.log("ALL REAL BROWSER WARNING COUNTER VERIFICATIONS PASSED!");
console.log("=======================================================");

cleanup();
process.exit(0);

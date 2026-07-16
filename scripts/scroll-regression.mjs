import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import process from "node:process";
import { chromium } from "playwright-core";

const host = "127.0.0.1";
const port = 1420;
const url = `http://${host}:${port}`;
const sizes = (process.env.ZPHYR_SCROLL_SIZES ?? "1,10,20")
  .split(",")
  .map(Number)
  .filter((value) => Number.isFinite(value) && value > 0);
const chromePath = process.env.CHROME_PATH || [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find(existsSync);

if (!chromePath) throw new Error("A Chromium-compatible browser was not found. Set CHROME_PATH.");

const server = spawn("npm", ["run", "dev", "--", "--host", host], {
  stdio: ["ignore", "pipe", "pipe"],
});
let serverOutput = "";
server.stdout.on("data", (chunk) => { serverOutput += chunk; });
server.stderr.on("data", (chunk) => { serverOutput += chunk; });

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
try {
  await waitForServer();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error));

  for (const size of sizes) {
    await page.goto(url, { waitUntil: "networkidle" });
    await page.waitForFunction(() => Boolean(window.__ZPHYR_SCROLL_TEST__));
    await page.evaluate(() => {
      window.__ZPHYR_LONG_TASKS__ = [];
      window.__ZPHYR_PERF_PHASES__ = [{ at: performance.now(), phase: "load" }];
      window.__ZPHYR_MARK_PHASE__ = (phase) => {
        window.__ZPHYR_PERF_PHASES__.push({ at: performance.now(), phase });
      };
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const phase = window.__ZPHYR_PERF_PHASES__.findLast(
            (candidate) => candidate.at <= entry.startTime,
          )?.phase ?? "unknown";
          window.__ZPHYR_LONG_TASKS__.push({
            duration: entry.duration,
            startTime: entry.startTime,
            phase,
          });
        }
      }).observe({ type: "longtask", buffered: true });
    });
    const expectedBytes = size * 1024 * 1024;
    const loadStarted = performance.now();
    const loaded = await page.evaluate(
      (bytes) => window.__ZPHYR_SCROLL_TEST__.loadGenerated(bytes),
      expectedBytes,
    );
    const loadMs = performance.now() - loadStarted;
    assert(loaded >= expectedBytes, `${size} MiB fixture was truncated`);
    if (size === 20) {
      assert(loadMs <= 5_000, `20 MiB became editable in ${loadMs.toFixed(0)}ms, over 5000ms`);
    }
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      window.__ZPHYR_LONG_TASKS__ = [];
      window.__ZPHYR_MARK_PHASE__("scroll-down");
    });

    await exerciseDirection(page, 920, 10, "down");
    await exerciseDirection(page, -920, 10, "up");

    await page.evaluate(() => {
      window.__ZPHYR_MARK_PHASE__("theme-and-resize");
      return window.__ZPHYR_SCROLL_TEST__.toggleTheme();
    });
    await page.setViewportSize({ width: 1088, height: 820 });
    await page.waitForTimeout(700);
    await exerciseDirection(page, 5200, 4, "down after theme/width change");

    const summary = await page.evaluate(() => {
      window.__ZPHYR_MARK_PHASE__("typing");
      return window.__ZPHYR_SCROLL_TEST__.typeSamples(24);
    });
    await page.waitForTimeout(100);
    assert(
      summary.p95Ms <= 32,
      `${size} MiB incremental P95 ${summary.p95Ms.toFixed(2)}ms exceeds 32ms`,
    );
    const perf = await page.evaluate(() => {
      const tasks = window.__ZPHYR_LONG_TASKS__ ?? [];
      const longest = tasks.reduce(
        (current, task) => task.duration > current.duration ? task : current,
        { duration: 0, startTime: 0, phase: "none" },
      );
      return {
        maxLongTask: longest.duration,
        longTaskPhase: longest.phase,
        longTasks: tasks.slice().sort((a, b) => b.duration - a.duration).slice(0, 8),
        heap: performance.memory?.usedJSHeapSize ?? 0,
      };
    });
    if (perf.maxLongTask > 100) console.error("Long tasks", perf.longTasks);
    assert(
      perf.maxLongTask <= 100,
      `${size} MiB produced a ${perf.maxLongTask.toFixed(1)}ms long task during ${perf.longTaskPhase}`,
    );
    if (perf.heap > 0) {
      assert(perf.heap <= 512 * 1024 * 1024, `${size} MiB renderer heap exceeds 512 MiB`);
    }
    console.log(
      `${size} MiB passed: ${loaded} chars, load ${loadMs.toFixed(0)}ms, incremental P95 ${summary.p95Ms.toFixed(2)}ms`,
    );
  }

  if (pageErrors.length) throw pageErrors[0];
} finally {
  await browser.close();
  server.kill("SIGTERM");
}

async function exerciseDirection(page, deltaY, iterations, label) {
  const scroller = page.locator(".cm-scroller");
  const box = await scroller.boundingBox();
  if (!box) throw new Error("CodeMirror scroller was not visible");
  await page.evaluate((phase) => {
    window.__ZPHYR_MARK_PHASE__(phase);
  }, label);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.evaluate(() => window.__ZPHYR_SCROLL_TEST__.resetTransactions());
  const positions = [];
  const frameSnapshots = [];
  for (let index = 0; index < iterations; index += 1) {
    await page.mouse.wheel(0, deltaY);
    const frames = await page.evaluate(async () => {
      const snapshots = [];
      for (let frame = 0; frame < 4; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        snapshots.push(window.__ZPHYR_SCROLL_TEST__.snapshot());
      }
      return snapshots;
    });
    frameSnapshots.push(...frames);
    positions.push(...frames.map((snapshot) => snapshot.from));
  }
  for (let index = 1; index < positions.length; index += 1) {
    const monotonic = deltaY > 0
      ? positions[index] >= positions[index - 1]
      : positions[index] <= positions[index - 1];
    assert(monotonic, `${label} scroll moved the visible document anchor backwards`);
  }
  for (let index = 1; index < frameSnapshots.length; index += 1) {
    const previous = frameSnapshots[index - 1];
    const current = frameSnapshots[index];
    if (previous.from !== current.from || previous.top === null || current.top === null) continue;
    const visualDelta = current.top - previous.top;
    const stableDirection = deltaY > 0 ? visualDelta <= 2 : visualDelta >= -2;
    assert(stableDirection, `${label} content moved visually against the wheel by ${visualDelta}px`);
  }

  const snapshot = await page.evaluate(() => window.__ZPHYR_SCROLL_TEST__.snapshot());
  const before = await page.evaluate(
    (position) => window.__ZPHYR_SCROLL_TEST__.anchorTop(position),
    snapshot.from,
  );
  await page.waitForTimeout(900);
  const after = await page.evaluate(
    (position) => window.__ZPHYR_SCROLL_TEST__.anchorTop(position),
    snapshot.from,
  );
  if (before !== null && after !== null) {
    assert(Math.abs(after - before) <= 2, `${label} settled anchor drifted ${Math.abs(after - before)}px`);
  }
  const settled = await page.evaluate(() => window.__ZPHYR_SCROLL_TEST__.snapshot());
  assert(settled.transactions === 0, `${label} scroll dispatched ${settled.transactions} editor transactions`);
}

async function waitForServer() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Vite did not start:\n${serverOutput}`);
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

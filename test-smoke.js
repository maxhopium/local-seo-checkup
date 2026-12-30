/* Local SEO Checkup — Local Server + Real Worker + Headless Chrome Smoke Suite */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { chromium } = require("playwright-core");

const ROOT = __dirname;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png"
};

async function startLocalServer(workerModule) {
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url, "http://127.0.0.1");
    const originHeader = "http://127.0.0.1:" + server.address().port;

    if (reqUrl.pathname === "/api/check" || reqUrl.pathname === "/api/check/" || reqUrl.pathname === "/api/check/health") {
      try {
        const workerPath = reqUrl.pathname.replace(/^\/api\/check/, "") || "/";
        const webReq = new Request(originHeader + workerPath + reqUrl.search, {
          method: req.method,
          headers: req.headers
        });
        const webRes = await workerModule.handleCheckRequest(webReq, { ALLOWED_ORIGIN: originHeader }, fetch);
        res.statusCode = webRes.status;
        webRes.headers.forEach((v, k) => res.setHeader(k, v));
        const buf = Buffer.from(await webRes.arrayBuffer());
        res.end(buf);
      } catch (err) {
        res.statusCode = 500;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ ok: false, error: String(err) }));
      }
      return;
    }

    let relPath = reqUrl.pathname === "/" ? "/index.html" : reqUrl.pathname;
    relPath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
    const filePath = path.join(ROOT, relPath);
    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.statusCode = 200;
    res.setHeader("Content-Type", MIME[ext] || "application/octet-stream");
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  return { server, baseUrl: "http://127.0.0.1:" + port };
}

async function checkHorizontalScroll(page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
  }));
}

async function run() {
  const workerModule = await import("./worker.js");
  const { server, baseUrl } = await startLocalServer(workerModule);
  const workerUrl = baseUrl + "/api/check";
  const appUrl = baseUrl + "/?worker=" + encodeURIComponent(workerUrl);

  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu"]
  });

  const summary = {
    desktopForm: null,
    desktopLive2Site: null,
    mobileLive2Site: null,
    fallbackBlockedToPaste: null,
    fallbackPsi429: null,
    privacyPage: null,
    defaultMode: null
  };

  try {
    // -------------------------------------------------------------
    // 1. Desktop 1280x800: Clean Form + Real Live 2-Site Run (0 console errors)
    // -------------------------------------------------------------
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await desktopCtx.newPage();
    const desktopConsoleErrors = [];
    const desktopPageErrors = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") desktopConsoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => desktopPageErrors.push(String(err)));

    await page.goto(appUrl, { waitUntil: "networkidle" });
    const formScroll = await checkHorizontalScroll(page);
    await page.screenshot({ path: path.join(ROOT, "preview-desktop-form.png"), fullPage: true });
    summary.desktopForm = {
      viewport: "1280x800",
      overflowPx: formScroll.overflowPx,
      consoleErrors: desktopConsoleErrors.length,
      pageErrors: desktopPageErrors.length
    };
    assert.equal(formScroll.overflowPx, 0, "Desktop form must have 0 horizontal scroll");

    // Uncheck optional PSI for the primary clean live run (PSI 429 is tested in dedicated step 3)
    await page.uncheck("#includeSpeed");
    await page.fill("#yourUrl", "https://www.franklinbbq.com/");
    await page.fill("#compUrl", "https://www.terryblacksbbq.com/");
    await page.fill("#bizName", "Franklin Barbecue");
    await page.fill("#bizService", "barbecue");
    await page.fill("#bizCity", "Austin");
    await page.click("#runBtn");

    await page.waitForSelector("#resultsWrap:not(.hidden)", { timeout: 30000 });

    const manualHtmlText = await page.textContent("#manualChecklist");
    assert.ok(manualHtmlText.includes('"best barbecue in Austin"'), "Expected dynamic AI query in manual checklist");

    await page.click('#manualChecklist input[type="checkbox"]');
    const manualText = await page.textContent("#manualProgress");
    assert.equal(manualText.trim(), "1 of 5 checked");

    const desktopResultsScroll = await checkHorizontalScroll(page);
    await page.screenshot({ path: path.join(ROOT, "preview-desktop-results.png"), fullPage: true });

    const liveData = await page.evaluate(() => {
      const cards = Array.from(document.querySelectorAll("#scorecardGrid .score-box"));
      const yourScore = cards[0] ? cards[0].querySelector(".score-number")?.textContent?.trim() : null;
      const yourSub = cards[0] ? cards[0].querySelector(".score-sub")?.textContent?.trim() : null;
      const compScore = cards[1] ? cards[1].querySelector(".score-number")?.textContent?.trim() : null;
      const compSub = cards[1] ? cards[1].querySelector(".score-sub")?.textContent?.trim() : null;
      const rowCount = document.querySelectorAll("#compareContainer tbody tr").length;
      const fixes = Array.from(document.querySelectorAll("#fixList .fix-item")).map((el) => ({
        priority: el.querySelector(".pill")?.textContent?.trim(),
        title: el.querySelector(".fix-title")?.textContent?.trim()
      }));
      return { yourScore, yourSub, compScore, compSub, rowCount, fixCount: fixes.length, topFixes: fixes.slice(0, 3) };
    });

    assert.equal(desktopResultsScroll.overflowPx, 0, "Desktop results must have 0 horizontal scroll");
    assert.equal(desktopConsoleErrors.length, 0, "Desktop console errors: " + desktopConsoleErrors.join("; "));
    assert.equal(desktopPageErrors.length, 0, "Desktop page errors: " + desktopPageErrors.join("; "));
    assert.equal(liveData.rowCount, 15, "Expected all 15 checks in comparison table");

    summary.desktopLive2Site = {
      viewport: "1280x800",
      yourSite: "https://www.franklinbbq.com/",
      competitorSite: "https://www.terryblacksbbq.com/",
      yourScore: Number(liveData.yourScore),
      yourPoints: liveData.yourSub,
      competitorScore: Number(liveData.compScore),
      competitorPoints: liveData.compSub,
      checksRendered: liveData.rowCount,
      fixCount: liveData.fixCount,
      dynamicAiQueryVerified: '"best barbecue in Austin"',
      topFixes: liveData.topFixes,
      overflowPx: desktopResultsScroll.overflowPx,
      consoleErrors: desktopConsoleErrors.length,
      pageErrors: desktopPageErrors.length
    };
    await desktopCtx.close();

    // -------------------------------------------------------------
    // 2. Mobile 390x844: Clean Live 2-Site Run + Screenshot (0 overflow, 0 console errors)
    // -------------------------------------------------------------
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const mPage = await mobileCtx.newPage();
    const mobileConsoleErrors = [];
    const mobilePageErrors = [];
    mPage.on("console", (msg) => {
      if (msg.type() === "error") mobileConsoleErrors.push(msg.text());
    });
    mPage.on("pageerror", (err) => mobilePageErrors.push(String(err)));

    await mPage.goto(appUrl, { waitUntil: "networkidle" });
    await mPage.uncheck("#includeSpeed");
    await mPage.fill("#yourUrl", "https://www.franklinbbq.com/");
    await mPage.fill("#compUrl", "https://www.terryblacksbbq.com/");
    await mPage.fill("#bizName", "Franklin Barbecue");
    await mPage.fill("#bizService", "barbecue");
    await mPage.fill("#bizCity", "Austin");
    await mPage.click("#runBtn");
    await mPage.waitForSelector("#resultsWrap:not(.hidden)", { timeout: 30000 });

    const mobileScroll = await checkHorizontalScroll(mPage);
    await mPage.screenshot({ path: path.join(ROOT, "preview-mobile-results.png"), fullPage: true });

    assert.equal(mobileScroll.overflowPx, 0, "Mobile 390px results must have 0 horizontal scroll");
    assert.equal(mobileConsoleErrors.length, 0, "Mobile console errors: " + mobileConsoleErrors.join("; "));
    assert.equal(mobilePageErrors.length, 0, "Mobile page errors: " + mobilePageErrors.join("; "));

    summary.mobileLive2Site = {
      viewport: "390x844",
      overflowPx: mobileScroll.overflowPx,
      consoleErrors: mobileConsoleErrors.length,
      pageErrors: mobilePageErrors.length
    };

    const privRes = await mPage.goto(baseUrl + "/privacy.html", { waitUntil: "networkidle" });
    const privScroll = await checkHorizontalScroll(mPage);
    assert.equal(privRes.status(), 200);
    assert.equal(privScroll.overflowPx, 0);
    summary.privacyPage = { status: privRes.status(), overflowPx: privScroll.overflowPx };
    await mobileCtx.close();

    // -------------------------------------------------------------
    // 3. Fallback Proofs: (a) Simulated PSI HTTP 429 & (b) Unreadable URL -> Paste-HTML
    // -------------------------------------------------------------
    const fbCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const fbPage = await fbCtx.newPage();
    const fbPageErrors = [];
    fbPage.on("pageerror", (err) => fbPageErrors.push(String(err)));

    await fbPage.route("https://www.googleapis.com/pagespeedonline/v5/runPagespeed*", (route) => {
      route.fulfill({
        status: 429,
        contentType: "application/json",
        body: JSON.stringify({ error: { code: 429, message: "Quota exceeded" } })
      });
    });

    await fbPage.goto(appUrl, { waitUntil: "networkidle" });
    await fbPage.fill("#yourUrl", "https://www.franklinbbq.com/");
    await fbPage.click("#runBtn");
    await fbPage.waitForSelector("#resultsWrap:not(.hidden)", { timeout: 30000 });
    await fbPage.waitForFunction(() => {
      const box = document.getElementById("speedScoreBox");
      return box && box.textContent.includes("Speed check unavailable right now");
    }, { timeout: 15000 });

    const psiState = await fbPage.evaluate(() => ({
      speedText: document.getElementById("speedScoreBox")?.textContent?.replace(/\s+/g, " ").trim() || "",
      rows: document.querySelectorAll("#compareContainer tbody tr").length,
      score: Number(document.querySelector("#scorecardGrid .score-number")?.textContent?.trim())
    }));
    assert.ok(psiState.speedText.includes("Speed check unavailable right now"));
    assert.equal(psiState.rows, 15);
    assert.equal(fbPageErrors.length, 0);

    summary.fallbackPsi429 = {
      simulatedStatus: 429,
      renderedText: psiState.speedText,
      reportIntact: psiState.rows === 15 && Number.isFinite(psiState.score),
      pageErrors: fbPageErrors.length
    };

    // Unreadable / blocked URL -> Paste-HTML fallback
    await fbPage.fill("#yourUrl", "https://nonexistent-blocked-local-seo-test.invalid/");
    await fbPage.click("#runBtn");
    await fbPage.waitForSelector("#switchToPasteBtn", { timeout: 15000 });
    const blockedBannerText = (await fbPage.textContent("#statusBanner")).replace(/\s+/g, " ").trim();
    await fbPage.click("#switchToPasteBtn");

    const samplePastedHtml = [
      "<!doctype html><html><head>",
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      "<title>Acme Plumbing — Emergency Plumber in Austin, TX</title>",
      '<meta name="description" content="Licensed plumbers in Austin offering drain cleaning, water heater repair, and 24/7 emergency plumbing service.">',
      '<link rel="canonical" href="https://acmeplumbing.example/">',
      "</head><body>",
      '<nav><a href="/services/drain-cleaning">Drain Cleaning</a></nav>',
      "<h1>Austin Emergency Plumber &amp; Drain Cleaning</h1>",
      "<h2>Our Services</h2>",
      "<details><summary>Do you offer same-day plumbing?</summary><p>Yes.</p></details>",
      '<footer><p>Acme Plumbing • 200 Congress Avenue, Austin, TX 78701 • <a href="tel:+15125550100">(512) 555-0100</a></p></footer>',
      "</body></html>"
    ].join("");
    await fbPage.fill("#yourHtml", samplePastedHtml);
    await fbPage.fill("#bizName", "Acme Plumbing");
    await fbPage.fill("#bizService", "plumber");
    await fbPage.fill("#bizCity", "Austin");
    await fbPage.click("#runBtn");
    await fbPage.waitForFunction(() => {
      const note = document.getElementById("scoreModeNote");
      return note && note.textContent.includes("Paste-HTML mode");
    }, { timeout: 5000 });

    const pasteOutcome = await fbPage.evaluate(() => ({
      modeNote: document.getElementById("scoreModeNote")?.textContent?.trim(),
      score: Number(document.querySelector("#scorecardGrid .score-number")?.textContent?.trim()),
      skippedCount: Array.from(document.querySelectorAll("#compareContainer .pill-skipped")).length
    }));
    assert.equal(pasteOutcome.skippedCount, 3);
    assert.ok(pasteOutcome.score > 65);
    assert.equal(fbPageErrors.length, 0);

    summary.fallbackBlockedToPaste = {
      blockedBannerShown: true,
      bannerExcerpt: blockedBannerText.slice(0, 140),
      pasteModeNote: pasteOutcome.modeNote,
      pasteScore: pasteOutcome.score,
      networkChecksSkipped: pasteOutcome.skippedCount,
      pageErrors: fbPageErrors.length
    };
    await fbCtx.close();

    // -------------------------------------------------------------
    // 4. Default tab depends on whether a Worker is configured
    // -------------------------------------------------------------
    const defaultCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const defaultPage = await defaultCtx.newPage();
    const defaultErrors = [];
    defaultPage.on("console", (msg) => {
      if (msg.type() === "error") defaultErrors.push(msg.text());
    });
    defaultPage.on("pageerror", (err) => defaultErrors.push(String(err)));

    const indexSource = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    const defaultConfig = indexSource.match(/const DEFAULT_WORKER_URL\s*=\s*(["'])(.*?)\1\s*;/);
    assert.ok(defaultConfig, "DEFAULT_WORKER_URL configuration must be present");
    const configuredDefault = defaultConfig[2].replace(/\/+$/, "");

    async function readMode() {
      return defaultPage.evaluate(() => ({
        livePressed: document.getElementById("btnModeLive").getAttribute("aria-pressed"),
        pastePressed: document.getElementById("btnModePaste").getAttribute("aria-pressed"),
        liveHidden: document.getElementById("liveInputs").classList.contains("hidden"),
        pasteHidden: document.getElementById("pasteInputs").classList.contains("hidden")
      }));
    }
    function assertMode(actual, expected) {
      const live = expected === "live";
      assert.deepEqual(actual, {
        livePressed: String(live),
        pastePressed: String(!live),
        liveHidden: !live,
        pasteHidden: live
      });
    }

    const expectedWithoutParam = configuredDefault ? "live" : "paste";
    await defaultPage.goto(baseUrl + "/", { waitUntil: "networkidle" });
    assertMode(await readMode(), expectedWithoutParam);
    await defaultPage.click("#btnModeLive");
    assertMode(await readMode(), "live");

    await defaultPage.goto(appUrl, { waitUntil: "networkidle" });
    assertMode(await readMode(), "live");

    // Also verify the other DEFAULT_WORKER_URL setting without changing site files.
    const alternateDefault = configuredDefault ? "" : workerUrl;
    const alternateSource =
      indexSource.slice(0, defaultConfig.index) +
      "const DEFAULT_WORKER_URL = " + JSON.stringify(alternateDefault) + ";" +
      indexSource.slice(defaultConfig.index + defaultConfig[0].length);
    await defaultPage.route(baseUrl + "/", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: alternateSource })
    );
    await defaultPage.goto(baseUrl + "/", { waitUntil: "networkidle" });
    assertMode(await readMode(), configuredDefault ? "paste" : "live");
    await defaultPage.click("#btnModeLive");
    assertMode(await readMode(), "live");

    assert.equal(defaultErrors.length, 0, "Default tab errors: " + defaultErrors.join("; "));
    summary.defaultMode = {
      withoutParam: expectedWithoutParam,
      withWorkerParam: "live",
      alternateDefaultConfigVerified: true,
      liveUrlSelectable: true,
      errors: defaultErrors.length
    };
    await defaultCtx.close();

    console.log("ALL SMOKE TESTS PASSED");
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await browser.close();
    server.close();
  }
}

run().catch((err) => {
  console.error("SMOKE TEST FAILED:", err);
  process.exit(1);
});

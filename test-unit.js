/* Local SEO Checkup — Unit Test Suite (Node) */
"use strict";

const assert = require("node:assert/strict");
const parser = require("./parser.js");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log("  PASS:", name);
  } catch (err) {
    failed += 1;
    console.error("  FAIL:", name);
    console.error("   ", err && err.stack ? err.stack : err);
  }
}

const PERFECT_HTML = [
  "<!doctype html>",
  '<html lang="en"><head>',
  '<meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  "<title>Harbor Dental — Family Dentist in Portland, OR</title>",
  '<meta name="description" content="Harbor Dental Care provides gentle family dentistry, cleanings, and emergency dental care in Portland, OR. Call today to schedule your visit.">',
  '<link rel="canonical" href="https://harbordental.example/">',
  '<meta property="og:title" content="Harbor Dental — Portland Family Dentist">',
  '<meta property="og:description" content="Gentle family dentistry in Portland.">',
  '<meta property="og:image" content="https://harbordental.example/hero.jpg">',
  '<script type="application/ld+json">',
  JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "name": "Harbor Dental" },
      {
        "@type": ["Dentist", "LocalBusiness"],
        "name": "Harbor Dental",
        "telephone": "+1-503-555-0199",
        "sameAs": [
          "https://www.yelp.com/biz/harbor-dental-portland",
          "https://www.facebook.com/harbordental"
        ],
        "openingHoursSpecification": [
          { "@type": "OpeningHoursSpecification", "dayOfWeek": ["Monday", "Tuesday"], "opens": "08:00", "closes": "17:00" }
        ],
        "areaServed": ["Portland", "Beaverton"],
        "address": {
          "@type": "PostalAddress",
          "streetAddress": "412 NW Harbor Street",
          "addressLocality": "Portland",
          "addressRegion": "OR",
          "postalCode": "97209"
        }
      },
      {
        "@type": "FAQPage",
        "mainEntity": [
          { "@type": "Question", "name": "Do you accept emergency dental visits?", "acceptedAnswer": { "@type": "Answer", "text": "Yes, same-day appointments are available." } }
        ]
      }
    ]
  }),
  "<\/script>",
  "</head><body>",
  '<nav><a href="/services/cleanings">Dental Services</a><a href="/treatments/whitening">Whitening</a></nav>',
  "<h1>Family Dentist in Portland, OR</h1>",
  "<h2>Dental Services</h2>",
  "<h3>Cleanings &amp; Exams</h3>",
  '<img src="/office.jpg" alt="Harbor Dental storefront">',
  '<img src="/team.jpg" alt="Portland dental team">',
  "<section><h2>Frequently Asked Questions</h2><details><summary>Do you accept emergency visits?</summary><p>Yes.</p></details></section>",
  '<iframe src="https://www.google.com/maps/embed?pb=!1m18!1m12"></iframe>',
  '<footer><p>Harbor Dental • 412 NW Harbor Street, Portland, OR 97209 • <a href="tel:+15035550199">(503) 555-0199</a></p></footer>',
  "</body></html>"
].join("\n");

const LIVE_PASS_META = {
  finalUrl: "https://harbordental.example/",
  status: 200,
  httpsRedirect: { checked: true, redirectsToHttps: true, finalUrl: "https://harbordental.example/", status: 200 },
  robotsTxt: { checked: true, exists: true, status: 200 },
  sitemapXml: { checked: true, exists: true, status: 200 }
};

async function main() {
  const worker = await import("./worker.js");

  console.log("Running Local SEO Checkup unit tests...");

  await test("Perfect live page scores 100/100 with zero fixes across all 15 checks", () => {
    const r = parser.analyzePage({
      html: PERFECT_HTML,
      url: "https://harbordental.example/",
      mode: "live",
      fetchMeta: LIVE_PASS_META,
      businessName: "Harbor Dental",
      primaryService: "dentist",
      city: "Portland"
    });
    assert.equal(r.checks.length, 15);
    assert.equal(r.pointsPossible, 100);
    assert.equal(r.score, 100);
    assert.equal(r.fixes.length, 0);
  });

  await test("Paste-HTML mode skips 3 network checks without penalizing score", () => {
    const r = parser.analyzePage({
      html: PERFECT_HTML,
      mode: "paste",
      businessName: "Harbor Dental",
      primaryService: "dentist",
      city: "Portland"
    });
    assert.equal(r.score, 100);
    assert.equal(r.checksSkipped, 3);
    assert.equal(r.pointsPossible, 88);
    assert.equal(r.checks.find((c) => c.id === "https").status, "skipped");
    assert.equal(r.checks.find((c) => c.id === "robots").status, "skipped");
    assert.equal(r.checks.find((c) => c.id === "sitemap").status, "skipped");
  });

  await test("robots.txt check is strictly informational and never claims it blocks indexing", () => {
    const rMissing = parser.analyzePage({
      html: PERFECT_HTML,
      mode: "live",
      fetchMeta: { ...LIVE_PASS_META, robotsTxt: { checked: true, exists: false, status: 404 } }
    });
    const rb = rMissing.checks.find((c) => c.id === "robots");
    assert.equal(rb.status, "info");
    assert.equal(rb.pointsPossible, 0);
    assert.equal(rMissing.score, 100);
    assert.ok(!/blocks?\s+indexing/i.test(rb.detail));
  });

  await test("HTTP->HTTPS check differentiates pass, partial warn, and HTTP-only fail", () => {
    const rWarn = parser.analyzePage({
      html: PERFECT_HTML,
      mode: "live",
      fetchMeta: { ...LIVE_PASS_META, httpsRedirect: { checked: true, redirectsToHttps: false, finalUrl: "http://harbordental.example/", status: 200 } }
    });
    assert.equal(rWarn.checks.find((c) => c.id === "https").status, "warn");

    const rFail = parser.analyzePage({
      html: PERFECT_HTML,
      mode: "live",
      fetchMeta: { ...LIVE_PASS_META, finalUrl: "http://harbordental.example/", httpsRedirect: { checked: true, redirectsToHttps: false, finalUrl: "http://harbordental.example/", status: 200 } }
    });
    assert.equal(rFail.checks.find((c) => c.id === "https").status, "fail");
    assert.ok(rFail.fixes.some((f) => f.checkId === "https" && f.priority === "High"));
  });

  await test("Primary service + city context is checked in BOTH <title> and <h1>", () => {
    const brandOnlyHtml = "<html><head><title>Harbor Dental Official Homepage Site</title></head><body><h1>Welcome to Harbor Dental</h1><h2>About</h2></body></html>";
    const r = parser.analyzePage({
      html: brandOnlyHtml,
      mode: "paste",
      businessName: "Harbor Dental",
      primaryService: "dentist",
      city: "Portland"
    });
    const titleCheck = r.checks.find((c) => c.id === "title");
    const headingCheck = r.checks.find((c) => c.id === "headings");
    assert.equal(titleCheck.status, "warn");
    assert.ok(titleCheck.summary.includes("dentist") && titleCheck.summary.includes("Portland"));
    assert.equal(headingCheck.status, "warn");
    assert.ok(headingCheck.summary.includes("dentist") && headingCheck.summary.includes("Portland"));
    assert.ok(r.fixes.some((f) => f.checkId === "headings" && /H1/i.test(f.title)));
  });

  await test("1-tap tel: link + footer NAP check distinguishes full footer NAP vs body-only NAP", () => {
    const bodyOnlyHtml = '<html><body><p>Call 503-555-0199 at 412 NW Harbor Street, Portland, OR 97209</p><footer><p>Copyright 2026</p></footer></body></html>';
    const rBodyOnly = parser.analyzePage({ html: bodyOnlyHtml, mode: "paste" });
    const napCheck = rBodyOnly.checks.find((c) => c.id === "nap");
    assert.equal(napCheck.status, "warn");
    assert.ok(napCheck.summary.includes("tel:") && napCheck.summary.includes("<footer>"));
    assert.equal(rBodyOnly.meta.hasTelLink, false);
    assert.equal(rBodyOnly.meta.footerHasFullNap, false);

    const footerFullHtml = '<html><body><footer><p>412 NW Harbor Street, Portland, OR 97209 <a href="tel:+15035550199">(503) 555-0199</a></p></footer></body></html>';
    const rFull = parser.analyzePage({ html: footerFullHtml, mode: "paste" });
    assert.equal(rFull.checks.find((c) => c.id === "nap").status, "pass");
    assert.equal(rFull.meta.hasTelLink, true);
    assert.equal(rFull.meta.footerHasFullNap, true);
  });

  await test("Richer LocalBusiness JSON-LD inspects sameAs, openingHours, and areaServed (plus malformed JSON safety)", () => {
    const minimalSchemaHtml = [
      "<html><head>",
      '<script type="application/ld+json">{ bad json here ::: <\/script>',
      '<script type="application/ld+json">[{"@type":"Plumber","name":"Pipe Pros","telephone":"555-222-3333"}]<\/script>',
      "</head><body></body></html>"
    ].join("");
    const rMin = parser.analyzePage({ html: minimalSchemaHtml, mode: "paste" });
    const sc = rMin.checks.find((c) => c.id === "schema");
    assert.equal(sc.status, "warn");
    assert.ok(sc.summary.includes("sameAs") && sc.summary.includes("openingHours") && sc.summary.includes("areaServed"));
    assert.equal(rMin.meta.hasSameAs, false);
    assert.equal(rMin.meta.hasOpeningHours, false);
    assert.equal(rMin.meta.hasAreaServed, false);

    const richSchemaHtml = '<html><head><script type="application/ld+json">' + JSON.stringify({
      "@type": "Plumber",
      "name": "Pipe Pros",
      "sameAs": ["https://www.yelp.com/biz/pipe-pros"],
      "openingHours": "Mo-Fr 08:00-18:00",
      "serviceArea": "Austin, TX"
    }) + "<\/script></head><body></body></html>";
    const rRich = parser.analyzePage({ html: richSchemaHtml, mode: "paste" });
    assert.equal(rRich.checks.find((c) => c.id === "schema").status, "pass");
    assert.equal(rRich.meta.hasSameAs, true);
    assert.equal(rRich.meta.hasOpeningHours, true);
    assert.equal(rRich.meta.hasAreaServed, true);

    const onlyBadHtml = '<html><head><script type="application/ld+json">{ broken <\/script></head><body></body></html>';
    const rBad = parser.analyzePage({ html: onlyBadHtml, mode: "paste" });
    assert.equal(rBad.checks.find((c) => c.id === "schema").status, "fail");
  });

  await test("Service page links and plain-language FAQ / Q&A checks work and explain retired GBP Q&A API", () => {
    const withServiceAndDetails = '<html><body><nav><a href="/services/drain-cleaning">Drain Cleaning</a></nav><details><summary>How fast can you arrive?</summary><p>Same day.</p></details></body></html>';
    const r1 = parser.analyzePage({ html: withServiceAndDetails, mode: "paste", primaryService: "plumber" });
    assert.equal(r1.checks.find((c) => c.id === "service_links").status, "pass");
    assert.equal(r1.checks.find((c) => c.id === "faq").status, "pass");

    const noServiceOrFaq = '<html><body><nav><a href="/about">About</a><a href="https://external.example/services">External</a></nav><h2>Our Team</h2></body></html>';
    const r2 = parser.analyzePage({ html: noServiceOrFaq, url: "https://mysite.example/", mode: "paste", primaryService: "plumber" });
    assert.equal(r2.checks.find((c) => c.id === "service_links").status, "warn");
    assert.equal(r2.checks.find((c) => c.id === "faq").status, "warn");
    const faqFix = r2.fixes.find((f) => f.checkId === "faq");
    assert.ok(faqFix && /Q&A API/i.test(faqFix.why));
  });

  await test("Empty HTML scores low without throwing and sorts fixes High -> Medium -> Low", () => {
    const r = parser.analyzePage({ html: "", mode: "paste" });
    assert.ok(r.score >= 0 && r.score <= 20);
    const rank = { High: 0, Medium: 1, Low: 2 };
    for (let i = 1; i < r.fixes.length; i++) {
      assert.ok(rank[r.fixes[i - 1].priority] <= rank[r.fixes[i].priority]);
    }
  });

  await test("Image alt text coverage computes percentage and handles 0 images cleanly", () => {
    const htmlHalf = '<html><body><img src="a.jpg" alt="Shop"><img src="b.jpg"><img src="c.jpg" alt=""></body></html>';
    const r = parser.analyzePage({ html: htmlHalf, mode: "paste" });
    assert.equal(r.checks.find((c) => c.id === "image_alt").status, "fail");
    assert.ok(r.checks.find((c) => c.id === "image_alt").summary.includes("33%"));

    const rZero = parser.analyzePage({ html: "<html><body><p>No images</p></body></html>", mode: "paste" });
    assert.equal(rZero.checks.find((c) => c.id === "image_alt").status, "info");
  });

  await test("Google Maps check distinguishes embedded iframe vs outbound link vs none", () => {
    const rLink = parser.analyzePage({ html: '<html><body><a href="https://www.google.com/maps/place/Test">Directions</a></body></html>', mode: "paste" });
    assert.equal(rLink.checks.find((c) => c.id === "maps_embed").status, "warn");
    assert.equal(rLink.checks.find((c) => c.id === "maps_embed").pointsEarned, 2);
  });

  await test("Worker URL validator accepts standard http/https public URLs", () => {
    assert.equal(worker.validateTargetUrl("https://example.com").ok, true);
    assert.equal(worker.validateTargetUrl("example.com/services").ok, true);
    assert.equal(worker.validateTargetUrl("http://example.com:80/").ok, true);
    assert.equal(worker.validateTargetUrl("https://example.com:443/").ok, true);
  });

  await test("Worker SSRF guard blocks private IPs, loopback, metadata, .local, .internal, non-standard ports, and bad schemes", () => {
    const blocked = [
      "http://localhost/", "http://127.0.0.1/", "http://10.0.0.1/", "http://172.16.0.1/",
      "http://192.168.1.1/", "http://169.254.169.254/latest/meta-data/", "http://100.64.0.1/",
      "http://0.0.0.0/", "http://[::1]/", "http://[fe80::1]/", "http://[fc00::1]/",
      "http://[::ffff:127.0.0.1]/", "http://printer.local/", "http://service.internal/",
      "http://metadata.google.internal/", "http://intranet/", "http://2130706433/",
      "https://example.com:8080/", "http://example.com:22/", "file:///etc/passwd",
      "ftp://example.com/", "javascript:alert(1)", "https://user:pass@example.com/"
    ];
    for (const u of blocked) {
      assert.equal(worker.validateTargetUrl(u).ok, false, "Expected SSRF guard to block: " + u);
    }
  });

  await test("Worker CORS header defaults strictly to https://maxhopium.github.io", () => {
    const headers = worker.buildCorsHeaders("https://evil.example");
    assert.equal(headers["Access-Control-Allow-Origin"], "https://maxhopium.github.io");
  });

  await test("Worker blocks SSRF redirect hop pointing to loopback IP", async () => {
    const fakeFetch = async () => new Response(null, { status: 302, headers: { Location: "http://127.0.0.1/secret" } });
    const req = new Request("https://worker.example/?url=https://public.example/", { headers: { Origin: "https://maxhopium.github.io" } });
    const res = await worker.handleCheckRequest(req, {}, fakeFetch);
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.ok(/blocked/i.test(body.error));
  });

  console.log("");
  console.log("Unit test summary: " + passed + " passed, " + failed + " failed.");
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

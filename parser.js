/* Local SEO Checkup — Pure HTML Parser & Scoring Module (Browser + Node) */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.LocalSeoParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const LOCAL_SCHEMA_TYPES = new Set([
    "LocalBusiness",
    "Organization",
    "Corporation",
    "Store",
    "Restaurant",
    "FoodEstablishment",
    "Bakery",
    "BarOrPub",
    "CafeOrCoffeeShop",
    "Dentist",
    "Physician",
    "MedicalBusiness",
    "MedicalClinic",
    "Optician",
    "Pharmacy",
    "VeterinaryCare",
    "AutoRepair",
    "AutoDealer",
    "AutoWash",
    "BeautySalon",
    "HairSalon",
    "DaySpa",
    "HealthAndBeautyBusiness",
    "HealthClub",
    "ExerciseGym",
    "HomeAndConstructionBusiness",
    "Electrician",
    "GeneralContractor",
    "HVACBusiness",
    "HousePainter",
    "Locksmith",
    "MovingCompany",
    "Plumber",
    "RoofingContractor",
    "LegalService",
    "Attorney",
    "Notary",
    "AccountingService",
    "FinancialService",
    "InsuranceAgency",
    "RealEstateAgent",
    "LodgingBusiness",
    "Hotel",
    "Motel",
    "BedAndBreakfast",
    "ProfessionalService",
    "ChildCare",
    "DryCleaningOrLaundry",
    "Florist",
    "HardwareStore",
    "PetStore",
    "SelfStorage",
    "TravelAgency",
    "SportsActivityLocation",
    "EntertainmentBusiness"
  ]);

  const ENTITY_MAP = {
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&quot;": '"',
    "&#39;": "'",
    "&apos;": "'",
    "&nbsp;": " ",
    "&ndash;": "-",
    "&mdash;": "-",
    "&rsquo;": "'",
    "&lsquo;": "'",
    "&rdquo;": '"',
    "&ldquo;": '"'
  };

  function decodeEntities(str) {
    if (!str) return "";
    return String(str)
      .replace(/&#x([0-9a-f]{1,6});/gi, function (_, hex) {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      })
      .replace(/&#(\d{1,7});/g, function (_, dec) {
        const code = parseInt(dec, 10);
        return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      })
      .replace(/&[a-z]{2,10};/gi, function (m) {
        return ENTITY_MAP[m.toLowerCase()] || m;
      });
  }

  // Linear-time removal of script/style/noscript/comment blocks
  function stripNonVisibleBlocks(html) {
    let out = String(html || "");
    const pairs = [
      ["<!--", "-->"],
      ["<script", "<\/script>"],
      ["<style", "</style>"],
      ["<noscript", "</noscript>"],
      ["<svg", "</svg>"]
    ];
    for (const pair of pairs) {
      const open = pair[0];
      const close = pair[1];
      let lower = out.toLowerCase();
      let res = "";
      let pos = 0;
      while (pos < out.length) {
        const idx = lower.indexOf(open, pos);
        if (idx === -1) {
          res += out.slice(pos);
          break;
        }
        res += out.slice(pos, idx) + " ";
        const endIdx = lower.indexOf(close, idx + open.length);
        if (endIdx === -1) break;
        pos = endIdx + close.length;
      }
      out = res;
    }
    return out;
  }

  function stripTags(str) {
    if (!str) return "";
    const cleaned = stripNonVisibleBlocks(str);
    return decodeEntities(cleaned.replace(/<[^>]{0,2000}>/g, " "))
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseAttributes(tagStr) {
    const attrs = {};
    const firstSpace = tagStr.search(/\s/);
    if (firstSpace === -1) return attrs;
    const body = tagStr.slice(firstSpace, Math.min(tagStr.length, 4096));
    const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/g;
    let m;
    while ((m = re.exec(body)) !== null) {
      const key = m[1].toLowerCase();
      const val = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : m[4] !== undefined ? m[4] : "";
      attrs[key] = decodeEntities(val).trim();
    }
    return attrs;
  }

  function extractTags(html, tagName) {
    const re = new RegExp("<" + tagName + "(?:\\s[^>]*)?>", "gi");
    const out = [];
    let m;
    while ((m = re.exec(html)) !== null) {
      out.push({ raw: m[0], attrs: parseAttributes(m[0]) });
    }
    return out;
  }

  // Linear-time tag content extractor using indexOf instead of backtracking regexes
  function extractTagContents(html, tagName) {
    const out = [];
    const lower = html.toLowerCase();
    const openNeedle = "<" + tagName.toLowerCase();
    const closeNeedle = "</" + tagName.toLowerCase();
    let pos = 0;

    while (pos < html.length) {
      const start = lower.indexOf(openNeedle, pos);
      if (start === -1) break;
      const afterName = html[start + openNeedle.length] || "";
      if (afterName && !/[\s>\/]/.test(afterName)) {
        pos = start + openNeedle.length;
        continue;
      }
      const openEnd = html.indexOf(">", start + openNeedle.length);
      if (openEnd === -1) break;
      // Self-closing
      if (html[openEnd - 1] === "/") {
        pos = openEnd + 1;
        continue;
      }
      const closeStart = lower.indexOf(closeNeedle, openEnd + 1);
      if (closeStart === -1) break;
      const closeEnd = html.indexOf(">", closeStart + closeNeedle.length);
      if (closeEnd === -1) break;

      const openTag = html.slice(start, openEnd + 1);
      const innerHtml = html.slice(openEnd + 1, closeStart);
      out.push({
        attrs: parseAttributes(openTag),
        innerHtml,
        text: stripTags(innerHtml)
      });
      pos = closeEnd + 1;
    }
    return out;
  }

  function normalizeTextForMatch(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function textIncludesTerm(haystack, needle) {
    const normNeedle = normalizeTextForMatch(needle);
    if (!normNeedle) return true;
    const normHaystack = normalizeTextForMatch(haystack);
    if (normHaystack.includes(normNeedle)) return true;
    // Also allow plural/stem match for single-word services (e.g., "plumber" vs "plumbing" or "dentists")
    const words = normNeedle.split(" ").filter(function (w) { return w.length >= 3; });
    if (words.length > 0 && words.every(function (w) {
      const stem = w.length >= 5 ? w.slice(0, w.length - 1) : w;
      return normHaystack.includes(w) || normHaystack.includes(stem);
    })) {
      return true;
    }
    return false;
  }

  function extractJsonLdObjects(html) {
    const scripts = extractTagContents(html, "script");
    const parsedNodes = [];
    let blockCount = 0;
    let malformedCount = 0;

    function collect(node) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const item of node) collect(item);
        return;
      }
      if (Array.isArray(node["@graph"])) {
        for (const g of node["@graph"]) collect(g);
      }
      if (node["@type"]) {
        parsedNodes.push(node);
      }
      for (const key of ["mainEntity", "about", "publisher", "department", "subOrganization"]) {
        if (node[key] && typeof node[key] === "object") {
          collect(node[key]);
        }
      }
    }

    for (const s of scripts) {
      const type = (s.attrs.type || "").toLowerCase().split(";")[0].trim();
      if (type !== "application/ld+json") continue;
      blockCount += 1;
      const raw = (s.innerHtml || "").trim();
      if (!raw) {
        malformedCount += 1;
        continue;
      }
      try {
        const json = JSON.parse(raw);
        collect(json);
      } catch (_err) {
        try {
          const cleaned = raw
            .replace(/^\/\*<!\[CDATA\[\*\//i, "")
            .replace(/\/\*\]\]>\*\/$/i, "")
            .replace(/^<!\[CDATA\[/i, "")
            .replace(/\]\]>$/i, "")
            .trim();
          const json = JSON.parse(cleaned);
          collect(json);
        } catch (_err2) {
          malformedCount += 1;
        }
      }
    }

    return { blockCount, malformedCount, nodes: parsedNodes };
  }

  function getSchemaTypes(node) {
    const t = node && node["@type"];
    if (!t) return [];
    const list = Array.isArray(t) ? t : [t];
    return list
      .map(function (v) {
        return String(v || "").replace(/^https?:\/\/schema\.org\//i, "").trim();
      })
      .filter(Boolean);
  }

  function inspectLocalSchemaDetails(nodes) {
    const matchedTypes = [];
    let hasSameAs = false;
    const sameAsLinks = [];
    let hasOpeningHours = false;
    let hasAreaServed = false;
    let hasFaqSchema = false;

    for (const node of nodes) {
      const types = getSchemaTypes(node);
      if (types.includes("FAQPage")) hasFaqSchema = true;

      const isLocal = types.some(function (t) { return LOCAL_SCHEMA_TYPES.has(t); });
      if (!isLocal) continue;

      for (const t of types) {
        if (LOCAL_SCHEMA_TYPES.has(t) && !matchedTypes.includes(t)) {
          matchedTypes.push(t);
        }
      }

      if (node.sameAs) {
        const list = Array.isArray(node.sameAs) ? node.sameAs : [node.sameAs];
        for (const item of list) {
          if (typeof item === "string" && /^https?:\/\//i.test(item.trim())) {
            hasSameAs = true;
            if (!sameAsLinks.includes(item.trim())) sameAsLinks.push(item.trim());
          }
        }
      }

      if (
        (typeof node.openingHours === "string" && node.openingHours.trim().length > 0) ||
        (Array.isArray(node.openingHours) && node.openingHours.length > 0) ||
        (node.openingHoursSpecification &&
          ((Array.isArray(node.openingHoursSpecification) && node.openingHoursSpecification.length > 0) ||
            (typeof node.openingHoursSpecification === "object" && !Array.isArray(node.openingHoursSpecification))))
      ) {
        hasOpeningHours = true;
      }

      if (
        (typeof node.areaServed === "string" && node.areaServed.trim().length > 0) ||
        (Array.isArray(node.areaServed) && node.areaServed.length > 0) ||
        (node.areaServed && typeof node.areaServed === "object") ||
        (typeof node.serviceArea === "string" && node.serviceArea.trim().length > 0) ||
        (Array.isArray(node.serviceArea) && node.serviceArea.length > 0) ||
        (node.serviceArea && typeof node.serviceArea === "object")
      ) {
        hasAreaServed = true;
      }
    }

    return {
      matchedTypes,
      hasSameAs,
      sameAsCount: sameAsLinks.length,
      hasOpeningHours,
      hasAreaServed,
      hasFaqSchema
    };
  }

  function extractFooterHtml(html) {
    const footers = extractTagContents(html, "footer");
    if (footers.length > 0) {
      return footers.map(function (f) { return f.innerHtml; }).join("\n");
    }
    // Fallback: look for role="contentinfo"
    const m = /<([a-z0-9]+)\b[^>]*\brole\s*=\s*["']contentinfo["'][^>]*>([\s\S]{0,60000}?)<\/\1\s*>/i.exec(html);
    if (m) return m[2];
    return "";
  }

  function hasStreetOrCityState(text) {
    if (!text) return "";
    // Fast, bounded linear-time street address check
    const streetRe = /\b\d{1,6}\s+(?:[NESW]\.?\s+)?(?:[A-Za-z0-9'.-]+\s+){1,4}(?:Street|St\.?|Avenue|Ave\.?|Road|Rd\.?|Boulevard|Blvd\.?|Drive|Dr\.?|Lane|Ln\.?|Way|Court|Ct\.?|Place|Pl\.?|Parkway|Pkwy\.?|Highway|Hwy\.?|Circle|Cir\.?|Terrace|Ter\.?|Trail|Trl\.?|Plaza|Plz\.?)\b/i;
    const sm = text.match(streetRe);
    if (sm) return sm[0];
    const cszRe = /\b[A-Z][a-zA-Z.'-]{1,20}(?:\s+[A-Z][a-zA-Z.'-]{1,20}){0,2},\s*[A-Z]{2}\s+\d{5}(?:-\d{4})?\b/;
    const cm = text.match(cszRe);
    if (cm) return cm[0];
    return "";
  }

  function detectPhoneAndAddress(html, visibleText, schemaNodes) {
    const links = extractTags(html, "a");
    const telLinks = [];
    for (const a of links) {
      if (a.attrs.href && /^tel:/i.test(a.attrs.href)) {
        const cleaned = a.attrs.href.replace(/^tel:/i, "").trim();
        if (cleaned) telLinks.push(cleaned);
      }
    }

    const phoneRegex = /(?:\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]\d{3}[-.\s]\d{4}\b/g;
    const textPhones = Array.from(new Set(visibleText.match(phoneRegex) || []));

    const schemaPhones = [];
    const schemaAddresses = [];
    for (const node of schemaNodes) {
      if (node.telephone) {
        const list = Array.isArray(node.telephone) ? node.telephone : [node.telephone];
        for (const p of list) {
          if (typeof p === "string" && p.trim()) schemaPhones.push(p.trim());
        }
      }
      if (node.address) {
        const addrs = Array.isArray(node.address) ? node.address : [node.address];
        for (const addr of addrs) {
          if (typeof addr === "string" && addr.trim()) {
            schemaAddresses.push(addr.trim());
          } else if (addr && typeof addr === "object") {
            const parts = [
              addr.streetAddress,
              addr.addressLocality,
              addr.addressRegion,
              addr.postalCode
            ].filter(Boolean);
            if (parts.length >= 2) schemaAddresses.push(parts.join(", "));
          }
        }
      }
    }

    const visibleAddress = hasStreetOrCityState(visibleText);
    const hasAddressTag = /<address\b/i.test(html);

    // Footer NAP inspection
    const footerHtml = extractFooterHtml(html);
    const hasFooterTag = footerHtml.length > 0;
    let footerHasPhone = false;
    let footerHasTelLink = false;
    let footerHasAddress = false;
    if (hasFooterTag) {
      const footerText = stripTags(footerHtml);
      const footerLinks = extractTags(footerHtml, "a");
      footerHasTelLink = footerLinks.some(function (a) { return a.attrs.href && /^tel:/i.test(a.attrs.href); });
      footerHasPhone = footerHasTelLink || phoneRegex.test(footerText);
      footerHasAddress = Boolean(hasStreetOrCityState(footerText) || /<address\b/i.test(footerHtml));
    }

    const hasPhone = telLinks.length > 0 || textPhones.length > 0 || schemaPhones.length > 0;
    const hasAddress = Boolean(visibleAddress || schemaAddresses.length > 0 || hasAddressTag);

    return {
      hasPhone,
      hasTelLink: telLinks.length > 0,
      telLinks: telLinks.slice(0, 3),
      textPhones: textPhones.slice(0, 3),
      schemaPhones: schemaPhones.slice(0, 3),
      hasAddress,
      addressSample: visibleAddress || schemaAddresses[0] || "",
      hasFooterTag,
      footerHasPhone,
      footerHasTelLink,
      footerHasAddress,
      footerHasFullNap: footerHasPhone && footerHasAddress
    };
  }

  function detectServiceLinksAndFaq(html, pageUrl, primaryService, hasFaqSchema) {
    let pageHost = "";
    if (pageUrl) {
      try {
        pageHost = new URL(pageUrl).hostname.replace(/^www\./i, "").toLowerCase();
      } catch (_e) {
        pageHost = "";
      }
    }

    const anchors = extractTagContents(html, "a");
    const serviceKeywords = [
      "service", "services", "what-we-do", "what we do", "treatments", "procedures",
      "specialties", "solutions", "repairs", "repair", "installation", "cleaning",
      "menu", "catering", "packages", "pricing", "our-work", "areas-we-serve", "locations"
    ];
    const normPrimary = normalizeTextForMatch(primaryService);

    const matchedServiceLinks = [];
    for (const a of anchors) {
      const href = (a.attrs.href || "").trim();
      if (!href || href === "#" || /^(mailto:|tel:|javascript:)/i.test(href)) continue;

      let isInternal = false;
      let pathPart = "";
      if (href.startsWith("/") && !href.startsWith("//")) {
        isInternal = true;
        pathPart = href.toLowerCase();
      } else if (/^https?:\/\//i.test(href)) {
        try {
          const parsed = new URL(href);
          const h = parsed.hostname.replace(/^www\./i, "").toLowerCase();
          if (pageHost && h === pageHost) {
            isInternal = true;
            pathPart = parsed.pathname.toLowerCase();
          }
        } catch (_e) {
          continue;
        }
      } else if (!href.includes("://") && !href.startsWith("#")) {
        isInternal = true;
        pathPart = "/" + href.toLowerCase();
      }

      if (!isInternal || pathPart === "/" || pathPart === "") continue;

      const textLower = normalizeTextForMatch(a.text);
      const pathNorm = pathPart.replace(/[-_/]+/g, " ");
      const matchesDefault = serviceKeywords.some(function (kw) {
        return pathPart.includes(kw) || textLower.includes(kw);
      });
      const matchesPrimary = Boolean(
        normPrimary && (textIncludesTerm(textLower, normPrimary) || textIncludesTerm(pathNorm, normPrimary))
      );

      if (matchesDefault || matchesPrimary) {
        if (!matchedServiceLinks.includes(href)) {
          matchedServiceLinks.push(href);
        }
      }
    }

    // Plain-language FAQ / Q&A detection
    const detailsCount = extractTags(html, "details").length;
    const summaryCount = extractTags(html, "summary").length;
    const hasDetailsAccordion = detailsCount > 0 && summaryCount > 0;

    const headings = []
      .concat(extractTagContents(html, "h2"))
      .concat(extractTagContents(html, "h3"))
      .concat(extractTagContents(html, "h4"));
    let hasFaqHeading = false;
    let questionHeadingCount = 0;
    for (const h of headings) {
      const t = h.text.trim();
      if (/\b(faq|faqs|frequently asked questions|common questions|questions\s*&\s*answers|q\s*&\s*a)\b/i.test(t)) {
        hasFaqHeading = true;
      }
      if (t.endsWith("?") && t.length >= 15) {
        questionHeadingCount += 1;
      }
    }
    const hasFaqLink = anchors.some(function (a) {
      const href = (a.attrs.href || "").toLowerCase();
      const txt = a.text.toLowerCase();
      return href.includes("faq") || /\bfaq\b|frequently asked/i.test(txt);
    });

    const hasFaq = Boolean(hasFaqSchema || hasDetailsAccordion || hasFaqHeading || questionHeadingCount >= 2 || hasFaqLink);
    const faqSignals = [];
    if (hasFaqSchema) faqSignals.push("FAQPage schema");
    if (hasDetailsAccordion) faqSignals.push("<details>/<summary> accordion");
    if (hasFaqHeading) faqSignals.push("FAQ heading");
    if (questionHeadingCount >= 2) faqSignals.push(questionHeadingCount + " question headings");
    if (hasFaqLink && faqSignals.length === 0) faqSignals.push("FAQ page link");

    return {
      hasServiceLinks: matchedServiceLinks.length > 0,
      serviceLinkCount: matchedServiceLinks.length,
      serviceLinkSamples: matchedServiceLinks.slice(0, 3),
      hasFaq,
      faqSignals
    };
  }

  function detectGoogleMapsEmbed(html) {
    const iframes = extractTags(html, "iframe");
    for (const f of iframes) {
      const src = (f.attrs.src || f.attrs["data-src"] || "").toLowerCase();
      if (
        src.includes("google.com/maps/embed") ||
        src.includes("maps.google.com/maps") ||
        src.includes("google.com/maps?")
      ) {
        return { found: true, type: "iframe", src: f.attrs.src || f.attrs["data-src"] || "" };
      }
    }
    const links = extractTags(html, "a");
    for (const a of links) {
      const href = (a.attrs.href || "").toLowerCase();
      if (
        href.includes("google.com/maps") ||
        href.includes("maps.google.com") ||
        href.includes("g.page/") ||
        href.includes("maps.app.goo.gl/")
      ) {
        return { found: false, hasMapLink: true, href: a.attrs.href || "" };
      }
    }
    return { found: false, hasMapLink: false };
  }

  function analyzePage(input) {
    const opts = input || {};
    const html = typeof opts.html === "string" ? opts.html : "";
    const mode = opts.mode || (opts.fetchMeta ? "live" : "paste");
    const fetchMeta = opts.fetchMeta || null;
    const pageUrl = opts.url || (fetchMeta && fetchMeta.finalUrl) || "";
    const businessName = (opts.businessName || "").trim();
    const primaryService = (opts.primaryService || "").trim();
    const city = (opts.city || "").trim();

    const visibleText = stripTags(html);
    const checks = [];
    const fixes = [];

    function addCheck(check) {
      checks.push(check);
    }

    function addFix(priority, title, why, action, checkId) {
      fixes.push({ priority, title, why, action, checkId });
    }

    // 1. HTTP -> HTTPS redirect (network check — skipped in paste mode)
    if (fetchMeta && fetchMeta.httpsRedirect && fetchMeta.httpsRedirect.checked) {
      const hr = fetchMeta.httpsRedirect;
      const isHttpsFinal = typeof fetchMeta.finalUrl === "string" && /^https:\/\//i.test(fetchMeta.finalUrl);
      if (hr.redirectsToHttps && isHttpsFinal) {
        addCheck({
          id: "https",
          label: "HTTPS Redirect",
          status: "pass",
          ran: true,
          pointsEarned: 8,
          pointsPossible: 8,
          summary: "Redirects cleanly to HTTPS",
          detail: "Both HTTP and HTTPS visitors land on the secure HTTPS version of your site."
        });
      } else if (isHttpsFinal) {
        addCheck({
          id: "https",
          label: "HTTPS Redirect",
          status: "warn",
          ran: true,
          pointsEarned: 5,
          pointsPossible: 8,
          summary: "HTTPS works, but HTTP did not redirect",
          detail: "Your site loads over HTTPS, but typing http:// did not automatically forward to https://."
        });
        addFix(
          "Medium",
          "Force HTTP visitors to HTTPS automatically",
          "Visitors or old directory links using http:// may see a browser warning or split your search signals.",
          "Enable 'Always Use HTTPS' or automatic HTTPS redirect in your web host, CDN, or Cloudflare settings.",
          "https"
        );
      } else {
        addCheck({
          id: "https",
          label: "HTTPS Redirect",
          status: "fail",
          ran: true,
          pointsEarned: 0,
          pointsPossible: 8,
          summary: "Not served over HTTPS",
          detail: "The page did not land on an https:// address."
        });
        addFix(
          "High",
          "Turn on HTTPS (SSL certificate) for your website",
          "Browsers label plain HTTP sites as 'Not Secure', which hurts customer trust and local search rankings.",
          "Enable a free SSL certificate (such as Let's Encrypt) through your hosting provider and redirect all http:// traffic to https://.",
          "https"
        );
      }
    } else {
      addCheck({
        id: "https",
        label: "HTTPS Redirect",
        status: "skipped",
        ran: false,
        pointsEarned: 0,
        pointsPossible: 0,
        summary: "Skipped in Paste-HTML mode",
        detail: "Paste-HTML mode cannot test live server redirects, so this check is excluded from your score."
      });
    }

    // 2. robots.txt presence (informational only — never claims it blocks indexing)
    if (fetchMeta && fetchMeta.robotsTxt && fetchMeta.robotsTxt.checked) {
      const rb = fetchMeta.robotsTxt;
      addCheck({
        id: "robots",
        label: "robots.txt File",
        status: "info",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 0,
        summary: rb.exists ? "Found at /robots.txt (info)" : "Not found at /robots.txt (info)",
        detail: rb.exists
          ? "Informational note: /robots.txt is present. A robots.txt file guides crawler traffic and can point to your sitemap; it does not control whether a page is indexed."
          : "Informational note: No /robots.txt file was found. Search engines still crawl your site normally without one, though adding a simple robots.txt that lists your sitemap URL is a helpful convention."
      });
    } else {
      addCheck({
        id: "robots",
        label: "robots.txt File",
        status: "skipped",
        ran: false,
        pointsEarned: 0,
        pointsPossible: 0,
        summary: "Skipped in Paste-HTML mode",
        detail: "Live fetch is needed to check /robots.txt. Excluded from score."
      });
    }

    // 3. sitemap.xml presence (network check — skipped in paste mode)
    if (fetchMeta && fetchMeta.sitemapXml && fetchMeta.sitemapXml.checked) {
      const sm = fetchMeta.sitemapXml;
      if (sm.exists) {
        addCheck({
          id: "sitemap",
          label: "XML Sitemap",
          status: "pass",
          ran: true,
          pointsEarned: 4,
          pointsPossible: 4,
          summary: "Found at /sitemap.xml",
          detail: "A sitemap file responded at /sitemap.xml, helping search engines discover your service and location pages."
        });
      } else {
        addCheck({
          id: "sitemap",
          label: "XML Sitemap",
          status: "warn",
          ran: true,
          pointsEarned: 0,
          pointsPossible: 4,
          summary: "Not found at /sitemap.xml",
          detail: "No sitemap responded at /sitemap.xml (some sites use a custom path like /sitemap_index.xml)."
        });
        addFix(
          "Low",
          "Publish an XML sitemap at /sitemap.xml",
          "A sitemap makes it easier for Google to find all of your service and city pages quickly.",
          "Enable XML sitemaps in your CMS or SEO plugin and submit the sitemap URL in Google Search Console.",
          "sitemap"
        );
      }
    } else {
      addCheck({
        id: "sitemap",
        label: "XML Sitemap",
        status: "skipped",
        ran: false,
        pointsEarned: 0,
        pointsPossible: 0,
        summary: "Skipped in Paste-HTML mode",
        detail: "Paste-HTML mode cannot fetch /sitemap.xml, so this check is excluded from your score."
      });
    }

    // 4. <title> tag & optional service / city / business name context
    const titles = extractTagContents(html, "title");
    const titleText = titles.length > 0 ? titles[0].text : "";
    const titleLen = titleText.length;
    const missingTitleTerms = [];
    if (primaryService && !textIncludesTerm(titleText, primaryService)) {
      missingTitleTerms.push("service (" + primaryService + ")");
    }
    if (city && !textIncludesTerm(titleText, city)) {
      missingTitleTerms.push("city (" + city + ")");
    }
    if (businessName && !textIncludesTerm(titleText, businessName)) {
      missingTitleTerms.push("business name (" + businessName + ")");
    }

    if (!titleText) {
      addCheck({
        id: "title",
        label: "Page Title",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 12,
        summary: "Missing <title> tag",
        detail: "No page title was found in the HTML head."
      });
      addFix(
        "High",
        "Add a clear <title> tag with your primary service and city",
        "The page title is the headline people see in Google search results and one of the strongest local relevance signals.",
        "Add a 40–60 character <title> such as 'Primary Service in Your City | Business Name'.",
        "title"
      );
    } else if (titleLen >= 30 && titleLen <= 65 && missingTitleTerms.length === 0) {
      addCheck({
        id: "title",
        label: "Page Title",
        status: "pass",
        ran: true,
        pointsEarned: 12,
        pointsPossible: 12,
        summary: titleLen + " characters — good length" + (primaryService || city ? " & local context matched" : ""),
        detail: '"' + titleText + '"'
      });
    } else {
      const reasons = [];
      let pts = 9;
      if (titleLen < 30) {
        reasons.push("short (" + titleLen + " chars; aim for 30–60)");
        pts -= 2;
      } else if (titleLen > 65) {
        reasons.push("long (" + titleLen + " chars; may get cut off in Google results)");
        pts -= 2;
      }
      if (missingTitleTerms.length > 0) {
        reasons.push("missing " + missingTitleTerms.join(", "));
        pts -= 3;
      }
      addCheck({
        id: "title",
        label: "Page Title",
        status: "warn",
        ran: true,
        pointsEarned: Math.max(4, pts),
        pointsPossible: 12,
        summary: titleLen + " chars (" + reasons.join("; ") + ")",
        detail: '"' + titleText + '"'
      });
      addFix(
        missingTitleTerms.length > 0 ? "High" : "Medium",
        "Put your primary service and city in your page title",
        "Your current title (" + titleLen + " chars) is " + reasons.join(" and ") + ". Brand-only titles miss local searchers looking for your service.",
        "Rewrite the <title> to 40–60 characters with your main service and city first, followed by your business name.",
        "title"
      );
    }

    // 5. Meta description
    const metas = extractTags(html, "meta");
    let metaDesc = "";
    let viewportContent = "";
    const ogTags = {};
    for (const m of metas) {
      const name = (m.attrs.name || "").toLowerCase();
      const prop = (m.attrs.property || "").toLowerCase();
      const content = m.attrs.content || "";
      if (name === "description" && !metaDesc) metaDesc = content;
      if (name === "viewport" && !viewportContent) viewportContent = content;
      if (prop.startsWith("og:") && content) ogTags[prop] = content;
      if (name.startsWith("og:") && content && !ogTags[name]) ogTags[name] = content;
    }

    const descLen = metaDesc.length;
    if (!metaDesc) {
      addCheck({
        id: "meta_description",
        label: "Meta Description",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 7,
        summary: "Missing meta description",
        detail: "No <meta name=\"description\"> tag was found."
      });
      addFix(
        "Medium",
        "Write a plain-English meta description (120–155 characters)",
        "Without a meta description, Google pulls random text from your page, which can lower clicks from search results.",
        "Add a 120–155 character <meta name=\"description\"> summarizing what you do, where you serve, and how to contact you.",
        "meta_description"
      );
    } else if (descLen >= 110 && descLen <= 165) {
      addCheck({
        id: "meta_description",
        label: "Meta Description",
        status: "pass",
        ran: true,
        pointsEarned: 7,
        pointsPossible: 7,
        summary: descLen + " characters — ideal range",
        detail: '"' + metaDesc + '"'
      });
    } else {
      const issue = descLen < 110 ? "short (" + descLen + " chars; aim for 110–160)" : "long (" + descLen + " chars; may truncate)";
      addCheck({
        id: "meta_description",
        label: "Meta Description",
        status: "warn",
        ran: true,
        pointsEarned: 4,
        pointsPossible: 7,
        summary: issue,
        detail: '"' + metaDesc + '"'
      });
      addFix(
        "Low",
        "Adjust your meta description length to 120–155 characters",
        "Your meta description is currently " + issue + ".",
        "Edit the description so your main service, city, and call to action fit cleanly in search snippets.",
        "meta_description"
      );
    }

    // 6. H1 count, heading outline (H2/H3), & service/city context in H1
    const h1s = extractTagContents(html, "h1").filter(function (h) { return h.text.length > 0; });
    const h2s = extractTagContents(html, "h2").filter(function (h) { return h.text.length > 0; });
    const h3s = extractTagContents(html, "h3").filter(function (h) { return h.text.length > 0; });
    const mainH1 = h1s.length > 0 ? h1s[0].text : "";
    const missingH1Context = [];
    if (mainH1 && primaryService && !textIncludesTerm(mainH1, primaryService)) {
      missingH1Context.push("service (" + primaryService + ")");
    }
    if (mainH1 && city && !textIncludesTerm(mainH1, city)) {
      missingH1Context.push("city (" + city + ")");
    }

    if (h1s.length === 1 && h2s.length >= 1 && missingH1Context.length === 0) {
      addCheck({
        id: "headings",
        label: "Headings (H1–H3)",
        status: "pass",
        ran: true,
        pointsEarned: 10,
        pointsPossible: 10,
        summary: "1 H1, " + h2s.length + " H2, " + h3s.length + " H3" + (primaryService || city ? " — local context in H1" : ""),
        detail: 'Main H1: "' + mainH1.slice(0, 120) + '"'
      });
    } else if (h1s.length === 1) {
      const notes = [];
      let pts = 8;
      if (h2s.length === 0) {
        notes.push("no H2 subheadings");
        pts -= 2;
      }
      if (missingH1Context.length > 0) {
        notes.push("H1 missing " + missingH1Context.join(" and "));
        pts -= 2;
      }
      addCheck({
        id: "headings",
        label: "Headings (H1–H3)",
        status: "warn",
        ran: true,
        pointsEarned: Math.max(4, pts),
        pointsPossible: 10,
        summary: "1 H1, " + h2s.length + " H2 (" + notes.join("; ") + ")",
        detail: 'Main H1: "' + mainH1.slice(0, 120) + '"'
      });
      if (missingH1Context.length > 0) {
        addFix(
          "Medium",
          "Include your primary service and city in your main H1 headline",
          "Your H1 ('" + mainH1.slice(0, 70) + "') is missing " + missingH1Context.join(" and ") + ". Visitors and search engines scan the H1 first to confirm what you do and where.",
          "Update your top <h1> so it names your core service and city directly (not just your brand name or a vague slogan).",
          "headings"
        );
      } else {
        addFix(
          "Low",
          "Add H2 subheadings for your services and service areas",
          "Your page has a main H1, but no H2 subheadings to organize sections for readers and search engines.",
          "Break your page into clear H2 sections (for example: Services, Areas We Serve, Why Choose Us, Contact).",
          "headings"
        );
      }
    } else if (h1s.length > 1) {
      addCheck({
        id: "headings",
        label: "Headings (H1–H3)",
        status: "warn",
        ran: true,
        pointsEarned: 5,
        pointsPossible: 10,
        summary: h1s.length + " H1 tags found (aim for 1); " + h2s.length + " H2, " + h3s.length + " H3",
        detail: 'First H1: "' + mainH1.slice(0, 100) + '"'
      });
      addFix(
        "Medium",
        "Use one clear H1 heading at the top of the page",
        "Found " + h1s.length + " H1 tags. Using a single main H1 clarifies the primary topic of the page.",
        "Keep one H1 for your main headline (service + city) and change secondary H1s to H2.",
        "headings"
      );
    } else {
      addCheck({
        id: "headings",
        label: "Headings (H1–H3)",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 10,
        summary: "No H1 heading found (" + h2s.length + " H2, " + h3s.length + " H3)",
        detail: "No visible <h1> tag was detected on the page."
      });
      addFix(
        "High",
        "Add a single <h1> headline stating your primary service and city",
        "A missing H1 makes it harder for visitors and search engines to tell what the page is about at a glance.",
        "Add one prominent <h1> near the top of the page that names your core service and city.",
        "headings"
      );
    }

    // 7. Canonical tag
    const linkTags = extractTags(html, "link");
    let canonicalHref = "";
    for (const l of linkTags) {
      const rel = (l.attrs.rel || "").toLowerCase().split(/\s+/);
      if (rel.includes("canonical") && l.attrs.href) {
        canonicalHref = l.attrs.href;
        break;
      }
    }
    if (canonicalHref) {
      addCheck({
        id: "canonical",
        label: "Canonical Tag",
        status: "pass",
        ran: true,
        pointsEarned: 5,
        pointsPossible: 5,
        summary: "Present",
        detail: canonicalHref
      });
    } else {
      addCheck({
        id: "canonical",
        label: "Canonical Tag",
        status: "warn",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 5,
        summary: "Missing canonical tag",
        detail: "No <link rel=\"canonical\"> tag was found."
      });
      addFix(
        "Low",
        "Add a self-referencing canonical tag",
        "A canonical tag tells Google which version of your URL (www vs non-www, with or without tracking params) is the main one.",
        "Add <link rel=\"canonical\" href=\"https://yourdomain.com/\"> inside your page <head>.",
        "canonical"
      );
    }

    // 8. Mobile viewport meta tag
    const hasResponsiveViewport =
      Boolean(viewportContent) && /width\s*=\s*device-width/i.test(viewportContent);
    if (hasResponsiveViewport) {
      addCheck({
        id: "viewport",
        label: "Mobile Viewport",
        status: "pass",
        ran: true,
        pointsEarned: 7,
        pointsPossible: 7,
        summary: "Mobile-friendly viewport set",
        detail: viewportContent
      });
    } else if (viewportContent) {
      addCheck({
        id: "viewport",
        label: "Mobile Viewport",
        status: "warn",
        ran: true,
        pointsEarned: 3,
        pointsPossible: 7,
        summary: "Viewport tag missing width=device-width",
        detail: viewportContent
      });
      addFix(
        "Medium",
        "Update your viewport meta tag for phones",
        "Most local searches happen on phones; without width=device-width, pages often render zoomed out.",
        "Set <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> in your <head>.",
        "viewport"
      );
    } else {
      addCheck({
        id: "viewport",
        label: "Mobile Viewport",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 7,
        summary: "Missing viewport meta tag",
        detail: "No <meta name=\"viewport\"> tag was found."
      });
      addFix(
        "High",
        "Add a mobile viewport meta tag",
        "Most local customers search on their phone. Without a viewport tag, your site can look tiny and hard to tap.",
        "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> inside <head>.",
        "viewport"
      );
    }

    // 9. Open Graph tags
    const requiredOg = ["og:title", "og:description", "og:image"];
    const presentOg = requiredOg.filter(function (k) { return Boolean(ogTags[k]); });
    const missingOg = requiredOg.filter(function (k) { return !ogTags[k]; });
    if (presentOg.length === 3) {
      addCheck({
        id: "open_graph",
        label: "Social Share Tags (OG)",
        status: "pass",
        ran: true,
        pointsEarned: 4,
        pointsPossible: 4,
        summary: "All 3 core Open Graph tags set",
        detail: "Found og:title, og:description, and og:image."
      });
    } else if (presentOg.length > 0) {
      addCheck({
        id: "open_graph",
        label: "Social Share Tags (OG)",
        status: "warn",
        ran: true,
        pointsEarned: 2,
        pointsPossible: 4,
        summary: presentOg.length + "/3 set (missing " + missingOg.join(", ") + ")",
        detail: "Present: " + presentOg.join(", ")
      });
      addFix(
        "Low",
        "Complete your Open Graph social share tags",
        "Missing " + missingOg.join(", ") + " can make links to your site look bare when shared in texts or local Facebook groups.",
        "Add " + missingOg.join(", ") + " meta tags in your <head> with a clean photo of your business or storefront.",
        "open_graph"
      );
    } else {
      addCheck({
        id: "open_graph",
        label: "Social Share Tags (OG)",
        status: "warn",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 4,
        summary: "No Open Graph tags found",
        detail: "Missing og:title, og:description, and og:image."
      });
      addFix(
        "Low",
        "Add Open Graph tags for nicer link previews",
        "When customers share your site by text or social media, Open Graph tags control the headline and preview image.",
        "Add og:title, og:description, and og:image meta tags to your <head>.",
        "open_graph"
      );
    }

    // 10. Image alt text coverage
    const imgs = extractTags(html, "img");
    const totalImgs = imgs.length;
    const imgsWithAlt = imgs.filter(function (img) {
      return typeof img.attrs.alt === "string" && img.attrs.alt.trim().length > 0;
    }).length;
    const altPct = totalImgs > 0 ? Math.round((imgsWithAlt / totalImgs) * 100) : 100;

    if (totalImgs === 0) {
      addCheck({
        id: "image_alt",
        label: "Image Alt Text",
        status: "info",
        ran: true,
        pointsEarned: 5,
        pointsPossible: 5,
        summary: "No <img> tags found on page",
        detail: "No standard HTML images were detected (some sites load images via CSS or JavaScript)."
      });
    } else if (altPct >= 85) {
      addCheck({
        id: "image_alt",
        label: "Image Alt Text",
        status: "pass",
        ran: true,
        pointsEarned: 5,
        pointsPossible: 5,
        summary: altPct + "% covered (" + imgsWithAlt + "/" + totalImgs + " images)",
        detail: "Most images include descriptive alt text for accessibility and image search."
      });
    } else if (altPct >= 50) {
      addCheck({
        id: "image_alt",
        label: "Image Alt Text",
        status: "warn",
        ran: true,
        pointsEarned: 3,
        pointsPossible: 5,
        summary: altPct + "% covered (" + imgsWithAlt + "/" + totalImgs + " images)",
        detail: (totalImgs - imgsWithAlt) + " image(s) are missing descriptive alt text."
      });
      addFix(
        "Low",
        "Add descriptive alt text to remaining images",
        (totalImgs - imgsWithAlt) + " of " + totalImgs + " images have blank or missing alt text.",
        "Describe what each real photo shows (e.g., 'Exterior of Main Street Bakery') so screen readers and Google Images understand it.",
        "image_alt"
      );
    } else {
      addCheck({
        id: "image_alt",
        label: "Image Alt Text",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 5,
        summary: altPct + "% covered (" + imgsWithAlt + "/" + totalImgs + " images)",
        detail: (totalImgs - imgsWithAlt) + " of " + totalImgs + " images lack descriptive alt text."
      });
      addFix(
        "Medium",
        "Add alt text to your page photos",
        "Only " + imgsWithAlt + " of " + totalImgs + " images (" + altPct + "%) have alt text.",
        "Add short, plain descriptions to your key service and team photos.",
        "image_alt"
      );
    }

    // 11. Richer LocalBusiness / Organization JSON-LD Schema (type + sameAs + hours + areaServed)
    const jsonLd = extractJsonLdObjects(html);
    const schemaInfo = inspectLocalSchemaDetails(jsonLd.nodes);
    const matchedSchemaTypes = schemaInfo.matchedTypes;

    if (matchedSchemaTypes.length > 0) {
      const hasLocalSpecific = matchedSchemaTypes.some(function (t) { return t !== "Organization" && t !== "Corporation"; });
      const enrichmentFound = [];
      const enrichmentMissing = [];
      if (schemaInfo.hasSameAs) enrichmentFound.push("sameAs (" + schemaInfo.sameAsCount + ")");
      else enrichmentMissing.push("sameAs profile links");
      if (schemaInfo.hasOpeningHours) enrichmentFound.push("openingHours");
      else enrichmentMissing.push("openingHours");
      if (schemaInfo.hasAreaServed) enrichmentFound.push("areaServed");
      else enrichmentMissing.push("areaServed");

      let pts = hasLocalSpecific ? 7 : 5;
      if (schemaInfo.hasSameAs) pts += 1;
      if (schemaInfo.hasOpeningHours) pts += 1;
      if (schemaInfo.hasAreaServed) pts += 1;

      const isComplete = hasLocalSpecific && enrichmentMissing.length === 0;
      addCheck({
        id: "schema",
        label: "LocalBusiness Schema",
        status: isComplete ? "pass" : "warn",
        ran: true,
        pointsEarned: pts,
        pointsPossible: 10,
        summary:
          "Found: " +
          matchedSchemaTypes.slice(0, 2).join(", ") +
          (enrichmentMissing.length > 0 ? " (missing " + enrichmentMissing.join(", ") + ")" : " + sameAs, hours & areaServed"),
        detail:
          (enrichmentFound.length > 0 ? "Includes " + enrichmentFound.join(", ") + ". " : "") +
          (jsonLd.malformedCount > 0 ? jsonLd.malformedCount + " other JSON-LD block had syntax issues. " : "") +
          "Rich LocalBusiness schema helps Google and AI assistants verify your profiles, hours, and service area."
      });

      if (!hasLocalSpecific || enrichmentMissing.length > 0) {
        addFix(
          enrichmentMissing.length >= 2 ? "Medium" : "Low",
          "Enrich your LocalBusiness schema with " + (enrichmentMissing.length > 0 ? enrichmentMissing.join(", ") : "a specific business subtype"),
          "Your schema is present (" + matchedSchemaTypes.join(", ") + "), but adding " +
            (enrichmentMissing.length > 0 ? enrichmentMissing.join(", ") : "a specific LocalBusiness subtype") +
            " connects your website to your Yelp/Facebook/Google profiles, hours, and service area.",
          "Add sameAs (links to your Yelp, Facebook, BBB, Instagram, and Google profiles), openingHoursSpecification, and areaServed to your JSON-LD block.",
          "schema"
        );
      }
    } else if (jsonLd.malformedCount > 0) {
      addCheck({
        id: "schema",
        label: "LocalBusiness Schema",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 10,
        summary: "JSON-LD found, but malformed (" + jsonLd.malformedCount + " invalid block)",
        detail: "At least one application/ld+json script tag could not be parsed as valid JSON."
      });
      addFix(
        "Medium",
        "Fix invalid JSON-LD structured data on your page",
        "A broken JSON-LD script block means Google cannot read your business schema.",
        "Validate your JSON-LD block in Google's Rich Results Test and fix any syntax errors (missing commas or quotes).",
        "schema"
      );
    } else {
      addCheck({
        id: "schema",
        label: "LocalBusiness Schema",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 10,
        summary: "No LocalBusiness or Organization schema found",
        detail: "No valid LocalBusiness/Organization JSON-LD structured data was detected."
      });
      addFix(
        "High",
        "Add LocalBusiness JSON-LD structured data (with sameAs, hours & service area)",
        "Schema markup explicitly tells Google and AI search tools your business name, street address, phone, hours, service area, and official social profiles.",
        "Add a <script type=\"application/ld+json\"> block with your LocalBusiness subtype plus name, address, telephone, openingHoursSpecification, areaServed, and sameAs links.",
        "schema"
      );
    }

    // 12. 1-Tap Mobile tel: Link + Footer NAP (Name, Address, Phone)
    const nap = detectPhoneAndAddress(html, visibleText, jsonLd.nodes);
    if (nap.hasTelLink && nap.hasAddress && nap.footerHasFullNap) {
      addCheck({
        id: "nap",
        label: "Phone (tel:) & Footer NAP",
        status: "pass",
        ran: true,
        pointsEarned: 12,
        pointsPossible: 12,
        summary: "1-tap tel: link + full phone & address in <footer>",
        detail:
          "Phone: " +
          (nap.telLinks[0] || nap.textPhones[0] || "detected") +
          (nap.addressSample ? " • Address: " + nap.addressSample : "")
      });
    } else if (nap.hasPhone && nap.hasAddress) {
      const gaps = [];
      let pts = 10;
      if (!nap.hasTelLink) {
        gaps.push("no clickable tel: link");
        pts -= 2;
      }
      if (!nap.footerHasFullNap) {
        gaps.push(nap.hasFooterTag ? "phone/address incomplete inside <footer>" : "no <footer> landmark with NAP");
        pts -= 2;
      }
      addCheck({
        id: "nap",
        label: "Phone (tel:) & Footer NAP",
        status: "warn",
        ran: true,
        pointsEarned: Math.max(6, pts),
        pointsPossible: 12,
        summary: "Phone & address found, but " + gaps.join(" and "),
        detail:
          "Phone: " +
          (nap.telLinks[0] || nap.textPhones[0] || nap.schemaPhones[0] || "detected") +
          (nap.addressSample ? " • Address: " + nap.addressSample : "")
      });
      addFix(
        "Medium",
        "Put a 1-tap tel: phone link and full address inside your site <footer>",
        "Phone and address appear on the page, but " + gaps.join(" and ") + ". Placing consistent NAP inside <footer> repeats your local signal on every page.",
        "Wrap your phone in <a href=\"tel:+15551234567\">...</a> and place your exact business name, street address, and phone inside your <footer>.",
        "nap"
      );
    } else if (nap.hasPhone || nap.hasAddress) {
      const missingPart = nap.hasPhone ? "street address" : "phone number";
      addCheck({
        id: "nap",
        label: "Phone (tel:) & Footer NAP",
        status: "warn",
        ran: true,
        pointsEarned: 5,
        pointsPossible: 12,
        summary: nap.hasPhone ? "Phone found, no address detected" : "Address found, no phone detected",
        detail: "Missing " + missingPart + " in visible page text, <footer>, or schema."
      });
      addFix(
        "High",
        "Show your full " + missingPart + " and 1-tap tel: link in your <footer>",
        "Consistent Name, Address, and Phone (NAP) details help Google match your website to your Google Business Profile.",
        "Place your full business name, street address (or service area if mobile-only), and clickable tel: phone link inside your site <footer>.",
        "nap"
      );
    } else {
      addCheck({
        id: "nap",
        label: "Phone (tel:) & Footer NAP",
        status: "fail",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 12,
        summary: "No phone number or street address detected",
        detail: "Neither a clickable tel: phone number nor a street address was found on the page or in <footer>."
      });
      addFix(
        "High",
        "Add a 1-tap tel: phone link and address to your header and <footer>",
        "Local customers want to call or see where you are immediately, and Google uses footer NAP to verify local relevance across your site.",
        "Add a clickable <a href=\"tel:...\"> phone number and your full street address (matching your Google Business Profile verbatim) inside <footer>.",
        "nap"
      );
    }

    // 13. Service Page Links & Plain-Language FAQ / Q&A
    const serviceFaq = detectServiceLinksAndFaq(html, pageUrl, primaryService, schemaInfo.hasFaqSchema);

    if (serviceFaq.hasServiceLinks) {
      addCheck({
        id: "service_links",
        label: "Service Page Links",
        status: "pass",
        ran: true,
        pointsEarned: 6,
        pointsPossible: 6,
        summary: serviceFaq.serviceLinkCount + " internal service link(s) found",
        detail: "Samples: " + serviceFaq.serviceLinkSamples.join(", ")
      });
    } else {
      addCheck({
        id: "service_links",
        label: "Service Page Links",
        status: "warn",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 6,
        summary: "No dedicated internal service page links detected",
        detail: "No internal links matching /services, /treatments, /menu, or your primary service were found from the homepage."
      });
      addFix(
        "Medium",
        "Link directly from your homepage to dedicated service pages",
        "One generic homepage rarely ranks for every service you offer. Internal links to dedicated service pages help Google understand each offering.",
        "Add clear navigation or homepage links to individual pages for your top 3–5 services (e.g., /services/drain-cleaning).",
        "service_links"
      );
    }

    if (serviceFaq.hasFaq) {
      addCheck({
        id: "faq",
        label: "On-Site FAQ / Q&A",
        status: "pass",
        ran: true,
        pointsEarned: 6,
        pointsPossible: 6,
        summary: "FAQ / Q&A detected (" + serviceFaq.faqSignals.join(", ") + ")",
        detail: "On-site plain-language FAQs help customers and feed Google AI answers now that Google retired the GBP Q&A API."
      });
    } else {
      addCheck({
        id: "faq",
        label: "On-Site FAQ / Q&A",
        status: "warn",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 6,
        summary: "No FAQ / Q&A section or FAQPage schema found",
        detail: "Google retired the Google Business Profile Q&A API and now pulls AI answers directly from your website FAQs, profile, and reviews."
      });
      addFix(
        "Medium",
        "Add a plain-language FAQ section to your homepage or service pages",
        "Google retired the Google Business Profile Q&A API—now Google AI Mode and AI assistants pull direct answers from your website FAQs, profile details, and customer reviews.",
        "Add 5–8 real customer questions (pricing, hours, service area, booking, warranties) using clear headings or <details>/<summary> blocks, plus optional FAQPage JSON-LD schema. Google's December 2026 core update rewards pages answering specific long-tail buyer questions (cost/pricing ranges, timelines, specific problems) rather than generic blog posts.",
        "faq"
      );
    }

    // 14. Google Maps embed detection
    const maps = detectGoogleMapsEmbed(html);
    if (maps.found) {
      addCheck({
        id: "maps_embed",
        label: "Google Map Embed",
        status: "pass",
        ran: true,
        pointsEarned: 4,
        pointsPossible: 4,
        summary: "Embedded Google Map found",
        detail: "An embedded Google Maps iframe was detected on the page."
      });
    } else if (maps.hasMapLink) {
      addCheck({
        id: "maps_embed",
        label: "Google Map Embed",
        status: "warn",
        ran: true,
        pointsEarned: 2,
        pointsPossible: 4,
        summary: "Google Maps link found (no embedded map)",
        detail: "A link to Google Maps is present, though no interactive map iframe is embedded."
      });
      addFix(
        "Low",
        "Consider embedding a Google Map on your contact section",
        "You already link to Google Maps; an embedded map makes it even easier for storefront visitors to spot parking and cross streets.",
        "Copy the free 'Embed a map' iframe from Google Maps and place it beside your address (optional for service-area businesses).",
        "maps_embed"
      );
    } else {
      addCheck({
        id: "maps_embed",
        label: "Google Map Embed",
        status: "warn",
        ran: true,
        pointsEarned: 0,
        pointsPossible: 4,
        summary: "No Google Map embed or directions link",
        detail: "No Google Maps iframe or directions link was detected."
      });
      addFix(
        "Low",
        "Add a Google Map embed or 'Get Directions' link",
        "Helpful for walk-in businesses so visitors can open directions in one tap (skip if you do not have a public storefront).",
        "Add a Google Maps directions link or embedded map next to your footer address.",
        "maps_embed"
      );
    }

    // Compute transparent 0–100 score ONLY from checks that actually ran
    let pointsEarned = 0;
    let pointsPossible = 0;
    let checksRan = 0;
    let checksSkipped = 0;
    for (const c of checks) {
      if (c.ran) {
        checksRan += 1;
        pointsEarned += c.pointsEarned;
        pointsPossible += c.pointsPossible;
      } else {
        checksSkipped += 1;
      }
    }
    const score = pointsPossible > 0 ? Math.round((pointsEarned / pointsPossible) * 100) : 0;

    // Sort fixes High -> Medium -> Low
    const order = { High: 0, Medium: 1, Low: 2 };
    fixes.sort(function (a, b) {
      return (order[a.priority] ?? 9) - (order[b.priority] ?? 9);
    });

    const fixCounts = {
      High: fixes.filter(function (f) { return f.priority === "High"; }).length,
      Medium: fixes.filter(function (f) { return f.priority === "Medium"; }).length,
      Low: fixes.filter(function (f) { return f.priority === "Low"; }).length
    };

    return {
      mode,
      url: pageUrl,
      score,
      pointsEarned,
      pointsPossible,
      checksRan,
      checksSkipped,
      checks,
      fixes,
      fixCounts,
      meta: {
        title: titleText,
        h1Count: h1s.length,
        h2Count: h2s.length,
        h3Count: h3s.length,
        imageCount: totalImgs,
        schemaTypes: matchedSchemaTypes,
        hasSameAs: schemaInfo.hasSameAs,
        hasOpeningHours: schemaInfo.hasOpeningHours,
        hasAreaServed: schemaInfo.hasAreaServed,
        hasTelLink: nap.hasTelLink,
        footerHasFullNap: nap.footerHasFullNap,
        serviceLinkCount: serviceFaq.serviceLinkCount,
        hasFaq: serviceFaq.hasFaq
      }
    };
  }

  return {
    analyzePage,
    extractJsonLdObjects,
    inspectLocalSchemaDetails,
    detectPhoneAndAddress,
    detectServiceLinksAndFaq,
    detectGoogleMapsEmbed,
    stripTags
  };
});

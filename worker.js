/**
 * Local SEO Checkup — Cloudflare Worker Fetch Proxy
 * Paste directly into a free Cloudflare Worker (ES Module format).
 *
 * Security & limits:
 * - Only http/https URLs on standard ports (80/443)
 * - Blocks localhost, .local, .internal, loopback, private RFC1918, CGNAT, and link-local IPs
 * - Re-validates every redirect hop (max 5 redirects)
 * - 8-second timeout per fetch, 1.5 MB response body cap
 * - Restricts CORS to https://maxhopium.github.io by default
 *   (For local dev, set ALLOWED_ORIGIN env var or temporarily change DEFAULT_ALLOWED_ORIGIN)
 */

const DEFAULT_ALLOWED_ORIGIN = "https://maxhopium.github.io";

const MAX_BODY_BYTES = 1_572_864; // 1.5 MB
const FETCH_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 5;
const USER_AGENT = "LocalSeoCheckupBot/1.0 (+https://maxhopium.github.io/local-seo-checkup/)";

function parseIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (parts.some((n) => n < 0 || n > 255)) return null;
  return parts;
}

function isPrivateIpv4(parts) {
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast & reserved
  return false;
}

export function isBlockedHost(rawHostname) {
  if (!rawHostname || typeof rawHostname !== "string") return true;
  const host = rawHostname.trim().toLowerCase().replace(/\.$/, "");
  if (!host) return true;

  const unbracketed = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;

  if (
    unbracketed === "localhost" ||
    unbracketed.endsWith(".localhost") ||
    unbracketed.endsWith(".local") ||
    unbracketed.endsWith(".internal") ||
    unbracketed.endsWith(".home.arpa") ||
    unbracketed.endsWith(".lan") ||
    unbracketed === "metadata.google.internal"
  ) {
    return true;
  }

  if (unbracketed.includes(":")) {
    const lower = unbracketed.toLowerCase();
    if (lower === "::1" || lower === "::" || lower === "0:0:0:0:0:0:0:1" || lower === "0:0:0:0:0:0:0:0") {
      return true;
    }
    if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(lower)) {
      return true;
    }
    const mappedV4 = lower.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
    if (mappedV4) {
      const parts = parseIpv4(mappedV4[1]);
      return !parts || isPrivateIpv4(parts);
    }
    if (lower.startsWith("::ffff:")) {
      return true;
    }
    return false;
  }

  if (/^\d+$/.test(unbracketed) || /^0x[0-9a-f]+$/i.test(unbracketed)) {
    return true;
  }
  const v4 = parseIpv4(unbracketed);
  if (v4) {
    return isPrivateIpv4(v4);
  }
  if (/^[0-9.]+$/.test(unbracketed)) {
    return true;
  }

  if (!unbracketed.includes(".")) {
    return true;
  }

  return false;
}

export function validateTargetUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { ok: false, error: "Please enter a website URL." };
  }
  let candidate = rawUrl.trim();
  if (!candidate) {
    return { ok: false, error: "Please enter a website URL." };
  }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    candidate = "https://" + candidate;
  }
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: "That does not look like a valid website URL." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only http:// and https:// URLs are allowed." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "URLs with embedded credentials are not allowed." };
  }

  if (parsed.port) {
    const allowedPort = parsed.protocol === "http:" ? "80" : "443";
    if (parsed.port !== allowedPort) {
      return { ok: false, error: "Only standard web ports (80 and 443) are allowed." };
    }
  }

  if (isBlockedHost(parsed.hostname)) {
    return { ok: false, error: "Private, loopback, or local network addresses are blocked." };
  }

  return { ok: true, url: parsed };
}

export function buildCorsHeaders(requestOrigin, allowedOrigin = DEFAULT_ALLOWED_ORIGIN) {
  const allow = requestOrigin && requestOrigin === allowedOrigin ? requestOrigin : allowedOrigin;
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin"
  };
}

async function readLimitedText(response, maxBytes = MAX_BODY_BYTES) {
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    const truncated = text.length > maxBytes;
    return { text: truncated ? text.slice(0, maxBytes) : text, truncated };
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (total + value.byteLength > maxBytes) {
        const remaining = maxBytes - total;
        if (remaining > 0) chunks.push(value.slice(0, remaining));
        truncated = true;
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    reader.releaseLock?.();
  }
  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(out), truncated };
}

async function safeFetchWithRedirects(startUrl, fetchImpl, options = {}) {
  const timeoutMs = options.timeoutMs || FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes || MAX_BODY_BYTES;
  const method = options.method || "GET";
  let currentUrl = startUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const check = validateTargetUrl(currentUrl);
    if (!check.ok) {
      throw new Error(check.error);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(check.url.toString(), {
        method,
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": USER_AGENT,
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.8"
        }
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        return { status: res.status, ok: false, finalUrl: check.url.toString(), contentType: "", redirects: hop, text: "", truncated: false };
      }
      currentUrl = new URL(location, check.url).toString();
      continue;
    }

    const bodyInfo = method === "HEAD" ? { text: "", truncated: false } : await readLimitedText(res, maxBytes);
    return {
      status: res.status,
      ok: res.ok,
      finalUrl: check.url.toString(),
      contentType: res.headers.get("content-type") || "",
      redirects: hop,
      text: bodyInfo.text,
      truncated: bodyInfo.truncated
    };
  }

  throw new Error("Too many redirects while fetching that URL.");
}

async function checkHttpToHttps(hostname, pathname, fetchImpl) {
  const httpUrl = "http://" + hostname + (pathname || "/");
  try {
    const result = await safeFetchWithRedirects(httpUrl, fetchImpl, {
      method: "HEAD",
      timeoutMs: 5_000,
      maxBytes: 1024
    });
    return {
      checked: true,
      redirectsToHttps: /^https:\/\//i.test(result.finalUrl),
      finalUrl: result.finalUrl,
      status: result.status
    };
  } catch {
    return { checked: true, redirectsToHttps: false, finalUrl: "", status: 0 };
  }
}

async function checkAuxiliaryFile(origin, path, fetchImpl) {
  try {
    const result = await safeFetchWithRedirects(origin + path, fetchImpl, {
      method: "GET",
      timeoutMs: 5_000,
      maxBytes: 32_768
    });
    const hasContent = result.status >= 200 && result.status < 300 && result.text.trim().length > 0;
    const isHtmlErrorPage = /<!doctype html|<html\b/i.test(result.text.slice(0, 300));
    const exists = hasContent && !(path.endsWith(".xml") && isHtmlErrorPage) && !(path.endsWith(".txt") && isHtmlErrorPage);
    return {
      checked: true,
      exists,
      status: result.status
    };
  } catch {
    return { checked: true, exists: false, status: 0 };
  }
}

export async function handleCheckRequest(request, env = {}, fetchImpl = fetch) {
  const allowedOrigin = (env && env.ALLOWED_ORIGIN) || DEFAULT_ALLOWED_ORIGIN;
  const reqOrigin = request.headers.get("origin") || "";
  const corsHeaders = buildCorsHeaders(reqOrigin, allowedOrigin);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== "GET") {
    return new Response(JSON.stringify({ ok: false, error: "Method not allowed." }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
    });
  }

  const reqUrl = new URL(request.url);
  if (reqUrl.pathname === "/health") {
    return new Response(JSON.stringify({ ok: true, service: "local-seo-checkup-proxy" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
    });
  }

  const targetParam = reqUrl.searchParams.get("url") || "";
  const validation = validateTargetUrl(targetParam);
  if (!validation.ok) {
    return new Response(JSON.stringify({ ok: false, error: validation.error }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
    });
  }

  try {
    const page = await safeFetchWithRedirects(validation.url.toString(), fetchImpl);
    if (page.status >= 400 || !page.text || page.text.trim().length < 20) {
      return new Response(
        JSON.stringify({
          ok: false,
          blocked: true,
          status: page.status,
          finalUrl: page.finalUrl,
          error:
            page.status === 403 || page.status === 401 || page.status === 429
              ? "That site blocked automated fetching (HTTP " + page.status + "). Use Paste-HTML mode instead."
              : "Could not read HTML from that site (HTTP " + page.status + "). Use Paste-HTML mode instead."
        }),
        {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
        }
      );
    }

    const finalParsed = new URL(page.finalUrl);
    const [httpsRedirect, robotsTxt, sitemapXml] = await Promise.all([
      checkHttpToHttps(finalParsed.hostname, finalParsed.pathname, fetchImpl),
      checkAuxiliaryFile(finalParsed.origin, "/robots.txt", fetchImpl),
      checkAuxiliaryFile(finalParsed.origin, "/sitemap.xml", fetchImpl)
    ]);

    return new Response(
      JSON.stringify({
        ok: true,
        finalUrl: page.finalUrl,
        status: page.status,
        truncated: page.truncated,
        html: page.text,
        fetchMeta: {
          finalUrl: page.finalUrl,
          status: page.status,
          httpsRedirect,
          robotsTxt,
          sitemapXml
        }
      }),
      {
        status: 200,
        headers: {
          ...corsHeaders,
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store"
        }
      }
    );
  } catch (err) {
    const msg = err && err.name === "AbortError"
      ? "The site took too long to respond (8-second limit). Try Paste-HTML mode instead."
      : (err && err.message) || "Could not reach that site. Try Paste-HTML mode instead.";
    return new Response(JSON.stringify({ ok: false, blocked: true, error: msg }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" }
    });
  }
}

export default {
  async fetch(request, env) {
    return handleCheckRequest(request, env, fetch);
  }
};

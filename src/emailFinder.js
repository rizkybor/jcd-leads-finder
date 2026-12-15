// Finds a contact email on a lead's own website: the home page first, then
// up to two contact-looking pages linked from it. Free (no third-party
// service) — Google Maps itself has no email field. Same rules as the HRIS
// backoffice (app/Services/Leads/LeadEmailFinder.php).
//
// Only public http(s) hosts are fetched (no private/reserved IPs, also on
// redirects), with short timeouts and a size cap, because the URLs come from
// scraped data.
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { isPlatformUrl } from './websitePlatform.js';

const TIMEOUT_MS = 8000;
const MAX_CHARS = 1_500_000;
const MAX_REDIRECTS = 3;
const CONTACT_HINTS = ['contact', 'kontak', 'hubungi', 'about', 'tentang'];
// Addresses that show up in page source but are never the business.
const JUNK = ['example.', 'sentry', 'wixpress', 'domain.com', 'email.com', 'yourname', 'nama@', 'user@', 'test@', '@2x', 'godaddy', 'cloudflare'];

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith('::ffff:')) return isPrivateIp(v6.slice(7));
  return v6 === '::' || v6 === '::1' || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6);
}

export async function isPublicUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(u.protocol)) return false;
  const host = u.hostname.replace(/^\[|\]$/g, '');
  try {
    const ips = net.isIP(host) ? [host] : (await lookup(host, { all: true })).map((r) => r.address);
    return ips.length > 0 && ips.every((ip) => !isPrivateIp(ip));
  } catch {
    return false;
  }
}

async function fetchPage(url) {
  let current = url;
  // returns { html, finalUrl } or null
  for (let i = 0; i <= MAX_REDIRECTS; i++) {
    if (!(await isPublicUrl(current))) return null;
    let res;
    try {
      res = await fetch(current, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LeadsFinder/1.0)', Accept: 'text/html' },
      });
    } catch {
      return null;
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      current = new URL(res.headers.get('location'), current).href;
      continue;
    }
    if (!res.ok) return null;
    try {
      return { html: (await res.text()).slice(0, MAX_CHARS), finalUrl: current };
    } catch {
      return null;
    }
  }
  return null;
}

export function extractEmails(html) {
  // De-obfuscate "info [at] site [dot] com" / "info(at)site.com".
  const text = decodeEntities(html)
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
  const mailto = [...text.matchAll(/mailto:([^"'?\s>]+)/gi)].map((m) => m[1]);
  const plain = text.replace(/<[^>]+>/g, ' ').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}/gi) || [];
  const seen = new Set();
  return [...mailto, ...plain]
    .map((e) => safeDecode(e).trim().replace(/^[ .;,]+|[ .;,]+$/g, '').toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[a-z]{2,24}$/.test(e))
    .filter((e) => !/\.(png|jpe?g|gif|svg|webp|css|js)$/.test(e))
    .filter((e) => !JUNK.some((j) => e.includes(j)))
    .filter((e) => (seen.has(e) ? false : seen.add(e)));
}

const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const decodeEntities = (s) =>
  s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&commat;/g, '@').replace(/&period;/g, '.').replace(/&amp;/g, '&');

/** Prefer an address on the site's own domain, then page order. */
function pickEmail(html, siteUrl) {
  const emails = extractEmails(html);
  if (!emails.length) return null;
  const host = new URL(siteUrl).hostname.replace(/^www\./, '');
  return emails.find((e) => e.split('@')[1].endsWith(host)) || emails[0];
}

function contactLinks(html, base) {
  const baseUrl = new URL(base);
  const links = new Set();
  for (const m of html.matchAll(/<a\s[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const [, href, label] = m;
    const haystack = `${href} ${label.replace(/<[^>]+>/g, '')}`.toLowerCase();
    if (!CONTACT_HINTS.some((h) => haystack.includes(h))) continue;
    if (/^(mailto|tel|javascript|whatsapp):/i.test(href)) continue;
    try {
      const abs = new URL(href, baseUrl);
      if (abs.hostname === baseUrl.hostname) links.add(abs.href);
    } catch {
      // ignore malformed links
    }
  }
  return [...links];
}

/**
 * Open the lead's website once: find a contact email and note its health
 * (a dead, non-HTTPS or non-mobile site is a redesign prospect for JCD).
 *
 * @param {string} website
 * @returns {Promise<{email: string|null, reachable: boolean|null, https: boolean|null, mobile: boolean|null}>}
 *   reachable/https/mobile are null when not checked (no own website).
 */
export async function checkWebsite(website) {
  const none = { email: null, reachable: null, https: null, mobile: null };
  if (!website) return none;
  const url = /^https?:\/\//i.test(website) ? website : `https://${website}`;
  // Marketplace / social / link-in-bio: not their own site, and any email
  // there is the platform's.
  if (isPlatformUrl(url)) return none;

  const page = await fetchPage(url);
  if (!page) return { ...none, reachable: false };
  const health = {
    reachable: true,
    https: page.finalUrl.startsWith('https://'),
    // Without a viewport meta tag a page renders zoomed-out on phones.
    mobile: /<meta[^>]+name=["']viewport["']/i.test(page.html),
  };

  let email = pickEmail(page.html, url);
  if (!email) {
    for (const link of contactLinks(page.html, url).slice(0, 2)) {
      const sub = await fetchPage(link);
      email = sub && pickEmail(sub.html, url);
      if (email) break;
    }
  }
  return { email: email || null, ...health };
}

export async function findEmail(website) {
  return (await checkWebsite(website)).email;
}

/** Run checkWebsite over many items with limited concurrency. */
export async function checkWebsitesFor(items, getWebsite, onResult, concurrency = 6) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      onResult(item, await checkWebsite(getWebsite(item)).catch(() => ({ email: null, reachable: false, https: null, mobile: null })));
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
}

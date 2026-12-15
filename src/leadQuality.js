// Relevance for PT Jendela Cakra Digital: who actually needs JCD's services
// (website, redesign, SEO, WhatsApp chat commerce, custom systems) and can
// decide to buy them. Rules live in config/targeting.json and
// config/categories.json so they can be tuned without code changes.
import { readFile } from 'node:fs/promises';
import { isPlatformUrl, platformName } from './websitePlatform.js';

const CONFIG_DIR = new URL('../config/', import.meta.url).pathname;

export async function loadQualityConfig() {
  const [targeting, categories] = await Promise.all([
    readFile(CONFIG_DIR + 'targeting.json', 'utf-8').then(JSON.parse),
    readFile(CONFIG_DIR + 'categories.json', 'utf-8').then(JSON.parse),
  ]);
  return { targeting, categoriesByLabel: Object.fromEntries(categories.map((c) => [c.label, c])) };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const platformLabel = (url) => platformName(url);

/** none | platform | dead | weak | ok | unknown */
export function websiteStatus(row) {
  if (!row.website) return 'none';
  if (isPlatformUrl(row.website)) return 'platform';
  if (row.site_reachable === false) return 'dead';
  if (row.site_reachable === true && (row.site_https === false || row.site_mobile === false)) return 'weak';
  if (row.site_reachable === true) return 'ok';
  return 'unknown';
}

const STATUS_LABEL = {
  none: 'Belum punya website',
  dead: 'Website tidak bisa diakses',
  weak: 'Website perlu perbaikan',
  ok: 'Website sudah baik',
  unknown: 'Punya website',
};

export const websiteStatusLabel = (row) =>
  websiteStatus(row) === 'platform' ? `Hanya ${platformLabel(row.website)}` : STATUS_LABEL[websiteStatus(row)];

/** Indonesian mobile number → WhatsApp-able. */
const hasWhatsApp = (phone) => {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  return d.startsWith('628');
};

/**
 * Brand/franchise branches: the branch can't buy a website, head office
 * decides. Two reliable signals only: the configured brand list, and an own
 * website domain shared by >= chainMinBranches leads (same company site).
 * Matching on similar names was tried and dropped: it flagged independent
 * businesses like "Kantor Akuntan Publik X" or "Les Privat Y".
 */
export function detectChains(rows, targeting) {
  const brandRes = (targeting.chainBrands || []).map((b) => new RegExp(`(^|[^a-z0-9])${escapeRe(b.trim().toLowerCase())}($|[^a-z0-9])`));
  const min = targeting.chainMinBranches || 3;
  const domainOf = (url) => {
    try {
      return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };

  const domainCount = {};
  for (const r of rows) {
    if (r.website && !isPlatformUrl(r.website)) {
      const d = domainOf(r.website);
      if (d) domainCount[d] = (domainCount[d] || 0) + 1;
    }
  }

  const chains = new Set();
  for (const r of rows) {
    const name = String(r.name).toLowerCase();
    const sharedDomain = r.website && !isPlatformUrl(r.website) && domainCount[domainOf(r.website)] >= min;
    if (brandRes.some((re) => re.test(name)) || sharedDomain) chains.add(r.place_id);
  }
  return chains;
}

/**
 * Decide whether a lead is a real prospect for JCD.
 * @returns {string|null} reason it is excluded, or null when relevant
 */
export function exclusionReason(row, targeting, chains) {
  if (targeting.excludeClosed && row.business_status && row.business_status !== 'OPERATIONAL') return 'Tutup';
  if (targeting.excludeOutsideArea) {
    const addr = String(row.address || '').toLowerCase();
    const inArea = (targeting.areaKeywords || []).some((k) => addr.includes(k.toLowerCase()));
    if (addr && !inArea) return 'Di luar area target';
  }
  if (targeting.excludeChains && chains.has(row.place_id)) return 'Cabang jaringan/brand besar (keputusan di kantor pusat)';
  if (targeting.noContactDrop && !row.phone && !row.email && !row.website) return 'Tidak ada kontak sama sekali';
  return null;
}

/**
 * Prospect score 0-100: how much the lead needs JCD x how likely it can buy
 * x how easy it is to reach.
 */
export function scoreLead(row, categoriesByLabel) {
  const status = websiteStatus(row);
  let score = { none: 40, platform: 36, dead: 34, weak: 24, unknown: 12, ok: 6 }[status];

  const reviews = Number(row.review_count) || 0;
  score += reviews >= 200 ? 25 : reviews >= 50 ? 20 : reviews >= 15 ? 12 : reviews >= 5 ? 6 : 0;
  if (Number(row.rating) >= 4.5 && reviews >= 5) score += 5;

  if (hasWhatsApp(row.phone)) score += 12;
  else if (row.phone) score += 6;
  if (row.email) score += 6;

  score += categoriesByLabel[row.category_query]?.weight || 0;
  return Math.min(100, score);
}

export const priorityOf = (score) => (score >= 70 ? 'Tinggi' : score >= 50 ? 'Sedang' : 'Rendah');

/** Which JCD services to offer, and why (talking points for sales). */
export function recommend(row, categoriesByLabel) {
  const status = websiteStatus(row);
  const cat = categoriesByLabel[row.category_query] || {};
  const catServices = cat.services || ['JCD Compro Lite'];
  const reviews = Number(row.review_count) || 0;

  let services;
  let reason;
  switch (status) {
    case 'none':
      services = catServices;
      reason = `Belum punya website${reviews >= 50 ? ` padahal sudah ${reviews} ulasan Google` : ''}. ${cat.pitch || ''}`;
      break;
    case 'platform': {
      const p = platformLabel(row.website);
      const market = /tokopedia|shopee|bukalapak|lazada|blibli|gofood|grab|olx/i.test(row.website);
      services = market ? ['JCD E-Catalogue', ...catServices.filter((s) => !s.startsWith('JCD E-Catalogue'))].slice(0, 2) : catServices;
      reason = market
        ? `Jualan hanya lewat ${p}: website sendiri = tanpa potongan komisi & data pelanggan milik sendiri. ${cat.pitch || ''}`
        : `Hanya punya ${p}, belum website sendiri; kurang meyakinkan & tidak muncul di pencarian Google. ${cat.pitch || ''}`;
      break;
    }
    case 'dead':
      services = ['JCD Recreative (bangun ulang website)', 'JCD Setup (maintenance & SLA)'];
      reason = 'Website tercantum di Google tapi tidak bisa dibuka: calon pelanggan kabur. Tawarkan perbaikan + maintenance rutin.';
      break;
    case 'weak': {
      const issues = [row.site_https === false && 'belum HTTPS (muncul "Tidak aman" di browser)', row.site_mobile === false && 'tidak mobile-friendly'].filter(Boolean).join(' & ');
      services = ['JCD Recreative (redesign)', 'JCD Engine (SEO)'];
      reason = `Website ${issues}. Redesign agar aman, cepat & nyaman di HP, lalu SEO.`;
      break;
    }
    case 'ok':
      services = [catServices.find((s) => /Flow|Core|Smart/.test(s)) || 'JCD Flow (chat commerce WhatsApp)', 'JCD Engine (SEO)'];
      reason = 'Website sudah ada: tawarkan otomasi WhatsApp/sistem dan SEO untuk menambah pelanggan.';
      break;
    default:
      services = ['JCD Recreative (cek & redesign)', ...catServices.slice(1)];
      reason = 'Punya website (belum dicek). Cek kualitasnya sebelum menawarkan redesign/SEO.';
  }
  return { services: services.join(' + '), reason: reason.trim() };
}

/** Apply everything: returns { relevant, excluded } with score/recommendation columns filled. */
export function qualifyLeads(rows, { targeting, categoriesByLabel }) {
  const chains = detectChains(rows, targeting);
  const relevant = [];
  const excluded = [];
  for (const row of rows) {
    const score = scoreLead(row, categoriesByLabel);
    const rec = recommend(row, categoriesByLabel);
    Object.assign(row, {
      score,
      priority: priorityOf(score),
      website_status: websiteStatusLabel(row),
      jcd_services: rec.services,
      pitch: rec.reason,
    });
    const why = exclusionReason(row, targeting, chains);
    if (why) excluded.push({ ...row, excluded_reason: why });
    else relevant.push(row);
  }
  relevant.sort((a, b) => b.score - a.score || (Number(b.review_count) || 0) - (Number(a.review_count) || 0));
  return { relevant, excluded };
}

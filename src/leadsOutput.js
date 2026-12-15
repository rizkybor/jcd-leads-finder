// Shared by `npm start` (index.js) and `npm run enrich-emails` (enrich.js):
// the CSV layout, priority sorting and the email lookup step.
import { loadStore } from './store.js';
import { checkWebsitesFor } from './emailFinder.js';

export const CSV_COLUMNS = [
  { key: 'score', label: 'Skor Prospek' },
  { key: 'priority', label: 'Prioritas' },
  { key: 'name', label: 'Nama Bisnis' },
  { key: 'category_query', label: 'Kategori' },
  { key: 'location_query', label: 'Area' },
  { key: 'phone', label: 'Telepon' },
  { key: 'email', label: 'Email' },
  { key: 'website_status', label: 'Status Website' },
  { key: 'jcd_services', label: 'Rekomendasi Layanan JCD' },
  { key: 'pitch', label: 'Alasan / Bahan Pitch' },
  { key: 'address', label: 'Alamat' },
  { key: 'has_website', label: 'Punya Website' },
  { key: 'website', label: 'URL Website' },
  { key: 'rating', label: 'Rating' },
  { key: 'review_count', label: 'Jumlah Ulasan' },
  { key: 'business_status', label: 'Status Bisnis' },
  { key: 'maps_url', label: 'Link Google Maps' },
  { key: 'place_id', label: 'Place ID' },
];

/** Leads dropped as not relevant for JCD, with the reason (for transparency). */
export const EXCLUDED_COLUMNS = [
  { key: 'excluded_reason', label: 'Alasan Dikecualikan' },
  ...CSV_COLUMNS,
];

/** No website first (sales priority), then most reviewed. */
export function sortByPriority(rows) {
  return rows.sort((a, b) => {
    if (a.has_website === b.has_website) return (Number(b.review_count) || 0) - (Number(a.review_count) || 0);
    return a.has_website === 'TIDAK ADA' ? -1 : 1;
  });
}

// --- Email + kesehatan website (gratis: dari website lead sendiri) ---
// Google Maps tidak menyimpan email. Website yang sudah pernah dicek
// (tersimpan di known-leads.json) tidak dicek ulang, kecuali URL-nya berubah.
const SITE_FIELDS = ['email', 'email_checked_at', 'site_reachable', 'site_https', 'site_mobile', 'site_checked_at'];

export async function addEmails(rows, { hint = 'lewati dengan --no-email' } = {}) {
  const store = await loadStore();
  const toScan = [];
  for (const row of rows) {
    const known = store[row.place_id];
    const sameSite = known && known.website === row.website;
    if (sameSite) for (const f of SITE_FIELDS) if (known[f] !== undefined && row[f] === undefined) row[f] = known[f];
    if (row.has_website === 'ya' && row.website && !(sameSite && known.site_checked_at)) toScan.push(row);
  }
  if (!toScan.length) return { scanned: 0, found: 0 };

  console.log(`\nMengecek ${toScan.length} website: email & kualitas website (gratis, bisa beberapa menit; ${hint})...`);
  let done = 0;
  let found = 0;
  const now = () => new Date().toISOString();
  await checkWebsitesFor(toScan, (r) => r.website, (row, res) => {
    if (res.email && !row.email) found++;
    row.email = row.email || res.email || '';
    row.email_checked_at = now();
    row.site_reachable = res.reachable;
    row.site_https = res.https;
    row.site_mobile = res.mobile;
    row.site_checked_at = now();
    done++;
    if (done % 20 === 0 || done === toScan.length) process.stdout.write(`  ${done}/${toScan.length} dicek, ${found} email baru\r`);
  });
  console.log(`\n${found} email baru ditemukan.`);
  return { scanned: toScan.length, found };
}

export { SITE_FIELDS };

/**
 * Filter + score for JCD, then write the prospect CSV (relevant leads, best
 * first) and a CSV of excluded leads with the reason.
 */
export async function writeQualifiedOutputs(rows, { suffix = '' } = {}) {
  const { writeFile, mkdir } = await import('node:fs/promises');
  const { toCsv } = await import('./csv.js');
  const { loadQualityConfig, qualifyLeads } = await import('./leadQuality.js');

  const { relevant, excluded } = qualifyLeads(rows, await loadQualityConfig());
  const outDir = new URL('../output/', import.meta.url).pathname;
  await mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = `${outDir}leads-${stamp}${suffix}.csv`;
  const excludedFile = `${outDir}leads-${stamp}${suffix}-dikecualikan.csv`;
  await writeFile(outFile, toCsv(relevant, CSV_COLUMNS), 'utf-8');
  await writeFile(excludedFile, toCsv(excluded, EXCLUDED_COLUMNS), 'utf-8');

  const count = (list, fn) => list.filter(fn).length;
  const reasons = {};
  for (const e of excluded) reasons[e.excluded_reason] = (reasons[e.excluded_reason] || 0) + 1;

  console.log(`\n${relevant.length} prospek relevan untuk JCD disimpan ke:\n  ${outFile}`);
  console.log(`  Prioritas Tinggi: ${count(relevant, (r) => r.priority === 'Tinggi')} · Sedang: ${count(relevant, (r) => r.priority === 'Sedang')} · Rendah: ${count(relevant, (r) => r.priority === 'Rendah')}`);
  console.log(`  Belum punya website sendiri: ${count(relevant, (r) => r.has_website === 'TIDAK ADA')} · punya email: ${count(relevant, (r) => r.email)} · bisa WhatsApp: ${count(relevant, (r) => /^(\+?62|0)8/.test(String(r.phone).replace(/[^\d+]/g, '')))}`);
  console.log(`${excluded.length} lead dikecualikan (lihat ${excludedFile.split('/').pop()}):`);
  for (const [why, n] of Object.entries(reasons).sort((a, b) => b[1] - a[1])) console.log(`  - ${why}: ${n}`);

  return { relevant, excluded, outFile, excludedFile };
}

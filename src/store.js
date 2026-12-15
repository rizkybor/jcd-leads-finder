import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const STORE_FILE = new URL('../output/known-leads.json', import.meta.url).pathname;

/**
 * "known-leads.json" adalah memori jangka panjang tool ini — setiap place_id
 * yang pernah ditemukan disimpan di sini dengan first_seen (kapan pertama kali
 * muncul) dan last_seen (kapan terakhir muncul di hasil pencarian). Ini yang
 * memungkinkan laporan mingguan tahu mana leads yang BENAR-BENAR baru,
 * bukan cuma re-list semua hasil dari awal lagi.
 */
export async function loadStore() {
  if (!existsSync(STORE_FILE)) return {};
  try {
    const raw = await readFile(STORE_FILE, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function saveStore(store) {
  await mkdir(new URL('../output/', import.meta.url).pathname, { recursive: true });
  await writeFile(STORE_FILE, JSON.stringify(store, null, 2), 'utf-8');
}

/**
 * Gabungkan hasil pencarian terbaru ke dalam store.
 * - Lead baru -> first_seen = sekarang
 * - Lead lama -> last_seen diperbarui, data (termasuk has_website) disegarkan
 * @returns {{ store: object, newLeadIds: string[], nowHasWebsiteIds: string[] }}
 */
export function mergeIntoStore(store, rows) {
  const now = new Date().toISOString();
  const newLeadIds = [];
  const nowHasWebsiteIds = []; // lead yang MINGGU LALU belum ada website, SEKARANG sudah ada

  for (const row of rows) {
    if (!row.place_id) continue;
    const existing = store[row.place_id];

    if (!existing) {
      newLeadIds.push(row.place_id);
      store[row.place_id] = { ...row, first_seen: now, last_seen: now };
      continue;
    }

    const justGotWebsite = existing.has_website === 'TIDAK ADA' && row.has_website === 'ya';
    if (justGotWebsite) nowHasWebsiteIds.push(row.place_id);

    // A run without email lookup (--no-email) keeps the email found earlier.
    const emailFields = row.email_checked_at ? {} : { email: existing.email ?? '', email_checked_at: existing.email_checked_at };
    if (!row.site_checked_at) {
      for (const f of ['site_reachable', 'site_https', 'site_mobile', 'site_checked_at']) emailFields[f] = existing[f];
    }

    store[row.place_id] = {
      ...existing,
      ...row,
      ...emailFields,
      first_seen: existing.first_seen,
      last_seen: now,
      website_detected_at: justGotWebsite ? now : existing.website_detected_at,
    };
  }

  return { store, newLeadIds, nowHasWebsiteIds };
}

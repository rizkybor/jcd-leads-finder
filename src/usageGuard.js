import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const USAGE_FILE = new URL('../output/usage.json', import.meta.url).pathname;

// Field mask yang dipakai tool ini (websiteUri, nationalPhoneNumber, rating, dst)
// wajib masuk tier "Text Search Enterprise" di Google Places API (New) — tidak
// bisa dihindari selama kita butuh tahu ada/tidaknya website. Kuota gratis
// tier itu per Desember 2026: 1.000 request/bulan, baru kena biaya setelahnya.
// Sumber: developers.google.com/maps/billing-and-pricing/pricing — cek ulang
// kalau Google mengubah ini, karena harga/kuota API memang bisa berubah.
export const FREE_MONTHLY_CAP = 1000;

// Beri jarak aman — berhenti sebelum benar-benar mepet ke batas, supaya tidak
// kebablasan gara-gara satu dua request "nyelip" sebelum guard sempat dicek.
const SAFETY_BUFFER = 20;

function currentMonthKey() {
  return new Date().toISOString().slice(0, 7); // "2026-12"
}

async function loadUsage() {
  if (!existsSync(USAGE_FILE)) return { month: currentMonthKey(), count: 0 };
  try {
    const raw = JSON.parse(await readFile(USAGE_FILE, 'utf-8'));
    if (raw.month !== currentMonthKey()) return { month: currentMonthKey(), count: 0 }; // bulan baru, reset
    return raw;
  } catch {
    return { month: currentMonthKey(), count: 0 };
  }
}

async function saveUsage(usage) {
  await mkdir(new URL('../output/', import.meta.url).pathname, { recursive: true });
  await writeFile(USAGE_FILE, JSON.stringify(usage, null, 2), 'utf-8');
}

/**
 * Cek sisa kuota gratis bulan ini. Dipanggil SEBELUM tiap panggilan API
 * yang belum ada di cache (yang dari cache tidak menagih, jadi tidak dihitung).
 */
export async function canSpend() {
  const usage = await loadUsage();
  const allowOverage = process.env.ALLOW_PAID_USAGE === 'true';
  const remaining = FREE_MONTHLY_CAP - SAFETY_BUFFER - usage.count;
  return { allowed: allowOverage || remaining > 0, remaining: Math.max(remaining, 0), usage };
}

export async function recordSpend() {
  const usage = await loadUsage();
  usage.count += 1;
  await saveUsage(usage);
  return usage.count;
}

export async function getUsageSummary() {
  const usage = await loadUsage();
  return {
    month: usage.month,
    used: usage.count,
    cap: FREE_MONTHLY_CAP,
    remaining: Math.max(FREE_MONTHLY_CAP - usage.count, 0),
  };
}

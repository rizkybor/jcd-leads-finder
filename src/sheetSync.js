// Kirim data ke Google Sheet lewat Apps Script Web App
// (lihat scripts/google-apps-script.gs). Gratis — tidak butuh billing
// Google Cloud maupun API key.

export const LEAD_COLUMNS = [
  { key: 'score', label: 'Skor Prospek' },
  { key: 'priority', label: 'Prioritas' },
  { key: 'name', label: 'Nama Bisnis' },
  { key: 'category_query', label: 'Kategori' },
  { key: 'location_query', label: 'Area' },
  { key: 'address', label: 'Alamat' },
  { key: 'phone', label: 'Telepon' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'email', label: 'Email' },
  { key: 'website_status', label: 'Status Website' },
  { key: 'jcd_services', label: 'Rekomendasi Layanan JCD' },
  { key: 'pitch', label: 'Alasan / Bahan Pitch' },
  { key: 'has_website', label: 'Punya Website' },
  { key: 'website', label: 'URL Website' },
  { key: 'rating', label: 'Rating' },
  { key: 'review_count', label: 'Jumlah Ulasan' },
  { key: 'business_status', label: 'Status Bisnis' },
  { key: 'maps_url', label: 'Link Google Maps' },
  { key: 'first_seen_date', label: 'Pertama Ditemukan' },
  { key: 'last_seen_date', label: 'Terakhir Terlihat' },
  { key: 'website_detected_date', label: 'Website Terdeteksi' },
  { key: 'place_id', label: 'Place ID' },
];

export function isSheetConfigured() {
  return Boolean(process.env.GOOGLE_SHEET_WEBAPP_URL && process.env.GOOGLE_SHEET_SECRET);
}

/** Nomor HP Indonesia (+62 8xx / 08xx) → link wa.me. Telepon kantor (021, dst) dikosongkan. */
export function toWhatsAppLink(phone) {
  if (!phone) return '';
  let digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  if (!digits.startsWith('628')) return '';
  return `https://wa.me/${digits}`;
}

// Awalan apostrof membuat Sheets menyimpan nilai sebagai teks — tanpa ini
// "+62 812..." dibaca sebagai rumus dan nol di depan "021..." hilang.
export const asText = (v) => (v ? `'${v}` : '');

const day = (iso) => (iso ? String(iso).slice(0, 10) : '');

async function post(action, payload) {
  const res = await fetch(process.env.GOOGLE_SHEET_WEBAPP_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, secret: process.env.GOOGLE_SHEET_SECRET, ...payload }),
    redirect: 'follow',
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(
      `Respons Google Sheet bukan JSON (HTTP ${res.status}). Cek GOOGLE_SHEET_WEBAPP_URL dan pastikan Web App di-deploy dengan akses "Anyone".`,
    );
  }
  if (!data.ok) throw new Error(`Google Sheet menolak: ${data.error}`);
  return data;
}

/** Upsert semua leads dari known-leads.json ke tab "Leads". */
export async function syncLeadsToSheet(store) {
  const rows = Object.values(store).map((lead) => {
    const enriched = {
      ...lead,
      phone: asText(lead.phone),
      whatsapp: toWhatsAppLink(lead.phone),
      first_seen_date: day(lead.first_seen),
      last_seen_date: day(lead.last_seen),
      website_detected_date: day(lead.website_detected_at),
    };
    return LEAD_COLUMNS.map((c) => enriched[c.key] ?? '');
  });
  return post('syncLeads', { columns: LEAD_COLUMNS.map((c) => c.label), rows });
}

/** Tulis ulang tab "Laporan" dan tambah baris di tab "Riwayat". */
export async function writeReportToSheet(report) {
  return post('writeReport', { report });
}

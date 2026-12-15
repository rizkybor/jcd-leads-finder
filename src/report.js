import 'dotenv/config';
import { writeFile, mkdir } from 'node:fs/promises';
import { loadStore } from './store.js';
import { isSheetConfigured, syncLeadsToSheet, writeReportToSheet, toWhatsAppLink, asText } from './sheetSync.js';

const OUTPUT_DIR = new URL('../output/', import.meta.url).pathname;
const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function daysAgo(isoString) {
  const diffMs = Date.now() - new Date(isoString).getTime();
  return Math.floor(diffMs / (24 * 60 * 60 * 1000));
}

function groupCount(leads, key) {
  const counts = {};
  for (const lead of leads) {
    counts[lead[key]] = (counts[lead[key]] || 0) + 1;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}

/**
 * Hitung isi laporan sekali, lalu dipakai untuk Markdown maupun Google Sheet.
 */
export function buildReport(store, { sheetMode = false } = {}) {
  const allLeads = Object.values(store);
  const cutoff = Date.now() - ONE_WEEK_MS;
  const today = new Date().toISOString().slice(0, 10);

  const newThisWeek = allLeads.filter((l) => new Date(l.first_seen).getTime() >= cutoff);
  const noWebsiteTotal = allLeads.filter((l) => l.has_website === 'TIDAK ADA');
  const noWebsiteNewThisWeek = newThisWeek.filter((l) => l.has_website === 'TIDAK ADA');
  const oldestRun = allLeads.reduce(
    (min, l) => (new Date(l.first_seen) < new Date(min) ? l.first_seen : min),
    allLeads[0].first_seen,
  );
  const nowWithWebsite = allLeads.filter(
    (l) => l.website_detected_at && new Date(l.website_detected_at).getTime() >= cutoff,
  );

  const topNoWebsite = [...noWebsiteNewThisWeek]
    .sort((a, b) => (Number(b.review_count) || 0) - (Number(a.review_count) || 0))
    .slice(0, 25);

  return {
    title: `Laporan Mingguan Leads — ${today}`,
    generatedAt: new Date().toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
    today,
    oldestRun,
    summary: [
      ['Data terkumpul sejak', `${oldestRun.slice(0, 10)} (${daysAgo(oldestRun)} hari lalu)`],
      ['Total leads unik', allLeads.length],
      ['Total belum punya website', noWebsiteTotal.length],
      ['Leads baru 7 hari terakhir', newThisWeek.length],
      ['Leads baru tanpa website (prioritas)', noWebsiteNewThisWeek.length],
      ['Leads lama yang kini punya website', nowWithWebsite.length],
    ],
    sections: [
      {
        title: 'Leads Baru per Kategori (7 hari terakhir)',
        headers: ['Kategori', 'Jumlah'],
        rows: groupCount(newThisWeek, 'category_query'),
      },
      {
        title: 'Leads Baru per Area (7 hari terakhir)',
        headers: ['Area', 'Jumlah'],
        rows: groupCount(newThisWeek, 'location_query'),
      },
      {
        title: 'Prioritas Follow-Up (baru, belum punya website, ulasan terbanyak)',
        headers: ['Nama Bisnis', 'Kategori', 'Area', 'Telepon', 'WhatsApp', 'Email', 'Ulasan', 'Link Google Maps'],
        rows: topNoWebsite.map((l) => [
          l.name, l.category_query, l.location_query, sheetMode ? asText(l.phone) || '-' : l.phone || '-',
          toWhatsAppLink(l.phone), l.email || '-', l.review_count || '-', l.maps_url,
        ]),
      },
      {
        title: 'Leads Lama yang Sekarang Sudah Punya Website',
        note: 'Dulu tercatat belum punya website, sekarang profil Google-nya mencantumkan website. Turunkan prioritas, atau tawarkan redesign/migrasi.',
        headers: ['Nama Bisnis', 'Kategori', 'Area', 'Website'],
        rows: nowWithWebsite.map((l) => [l.name, l.category_query, l.location_query, l.website]),
      },
    ],
    history: {
      Tanggal: today,
      'Total Leads': allLeads.length,
      'Total Tanpa Website': noWebsiteTotal.length,
      'Baru 7 Hari': newThisWeek.length,
      'Baru Tanpa Website': noWebsiteNewThisWeek.length,
      'Kini Punya Website': nowWithWebsite.length,
    },
  };
}

function toMarkdown(report) {
  const lines = [`# ${report.title}`, ''];
  for (const [label, value] of report.summary) lines.push(`- **${label}:** ${value}`);
  lines.push('');
  for (const s of report.sections) {
    lines.push(`## ${s.title}`, '');
    if (s.note) lines.push(s.note, '');
    if (!s.rows.length) {
      lines.push('(tidak ada)', '');
      continue;
    }
    lines.push(`| ${s.headers.join(' | ')} |`, `|${s.headers.map(() => '---').join('|')}|`);
    for (const r of s.rows) lines.push(`| ${r.map((v) => String(v ?? '').replace(/\|/g, '/')).join(' | ')} |`);
    lines.push('');
  }
  return lines.join('\n');
}

async function main() {
  const store = await loadStore();
  if (Object.keys(store).length === 0) {
    console.log('Belum ada data. Jalankan `npm start` minimal sekali dulu sebelum membuat laporan.');
    return;
  }

  const report = buildReport(store);
  const md = toMarkdown(report);

  await mkdir(OUTPUT_DIR, { recursive: true });
  const outFile = `${OUTPUT_DIR}report-${report.today}.md`;
  await writeFile(outFile, md, 'utf-8');
  console.log(md);
  console.log(`\n(Laporan juga disimpan ke ${outFile})`);

  if (isSheetConfigured()) {
    process.stdout.write('\nMengirim leads & laporan ke Google Sheet... ');
    const res = await syncLeadsToSheet(store);
    await writeReportToSheet(buildReport(store, { sheetMode: true }));
    console.log(`selesai (${res.added} baru, ${res.updated} diperbarui, total ${res.total} baris).`);
  } else {
    console.log('\n(Google Sheet belum diatur — isi GOOGLE_SHEET_WEBAPP_URL & GOOGLE_SHEET_SECRET di .env untuk kirim otomatis.)');
  }
}

// Jalankan main() hanya kalau file ini dieksekusi langsung (bukan di-import).
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Gagal membuat laporan:', err.message);
    process.exit(1);
  });
}

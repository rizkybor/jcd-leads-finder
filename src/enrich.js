// `npm run enrich-emails` (alias `npm run refresh`): proses ulang lead yang
// SUDAH tersimpan di output/known-leads.json tanpa memanggil Apify/Google
// (tidak memakai kredit):
//   1. cek website lead: email + kualitas website (hanya yang belum dicek),
//   2. saring yang relevan untuk JCD & beri skor + rekomendasi layanan,
//   3. tulis CSV prospek + CSV yang dikecualikan (dan kirim ke Sheet bila diatur).
import 'dotenv/config';
import { loadStore, saveStore } from './store.js';
import { countsAsWebsite } from './websitePlatform.js';
import { addEmails, writeQualifiedOutputs, SITE_FIELDS } from './leadsOutput.js';
import { isSheetConfigured, syncLeadsToSheet } from './sheetSync.js';

async function main() {
  const store = await loadStore();
  const rows = Object.values(store).map((lead) => ({
    ...lead,
    // Aturan terbaru: link marketplace/media sosial/link-in-bio bukan website sendiri.
    has_website: countsAsWebsite(lead.website) ? 'ya' : 'TIDAK ADA',
  }));
  if (!rows.length) {
    console.log('Belum ada data. Jalankan `npm start` dulu.');
    return;
  }
  console.log(`${rows.length} lead tersimpan.`);

  if (!process.argv.includes('--no-email')) {
    await addEmails(rows, { hint: 'jangan tutup terminal sampai selesai' });
  }

  // Simpan hasil cek ke memori jangka panjang tanpa mengubah first_seen/last_seen.
  for (const row of rows) {
    const keep = Object.fromEntries(SITE_FIELDS.filter((f) => row[f] !== undefined).map((f) => [f, row[f]]));
    store[row.place_id] = { ...store[row.place_id], has_website: row.has_website, ...keep };
  }
  await saveStore(store);

  const { relevant } = await writeQualifiedOutputs(rows, { suffix: '-prospek-jcd' });

  if (isSheetConfigured()) {
    process.stdout.write('\nMengirim prospek relevan ke Google Sheet... ');
    try {
      const res = await syncLeadsToSheet(Object.fromEntries(relevant.map((r) => [r.place_id, r])));
      console.log(`selesai (${res.added} baru, ${res.updated} diperbarui).`);
    } catch (err) {
      console.log(`GAGAL: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.error('Terjadi error:', err);
  process.exit(1);
});

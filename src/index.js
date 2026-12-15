import 'dotenv/config';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { searchText } from './placesApi.js';
import { searchBatch, getApifyCredit } from './apifyApi.js';
import { isSheetConfigured, syncLeadsToSheet } from './sheetSync.js';
import { countsAsWebsite } from './websitePlatform.js';
import { getCached, setCached } from './cache.js';
import { toCsv } from './csv.js';
import { loadStore, saveStore, mergeIntoStore } from './store.js';
import { canSpend, recordSpend, getUsageSummary, FREE_MONTHLY_CAP } from './usageGuard.js';

const CONFIG_DIR = new URL('../config/', import.meta.url).pathname;
const OUTPUT_DIR = new URL('../output/', import.meta.url).pathname;

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const onlyNoWebsite = args.includes('--only-no-website');
const limitArg = args.find((a) => a.startsWith('--limit='));
const limit = limitArg ? Number(limitArg.split('=')[1]) : undefined;
const providerArg = args.find((a) => a.startsWith('--provider='));

// Pilih sumber data: --provider=... > LEADS_PROVIDER di .env > otomatis
// (Apify kalau APIFY_TOKEN terisi, selain itu Google).
const provider = (
  providerArg?.split('=')[1] ||
  process.env.LEADS_PROVIDER ||
  (process.env.APIFY_TOKEN ? 'apify' : 'google')
).toLowerCase();

const APIFY_MAX_PLACES = Number(process.env.APIFY_MAX_PLACES_PER_SEARCH || 20);
const APIFY_BATCH_SIZE = 10; // query per run Apify
// Sisakan sedikit kredit supaya tidak pernah benar-benar mepet ke 0.
const APIFY_CREDIT_BUFFER_USD = 0.1;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function loadJson(name) {
  const raw = await readFile(CONFIG_DIR + name, 'utf-8');
  return JSON.parse(raw);
}

function buildQueries(categories, locations) {
  const queries = [];
  for (const loc of locations) {
    for (const cat of categories) {
      queries.push({
        text: `${cat.keyword} di ${loc.name}`,
        category: cat.label,
        location: loc.name,
      });
    }
  }
  return limit ? queries.slice(0, limit) : queries;
}

function mapPlace(place, q) {
  // A Tokopedia/Shopee shop link is not a website of their own.
  const hasWebsite = countsAsWebsite(place.websiteUri);
  return {
    name: place.displayName?.text ?? '',
    category_query: q.category,
    location_query: q.location,
    address: place.formattedAddress ?? '',
    phone: place.nationalPhoneNumber ?? '',
    website: place.websiteUri ?? '',
    has_website: hasWebsite ? 'ya' : 'TIDAK ADA',
    rating: place.rating ?? '',
    review_count: place.userRatingCount ?? '',
    business_status: place.businessStatus ?? '',
    maps_url: place.googleMapsUri ?? '',
    place_id: place.id ?? '',
  };
}

// --- Google Places API (berbayar di atas kuota gratis, wajib billing) ---
// Mengembalikan true kalau berhenti lebih awal, null kalau tidak bisa jalan.
async function runGoogle(queries, collect) {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY;
  if (!apiKey) {
    console.error('GOOGLE_PLACES_API_KEY belum diisi. Salin .env.example ke .env lalu isi API key Anda.');
    console.error('(Atau pakai Apify: isi APIFY_TOKEN di .env.)');
    process.exitCode = 1;
    return null;
  }

  const usageBefore = await getUsageSummary();
  console.log(`Kuota gratis bulan ${usageBefore.month}: ${usageBefore.used}/${usageBefore.cap} request terpakai.\n`);

  for (const [i, q] of queries.entries()) {
    process.stdout.write(`[${i + 1}/${queries.length}] "${q.text}" ... `);

    const cacheKey = `google:${q.text}`;
    let places = await getCached(cacheKey);
    const fromCache = Boolean(places);

    if (!places) {
      // Cache kosong = ini akan jadi request BARU yang menagih kuota —
      // cek dulu sisa kuota gratis sebelum benar-benar memanggil API.
      const budget = await canSpend();
      if (!budget.allowed) {
        console.log('DIHENTIKAN.');
        console.log(`\nKuota gratis bulan ini (${FREE_MONTHLY_CAP} request) sudah hampir/habis terpakai.`);
        console.log('Tool berhenti di sini supaya tidak kena biaya tambahan ke akun Google Cloud Anda.');
        console.log('(Untuk sengaja mengizinkan request berbayar, set ALLOW_PAID_USAGE=true di .env — tidak disarankan kecuali Anda paham konsekuensi biayanya.)');
        return true;
      }

      try {
        places = await searchText(q.text, apiKey);
        await setCached(cacheKey, places);
        await recordSpend();
      } catch (err) {
        console.log(`GAGAL (${err.message})`);
        continue;
      }
    }

    console.log(`${places.length} hasil${fromCache ? ' (cache)' : ''}`);
    collect(places, q);

    // jeda kecil antar request supaya tidak membebani kuota per-detik
    if (!fromCache) await sleep(150);
  }
  return false;
}

// --- Apify Google Maps Scraper (kredit gratis bulanan, tanpa kartu) ---
async function runApify(queries, collect) {
  const token = process.env.APIFY_TOKEN;
  if (!token) {
    console.error('APIFY_TOKEN belum diisi. Ambil di console.apify.com → Settings → API & Integrations, lalu isi di .env.');
    process.exitCode = 1;
    return null;
  }

  // Ambil yang sudah ada di cache hari ini dulu (tidak memakai kredit).
  const pending = [];
  for (const q of queries) {
    const cached = await getCached(`apify:${q.text}`);
    if (cached) {
      console.log(`"${q.text}" ... ${cached.length} hasil (cache)`);
      collect(cached, q);
    } else {
      pending.push(q);
    }
  }

  const allowPaid = process.env.ALLOW_PAID_USAGE === 'true';
  const credit = await getApifyCredit(token);
  if (credit) {
    console.log(`\nKredit Apify bulan ini: $${credit.used.toFixed(2)}/$${credit.max.toFixed(2)} terpakai (sisa $${credit.remaining.toFixed(2)}).`);
  } else {
    console.log('\nPeringatan: sisa kredit Apify tidak bisa dibaca; tiap run dibatasi $0.50 sebagai pengaman.');
  }

  for (let i = 0; i < pending.length; i += APIFY_BATCH_SIZE) {
    const batch = pending.slice(i, i + APIFY_BATCH_SIZE);

    // Batas keras biaya per run = sisa kredit gratis (dikurangi buffer).
    // Actor Apify berhenti sendiri begitu batas ini tercapai.
    let maxChargeUsd = null;
    if (!allowPaid) {
      const now = await getApifyCredit(token);
      maxChargeUsd = now ? now.remaining - APIFY_CREDIT_BUFFER_USD : 0.5;
      if (maxChargeUsd <= 0) {
        console.log('\nDIHENTIKAN: kredit gratis Apify bulan ini sudah habis.');
        console.log('Kredit reset otomatis tiap bulan. Sisa query akan diambil di run berikutnya.');
        return true;
      }
    }

    console.log(`\nMenjalankan Apify untuk query ${i + 1}-${i + batch.length} dari ${pending.length} (bisa beberapa menit)...`);
    let result;
    try {
      result = await searchBatch(
        batch.map((q) => q.text),
        { token, maxPlacesPerSearch: APIFY_MAX_PLACES, maxChargeUsd },
      );
    } catch (err) {
      console.log(`GAGAL (${err.message})`);
      continue;
    }

    for (const q of batch) {
      const places = result.byQuery.get(q.text) ?? [];
      console.log(`  "${q.text}" ... ${places.length} hasil`);
      collect(places, q);
      // Kalau run terpotong (batas biaya), query yang kosong belum tentu
      // memang kosong — jangan di-cache supaya diambil ulang nanti.
      if (result.complete || places.length) await setCached(`apify:${q.text}`, places);
    }

    if (!result.complete) {
      console.log(`\nRun Apify berhenti (${result.status}) — kemungkinan batas kredit tercapai.`);
      return true;
    }
  }
  return false;
}

async function main() {
  const categories = await loadJson('categories.json');
  const locations = await loadJson('locations.json');
  const queries = buildQueries(categories, locations);

  if (!['apify', 'google'].includes(provider)) {
    console.error(`Provider "${provider}" tidak dikenal. Pilih: apify atau google.`);
    process.exit(1);
  }

  console.log(`Sumber data: ${provider === 'apify' ? 'Apify (Google Maps Scraper)' : 'Google Places API'}`);
  console.log(`Rencana pencarian: ${categories.length} kategori x ${locations.length} lokasi = ${queries.length} query.`);
  if (provider === 'google') {
    console.log(`Kuota gratis: ${FREE_MONTHLY_CAP} request/bulan (tier "Text Search Enterprise"). Tool berhenti otomatis sebelum lewat kuota itu.\n`);
  } else {
    console.log(`Maks ${APIFY_MAX_PLACES} tempat per query (maks ~${queries.length * APIFY_MAX_PLACES} tempat total). Tool berhenti otomatis sebelum kredit gratis Apify habis.\n`);
  }

  if (isDryRun) {
    console.log('--dry-run aktif, tidak ada panggilan API yang dilakukan. Contoh query:');
    queries.slice(0, 10).forEach((q) => console.log(`  - "${q.text}"`));
    if (queries.length > 10) console.log(`  ... dan ${queries.length - 10} query lainnya.`);
    return;
  }

  const resultsByPlaceId = new Map(); // dedupe lintas query yang hasilnya tumpang tindih
  const collect = (places, q) => {
    for (const place of places) {
      if (!place.id) continue;
      if (!resultsByPlaceId.has(place.id)) resultsByPlaceId.set(place.id, mapPlace(place, q));
    }
  };

  const stoppedEarly =
    provider === 'apify' ? await runApify(queries, collect) : await runGoogle(queries, collect);
  if (stoppedEarly === null) return;

  let rows = Array.from(resultsByPlaceId.values());
  if (onlyNoWebsite) {
    rows = rows.filter((r) => r.has_website === 'TIDAK ADA');
  }

  // prioritaskan yang belum punya website di bagian atas file
  rows.sort((a, b) => {
    if (a.has_website === b.has_website) return (b.review_count || 0) - (a.review_count || 0);
    return a.has_website === 'TIDAK ADA' ? -1 : 1;
  });

  const columns = [
    { key: 'name', label: 'Nama Bisnis' },
    { key: 'category_query', label: 'Kategori' },
    { key: 'location_query', label: 'Area' },
    { key: 'address', label: 'Alamat' },
    { key: 'phone', label: 'Telepon' },
    { key: 'has_website', label: 'Punya Website' },
    { key: 'website', label: 'URL Website' },
    { key: 'rating', label: 'Rating' },
    { key: 'review_count', label: 'Jumlah Ulasan' },
    { key: 'business_status', label: 'Status Bisnis' },
    { key: 'maps_url', label: 'Link Google Maps' },
    { key: 'place_id', label: 'Place ID' },
  ];

  await mkdir(OUTPUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outFile = `${OUTPUT_DIR}leads-${stamp}.csv`;
  await writeFile(outFile, toCsv(rows, columns), 'utf-8');

  const noWebsiteCount = rows.filter((r) => r.has_website === 'TIDAK ADA').length;
  console.log(`\n${stoppedEarly ? 'Berhenti lebih awal (kuota/kredit gratis habis), tapi' : 'Selesai.'} ${rows.length} leads unik disimpan ke:\n  ${outFile}`);
  console.log(`${noWebsiteCount} di antaranya BELUM punya website — prioritas utama untuk di-follow-up.`);

  if (provider === 'google') {
    const usageAfter = await getUsageSummary();
    console.log(`Kuota gratis bulan ${usageAfter.month}: ${usageAfter.used}/${usageAfter.cap} terpakai (sisa ${usageAfter.remaining}).`);
  } else {
    const credit = await getApifyCredit(process.env.APIFY_TOKEN);
    if (credit) console.log(`Kredit Apify bulan ini: $${credit.used.toFixed(2)}/$${credit.max.toFixed(2)} terpakai (sisa $${credit.remaining.toFixed(2)}).`);
  }

  // Catat ke memori jangka panjang (known-leads.json) supaya laporan mingguan
  // tahu mana yang benar-benar leads baru, bukan cuma re-list dari awal.
  // --limit dilewati di sini supaya pengetesan kecil tidak mengotori store.
  if (!limit) {
    const store = await loadStore();
    const { newLeadIds, nowHasWebsiteIds } = mergeIntoStore(store, rows);
    await saveStore(store);
    console.log(`${newLeadIds.length} di antaranya benar-benar leads baru (belum pernah muncul di run sebelumnya).`);
    if (nowHasWebsiteIds.length) {
      console.log(`${nowHasWebsiteIds.length} leads lama sekarang sudah punya website sendiri — lihat laporan untuk detail.`);
    }

    if (isSheetConfigured()) {
      process.stdout.write('\nMengirim leads ke Google Sheet... ');
      try {
        const res = await syncLeadsToSheet(store);
        console.log(`selesai (${res.added} baru, ${res.updated} diperbarui, total ${res.total} baris).`);
      } catch (err) {
        console.log(`GAGAL: ${err.message}`);
        console.log('Data tetap aman di output/known-leads.json — bisa dikirim ulang dengan `npm run report`.');
      }
    }
    console.log('\nJalankan `npm run report` untuk laporan mingguan (juga dikirim ke Google Sheet).');
  }
}

main().catch((err) => {
  console.error('Terjadi error:', err);
  process.exit(1);
});

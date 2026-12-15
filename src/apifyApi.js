// Sumber data alternatif: actor "Google Maps Scraper" di Apify
// (apify.com/compass/crawler-google-places). Datanya dari Google Maps juga,
// tapi scraping-nya dijalankan Apify — kita cukup pakai API token Apify.
// Paket gratis Apify memberi kredit bulanan tanpa perlu kartu.

const API_BASE = 'https://api.apify.com/v2';
const DEFAULT_ACTOR = 'compass~crawler-google-places';

function authHeaders(token) {
  return { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
}

async function apifyFetch(path, token, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers: { ...authHeaders(token), ...(options.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Apify API error ${res.status} (${path.split('?')[0]}): ${body.slice(0, 300)}`);
  }
  return res.json();
}

/**
 * Sisa kredit bulan ini di akun Apify (dalam USD).
 * Mengembalikan null kalau info limit tidak bisa dibaca.
 */
export async function getApifyCredit(token) {
  try {
    const { data } = await apifyFetch('/users/me/limits', token);
    const max = data?.limits?.maxMonthlyUsageUsd;
    const used = data?.current?.monthlyUsageUsd;
    if (typeof max !== 'number' || typeof used !== 'number') return null;
    return { max, used, remaining: Math.max(max - used, 0) };
  } catch {
    return null;
  }
}

/**
 * Ubah satu item hasil Apify ke bentuk yang sama dengan respons Google
 * Places API, supaya sisa pipeline (mapPlace, CSV, store) tidak perlu tahu
 * datanya datang dari mana.
 */
function normalizeItem(item) {
  let businessStatus = 'OPERATIONAL';
  if (item.permanentlyClosed) businessStatus = 'CLOSED_PERMANENTLY';
  else if (item.temporarilyClosed) businessStatus = 'CLOSED_TEMPORARILY';

  return {
    id: item.placeId ?? item.cid ?? item.url ?? '',
    displayName: { text: item.title ?? '' },
    formattedAddress: item.address ?? '',
    nationalPhoneNumber: item.phone ?? '',
    websiteUri: item.website ?? '',
    rating: item.totalScore ?? '',
    userRatingCount: item.reviewsCount ?? '',
    businessStatus,
    googleMapsUri: item.url ?? '',
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Jalankan actor untuk sekumpulan query sekaligus (satu run = lebih hemat
 * daripada satu run per query, karena tiap run ada biaya start).
 *
 * @param {string[]} queries - mis. ["klinik gigi di Jakarta Selatan", ...]
 * @param {object} opts
 * @param {string} opts.token
 * @param {number} opts.maxPlacesPerSearch
 * @param {number} opts.maxChargeUsd - batas keras biaya run ini; actor berhenti sendiri kalau tercapai
 * @returns {Promise<Map<string, object[]>>} query -> daftar place (bentuk ala Google)
 */
export async function searchBatch(queries, { token, maxPlacesPerSearch, maxChargeUsd }) {
  const actor = process.env.APIFY_ACTOR || DEFAULT_ACTOR;
  const input = {
    searchStringsArray: queries,
    maxCrawledPlacesPerSearch: maxPlacesPerSearch,
    language: 'id',
    countryCode: 'id',
    // matikan semua add-on berbayar — kita cukup data dasar
    // (nama, alamat, telepon, website, rating)
    maxReviews: 0,
    maxImages: 0,
    scrapeContacts: false,
    scrapePlaceDetailPage: false,
    skipClosedPlaces: false,
  };

  const params = new URLSearchParams();
  if (maxChargeUsd != null) params.set('maxTotalChargeUsd', maxChargeUsd.toFixed(2));

  const { data: run } = await apifyFetch(`/acts/${actor}/runs?${params}`, token, {
    method: 'POST',
    body: JSON.stringify(input),
  });

  // tunggu run selesai (waitForFinish maks 60 detik per panggilan)
  let status = run.status;
  let current = run;
  while (['READY', 'RUNNING'].includes(status)) {
    const { data } = await apifyFetch(`/actor-runs/${run.id}?waitForFinish=60`, token);
    current = data;
    status = data.status;
    if (['READY', 'RUNNING'].includes(status)) await sleep(1000);
  }

  // Run yang berhenti karena batas biaya tetap menyimpan hasil yang sudah
  // terkumpul, jadi dataset tetap dibaca walau status-nya bukan SUCCEEDED.
  if (!['SUCCEEDED', 'ABORTED', 'TIMED-OUT'].includes(status)) {
    throw new Error(`Run Apify berakhir dengan status ${status}`);
  }

  const items = await apifyFetch(
    `/datasets/${current.defaultDatasetId}/items?clean=true&format=json`,
    token,
  );

  const byQuery = new Map(queries.map((q) => [q, []]));
  for (const item of items) {
    const key = item.searchString;
    if (byQuery.has(key)) byQuery.get(key).push(normalizeItem(item));
  }
  return { byQuery, status, complete: status === 'SUCCEEDED' };
}

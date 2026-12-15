const ENDPOINT = 'https://places.googleapis.com/v1/places:searchText';

// Field mask ini (karena memuat websiteUri + nationalPhoneNumber + rating)
// jatuh ke tier "Text Search Enterprise" di Google Places API (New) — kuota
// gratisnya 1.000 request/bulan (per Des 2026, cek ulang kalau sudah lama:
// developers.google.com/maps/billing-and-pricing/pricing). Tidak bisa
// diturunkan ke tier lebih murah selama butuh tahu ada/tidaknya website,
// jadi field mask di bawah ini TIDAK menambah biaya meski memuat banyak
// field — satu request tetap dihitung satu kali terlepas jumlah field-nya.
const FIELD_MASK = [
  'places.id',
  'places.displayName',
  'places.formattedAddress',
  'places.nationalPhoneNumber',
  'places.websiteUri',
  'places.rating',
  'places.userRatingCount',
  'places.businessStatus',
  'places.googleMapsUri',
].join(',');

/**
 * Cari bisnis via Places API (New) Text Search.
 * @param {string} textQuery - mis. "klinik gigi di Tangerang Selatan"
 * @param {string} apiKey
 * @returns {Promise<Array<object>>} daftar place mentah dari Google
 */
export async function searchText(textQuery, apiKey) {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify({
      textQuery,
      languageCode: 'id',
      maxResultCount: 20,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Places API error ${res.status} untuk query "${textQuery}": ${body}`);
  }

  const data = await res.json();
  return data.places ?? [];
}

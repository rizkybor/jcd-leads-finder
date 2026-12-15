# JCD Leads Finder

Alat pencari calon klien (leads) bisnis lokal di **Jakarta & Tangerang** untuk tim sales Jendela Cakra Digital — fokus mencari bisnis yang **belum punya website** (prospek paling relevan untuk jasa pembuatan website/sistem/SEO).

## Kenapa pakai Google Places API, bukan scraping Google Maps langsung

Scraping halaman Google Maps (lewat Selenium/Puppeteer, HTML parsing, dsb) melanggar Terms of Service Google dan biasanya diblokir lewat CAPTCHA atau pemblokiran IP — tidak cocok untuk dipakai rutin sebagai alat kerja. Tool ini pakai **Places API (New)** resmi dari Google: datanya sama (nama bisnis, alamat, telepon, website, rating), tapi legal, stabil, dan tidak akan tiba-tiba berhenti bekerja karena diblokir.

Konsekuensinya: **ini bukan gratis tak terbatas** — tiap pencarian menagih biaya ke akun Google Cloud Anda. Tool ini punya **pengaman otomatis** supaya tidak pernah lewat dari kuota gratis bulanan (lihat bagian "Kuota Gratis & Pengaman Biaya" di bawah) — kalau Anda hanya mau pakai yang gratis, biarkan pengaman ini aktif (default-nya memang begitu).

## Output Disesuaikan untuk Bisnis JCD

Setiap hasil pencarian otomatis **disaring dan dinilai** sesuai kebutuhan PT Jendela Cakra Digital (layanan dari Rate Card: Lanspage, Compro Lite/Compro, E-Catalogue, Recreative, Engine/SEO, Flow/Smart chat commerce WhatsApp, Core, Setup).

**Dikecualikan** (ditulis ke file terpisah `...-dikecualikan.csv` beserta alasannya):
- Di luar area target (alamat tidak di Jakarta/Tangerang; mis. hasil nyasar dari Medan/Padang).
- Cabang jaringan/brand besar (K-24, Kimia Farma, Mitra10, FDC, Ray White, dll., atau website yang sama dipakai >= 3 cabang): keputusan beli ada di kantor pusat.
- Tutup permanen/sementara, atau tanpa kontak sama sekali.

**Kolom tambahan di CSV prospek** (urut dari skor tertinggi):
- **Skor Prospek** (0-100) & **Prioritas** (Tinggi/Sedang/Rendah): seberapa butuh (status website) x seberapa mampu/aktif (jumlah ulasan, rating) x seberapa mudah dihubungi (WhatsApp, email) x bobot kategori.
- **Status Website**: Belum punya website · Hanya Instagram/Tokopedia/Linktree/... · Website tidak bisa diakses · Website perlu perbaikan (belum HTTPS / tidak mobile-friendly) · Website sudah baik.
- **Rekomendasi Layanan JCD** & **Alasan / Bahan Pitch**: layanan yang paling cocok ditawarkan dan kalimat pembuka untuk sales.

Aturan bisa diubah tanpa menyentuh kode: area & daftar brand di `config/targeting.json`; layanan, bahan pitch & bobot per kategori di `config/categories.json`.

Memproses ulang data yang sudah ada (cek website/email yang belum dicek, saring & nilai ulang) **tanpa memakai kredit Apify**:

```bash
npm run refresh
```

## Sumber Data: Apify (gratis) atau Google Places API

Tool ini bisa mengambil data dari dua sumber, dipilih lewat `LEADS_PROVIDER` di `.env` (atau `--provider=apify|google`):

| | **Apify** (default) | **Google Places API** |
|---|---|---|
| Biaya | Kredit gratis bulanan | 1.000 request gratis/bulan |
| Kartu kredit | **Tidak perlu** | Wajib (billing Google Cloud) |
| Data | Dari Google Maps (nama, alamat, telepon, website, rating) | Sama |
| Kecepatan | Lebih lambat (run bisa beberapa menit) | Cepat |

### Setup Apify

1. Daftar gratis di [console.apify.com](https://console.apify.com) (cukup email).
2. Buka **Settings → API & Integrations**, copy **Personal API token**.
3. Isi di `.env`:
   ```
   LEADS_PROVIDER=apify
   APIFY_TOKEN=apify_api_xxx
   ```
4. Coba kecil dulu: `node src/index.js --limit=2`

Tool memakai actor [Google Maps Scraper](https://apify.com/compass/crawler-google-places) dan menjalankan 10 query per run. **Pengaman biaya**: sebelum tiap run, tool membaca sisa kredit akun Apify dan memasang batas biaya maksimal (`maxTotalChargeUsd`) sebesar sisa kredit itu, jadi run berhenti sendiri sebelum kredit gratis habis. Kalau kredit habis di tengah jalan, query yang belum terambil akan diambil di run berikutnya (bulan depan, setelah kredit reset).

**Perhatian soal kuota**: kredit gratis Apify terbatas. Dengan konfigurasi contoh (160 query × 20 tempat = 3.200 tempat), satu run penuh kemungkinan **melebihi** kredit gratis satu bulan. Supaya muat, kecilkan `APIFY_MAX_PLACES_PER_SEARCH` (misalnya 10) dan/atau kurangi kategori/area di `config/`, lalu cek biaya per tempat di halaman actor-nya. Untuk Apify, jadwal mingguan biasanya terlalu boros; jalankan bulanan saja.

## Cara Setup (Google Places API)

1. Buat/pakai akun Google Cloud, lalu di [Google Cloud Console](https://console.cloud.google.com/):
   - Aktifkan **"Places API (New)"**.
   - Buat API key di **APIs & Services → Credentials**.
   - **Batasi (restrict)** API key itu supaya hanya bisa dipakai untuk Places API — jangan biarkan API key tanpa pembatasan.
2. Install dependency:
   ```bash
   npm install
   ```
3. Salin `.env.example` jadi `.env`, isi API key:
   ```bash
   cp .env.example .env
   ```
4. Edit daftar kategori bisnis & area di `config/categories.json` dan `config/locations.json` sesuai kebutuhan (sudah diisi contoh kategori UMKM yang umum belum punya website: klinik, bengkel, toko bangunan, kontraktor, notaris, dll, untuk 8 area Jakarta & Tangerang).

## Cara Pakai

**Selalu cek dulu dengan `--dry-run`** sebelum menjalankan penuh — ini menampilkan rencana pencarian (jumlah query) tanpa memanggil API sama sekali, jadi Anda tahu berapa banyak request yang akan ditagih:

```bash
npm run dry-run
```

Jalankan sungguhan:

```bash
npm start
```

Opsi tambahan:

```bash
# batasi cuma 10 query dulu untuk tes
node src/index.js --limit=10

# hasil akhir cuma yang belum punya website
node src/index.js --only-no-website

# lewati pencarian email (lebih cepat)
node src/index.js --no-email
```

**Email**: Google Maps tidak menyimpan email, jadi tool membuka website tiap lead (halaman utama + maks. 2 halaman kontak) dan mengambil email yang tercantum. Gratis, tanpa layanan pihak ketiga. Hanya lead yang punya website sendiri yang bisa ditemukan emailnya; link marketplace/media sosial/link-in-bio dilewati. Website yang sudah pernah dicek diingat di `known-leads.json`, jadi run berikutnya hanya mengecek website baru. Run pertama bisa makan beberapa menit.

Hasil disimpan sebagai CSV di `output/leads-<timestamp>.csv`, sudah diurutkan: bisnis **tanpa website** muncul paling atas (prioritas follow-up tertinggi), lalu diurutkan dari jumlah ulasan terbanyak (biasanya bisnis yang lebih mapan/aktif).

Kolom di CSV: Nama Bisnis, Kategori, Area, Alamat, Telepon, Email, Punya Website (ya/TIDAK ADA), URL Website, Rating, Jumlah Ulasan, Status Bisnis, Link Google Maps, Place ID.

File CSV ini bisa langsung di-upload ke backoffice HRIS: menu **Pencari Leads → Upload CSV**. Upload ulang aman: lead dicocokkan lewat Place ID, jadi tidak dobel, dan status follow-up di backoffice tidak tertimpa.

## Kirim Otomatis ke Google Sheet

Hasil pencarian dan laporan bisa langsung masuk ke Google Sheet, **gratis** (lewat Google Apps Script, tanpa billing Google Cloud).

### Pasang (sekali saja)

1. Buka Google Sheet tujuan → **Extensions → Apps Script**.
2. Hapus isi editor, tempel seluruh isi [scripts/google-apps-script.gs](scripts/google-apps-script.gs).
3. Ganti nilai `SECRET` di baris atas script dengan nilai `GOOGLE_SHEET_SECRET` dari `.env`.
4. **Deploy → New deployment →** tipe **Web app**, *Execute as:* **Me**, *Who has access:* **Anyone** → Deploy → izinkan akses.
5. Copy **Web app URL**, tempel ke `GOOGLE_SHEET_WEBAPP_URL` di `.env`.
6. Tes: `npm run report` (mengirim semua leads yang sudah ada + laporan).

### Isi Sheet

- **Leads**: semua leads. Setiap run, bisnis yang sudah ada **diperbarui** (bukan diduplikasi, dicocokkan lewat Place ID), yang baru ditambahkan. Diurutkan: tanpa website di atas, lalu ulasan terbanyak. Ada kolom **WhatsApp** (link wa.me, khusus nomor HP).
- Kolom **Status Follow-up** (dropdown) dan **Catatan** untuk tim sales **tidak pernah ditimpa** oleh sinkronisasi. Kolom lain yang ditambahkan manual juga aman.
- **Laporan**: ditulis ulang tiap `npm run report`: ringkasan, leads baru per kategori/area, 25 prioritas follow-up, dan leads yang kini punya website.
- **Riwayat**: satu baris per laporan, untuk melihat tren dari minggu ke minggu.

`npm start` mengirim tab Leads; `npm run report` mengirim Leads + Laporan + Riwayat; `npm run weekly` menjalankan keduanya. CSV & Markdown di `output/` tetap dibuat sebagai cadangan.

## Laporan Mingguan

Tiap kali `npm start` dijalankan (bukan `--dry-run` atau `--limit=`), hasilnya dicatat ke memori jangka panjang di `output/known-leads.json` — ini yang membedakan leads **benar-benar baru** dari leads yang sudah pernah muncul di run sebelumnya.

Buat ringkasan siap-baca dari memori itu:

```bash
npm run report
```

Atau jalankan pencarian + laporan sekaligus dalam satu perintah:

```bash
npm run weekly
```

Laporan (`output/report-<tanggal>.md`) berisi:
- Jumlah leads baru 7 hari terakhir, dipecah per kategori & area.
- Tabel prioritas follow-up (leads baru yang belum punya website, diurutkan dari jumlah ulasan terbanyak).
- Leads lama yang **sekarang sudah punya website sendiri** — tandanya waktu untuk menurunkan prioritas follow-up untuk "butuh website", atau dialihkan jadi tawaran redesign/migrasi.

### Jadwalkan otomatis tiap minggu

```bash
bash scripts/install-weekly-schedule.sh
```

Ini memasang jadwal via `launchd` (cara standar macOS, bukan cron) yang menjalankan `npm run weekly` tiap **Senin jam 08:00**. Log hasil tiap run ada di `output/weekly-run.log`.

**Catatan jujur soal batasannya**: ini jadwal lokal di Mac Anda — kalau Mac mati/tidur persis di jam terjadwal, run minggu itu terlewat (launchd tidak otomatis menyusulkan jadwal yang kelewat). Untuk kepastian 100% jalan tiap minggu tanpa tergantung Mac menyala, perlu dipindah ke server kecil yang selalu nyala (di luar scope tool ini sekarang).

Untuk membatalkan jadwal: `bash scripts/uninstall-weekly-schedule.sh`

## Cache

Tiap query di-cache per hari di folder `.cache/` — kalau Anda menjalankan ulang tool di hari yang sama (misalnya setelah mengubah filter `--only-no-website`), query yang sama **tidak** memanggil API lagi dan **tidak** menagih ulang. Cache otomatis "basi" keesokan harinya.

## Kuota Gratis & Pengaman Biaya

**Penting — ini koreksi dari info sebelumnya**: Google Maps Platform **tidak lagi** pakai model "kredit $200/bulan" lama. Sekarang tiap jenis request punya kuota gratis sendiri-sendiri ("Free Usage Cap" per SKU), baru kena biaya di atas itu.

Field yang tool ini butuhkan — terutama **`websiteUri`** (inti dari seluruh tool ini: tahu ada/tidaknya website) dan juga telepon/rating — masuk tier **"Text Search Enterprise"**. Per pengecekan Desember 2026 ke halaman resmi Google ([developers.google.com/maps/billing-and-pricing/pricing](https://developers.google.com/maps/billing-and-pricing/pricing)):

- **Kuota gratis: 1.000 request/bulan** untuk tier ini.
- Setelah itu: **$35 per 1.000 request** (tidak bisa diturunkan ke tier lebih murah selama butuh field website — tier yang lebih murah seperti "Essentials" cuma kasih ID tempat, tanpa nama/alamat/website).
- Harga & kuota ini **bisa berubah lagi** — cek ulang halaman resminya kalau sudah lama tidak dipakai.

### Pengaman otomatis di tool ini

Tool ini melacak sendiri berapa request yang sudah dipakai bulan ini (`output/usage.json`, reset otomatis tiap tanggal 1) dan **berhenti otomatis** begitu mendekati batas 1.000 — jadi secara default **tidak mungkin** tool ini menagih biaya tambahan ke akun Anda tanpa sepengetahuan Anda.

- Dengan konfigurasi contoh (20 kategori × 8 area = 160 query), **satu kali jalan penuh jauh di bawah kuota gratis**.
- Kalau dijadwalkan mingguan (`npm run weekly`), 4 run/bulan × 160 = 640 request/bulan — masih di bawah 1.000, tapi kalau Anda menambah kategori/area di `config/`, jumlah ini bisa membengkak. Cek dulu dengan `npm run dry-run` setelah mengubah config untuk tahu berapa query yang akan dijalankan.
- Progres kuota ditampilkan tiap kali `npm start` jalan ("Kuota gratis bulan X: N/1000 terpakai").
- Kalau tool berhenti karena kuota mau habis, itu **disengaja** — bukan bug. Tunggu bulan berikutnya (reset otomatis), atau set `ALLOW_PAID_USAGE=true` di `.env` kalau Anda sadar dan sengaja mau membayar lebih dari kuota gratis (default-nya `false`).
- Cache harian di `.cache/` juga membantu — query yang sama di hari yang sama tidak dihitung dua kali ke kuota.

## Keterbatasan MVP (sengaja belum dikerjakan)

- Hanya mengambil 20 hasil teratas per query (satu halaman) — bisnis yang sangat banyak di satu kategori/area tidak semuanya ter-cover. Bisa ditambah pagination (`pageToken`) kalau dibutuhkan.
- "Belum punya website" dideteksi dari field `websiteUri` kosong di Google Business Profile — bukan dari benar-benar mengecek apakah situsnya aktif/bagus. Bisnis yang punya website tapi jelek/usang tetap masuk kategori "ya" di kolom status.
- Belum ada integrasi otomatis ke WhatsApp/CRM (CakraCRM) — hasil CSV perlu diimpor manual untuk sekarang.

/**
 * JCD Leads Finder → Google Sheets (gratis, tanpa billing Google Cloud)
 *
 * Cara pasang (sekali saja):
 * 1. Buka Google Sheet tujuan → menu Extensions → Apps Script.
 * 2. Hapus isi editor, tempel SELURUH isi file ini.
 * 3. Ganti nilai SECRET di bawah dengan nilai GOOGLE_SHEET_SECRET dari file .env.
 * 4. Klik Deploy → New deployment → pilih tipe "Web app".
 *      Execute as: Me
 *      Who has access: Anyone
 *    Klik Deploy, izinkan akses, lalu copy "Web app URL".
 * 5. Tempel URL itu ke GOOGLE_SHEET_WEBAPP_URL di file .env.
 *
 * Kalau nanti script ini diubah: Deploy → Manage deployments → edit (ikon pensil)
 * → Version: New version → Deploy. URL-nya tetap sama.
 */

const SECRET = 'GANTI_DENGAN_GOOGLE_SHEET_SECRET_DARI_ENV';

const LEADS_SHEET = 'Leads';
const REPORT_SHEET = 'Laporan';
const HISTORY_SHEET = 'Riwayat';

// Kolom untuk tim sales — dibuat sekali, TIDAK PERNAH ditimpa oleh sinkronisasi.
const SALES_COLUMNS = ['Status Follow-up', 'Catatan'];
const STATUS_OPTIONS = ['Belum dihubungi', 'Sudah dihubungi', 'Tertarik', 'Tidak tertarik', 'Deal'];

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    if (body.secret !== SECRET) return json({ ok: false, error: 'secret salah' });

    const lock = LockService.getScriptLock();
    lock.waitLock(30000);
    try {
      if (body.action === 'syncLeads') return json(syncLeads(body.columns, body.rows));
      if (body.action === 'writeReport') return json(writeReport(body.report));
      return json({ ok: false, error: 'action tidak dikenal: ' + body.action });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getSheet(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(name) || ss.insertSheet(name);
}

/**
 * Upsert leads berdasarkan kolom "Place ID".
 * - Lead baru → ditambahkan.
 * - Lead lama → kolom data diperbarui; kolom sales (Status, Catatan, dan kolom
 *   lain yang ditambahkan manual) dibiarkan apa adanya.
 * @param {string[]} columns - label kolom data, harus memuat "Place ID"
 * @param {Array<Array>} rows
 */
function syncLeads(columns, rows) {
  const sheet = getSheet(LEADS_SHEET);

  // Pastikan header lengkap: kolom data + kolom sales. Kolom lain yang sudah
  // ada (ditambah manual oleh tim) tetap dipertahankan.
  let header = sheet.getLastColumn() > 0
    ? sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(String)
    : [];
  const isNewSheet = header.filter(Boolean).length === 0;
  if (isNewSheet) header = [];
  for (const col of [...columns, ...SALES_COLUMNS]) {
    if (!header.includes(col)) header.push(col);
  }
  sheet.getRange(1, 1, 1, header.length).setValues([header]);

  const idCol = header.indexOf('Place ID');
  const lastRow = sheet.getLastRow();
  const existing = lastRow > 1
    ? sheet.getRange(2, 1, lastRow - 1, header.length).getValues()
    : [];

  const rowIndexById = {};
  existing.forEach((r, i) => { if (r[idCol]) rowIndexById[r[idCol]] = i; });

  const colMap = columns.map((c) => header.indexOf(c));
  let added = 0;
  let updated = 0;

  for (const incoming of rows) {
    const id = incoming[columns.indexOf('Place ID')];
    if (!id) continue;
    let target;
    if (id in rowIndexById) {
      target = existing[rowIndexById[id]];
      updated++;
    } else {
      target = new Array(header.length).fill('');
      target[header.indexOf('Status Follow-up')] = 'Belum dihubungi';
      existing.push(target);
      rowIndexById[id] = existing.length - 1;
      added++;
    }
    colMap.forEach((sheetCol, i) => { target[sheetCol] = incoming[i]; });
  }

  if (existing.length) {
    sheet.getRange(2, 1, existing.length, header.length).setValues(existing);
  }

  // Urutkan: yang belum punya website di atas, lalu dari ulasan terbanyak.
  // range.sort memindahkan baris utuh, jadi kolom sales ikut pindah dengan barisnya.
  const websiteCol = header.indexOf('Punya Website') + 1;
  const reviewCol = header.indexOf('Jumlah Ulasan') + 1;
  if (existing.length > 1 && websiteCol > 0 && reviewCol > 0) {
    sheet.getRange(2, 1, existing.length, header.length).sort([
      { column: websiteCol, ascending: true }, // "TIDAK ADA" < "ya" secara alfabet
      { column: reviewCol, ascending: false },
    ]);
  }

  formatLeadsSheet(sheet, header, existing.length);
  return { ok: true, added, updated, total: existing.length };
}

function formatLeadsSheet(sheet, header, dataRows) {
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, header.length).setFontWeight('bold').setBackground('#e8eaed');

  const statusCol = header.indexOf('Status Follow-up') + 1;
  if (statusCol > 0 && dataRows > 0) {
    const rule = SpreadsheetApp.newDataValidation()
      .requireValueInList(STATUS_OPTIONS, true)
      .setAllowInvalid(true)
      .build();
    sheet.getRange(2, statusCol, dataRows, 1).setDataValidation(rule);
  }

  // Filter supaya tim bisa menyaring per kategori/area/status.
  const existingFilter = sheet.getFilter();
  if (existingFilter) existingFilter.remove();
  sheet.getRange(1, 1, Math.max(dataRows, 1) + 1, header.length).createFilter();
}

/**
 * Tulis ulang tab Laporan dan tambah satu baris ke tab Riwayat.
 * report = { title, generatedAt, summary: [[label, value]], sections: [{ title, note?, headers, rows }], history: {...} }
 */
function writeReport(report) {
  const sheet = getSheet(REPORT_SHEET);
  sheet.clear();

  const out = [];
  const styles = []; // [rowIndex, 'title'|'section'|'header']
  out.push([report.title]); styles.push([out.length, 'title']);
  out.push(['Dibuat: ' + report.generatedAt]);
  out.push(['']);

  out.push(['Ringkasan']); styles.push([out.length, 'section']);
  for (const [label, value] of report.summary) out.push([label, value]);
  out.push(['']);

  for (const section of report.sections) {
    out.push([section.title]); styles.push([out.length, 'section']);
    if (section.note) out.push([section.note]);
    if (section.rows.length) {
      out.push(section.headers); styles.push([out.length, 'header']);
      for (const r of section.rows) out.push(r);
    } else {
      out.push(['(tidak ada)']);
    }
    out.push(['']);
  }

  const width = Math.max(...out.map((r) => r.length));
  const padded = out.map((r) => r.concat(new Array(width - r.length).fill('')));
  sheet.getRange(1, 1, padded.length, width).setValues(padded);

  for (const [row, kind] of styles) {
    const range = sheet.getRange(row, 1, 1, width);
    if (kind === 'title') range.setFontSize(14).setFontWeight('bold');
    if (kind === 'section') range.setFontWeight('bold').setBackground('#d2e3fc');
    if (kind === 'header') range.setFontWeight('bold').setBackground('#e8eaed');
  }
  sheet.setColumnWidth(1, 320);

  // Riwayat: satu baris per laporan, untuk melihat tren dari minggu ke minggu.
  const hist = getSheet(HISTORY_SHEET);
  const histHeader = Object.keys(report.history);
  if (hist.getLastRow() === 0) {
    hist.appendRow(histHeader);
    hist.getRange(1, 1, 1, histHeader.length).setFontWeight('bold').setBackground('#e8eaed');
    hist.setFrozenRows(1);
  }
  hist.appendRow(histHeader.map((k) => report.history[k]));

  return { ok: true };
}

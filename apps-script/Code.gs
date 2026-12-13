const ISSUE_SHEET_NAME = 'Masalah';
const HISTORY_SHEET_NAME = 'Riwayat';
const ISSUE_INDEX_SHEET_NAME = 'Issue_Index';
const ISSUE_HEADERS = [
  'No',
  'Tingkat',
  'Situs',
  'Kategori',
  'Masalah',
  'Detail',
  'Halaman',
  'Saran Perbaikan',
  'Ditemukan',
  'PIC',
  'Status',
];

const HISTORY_HEADERS = [
  'Waktu',
  'Mode',
  'Rata-rata Skor',
  'Temuan Ditambahkan',
  'Temuan Dilewati (Duplikat)',
];

function jsonResponse_(body) {
  return ContentService
    .createTextOutput(JSON.stringify(body))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSheet_(spreadsheet, name) {
  return spreadsheet.getSheetByName(name) || spreadsheet.insertSheet(name);
}

function ensureHeaders_(sheet, requiredHeaders) {
  const lastColumn = sheet.getLastColumn();
  const headers = lastColumn
    ? sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map((value) => String(value || '').trim())
    : [];

  if (!headers.some(Boolean)) {
    sheet.getRange(1, 1, 1, requiredHeaders.length).setValues([requiredHeaders]);
    return requiredHeaders.slice();
  }

  for (const header of requiredHeaders) {
    if (headers.includes(header)) continue;
    headers.push(header);
    sheet.getRange(1, headers.length).setValue(header);
  }
  return headers;
}

function normalizeText_(value) {
  return String(value == null ? '' : value).trim();
}

function normalizeDetail_(value) {
  return normalizeText_(value).replace(/^(?:\[Muncul lagi\]\s*)+/i, '');
}

function issueKey_(issue) {
  return JSON.stringify([
    normalizeText_(issue.situs),
    normalizeText_(issue.kategori),
    normalizeText_(issue.masalah),
    normalizeDetail_(issue.detail),
    normalizeText_(issue.halaman),
  ]);
}

function issueFromRow_(row, columns) {
  return {
    situs: row[columns.Situs],
    kategori: row[columns.Kategori],
    masalah: row[columns.Masalah],
    detail: row[columns.Detail],
    halaman: row[columns.Halaman],
  };
}

function monthlySheetName_(prefix, date = new Date()) {
  return `${prefix}-${Utilities.formatDate(date, 'Asia/Jakarta', 'yyyy-MM')}`;
}

function backfillIssueIndex_(spreadsheet, indexSheet) {
  if (indexSheet.getLastRow() > 1) return;
  const keys = new Set();
  for (const sheet of spreadsheet.getSheets()) {
    if (sheet.getName() !== ISSUE_SHEET_NAME && !/^Masalah-\d{4}-\d{2}$/.test(sheet.getName())) continue;
    const lastRow = sheet.getLastRow();
    const lastColumn = sheet.getLastColumn();
    if (lastRow < 2 || !lastColumn) continue;
    const headers = sheet.getRange(1, 1, 1, lastColumn).getValues()[0].map((value) => String(value || '').trim());
    const columns = Object.fromEntries(headers.map((header, index) => [header, index]));
    if (!['Situs', 'Kategori', 'Masalah', 'Detail', 'Halaman'].every((header) => header in columns)) continue;
    const rows = sheet.getRange(2, 1, lastRow - 1, lastColumn).getValues();
    for (const row of rows) {
      if (normalizeText_(row[columns.Situs]) && normalizeText_(row[columns.Masalah])) {
        keys.add(issueKey_(issueFromRow_(row, columns)));
      }
    }
  }
  if (keys.size) {
    indexSheet.getRange(2, 1, keys.size, 1).setValues([...keys].map((key) => [key]));
  }
  if (!indexSheet.isSheetHidden()) indexSheet.hideSheet();
}

function doPost(event) {
  try {
    const body = JSON.parse(event.postData.contents);
    const properties = PropertiesService.getScriptProperties();
    const expectedToken = properties.getProperty('CHERIO_SHARED_TOKEN');
    const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
    if (!expectedToken || body.token !== expectedToken) {
      return jsonResponse_({ ok: false, error: 'Token tidak valid.' });
    }
    if (!spreadsheetId) {
      return jsonResponse_({ ok: false, error: 'SPREADSHEET_ID belum diatur.' });
    }
    if (!Array.isArray(body.issues)) {
      return jsonResponse_({ ok: false, error: 'Daftar temuan tidak valid.' });
    }

    const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
    const issueSheet = getOrCreateSheet_(spreadsheet, monthlySheetName_(ISSUE_SHEET_NAME));
    const issueHeaders = ensureHeaders_(issueSheet, ISSUE_HEADERS);
    const columns = Object.fromEntries(issueHeaders.map((header, index) => [header, index]));
    const lastRow = issueSheet.getLastRow();
    const indexSheet = getOrCreateSheet_(spreadsheet, ISSUE_INDEX_SHEET_NAME);
    ensureHeaders_(indexSheet, ['Key']);
    backfillIssueIndex_(spreadsheet, indexSheet);
    const indexLastRow = indexSheet.getLastRow();
    const existingKeys = indexLastRow > 1
      ? indexSheet.getRange(2, 1, indexLastRow - 1, 1).getValues().flat()
      : [];
    const existing = new Set(existingKeys);

    const addedRows = [];
    const addedKeys = [];
    let skippedDuplicates = 0;
    for (const issue of body.issues) {
      const key = issueKey_(issue);
      if (existing.has(key)) {
        skippedDuplicates++;
        continue;
      }

      const row = Array(issueHeaders.length).fill('');
      row[columns.No] = lastRow + addedRows.length;
      row[columns.Tingkat] = normalizeText_(issue.tingkat);
      row[columns.Situs] = normalizeText_(issue.situs);
      row[columns.Kategori] = normalizeText_(issue.kategori);
      row[columns.Masalah] = normalizeText_(issue.masalah);
      const detail = normalizeDetail_(issue.detail);
      row[columns.Detail] = detail;
      row[columns.Halaman] = normalizeText_(issue.halaman);
      row[columns['Saran Perbaikan']] = normalizeText_(issue.saran);
      row[columns.Ditemukan] = new Date();
      addedRows.push(row);
      addedKeys.push([key]);
      existing.add(key);
    }

    if (addedRows.length) {
      const firstAddedRow = lastRow + 1;
      issueSheet.getRange(firstAddedRow, 1, addedRows.length, issueHeaders.length).setValues(addedRows);
      const statusColumn = columns.Status + 1;
      const validation = lastRow > 1
        ? issueSheet.getRange(lastRow, statusColumn).getDataValidation()
        : null;
      const statusValidation = validation || SpreadsheetApp.newDataValidation()
        .requireValueInList(['Baru', 'Dalam proses', 'Selesai'], true)
        .setAllowInvalid(false)
        .build();
      issueSheet.getRange(firstAddedRow, statusColumn, addedRows.length, 1).setDataValidation(statusValidation);
      indexSheet.getRange(indexSheet.getLastRow() + 1, 1, addedKeys.length, 1).setValues(addedKeys);
    }

    const historySheet = getOrCreateSheet_(spreadsheet, monthlySheetName_(HISTORY_SHEET_NAME));
    const historyHeaders = ensureHeaders_(historySheet, HISTORY_HEADERS);
    const historyRow = Array(historyHeaders.length).fill('');
    const historyColumns = Object.fromEntries(historyHeaders.map((header, index) => [header, index]));
    historyRow[historyColumns.Waktu] = new Date();
    historyRow[historyColumns.Mode] = normalizeText_(body.mode);
    historyRow[historyColumns['Rata-rata Skor']] = body.summary && body.summary.averageScore != null
      ? body.summary.averageScore
      : '';
    historyRow[historyColumns['Temuan Ditambahkan']] = addedRows.length;
    historyRow[historyColumns['Temuan Dilewati (Duplikat)']] = skippedDuplicates;
    historySheet.appendRow(historyRow);

    return jsonResponse_({
      ok: true,
      addedIssues: addedRows.length,
      skippedDuplicates,
      spreadsheetUrl: spreadsheet.getUrl(),
    });
  } catch (error) {
    return jsonResponse_({ ok: false, error: String(error && error.message || error) });
  }
}

function setupSpreadsheet() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  if (!spreadsheetId) throw new Error('Atur Script Property SPREADSHEET_ID terlebih dahulu.');

  const spreadsheet = SpreadsheetApp.openById(spreadsheetId);
  ensureHeaders_(getOrCreateSheet_(spreadsheet, monthlySheetName_(ISSUE_SHEET_NAME)), ISSUE_HEADERS);
  ensureHeaders_(getOrCreateSheet_(spreadsheet, monthlySheetName_(HISTORY_SHEET_NAME)), HISTORY_HEADERS);
  const indexSheet = getOrCreateSheet_(spreadsheet, ISSUE_INDEX_SHEET_NAME);
  ensureHeaders_(indexSheet, ['Key']);
  backfillIssueIndex_(spreadsheet, indexSheet);
  Logger.log(`Spreadsheet siap: ${spreadsheet.getUrl()}`);
}

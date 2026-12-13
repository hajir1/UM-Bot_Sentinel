const ISSUE_SHEET_NAME = 'Masalah';
const HISTORY_SHEET_NAME = 'Riwayat';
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
    const issueSheet = getOrCreateSheet_(spreadsheet, ISSUE_SHEET_NAME);
    const issueHeaders = ensureHeaders_(issueSheet, ISSUE_HEADERS);
    const columns = Object.fromEntries(issueHeaders.map((header, index) => [header, index]));
    const lastRow = issueSheet.getLastRow();
    const existingRows = lastRow > 1
      ? issueSheet.getRange(2, 1, lastRow - 1, issueHeaders.length).getValues()
      : [];
    const existing = new Set();

    for (const row of existingRows) {
      const key = issueKey_(issueFromRow_(row, columns));
      existing.add(key);
    }

    const addedRows = [];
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
      existing.add(key);
    }

    if (addedRows.length) {
      const firstAddedRow = lastRow + 1;
      issueSheet.getRange(firstAddedRow, 1, addedRows.length, issueHeaders.length).setValues(addedRows);
      const statusColumn = columns.Status + 1;
      if (lastRow > 1) {
        const validation = issueSheet.getRange(lastRow, statusColumn).getDataValidation();
        if (validation) {
          issueSheet.getRange(firstAddedRow, statusColumn, addedRows.length, 1).setDataValidation(validation);
        }
      }
    }

    const historySheet = getOrCreateSheet_(spreadsheet, HISTORY_SHEET_NAME);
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
  ensureHeaders_(getOrCreateSheet_(spreadsheet, ISSUE_SHEET_NAME), ISSUE_HEADERS);
  ensureHeaders_(getOrCreateSheet_(spreadsheet, HISTORY_SHEET_NAME), HISTORY_HEADERS);
  Logger.log(`Spreadsheet siap: ${spreadsheet.getUrl()}`);
}

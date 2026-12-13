import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../apps-script/Code.gs', import.meta.url), 'utf8');

class MockSheet {
  constructor(name, rows) {
    this.name = name;
    this.rows = rows.map((row) => row.slice());
  }

  getName() {
    return this.name;
  }

  getLastRow() {
    let last = this.rows.length;
    while (last && !this.rows[last - 1].some((value) => value !== '' && value != null)) last--;
    return last;
  }

  getLastColumn() {
    return Math.max(0, ...this.rows.map((row) => row.length));
  }

  getRange(row, column, rowCount = 1, columnCount = 1) {
    return new MockRange(this, row, column, rowCount, columnCount);
  }

  appendRow(row) {
    this.rows.push(row.slice());
  }

  isSheetHidden() {
    return false;
  }

  hideSheet() {}
}

class MockRange {
  constructor(sheet, row, column, rowCount, columnCount) {
    Object.assign(this, { sheet, row, column, rowCount, columnCount });
  }

  getValues() {
    return Array.from({ length: this.rowCount }, (_, rowOffset) =>
      Array.from({ length: this.columnCount }, (_, columnOffset) =>
        this.sheet.rows[this.row - 1 + rowOffset]?.[this.column - 1 + columnOffset] ?? '',
      ),
    );
  }

  setValues(values) {
    values.forEach((row, rowOffset) => {
      const targetRow = this.row - 1 + rowOffset;
      this.sheet.rows[targetRow] ||= [];
      row.forEach((value, columnOffset) => {
        this.sheet.rows[targetRow][this.column - 1 + columnOffset] = value;
      });
    });
  }

  setValue(value) {
    this.setValues([[value]]);
  }

  getDataValidation() {
    return null;
  }

  setDataValidation(validation) {
    this.validation = validation;
  }
}

function runPost(existingRows, issues) {
  const sheets = new Map([
    ['Masalah', new MockSheet('Masalah', existingRows)],
  ]);
  const spreadsheet = {
    getSheetByName: (name) => sheets.get(name) || null,
    insertSheet: (name) => {
      const sheet = new MockSheet(name, []);
      sheets.set(name, sheet);
      return sheet;
    },
    getSheets: () => [...sheets.values()],
    getUrl: () => 'https://docs.google.com/spreadsheets/d/test-sheet/edit',
  };
  const context = vm.createContext({
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => ({ CHERIO_SHARED_TOKEN: 'test-token', SPREADSHEET_ID: 'test-sheet' })[name],
      }),
    },
    SpreadsheetApp: {
      openById: () => spreadsheet,
      newDataValidation: () => ({
        requireValueInList() { return this; },
        setAllowInvalid() { return this; },
        build() { return { type: 'list' }; },
      }),
    },
    Utilities: {
      formatDate(date, timeZone) {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone,
          year: 'numeric',
          month: '2-digit',
        }).formatToParts(date);
        const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
        return `${values.year}-${values.month}`;
      },
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (content) => ({
        content,
        setMimeType() { return this; },
      }),
    },
    Logger: { log() {} },
  });
  vm.runInContext(source, context);

  const response = context.doPost({
    postData: {
      contents: JSON.stringify({
        token: 'test-token',
        mode: 'penuh',
        summary: { averageScore: 90 },
        issues,
      }),
    },
  });
  const month = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date());
  const date = Object.fromEntries(month.map((part) => [part.type, part.value]));
  return {
    body: JSON.parse(response.content),
    sheet: sheets.get(`Masalah-${date.year}-${date.month}`),
    index: sheets.get('Issue_Index'),
  };
}

const headers = [
  'No', 'Tingkat', 'Situs', 'Kategori', 'Masalah', 'Detail', 'Halaman',
  'Saran Perbaikan', 'Ditemukan', 'PIC', 'Status',
];

test('exact findings are not appended again regardless of status or recurrence label', () => {
  const existing = [
    headers,
    [1, 'Tinggi', 'UM', 'Konten mencurigakan', 'Indikator konten atau sumber eksternal mencurigakan',
      '[Muncul lagi] Script/iframe asing: about:blank', 'https://um.example/page/', '', new Date(), 'Farel', 'Selesai'],
  ];
  const issue = {
    tingkat: 'Tinggi',
    situs: 'UM',
    kategori: 'Konten mencurigakan',
    masalah: 'Indikator konten atau sumber eksternal mencurigakan',
    detail: 'Script/iframe asing: about:blank',
    halaman: 'https://um.example/page/',
  };
  const { body, sheet, index } = runPost(existing, [issue]);

  assert.equal(body.addedIssues, 0);
  assert.equal(body.skippedDuplicates, 1);
  assert.equal(sheet.getLastRow(), 1);
  assert.equal(index.getLastRow(), 2);
});

test('exact findings are skipped regardless of status, while different pages are appended', () => {
  const existing = [
    headers,
    [1, 'Tinggi', 'UM', 'Konten mencurigakan', 'Indikator konten atau sumber eksternal mencurigakan',
      'Script/iframe asing: about:blank', 'https://um.example/page/', '', new Date(), 'Farel', 'Dalam proses'],
  ];
  const issue = {
    tingkat: 'Tinggi',
    situs: 'UM',
    kategori: 'Konten mencurigakan',
    masalah: 'Indikator konten atau sumber eksternal mencurigakan',
    detail: 'Script/iframe asing: about:blank',
    halaman: 'https://um.example/page/',
  };
  const differentPage = { ...issue, halaman: 'https://um.example/other/' };
  const { body, sheet } = runPost(existing, [issue, differentPage]);

  assert.equal(body.addedIssues, 1);
  assert.equal(body.skippedDuplicates, 1);
  assert.equal(sheet.getLastRow(), 2);
  assert.equal(sheet.rows[1][5], 'Script/iframe asing: about:blank');
});

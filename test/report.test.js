import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWorkbook, telegramSummary } from '../src/report.js';

test('always includes the ignored-findings sheet and expired-rule rows', async () => {
  const wb = await buildWorkbook([], { mode: 'cepat', waktuWib: '01 Jan 2026', durasiMenit: '0.1' }, null, {
    expiredRules: [{ jenis: 'SEO', alasan: 'No longer valid', sampai: '2025-12-31' }],
  });
  const sheet = wb.getWorksheet('Diabaikan');
  assert.ok(sheet);
  assert.equal(sheet.getCell(5, 2).value, 'Kedaluwarsa');
  assert.equal(sheet.getCell(5, 8).value, 'No longer valid');
  assert.equal(sheet.getCell(5, 9).value, '2025-12-31');
});

test('Telegram summary always reports the ignored count', () => {
  const summary = telegramSummary([], { mode: 'cepat', waktuWib: '01 Jan 2026', ignoredCount: 0 });
  assert.match(summary, /Temuan diabaikan: <b>0<\/b>/);
});

test('Telegram summary links to Google Sheets when the full-run report URL is available', () => {
  const summary = telegramSummary([], {
    mode: 'crawl penuh',
    waktuWib: '01 Jan 2026',
    spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/example/edit',
  });
  assert.match(summary, /Buka Google Sheets/);
  assert.match(summary, /https:\/\/docs\.google\.com\/spreadsheets\/d\/example\/edit/);
});

test('workbook shows Lighthouse metric ranges and changed crawl coverage', async () => {
  const wb = await buildWorkbook([{
    site: { name: 'UM', url: 'https://um.example/' },
    finalUrl: 'https://um.example/',
    status: 'UP',
    issues: [],
    pages: [],
    links: [],
    images: [{
      url: 'https://um.example/broken.jpg',
      source: 'https://um.example/',
      status: 200,
      contentType: 'text/html',
      error: '',
      broken: true,
    }],
    lighthouse: {
      performance: 64,
      ranges: { performance: { min: 60, max: 68 } },
    },
  }], {
    mode: 'lengkap',
    modeKey: 'lengkap',
    waktuWib: '01 Jan 2026',
    durasiMenit: '0.1',
  }, {
    sejak: '2025-12-31T00:00:00.000Z',
    baru: [],
    diperbaiki: [],
    statusBerubah: [],
    cakupanBerubah: [{ situs: 'UM', dari: 'cepat · 2 halaman', ke: 'lengkap · 3 halaman' }],
  });

  const lighthouse = wb.getWorksheet('Lighthouse');
  let rangeCell;
  lighthouse.eachRow((row, rowNumber) => {
    row.eachCell((cell, columnNumber) => {
      if (cell.value === 'Rentang min-max (3 run)') rangeCell = { rowNumber, columnNumber };
    });
  });
  assert.ok(rangeCell);
  assert.equal(lighthouse.getCell(rangeCell.rowNumber + 1, rangeCell.columnNumber).value, 'performance: 60–68');

  const changes = wb.getWorksheet('Perubahan');
  assert.ok(changes.getSheetValues().flat().includes('CAKUPAN BERUBAH'));
  assert.ok(changes.getSheetValues().flat().some((value) => String(value).includes('tidak dihitung sebagai sudah diperbaiki')));

  const broken = wb.getWorksheet('Link Rusak');
  assert.ok(broken.getSheetValues().flat().includes('Content-Type'));
  assert.ok(broken.getSheetValues().flat().includes('text/html'));
});

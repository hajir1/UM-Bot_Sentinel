import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGoogleSheetsPayload, sendFullRunToGoogleSheets } from '../src/googleSheets.js';

const issue = {
  tingkat: 'Tinggi',
  situs: 'UM',
  kategori: 'Keamanan',
  masalah: 'Header HSTS tidak ada',
  detail: 'Strict-Transport-Security',
  halaman: 'https://um.example/',
  saran: 'Tambahkan header HSTS.',
};

test('Google Sheets payload contains findings and one compact score summary', () => {
  const payload = buildGoogleSheetsPayload([
    { status: 'UP', issues: [issue], pages: [{ url: 'https://um.example/a' }] },
    { status: 'UP', issues: [], pages: [{ url: 'https://um.example/b' }] },
  ], { modeKey: 'penuh' }, 'secret');

  assert.equal(payload.summary.averageScore, 95);
  assert.deepEqual(payload.issues, [{
    tingkat: 'Tinggi',
    situs: 'UM',
    kategori: 'Keamanan',
    masalah: 'Header HSTS tidak ada',
    detail: 'Strict-Transport-Security',
    halaman: 'https://um.example/',
    saran: 'Tambahkan header HSTS.',
  }]);
  assert.equal('pages' in payload, false);
});

test('Google Sheets payload expands grouped findings into one actionable row per page', () => {
  const payload = buildGoogleSheetsPayload([{
    status: 'UP',
    issues: [{
      ...issue,
      masalah: 'Meta description kosong (3 halaman)',
      detail: 'https://um.example/a\nhttps://um.example/b\n… +1 lagi',
      pageUrls: ['https://um.example/a', 'https://um.example/b', 'https://um.example/c'],
    }],
  }], { modeKey: 'penuh' }, 'secret');

  assert.deepEqual(payload.issues.map(({ masalah, detail, halaman }) => ({ masalah, detail, halaman })), [
    { masalah: 'Meta description kosong', detail: '', halaman: 'https://um.example/a' },
    { masalah: 'Meta description kosong', detail: '', halaman: 'https://um.example/b' },
    { masalah: 'Meta description kosong', detail: '', halaman: 'https://um.example/c' },
  ]);
});

test('Google Sheets delivery requires credentials and reports rejected responses', async () => {
  await assert.rejects(
    sendFullRunToGoogleSheets({ url: '', token: 'secret', results: [], meta: { modeKey: 'penuh' } }),
    /SHEETS_WEB_APP_URL/,
  );
  const payloads = [];
  const response = await sendFullRunToGoogleSheets({
    url: 'https://script.google.com/macros/s/test/exec',
    token: 'secret',
    results: [{ status: 'UP', issues: [] }],
    meta: { modeKey: 'penuh' },
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://script.google.com/macros/s/test/exec');
      payloads.push(JSON.parse(options.body));
      return { ok: true, status: 200, json: async () => ({ ok: true, addedIssues: 0 }) };
    },
  });
  assert.equal(response.addedIssues, 0);
  assert.equal(payloads[0].token, 'secret');

  await assert.rejects(
    sendFullRunToGoogleSheets({
      url: 'https://script.google.com/macros/s/test/exec',
      token: 'secret',
      results: [],
      meta: { modeKey: 'penuh' },
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: 'Token tidak valid.' }) }),
    }),
    /Token tidak valid/,
  );
});

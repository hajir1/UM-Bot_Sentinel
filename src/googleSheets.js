import { healthScore } from './checkSite.js';

function toSheetIssue(issue) {
  return {
    tingkat: issue.tingkat || '',
    situs: issue.situs || '',
    kategori: issue.kategori || '',
    masalah: issue.masalah || '',
    detail: issue.detail || '',
    halaman: issue.halaman || '',
    saran: issue.saran || '',
  };
}

function toSheetIssues(issue) {
  const row = toSheetIssue(issue);
  const pages = [...new Set(issue.pageUrls || [])].filter(Boolean);
  if (!pages.length) return [row];

  return pages.map((halaman) => ({
    ...row,
    masalah: row.masalah.replace(/\s+\(\d+ halaman\)$/, ''),
    detail: '',
    halaman,
  }));
}

export function buildGoogleSheetsPayload(results, meta, token) {
  const issues = results.flatMap((result) => result.issues.flatMap(toSheetIssues));
  const scores = results
    .map((result) => healthScore(result.issues, result.status))
    .filter((score) => Number.isFinite(score));

  return {
    token,
    mode: meta.modeKey,
    generatedAt: new Date().toISOString(),
    summary: {
      averageScore: scores.length
        ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length)
        : null,
    },
    issues,
  };
}

export async function sendFullRunToGoogleSheets({ url, token, results, meta, fetchImpl = fetch }) {
  if (!url) throw new Error('SHEETS_WEB_APP_URL belum diatur.');
  if (!token) throw new Error('SHEETS_WEB_APP_TOKEN belum diatur.');
  if (meta.modeKey !== 'penuh') throw new Error('Google Sheets hanya menerima mode penuh.');

  const payload = buildGoogleSheetsPayload(results, meta, token);
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000),
  });
  let body;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Apps Script mengembalikan respons non-JSON (HTTP ${response.status}).`);
  }
  if (!response.ok || body.ok !== true) {
    throw new Error(body.error || `Pengiriman ke Google Sheets gagal (HTTP ${response.status}).`);
  }
  return body;
}

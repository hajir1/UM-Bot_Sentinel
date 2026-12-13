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

function detailForPage(issue, page) {
  if (issue.masalah === 'Judul halaman kembar') {
    const title = String(issue.detail || '').match(/^"([\s\S]*?)"\s*→/);
    if (title) return `Judul yang sama: ${title[1]}`;
  }
  const line = String(issue.detail || '').split(/\r?\n/).find((value) => value.includes(page));
  return line ? line.replace(page, '').replace(/^\s*→?\s*/, '').trim() : '';
}

function toSheetIssues(issue, result) {
  const row = toSheetIssue(issue);
  if (issue.kategori === 'Bug' && /^\d+ link rusak\b/.test(issue.masalah)) {
    const brokenLinks = (result.links || []).filter((link) => link.broken);
    if (brokenLinks.length) {
      return brokenLinks.map((link) => {
        const status = link.status ? `HTTP ${link.status}` : link.error || 'status tidak diketahui';
        const text = link.text ? `\nTeks link: ${link.text}` : '';
        return {
          ...row,
          masalah: `Link ${link.internal ? 'internal' : 'eksternal'} rusak`,
          detail: `${link.url} [${status}]${text}`,
          halaman: link.source || row.halaman,
          saran: 'Perbaiki URL atau ubah/hapus link pada halaman sumber.',
        };
      });
    }
  }
  if (issue.kategori === 'Bug' && /^\d+ gambar rusak\b/.test(issue.masalah)) {
    const brokenImages = (result.images || []).filter((image) => image.broken);
    if (brokenImages.length) {
      return brokenImages.map((image) => {
        const status = image.status ? `HTTP ${image.status}` : image.error || 'status tidak diketahui';
        return {
          ...row,
          masalah: 'Gambar rusak',
          detail: `${image.url} [${status}; ${image.contentType || 'content-type tidak diketahui'}]`,
          halaman: image.source || row.halaman,
          saran: 'Unggah ulang gambar atau perbaiki URL-nya.',
        };
      });
    }
  }

  const pages = [...new Set(issue.pageUrls || [])].filter(Boolean);
  if (!pages.length) return [row];

  return pages.map((halaman) => ({
    ...row,
    masalah: row.masalah.replace(/\s+\(\d+ halaman\)$/, ''),
    detail: detailForPage(issue, halaman),
    halaman,
  }));
}

export function buildGoogleSheetsPayload(results, meta, token) {
  const issues = results.flatMap((result) =>
    result.issues.flatMap((issue) => toSheetIssues(issue, result))
  );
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

// Menyiapkan data untuk dashboard web: data.json (hasil terakhir) dan history.json (riwayat ringkas).
import { readFile, writeFile } from 'node:fs/promises';
import { healthScore, LEVELS } from './checkSite.js';

const MAX_HISTORY = 400; // Covers roughly six months at the updated schedule.

export function summarizeSite(r) {
  const count = Object.fromEntries(LEVELS.map((l) => [l, r.issues.filter((i) => i.tingkat === l).length]));
  const lh = r.lighthouse && !r.lighthouse.error ? r.lighthouse : null;
  return {
    name: r.site.name,
    url: r.site.url,
    tier: r.site.tier ?? null,
    status: r.status,
    score: healthScore(r.issues, r.status),
    http: r.httpStatus || 0,
    responseMs: r.responseMs ?? null,
    sslDays: r.ssl?.ok ? r.ssl.daysLeft : null,
    sslValidTo: r.ssl?.ok ? r.ssl.validTo : null,
    pages: r.pages.length,
    pagesError: r.pages.filter((p) => p.status === 0 || p.status >= 400).length,
    pagesNotChecked: r.pagesNotChecked || 0,
    menuPagesNotChecked: r.menuPagesNotChecked || 0,
    externalMenuLinks: r.externalMenuLinks || 0,
    linksChecked: r.links.length,
    linksBroken: r.links.filter((l) => l.broken).length,
    imagesChecked: r.images.length,
    imagesBroken: r.images.filter((i) => i.broken).length,
    issues: count,
    lighthouse: lh,
    wp: r.security?.wpVersion || '',
    blockedBy: r.blockedBy || '',
    lastUpdate: r.lastUpdate || null,
    lastUpdateDays: r.lastUpdateDays ?? null,
    durationSec: Math.round((r.durationMs || 0) / 1000),
    homeAttempts: r.homeAttempts ?? 1,
  };
}

export function buildDashboardData(results, meta) {
  const now = new Date().toISOString();
  return {
    meta: { ...meta, generatedAt: now },
    sites: results.map((r) => ({ ...summarizeSite(r), checkedAt: now, mode: meta.modeKey, scopeMode: meta.modeKey, scopePages: r.pages.length })),
    issues: results.flatMap((r) => r.issues),
    broken: results.flatMap((r) => [
      ...r.links.filter((l) => l.broken).map((l) => ({ situs: r.site.name, jenis: l.internal ? 'Link internal' : 'Link eksternal', url: l.url, status: l.status || 0, error: l.error, teks: l.text, sumber: l.source })),
      ...r.images.filter((i) => i.broken).map((i) => ({ situs: r.site.name, jenis: 'Gambar', url: i.url, status: i.status || 0, contentType: i.contentType || '', error: i.error, teks: '', sumber: i.source })),
      ...r.pages.filter((p) => p.status === 0 || p.status >= 400).map((p) => ({ situs: r.site.name, jenis: 'Halaman error', url: p.url, status: p.status || 0, error: p.error || '', teks: '', sumber: p.from || '' })),
    ]),
    pages: results.flatMap((r) =>
      r.pages.map((p) => ({ situs: r.site.name, url: p.url, status: p.status, ms: p.ms, title: p.title || '', h1: p.h1Count ?? '', desc: p.desc ?? '', textLength: p.textLength ?? 0, contentHash: p.contentHash || '', from: p.from || '' }))
    ),
    security: results.map((r) => ({ situs: r.site.name, ssl: r.ssl?.ok ? { days: r.ssl.daysLeft, validTo: r.ssl.validTo, issuer: r.ssl.issuer } : null, ...(({ httpRedirect, hsts, csp, xfo, xcto, referrer, server, poweredBy, generator, wpVersion, isWordPress }) => ({ httpRedirect, hsts: !!hsts, csp: !!csp, xfo: !!xfo || /frame-ancestors/i.test(csp || ''), xcto: !!xcto, referrer: !!referrer, server: [server, poweredBy].filter(Boolean).join(' | '), generator, wpVersion, isWordPress: !!isWordPress }))(r.security || {}), robots: r.robots || '', sitemap: r.sitemap || '' })),
  };
}

export async function appendHistory(file, data) {
  let hist = [];
  try {
    hist = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(hist)) hist = [];
  } catch {}
  hist.push({
    time: data.meta.generatedAt,
    mode: data.meta.modeKey,
    scope: data.meta.scope || null,
    trigger: data.meta.trigger || 'lokal',
    durationSec: data.meta.durationSec ?? Math.round(Number(data.meta.durasiMenit || 0) * 60),
    tiers: data.meta.tiers || [],
    only: data.meta.only || '',
    ok: data.meta.ok !== false,
    error: data.meta.error || '',
    sites: data.sites.map((s) => ({ name: s.name, status: s.status, score: s.score, pages: s.pages, mode: s.mode, broken: s.linksBroken + s.imagesBroken + s.pagesError, kritis: s.issues.Kritis, tinggi: s.issues.Tinggi, perf: s.lighthouse?.performance ?? null })),
  });
  hist = hist.slice(-MAX_HISTORY);
  await writeFile(file, JSON.stringify(hist));
  return hist;
}

/** Gabungkan hasil cek sebagian situs (--only) dengan data sebelumnya, supaya dashboard tetap menampilkan semua situs. */
export function mergeData(prev, cur, siteOrder = []) {
  if (!prev?.sites) return cur;
  const fresh = new Set(cur.sites.map((s) => s.name));
  const keep = (arr) => (arr || []).filter((x) => !fresh.has(x.situs));
  const sites = [...prev.sites.filter((s) => !fresh.has(s.name)), ...cur.sites];
  const idx = (n) => {
    const i = siteOrder.indexOf(n);
    return i < 0 ? 999 : i;
  };
  sites.sort((a, b) => idx(a.name) - idx(b.name));
  return {
    meta: { ...cur.meta, partial: true },
    sites,
    issues: [...keep(prev.issues), ...cur.issues],
    broken: [...keep(prev.broken), ...cur.broken],
    pages: [...keep(prev.pages), ...cur.pages],
    security: [...keep(prev.security), ...cur.security],
  };
}

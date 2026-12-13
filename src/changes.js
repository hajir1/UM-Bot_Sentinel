// Membandingkan masalah run ini dengan run sebelumnya: mana yang BARU dan mana yang SUDAH DIPERBAIKI.
// Hanya situs yang dicek di run ini yang dibandingkan.

// Kunci masalah tanpa angka, supaya "3 link rusak" dan "5 link rusak" dianggap masalah yang sama
const key = (i) => `${i.situs}|${i.kategori}|${String(i.masalah).replace(/\s*\(\d+ halaman\)/, '').replace(/\d+([.,]\d+)?/g, '#')}`;

const normalizeTitle = (title) => String(title || '')
  .toLowerCase()
  .replace(/\b(?:19|20)\d{2}\b|\b\d{1,2}\b/g, ' ')
  .replace(/[^\p{L}\s]/gu, ' ')
  .split(/\s+/)
  .filter((word) => word.length > 2);

function titleChangedTotally(previous, current) {
  const oldWords = new Set(normalizeTitle(previous));
  const newWords = new Set(normalizeTitle(current));
  if (!oldWords.size || !newWords.size) return false;
  const intersection = [...oldWords].filter((word) => newWords.has(word)).length;
  return intersection / new Set([...oldWords, ...newWords]).size <= 0.2;
}

function isLikelyStaticPage(url) {
  try {
    const path = new URL(url).pathname;
    return !/\/(?:berita|news|artikel|blog|agenda|kegiatan|event|pengumuman|warta|tag|category|author)(?:\/|$)|\/(?:19|20)\d{2}(?:\/|$)/i.test(path);
  } catch {
    return false;
  }
}

export function detectContentChanges(prevData, results, threshold = 0.6) {
  if (!prevData?.pages) return [];
  const changeThreshold = Number.isFinite(Number(threshold)) && Number(threshold) >= 0 && Number(threshold) <= 1
    ? Number(threshold)
    : 0.6;
  const previousPages = new Map(prevData.pages.map((page) => [`${page.situs}|${page.url}`, page]));
  const findings = [];
  for (const result of results) {
    for (const page of result.pages) {
      const previous = previousPages.get(`${result.site.name}|${page.url}`);
      if (!previous) continue;
      const hashChanged = Boolean(previous.contentHash && page.contentHash && previous.contentHash !== page.contentHash);
      const oldLength = Number(previous.textLength);
      const newLength = Number(page.textLength);
      const lengthChanged = hashChanged && Number.isFinite(oldLength) && oldLength >= 0 &&
        Number.isFinite(newLength) && newLength >= 0 && Math.abs(newLength - oldLength) / Math.max(oldLength, 1) > changeThreshold;
      const titleChanged = isLikelyStaticPage(page.url) && titleChangedTotally(previous.title, page.title);
      if (!lengthChanged && !titleChanged) continue;
      findings.push({
        situs: result.site.name,
        tingkat: 'Sedang',
        kategori: 'Perubahan konten',
        masalah: 'Perubahan konten terdeteksi',
        detail: `Title lama: "${previous.title || '(kosong)'}" → title baru: "${page.title || '(kosong)'}". Panjang teks: ${Number.isFinite(oldLength) ? oldLength : 'tidak diketahui'} → ${Number.isFinite(newLength) ? newLength : 'tidak diketahui'} karakter.`,
        halaman: page.url,
        saran: 'Verifikasi perubahan halaman; pastikan bukan penggantian konten yang tidak disengaja.',
      });
    }
  }
  return findings;
}

export function compareIssues(prevData, results, meta = {}) {
  if (!prevData?.issues) return null;
  const checked = new Set(results.map((r) => r.site.name));
  const prevMap = new Map(prevData.issues.filter((i) => checked.has(i.situs)).map((i) => [key(i), i]));
  const cur = results.flatMap((r) => r.issues);
  const curKeys = new Set(cur.map(key));
  const baru = cur.filter((i) => !prevMap.has(key(i)) && i.kategori !== 'Bot');
  const previousSites = new Map((prevData.sites || []).map((site) => [site.name, site]));
  const previousPages = new Map();
  for (const page of prevData.pages || []) {
    if (!previousPages.has(page.situs)) previousPages.set(page.situs, []);
    previousPages.get(page.situs).push(page.url);
  }
  const cakupanBerubah = [];
  const changedScopeSites = new Set();
  for (const result of results) {
    const previous = previousSites.get(result.site.name);
    if (!previous) {
      changedScopeSites.add(result.site.name);
      cakupanBerubah.push({
        situs: result.site.name,
        dari: 'cakupan sebelumnya tidak diketahui',
        ke: `${meta.modeKey || meta.mode || 'unknown'} · ${result.pages.length} halaman`,
      });
      continue;
    }
    const oldMode = previous.mode || prevData.meta?.modeKey;
    const newMode = meta.modeKey || meta.mode || 'unknown';
    const oldPages = typeof previous.pages === 'number'
      ? previous.pages
      : (previousPages.get(result.site.name) || []).length;
    const newPages = result.pages.length;
    const oldUrls = previousPages.get(result.site.name) || [];
    const newUrls = result.pages.map((page) => page.url);
    const sameUrls = oldUrls.length === oldPages &&
      oldUrls.length === newUrls.length &&
      oldUrls.every((url) => newUrls.includes(url));
    if (oldMode !== newMode || oldPages !== newPages || (oldUrls.length && !sameUrls)) {
      changedScopeSites.add(result.site.name);
      cakupanBerubah.push({
        situs: result.site.name,
        dari: `${oldMode || 'tidak diketahui'} · ${oldPages} halaman`,
        ke: `${newMode} · ${newPages} halaman`,
      });
    }
  }
  const diperbaiki = [...prevMap.entries()]
    .filter(([k, i]) => !curKeys.has(k) && i.kategori !== 'Bot' && !changedScopeSites.has(i.situs))
    .map(([, i]) => i);

  // perubahan status situs (UP ↔ DOWN)
  const prevStatus = new Map((prevData.sites || []).map((s) => [s.name, s.status]));
  const statusBerubah = results
    .filter((r) => prevStatus.has(r.site.name) && prevStatus.get(r.site.name) !== r.status)
    .map((r) => ({ situs: r.site.name, dari: prevStatus.get(r.site.name), ke: r.status }));

  return { sejak: prevData.meta?.generatedAt || null, baru, diperbaiki, statusBerubah, cakupanBerubah };
}

export function eventAlerts(prevData, results, changes) {
  const previous = new Map((prevData?.sites || []).map((site) => [site.name, site]));
  const status = results
    .filter((result) => {
      const before = previous.get(result.site.name)?.status;
      return (before === 'UP' && result.status === 'DOWN') || (before === 'DOWN' && result.status === 'UP');
    })
    .map((result) => ({ situs: result.site.name, dari: previous.get(result.site.name).status, ke: result.status }));
  const critical = (changes?.baru || []).filter((issue) => issue.tingkat === 'Kritis');
  const ssl = [];
  for (const result of results) {
    const oldDays = previous.get(result.site.name)?.sslDays;
    const newDays = result.ssl?.ok ? result.ssl.daysLeft : null;
    if (typeof oldDays !== 'number' || typeof newDays !== 'number') continue;
    for (const threshold of [14, 7]) {
      if (oldDays > threshold && newDays <= threshold) ssl.push({ situs: result.site.name, threshold, days: newDays });
    }
  }
  return { status, critical, ssl };
}

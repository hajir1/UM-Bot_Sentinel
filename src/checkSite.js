// Semua pengecekan untuk SATU situs. Semuanya read-only (GET/HEAD saja):
// tidak login, tidak mengisi/submit form, tidak memindai kerentanan.
import { request, probe, limiter, sslInfo, detectBlock } from './http.js';
import { analyzePage, parseSitemap, absolute } from './analyze.js';

export const LEVELS = ['Kritis', 'Tinggi', 'Sedang', 'Rendah'];

const hostOf = (u) => {
  try {
    return new URL(u).host.replace(/^www\./, '');
  } catch {
    return '';
  }
};

function versionLess(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y;
  }
  return false;
}

// Link yang layak di-crawl sebagai halaman (bukan file, bukan admin, bukan query/feed)
const NOT_PAGE = /\.(pdf|jpe?g|png|gif|webp|svg|ico|zip|rar|7z|docx?|xlsx?|pptx?|mp4|mp3|avi|mov|xml|txt|css|js|json)$/i;
const SKIP_PATH = /\/(wp-admin|wp-login\.php|wp-json|xmlrpc\.php|feed|comments\/feed|wp-content|wp-includes|cdn-cgi)(\/|$)|\/page\/\d+\/?$|\/(tag|author)\//i;

export async function checkSite(site, settings, ctx = {}) {
  const full = ctx.mode === 'penuh';
  const S = { ...settings, ...site };
  if (full) {
    // mode crawl penuh: batas jauh lebih besar
    S.maxPages = site.crawlMaxPages ?? settings.crawlMaxPages ?? 1500;
    S.maxLinks = site.crawlMaxLinks ?? settings.crawlMaxLinks ?? 4000;
    S.maxImages = site.crawlMaxImages ?? settings.crawlMaxImages ?? 2000;
  }
  const started = Date.now();
  const issues = [];
  const add = (tingkat, kategori, masalah, detail = '', halaman = site.url, saran = '', pageUrls = []) =>
    issues.push({
      situs: site.name,
      tingkat,
      kategori,
      masalah,
      detail: String(detail).slice(0, 1000),
      halaman,
      saran,
      ...(pageUrls.length ? { pageUrls } : {}),
    });

  const run = limiter(S.concurrency, S.delayMs);
  const req = (url, o = {}) => run(() => request(url, { timeoutMs: S.timeoutMs, ...o }));
  const prb = (url) => run(() => probe(url, { timeoutMs: S.timeoutMs }));

  const result = {
    site,
    status: 'UP',
    httpStatus: 0,
    finalUrl: site.url,
    responseMs: null,
    homeAttempts: 0,
    ssl: null,
    security: {},
    pages: [],
    links: [],
    images: [],
    menuPagesNotChecked: 0,
    externalMenuLinks: 0,
    lighthouse: null,
    issues,
  };

  const baseHost = hostOf(site.url);
  const u = new URL(site.url);

  // ---------- 1. Beranda: bisa diakses? ----------
  let home;
  for (let attempt = 1; attempt <= 3; attempt++) {
    home = await req(site.url);
    result.homeAttempts = attempt;
    const shouldRetry = (!home.ok || home.status >= 500) && ![403, 429].includes(home.status);
    if (!shouldRetry || attempt === 3) break;
    const delay = S.homeRetryDelayMs === 0 ? 0 : 5000 + Math.floor(Math.random() * 5001);
    if (delay) await new Promise((r) => setTimeout(r, delay));
  }
  result.httpStatus = home.status;
  result.responseMs = home.ms;
  result.finalUrl = home.url;

  // SSL dicek walaupun situs down
  if (u.protocol === 'https:') {
    const ssl = await sslInfo(u.hostname);
    result.ssl = ssl;
    if (!ssl.ok) add('Tinggi', 'Keamanan', 'Sertifikat SSL tidak bisa dicek', ssl.error);
    else {
      if (ssl.daysLeft < 0) add('Kritis', 'Keamanan', 'Sertifikat SSL sudah kedaluwarsa', `Habis ${ssl.validTo.toISOString().slice(0, 10)}`, site.url, 'Perpanjang sertifikat SSL segera.');
      else if (ssl.daysLeft <= 7) add('Tinggi', 'Pemeliharaan', `SSL habis dalam ${ssl.daysLeft} hari`, `Habis ${ssl.validTo.toISOString().slice(0, 10)}`, site.url, 'Perpanjang sertifikat SSL.');
      else if (ssl.daysLeft <= S.sslWarnDays) add('Sedang', 'Pemeliharaan', `SSL habis dalam ${ssl.daysLeft} hari`, `Habis ${ssl.validTo.toISOString().slice(0, 10)}`, site.url, 'Pastikan perpanjangan otomatis berjalan.');
      if (!ssl.authorized && ssl.authError && ssl.daysLeft >= 0)
        add('Tinggi', 'Keamanan', 'Sertifikat SSL tidak valid', ssl.authError, site.url, 'Periksa rantai sertifikat (intermediate) dan nama domain.');
    }
  }

  if (!home.ok || home.status >= 500) {
    result.status = 'DOWN';
    add('Kritis', 'Ketersediaan', 'Situs tidak bisa diakses', home.error || `HTTP ${home.status}`, site.url, 'Hubungi pengelola server/UPT TIK.');
    result.durationMs = Date.now() - started;
    return result;
  }
  const blockedBy = detectBlock(home);
  if (blockedBy) {
    // Request bot ditolak firewall: hasil cek lain tidak bisa dipercaya, jadi berhenti di sini.
    result.status = 'DIBLOKIR';
    result.blockedBy = blockedBy;
    add('Tinggi', 'Bot', `Bot ditolak firewall (HTTP ${home.status}, ${blockedBy})`, 'Situs kemungkinan normal untuk pengunjung, tetapi request bot ditolak. Pengecekan lain untuk situs ini dilewati.', site.url, 'Minta UPT TIK mem-whitelist bot ini (IP, User-Agent "UM-Web-Monitor", atau header token).');
    result.durationMs = Date.now() - started;
    return result;
  }
  if (home.status >= 400) {
    result.status = 'ERROR';
    add('Kritis', 'Ketersediaan', `Beranda mengembalikan HTTP ${home.status}`, home.url, site.url);
  }
  if (hostOf(home.url) !== baseHost) {
    add('Sedang', 'Ketersediaan', 'Beranda dialihkan ke domain lain', `→ ${home.url}`, site.url, 'Pastikan pengalihan ini memang disengaja.');
  }
  if (home.ms > S.slowMs) {
    add(home.ms > S.slowMs * 2 ? 'Tinggi' : 'Sedang', 'Performa', `Beranda lambat (${(home.ms / 1000).toFixed(1)} detik)`, `Waktu respons server ${home.ms} ms`, site.url, 'Aktifkan cache halaman / periksa beban server.');
  }

  // ---------- 2. Keamanan pasif (header & pengalihan HTTPS) ----------
  const h = home.headers;
  const sec = {
    hsts: h.get('strict-transport-security') || '',
    csp: h.get('content-security-policy') || '',
    xfo: h.get('x-frame-options') || '',
    xcto: h.get('x-content-type-options') || '',
    referrer: h.get('referrer-policy') || '',
    permissions: h.get('permissions-policy') || '',
    server: h.get('server') || '',
    poweredBy: h.get('x-powered-by') || '',
  };
  result.security = sec;
  if (home.url.startsWith('https:') && !sec.hsts) add('Sedang', 'Keamanan', 'Header HSTS tidak ada', 'Strict-Transport-Security', site.url, 'Tambahkan header Strict-Transport-Security.');
  if (!sec.xcto) add('Rendah', 'Keamanan', 'Header X-Content-Type-Options tidak ada', '', site.url, 'Tambahkan "X-Content-Type-Options: nosniff".');
  if (!sec.xfo && !/frame-ancestors/i.test(sec.csp)) add('Rendah', 'Keamanan', 'Perlindungan clickjacking tidak ada', 'X-Frame-Options / CSP frame-ancestors', site.url, 'Tambahkan "X-Frame-Options: SAMEORIGIN".');
  if (!sec.csp) add('Rendah', 'Keamanan', 'Header Content-Security-Policy tidak ada', '', site.url);
  if (!sec.referrer) add('Rendah', 'Keamanan', 'Header Referrer-Policy tidak ada', '', site.url);
  if (/\d/.test(sec.server) || /\d/.test(sec.poweredBy))
    add('Rendah', 'Keamanan', 'Versi software server terlihat publik', [sec.server, sec.poweredBy].filter(Boolean).join(' | '), site.url, 'Sembunyikan versi di header Server / X-Powered-By.');

  if (u.protocol === 'https:') {
    const httpUrl = site.url.replace(/^https:/, 'http:');
    const plain = await req(httpUrl, { wantBody: false });
    sec.httpRedirect = plain.ok ? plain.url : `gagal: ${plain.error}`;
    if (plain.ok && plain.url.startsWith('http:') && plain.status < 400)
      add('Tinggi', 'Keamanan', 'Versi HTTP tidak dialihkan ke HTTPS', httpUrl, site.url, 'Paksa redirect 301 dari http:// ke https://.');
  }

  // ---------- 3. Analisis beranda ----------
  const homeA = analyzePage(home.body || '', home.url, ctx.suspiciousConfig, S.navSelector);
  result.home = homeA;
  const generator = homeA.generator;
  const wpMatch = generator.match(/WordPress\s+([\d.]+)/i);
  sec.generator = generator;
  sec.wpVersion = wpMatch ? wpMatch[1] : '';
  if (wpMatch) {
    add('Rendah', 'Keamanan', 'Versi WordPress terlihat publik', generator, site.url, 'Hapus meta generator.');
    if (ctx.latestWp && versionLess(wpMatch[1], ctx.latestWp))
      add('Sedang', 'Pemeliharaan', `WordPress belum versi terbaru (${wpMatch[1]} → ${ctx.latestWp})`, generator, site.url, 'Update WordPress, tema, dan plugin.');
  }

  // Branding
  if (!homeA.favicon) add('Rendah', 'Branding', 'Favicon tidak ditemukan', '', site.url, 'Pasang favicon logo UM.');
  if (!homeA.ogImage) add('Rendah', 'Branding', 'og:image tidak ada (pratinjau saat dibagikan ke medsos kosong)', '', site.url, 'Atur gambar share default (mis. lewat Yoast/RankMath).');
  if (!homeA.ogTitle) add('Rendah', 'Branding', 'og:title tidak ada', '', site.url);
  const year = new Date().getFullYear();
  if (homeA.footerYear && homeA.footerYear < year)
    add('Rendah', 'Branding', `Tahun copyright di footer usang (${homeA.footerYear})`, `Tahun sekarang ${year}`, site.url, 'Perbarui teks footer atau gunakan tahun otomatis.');
  if (!homeA.viewport) add('Sedang', 'SEO', 'Meta viewport tidak ada (tampilan HP bisa rusak)', '', site.url);
  if (!homeA.lang) add('Rendah', 'SEO', 'Atribut lang pada <html> tidak ada', '', site.url);

  // ---------- 4. robots.txt & sitemap ----------
  const origin = new URL(home.url).origin;
  const robots = await req(origin + '/robots.txt');
  const robotsTxt = robots.ok && robots.status === 200 && !/<html/i.test(robots.body) ? robots.body : '';
  result.robots = robotsTxt ? 'ada' : 'tidak ada';
  if (!robotsTxt) add('Rendah', 'SEO', 'robots.txt tidak ditemukan', origin + '/robots.txt', site.url);
  if (/^\s*disallow:\s*\/\s*$/im.test(robotsTxt) && /user-agent:\s*\*/i.test(robotsTxt)) {
    // cek apakah "Disallow: /" berlaku untuk semua bot
    const block = robotsTxt.split(/user-agent:/i).find((b) => /^\s*\*/.test(b)) || '';
    if (/^\s*disallow:\s*\/\s*$/im.test(block)) add('Kritis', 'SEO', 'robots.txt memblokir seluruh situs dari Google', 'Disallow: /', origin + '/robots.txt', 'Hapus "Disallow: /" jika situs harus muncul di Google.');
  }
  if (homeA.noindex) add('Kritis', 'SEO', 'Beranda diberi noindex (tidak akan muncul di Google)', 'meta robots noindex', site.url, 'Di WordPress: Settings → Reading → hilangkan centang "Discourage search engines".');

  const sitemapCandidates = [
    ...[...robotsTxt.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => absolute(m[1], origin)).filter(Boolean),
    origin + '/wp-sitemap.xml',
    origin + '/sitemap_index.xml',
    origin + '/sitemap.xml',
  ];
  let sitemapUrls = [];
  const lastmods = [];
  result.sitemap = '';
  for (const sm of [...new Set(sitemapCandidates)]) {
    const r = await req(sm);
    if (!(r.ok && r.status === 200 && /<(urlset|sitemapindex)/i.test(r.body))) continue;
    result.sitemap = sm;
    const parsed = parseSitemap(r.body);
    lastmods.push(...parsed.items.map((x) => x.lastmod).filter(Boolean));
    if (parsed.type === 'urlset') sitemapUrls = parsed.items;
    else {
      const children = await Promise.all(parsed.items.map(async (s) => {
        const rs = await req(absolute(s.loc, sm) || s.loc);
        return rs.ok && rs.status === 200 ? parseSitemap(rs.body).items : [];
      }));
      for (const items of children) {
        sitemapUrls.push(...items);
        lastmods.push(...items.map((x) => x.lastmod).filter(Boolean));
      }
    }
    break;
  }
  // Kesegaran konten: tanggal update terbaru di sitemap
  const times = lastmods.map((x) => Date.parse(x)).filter((t) => !isNaN(t) && t <= Date.now() + 86400000);
  if (times.length) {
    const last = new Date(Math.max(...times));
    result.lastUpdate = last.toISOString();
    const days = Math.floor((Date.now() - last) / 86400000);
    result.lastUpdateDays = days;
    if (days > 90) add('Sedang', 'Branding', `Konten tidak diperbarui ${days} hari`, `Update terakhir menurut sitemap: ${last.toISOString().slice(0, 10)}`, site.url, 'Unggah berita/kegiatan terbaru agar situs terlihat aktif.');
    else if (days > 30) add('Rendah', 'Branding', `Konten tidak diperbarui ${days} hari`, `Update terakhir menurut sitemap: ${last.toISOString().slice(0, 10)}`, site.url, 'Unggah berita/kegiatan terbaru agar situs terlihat aktif.');
  }
  if (!result.sitemap) add('Sedang', 'SEO', 'Sitemap XML tidak ditemukan', 'robots.txt, /wp-sitemap.xml, /sitemap_index.xml, /sitemap.xml', site.url, 'Aktifkan sitemap (Yoast/RankMath/bawaan WordPress).');

  // ---------- 5. Pilih halaman yang dicek ----------
  const sameSite = (x) => hostOf(x) === hostOf(home.url) || hostOf(x) === baseHost;
  const usableUrl = (x) => {
    try {
      const u = new URL(x, home.url);
      return /^https?:$/.test(u.protocol) && !u.search && !u.hash && !/\/cdn-cgi\//i.test(u.pathname);
    } catch {
      return false;
    }
  };
  const crawlable = (x) => {
    if (!usableUrl(x) || !sameSite(x) || NOT_PAGE.test(new URL(x, home.url).pathname)) return false;
    try {
      return !SKIP_PATH.test(new URL(x).pathname);
    } catch {
      return false;
    }
  };
  const norm = (x) => {
    const url = new URL(x, home.url);
    if (sameSite(url.href)) url.protocol = new URL(home.url).protocol;
    return url.href;
  };
  const seen = new Set([norm(home.url), norm(site.url)]);
  const foundOn = new Map(); // url halaman -> halaman tempat link-nya ditemukan
  const queue = [];
  const enqueue = (x, from, allowExternal = false) => {
    if (!x || !usableUrl(x)) return false;
    x = norm(x);
    const pathname = new URL(x).pathname;
    if (seen.has(x) || (!allowExternal && !crawlable(x)) || NOT_PAGE.test(pathname) || SKIP_PATH.test(pathname)) return false;
    seen.add(x);
    if (from) foundOn.set(x, from);
    queue.push(x);
    return true;
  };
  const navUrls = new Set(homeA.navLinks);
  result.externalMenuLinks = [...navUrls].filter((url) => !sameSite(url)).length;
  const menuCandidates = [];
  const pinnedUrls = (S.pinnedPages || []).filter(usableUrl).map((url) => absolute(url, home.url)).filter(Boolean);
  const newestSitemapPages = Number.isFinite(Number(S.newestSitemapPages))
    ? Math.max(0, Math.floor(Number(S.newestSitemapPages)))
    : 5;
  const newestFirst = sitemapUrls
    .filter((x) => {
      if (!usableUrl(x.loc)) return false;
      const url = absolute(x.loc, origin);
      return url && usableUrl(url) && sameSite(url);
    })
    .sort((a, b) => (b.lastmod || '').localeCompare(a.lastmod || ''));
  if (full) {
    newestFirst.forEach((x) => enqueue(absolute(x.loc, origin), 'sitemap'));
    for (const url of pinnedUrls) enqueue(url, 'menu', true);
    homeA.links.forEach((l) => enqueue(l.url, 'beranda'));
  } else {
    for (const url of navUrls) {
      if (enqueue(url, 'menu')) menuCandidates.push(norm(url));
    }
    for (const url of pinnedUrls) enqueue(url, 'menu', true);
    let sitemapAdded = 0;
    for (const entry of newestFirst) {
      if (sitemapAdded >= newestSitemapPages) break;
      if (enqueue(absolute(entry.loc, origin), 'sitemap')) sitemapAdded++;
    }
    homeA.links.forEach((l) => enqueue(l.url, 'beranda'));
  }
  result.sitemapUrlCount = sitemapUrls.length;

  // ---------- 6. Cek tiap halaman (mode penuh: crawl mengikuti link internal) ----------
  const saved = full && ctx.crawlState?.version === 1 &&
    ctx.crawlState.site === site.name && ctx.crawlState.siteUrl === site.url
    ? ctx.crawlState
    : null;
  const analyses = [
    { url: home.url, a: homeA },
    ...(saved?.analyses || []).filter((item) => item.url !== home.url),
  ];
  const pageSet = new Set([home.url]);
  result.pages.push({ ...pageRow(home.url, home, homeA), from: 'beranda' });
  if (saved) {
    const savedSeen = new Set(saved.seen || []);
    const newlyDiscovered = queue.filter((url) => !savedSeen.has(url));
    const previousPages = (saved.pages || []).filter((page) => page.url !== home.url);
    result.pages.push(...previousPages);
    previousPages.forEach((page) => {
      pageSet.add(page.url);
      if (page.finalUrl) pageSet.add(page.finalUrl);
    });
    (saved.seen || []).forEach((url) => seen.add(url));
    (saved.foundOn || []).forEach(([url, from]) => foundOn.set(url, from));
    queue.splice(0, queue.length, ...new Set([...(saved.queue || []), ...newlyDiscovered]));
  }
  const checkPage = async (p) => {
    const r = await req(p);
    pageSet.add(p);
    if (!r.ok) {
      return { url: p, status: 0, ms: r.ms, error: r.error, from: foundOn.get(p) || '' };
    }
    if (r.url !== p) pageSet.add(r.url);
    const a = /html/i.test(r.contentType) ? analyzePage(r.body, r.url, ctx.suspiciousConfig) : null;
    if (a && r.status < 400) {
      analyses.push({ url: r.url, a });
      if (full) a.links.forEach((l) => enqueue(l.url, r.url));
    }
    return { ...pageRow(p, r, a), from: foundOn.get(p) || '' };
  };
  let lastLog = Date.now();
  let pagesSinceCheckpoint = 0;
  const checkpointPages = Math.max(1, Math.floor(Number(ctx.crawlCheckpointPages) || 200));
  while (queue.length && result.pages.length < S.maxPages) {
    const untilCheckpoint = full && ctx.onCrawlCheckpoint
      ? checkpointPages - pagesSinceCheckpoint
      : S.concurrency * 5;
    const batch = queue.splice(0, Math.min(S.concurrency * 5, untilCheckpoint, S.maxPages - result.pages.length));
    result.pages.push(...(await Promise.all(batch.map(checkPage))));
    pagesSinceCheckpoint += batch.length;
    if (full && ctx.onCrawlCheckpoint &&
      (pagesSinceCheckpoint >= checkpointPages || !queue.length || result.pages.length >= S.maxPages)) {
      if (queue.length && result.pages.length < S.maxPages) {
        await ctx.onCrawlCheckpoint({
          version: 1,
          site: site.name,
          siteUrl: site.url,
          pages: result.pages.filter((page) => page.url !== home.url),
          analyses: analyses.filter((item) => item.url !== home.url),
          queue: queue.slice(),
          seen: [...seen],
          foundOn: [...foundOn],
        });
      } else if (!queue.length) {
        await ctx.onCrawlCheckpoint({
          version: 1,
          site: site.name,
          siteUrl: site.url,
          pages: result.pages.filter((page) => page.url !== home.url),
          analyses: analyses.filter((item) => item.url !== home.url),
          queue: [],
          seen: [...seen],
          foundOn: [...foundOn],
        });
      }
      pagesSinceCheckpoint = 0;
    }
    if (full && Date.now() - lastLog > 30000) {
      console.log(`  … ${site.name}: ${result.pages.length} halaman dicek, ${queue.length} antre`);
      lastLog = Date.now();
    }
  }
  result.pagesNotChecked = queue.length;
  const checkedPages = new Set(result.pages.map((page) => page.url));
  result.menuPagesNotChecked = menuCandidates.filter((url) => !checkedPages.has(url)).length;
  if (full && queue.length)
    add('Rendah', 'Bot', `Crawl berhenti di batas ${S.maxPages} halaman`, `${queue.length} halaman belum dicek. Naikkan crawlMaxPages di sites.yml jika perlu.`, site.url);

  // Masalah per halaman, digabung per jenis supaya laporan tidak kebanjiran
  const group = new Map();
  const g = (tingkat, kategori, masalah, detail, saran = '', pageUrl = '') => {
    const k = `${tingkat}|${kategori}|${masalah}`;
    if (!group.has(k)) group.set(k, { tingkat, kategori, masalah, urls: [], pageUrls: [], saran });
    const item = group.get(k);
    item.urls.push(detail);
    if (Array.isArray(pageUrl)) item.pageUrls.push(...pageUrl);
    else if (pageUrl) item.pageUrls.push(pageUrl);
  };
  for (const p of result.pages) {
    const from = p.from && p.from !== 'sitemap' ? ` ← ditautkan dari ${p.from}` : p.from === 'sitemap' ? ' ← dari sitemap' : '';
    if (p.status === 0) g('Tinggi', 'Bug', 'Halaman tidak bisa dibuka', `${p.url} (${p.error})${from}`, '', p.url);
    else if (p.status >= 400) g(p.status >= 500 ? 'Kritis' : 'Tinggi', 'Bug', `Halaman error HTTP ${p.status}`, `${p.url}${from}`, 'Perbaiki link/halaman atau buat redirect 301 ke halaman yang benar.', p.url);
  }
  const titles = new Map();
  for (const { url, a } of analyses) {
    const suspicious = a.suspicious || {};
    const indicators = [
      suspicious.keywords?.length ? `Kata kunci: ${suspicious.keywords.slice(0, 5).map((x) => `"${x.word}" — “…${x.context}…”`).join('; ')}` : '',
      suspicious.hiddenLinks?.length ? `Link asing tersembunyi: ${suspicious.hiddenLinks.slice(0, 5).map((x) => `${x.url}${x.text ? ` (${x.text})` : ''}`).join('; ')}` : '',
      suspicious.externalEmbeds?.length ? `Script/iframe asing: ${suspicious.externalEmbeds.slice(0, 5).join('; ')}` : '',
      suspicious.badInline?.length ? `Script inline mencurigakan: ${suspicious.badInline.slice(0, 5).map((x) => `${x.pattern} (${x.evidence})`).join('; ')}` : '',
      suspicious.metaRefresh?.length ? `Meta refresh ke domain asing: ${suspicious.metaRefresh.slice(0, 5).map((x) => `${x.url} (${x.evidence})`).join('; ')}` : '',
      suspicious.externalForms?.length ? `Form ke domain asing: ${suspicious.externalForms.slice(0, 5).map((x) => `${x.url} (${x.evidence})`).join('; ')}` : '',
    ].filter(Boolean);
    if (indicators.length) {
      const isHome = url === home.url;
      add(isHome && indicators.length > 1 ? 'Kritis' : 'Tinggi', 'Konten mencurigakan', 'Indikator konten atau sumber eksternal mencurigakan', indicators.join('\n'), url, 'Verifikasi konten dan sumber daya secara manual sebelum menghapusnya.');
    }
    if (a.errorText) g('Tinggi', 'Bug', 'Halaman menampilkan teks error', `${url} → "${a.errorText}"`, '', url);
    if (!a.title) g('Sedang', 'SEO', 'Judul halaman (title) kosong', url, '', url);
    else {
      titles.set(a.title, [...(titles.get(a.title) || []), url]);
    }
    if (a.h1Count === 0) g('Sedang', 'SEO', 'Tidak ada H1', url, '', url);
    else if (a.h1Count > 1) g('Rendah', 'SEO', 'Lebih dari satu H1', url, '', url);
    if (!a.canonical) g('Rendah', 'SEO', 'Tag canonical tidak ada', url, '', url);
    if (a.mixed.length) g('Sedang', 'Keamanan', 'Mixed content (aset http:// di halaman https://)', `${url} → ${a.mixed.slice(0, 3).join(', ')}`, 'Ganti URL aset menjadi https://.', url);
    if (a.imgNoAlt) g('Rendah', 'SEO', 'Gambar tanpa atribut alt', `${url} (${a.imgNoAlt} gambar)`, '', url);
    if (url !== home.url && a.noindex) g('Sedang', 'SEO', 'Halaman diberi noindex', url, '', url);
  }
  for (const [t, urls] of titles) if (urls.length > 1) g('Rendah', 'SEO', 'Judul halaman kembar', `"${t}" → ${urls.join(', ')}`, '', urls);
  for (const v of group.values()) {
    const n = v.urls.length;
    add(
      v.tingkat,
      v.kategori,
      n > 1 ? `${v.masalah} (${n} halaman)` : v.masalah,
      v.urls.slice(0, 8).join('\n') + (n > 8 ? `\n… +${n - 8} lagi` : ''),
      (v.urls[0].match(/https?:\/\/[^\s,]+/) || [site.url])[0],
      v.saran,
      [...new Set(v.pageUrls)],
    );
  }

  // ---------- 7. Link rusak ----------
  const ignore = (S.ignoreLinkHosts || []).map((x) => x.replace(/^www\./, ''));
  const linkMap = new Map();
  for (const { url, a } of analyses)
    for (const l of a.links) {
      const k = l.url;
      if (pageSet.has(k)) continue; // sudah dicek sebagai halaman
      const lh = hostOf(k);
      const menu = navUrls.has(k);
      if (!menu && ignore.some((d) => lh === d || lh.endsWith('.' + d))) continue;
      if (!linkMap.has(k)) linkMap.set(k, { url: k, text: l.text, source: url, menu });
    }
  // utamakan link internal
  const menuLinks = [...linkMap.values()].filter((link) => link.menu);
  const linkList = [...linkMap.values()]
    .sort((a, b) => Number(b.menu) - Number(a.menu) || Number(!sameSite(a.url)) - Number(!sameSite(b.url)))
    .slice(0, Math.max(S.maxLinks, menuLinks.length));
  // halaman yang error juga dihitung sebagai "link rusak" dari beranda
  await Promise.all(
    linkList.map(async (l) => {
      const r = await prb(l.url);
      const internal = sameSite(l.url);
      let broken = false;
      if (!r.ok) broken = !/Timeout/.test(r.error) || internal; // timeout di web luar dianggap meragukan
      else if (internal) broken = r.status >= 400;
      else broken = [404, 410].includes(r.status) || r.status >= 500;
      result.links.push({ ...l, internal, status: r.status, error: r.error || '', broken });
    })
  );
  const brokenLinks = result.links.filter((l) => l.broken);
  if (brokenLinks.length) {
    const internalN = brokenLinks.filter((l) => l.internal).length;
    add(
      internalN ? 'Tinggi' : 'Sedang',
      'Bug',
      `${brokenLinks.length} link rusak (${internalN} internal, ${brokenLinks.length - internalN} eksternal)`,
      brokenLinks
        .slice(0, 10)
        .map((l) => `${l.url} [${l.status || l.error}] di ${l.source}`)
        .join('\n'),
      brokenLinks[0].source,
      'Lihat sheet "Link Rusak" untuk daftar lengkap.'
    );
  }

  // ---------- 8. Gambar rusak ----------
  const imgMap = new Map();
  for (const { url, a } of analyses) for (const i of a.images) if (!imgMap.has(i.url)) imgMap.set(i.url, { url: i.url, source: url });
  const imgList = [...imgMap.values()].slice(0, S.maxImages);
  await Promise.all(
    imgList.map(async (i) => {
      const r = await prb(i.url);
      const contentType = r.contentType || '';
      const exempt = [403, 429].includes(r.status);
      const notAnImage = r.status < 400 && !/^image\//i.test(contentType) && !/^application\/octet-stream(?:\s*;|$)/i.test(contentType);
      const broken = !exempt && (!r.ok || r.status >= 400 || notAnImage);
      result.images.push({ ...i, status: r.status, contentType, error: r.error || '', broken });
    })
  );
  const brokenImgs = result.images.filter((i) => i.broken);
  if (brokenImgs.length)
    add('Sedang', 'Bug', `${brokenImgs.length} gambar rusak`, brokenImgs.slice(0, 10).map((i) => `${i.url} [${i.status || i.error}; ${i.contentType || 'content-type tidak diketahui'}] di ${i.source}`).join('\n'), brokenImgs[0].source, 'Unggah ulang gambar atau perbaiki URL-nya.');

  // ---------- 9. Pemeliharaan WordPress (hanya URL publik) ----------
  if (wpMatch || /wp-content/.test(home.body || '')) {
    sec.isWordPress = true;
    const readme = await req(origin + '/readme.html');
    if (readme.ok && readme.status === 200 && /wordpress/i.test(readme.body))
      add('Rendah', 'Keamanan', 'File readme.html WordPress bisa diakses publik', origin + '/readme.html', site.url, 'Hapus file readme.html.');
    const uploads = await req(origin + '/wp-content/uploads/');
    if (uploads.ok && uploads.status === 200 && /<title>\s*Index of/i.test(uploads.body))
      add('Sedang', 'Keamanan', 'Directory listing aktif di /wp-content/uploads/', origin + '/wp-content/uploads/', site.url, 'Matikan directory listing (Options -Indexes).');
  }

  // ---------- 10. Lighthouse (mode lengkap) ----------
  if (ctx.lighthouse) {
    const lh = await ctx.lighthouse(home.url);
    result.lighthouse = lh;
    if (lh?.error) add('Rendah', 'Performa', 'Lighthouse gagal dijalankan', lh.error, home.url);
    else if (lh) {
      if (lh.performance < 50) add(lh.performance < 30 ? 'Tinggi' : 'Sedang', 'Performa', `Skor performa mobile rendah (${lh.performance}/100)`, `LCP ${lh.lcp}s, TBT ${lh.tbt}ms, CLS ${lh.cls}`, home.url, 'Kompres gambar, aktifkan cache, kurangi plugin/script.');
      if (lh.seo < 80) add('Sedang', 'SEO', `Skor SEO Lighthouse rendah (${lh.seo}/100)`, '', home.url);
      if (lh.accessibility < 70) add('Rendah', 'Aksesibilitas', `Skor aksesibilitas rendah (${lh.accessibility}/100)`, '', home.url);
      if (lh.lcp > 4) add('Sedang', 'Performa', `LCP lambat (${lh.lcp} detik, ideal < 2,5 detik)`, '', home.url);
      if (lh.cls > 0.25) add('Sedang', 'Performa', `Tata letak bergeser saat dimuat (CLS ${lh.cls})`, '', home.url);
    }
  }

  result.durationMs = Date.now() - started;
  return result;
}

function pageRow(url, r, a) {
  return {
    url,
    finalUrl: r.url,
    status: r.status,
    ms: r.ms,
    title: a?.title || '',
    titleLen: a?.title?.length || 0,
    desc: a ? (a.desc ? a.desc.length : 0) : '',
    h1Count: a ? a.h1Count : '',
    h1: a?.h1 || '',
    canonical: a?.canonical || '',
    noindex: a?.noindex || false,
    links: a?.links.length || 0,
    images: a?.images.length || 0,
    contentHash: a?.contentHash || '',
    textLength: a?.textLength ?? 0,
    error: a?.errorText || '',
  };
}

/** Skor kesehatan 0–100 dari jumlah masalah. */
export function healthScore(issues, status) {
  if (status === 'DIBLOKIR') return null; // tidak bisa dinilai
  if (status && status !== 'UP') return 0;
  const w = { Kritis: 30, Tinggi: 10, Sedang: 4, Rendah: 1 };
  return Math.max(0, 100 - issues.reduce((s, i) => s + (w[i.tingkat] || 0), 0));
}

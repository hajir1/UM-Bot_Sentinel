// Analisis isi HTML satu halaman: SEO, branding, konten error, mixed content.
import * as cheerio from 'cheerio';

const ERROR_TEXT =
  /(fatal error|parse error|warning:\s.{0,200}on line \d+|error establishing a database connection|there has been a critical error|database error|404 not found|halaman tidak ditemukan|page not found|nothing found|tidak ditemukan apa pun)/i;

export function absolute(href, base) {
  try {
    const u = new URL(href, base);
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}

export function analyzePage(html, pageUrl, suspiciousConfig = {}, navSelectorOverride = '') {
  const $ = cheerio.load(html);
  const isHttps = pageUrl.startsWith('https:');

  const title = $('head > title').first().text().trim();
  const desc = ($('meta[name="description" i]').attr('content') || '').trim();
  const h1s = $('h1')
    .map((_, el) => $(el).text().trim())
    .get();
  const canonical = $('link[rel="canonical"]').attr('href') || '';
  const lang = $('html').attr('lang') || '';
  const viewport = $('meta[name="viewport" i]').attr('content') || '';
  const robots = ($('meta[name="robots" i]').attr('content') || '').toLowerCase();
  const ogTitle = $('meta[property="og:title"]').attr('content') || '';
  const ogImage = $('meta[property="og:image"]').attr('content') || '';
  const favicon = $('link[rel~="icon"], link[rel="shortcut icon"], link[rel="apple-touch-icon"]').attr('href') || '';
  const generator = $('meta[name="generator" i]')
    .map((_, el) => $(el).attr('content'))
    .get()
    .join(' | ');

  const pageHost = new URL(pageUrl).hostname.replace(/^www\./, '').toLowerCase();
  const rootHost = (host) => (host.endsWith('.um.ac.id') ? 'um.ac.id' : host);
  const trustedDomains = (suspiciousConfig.trustedDomains || []).map((host) => String(host).toLowerCase().replace(/^www\./, ''));
  const externalUrl = (raw) => {
    const url = absolute(raw, pageUrl);
    if (!url) return null;
    try {
      const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
      const root = rootHost(pageHost);
      if (host === root || host.endsWith(`.${root}`)) return null;
      if (trustedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return null;
      return url;
    } catch {
      return null;
    }
  };
  const hiddenLinks = [];
  $('a[href]').each((_, el) => {
    const raw = ($(el).attr('href') || '').trim();
    const url = externalUrl(raw);
    if (!url) return;
    let node = el;
    let hidden = false;
    while (node && node.type === 'tag') {
      const style = (node.attribs?.style || '').replace(/\s+/g, '').toLowerCase();
      if (
        node.attribs?.hidden !== undefined ||
        node.attribs?.['aria-hidden'] === 'true' ||
        /display:none|visibility:hidden|opacity:0(?:;|$)/.test(style) ||
        /(?:width|height):0(?:px|%|em|rem)?(?:;|$)/.test(style) ||
        /(?:left|top):-\d{3,}(?:px|em|rem)/.test(style) ||
        /translate(?:x|3d)?\([^)]*-\d{3,}px/i.test(style)
      ) {
        hidden = true;
        break;
      }
      node = node.parent;
    }
    if (hidden) hiddenLinks.push({ url, text: $(el).text().trim().slice(0, 80) });
  });
  const externalEmbeds = [];
  $('script[src], iframe[src]').each((_, el) => {
    const url = externalUrl($(el).attr('src') || '');
    if (url && new URL(url).hostname.toLowerCase() !== 'static.cloudflareinsights.com') externalEmbeds.push(url);
  });

  // Mixed content: sumber http:// di halaman https://
  const mixed = [];
  if (isHttps) {
    $('img[src], script[src], iframe[src], source[src], video[src], audio[src], link[rel="stylesheet"][href]').each((_, el) => {
      const v = $(el).attr('src') || $(el).attr('href');
      if (v && /^http:\/\//i.test(v.trim())) mixed.push(v.trim());
    });
  }

  // Link & gambar
  const validLink = (raw) => {
    if (!raw || /^(mailto:|tel:|javascript:|#|data:|whatsapp:)/i.test(raw) || /[?#]/.test(raw) || /\/cdn-cgi\//i.test(raw)) return null;
    const url = absolute(raw, pageUrl);
    return url && /^https?:/.test(url) ? url : null;
  };
  const links = [];
  $('a[href]').each((_, el) => {
    const raw = ($(el).attr('href') || '').trim();
    const url = validLink(raw);
    if (url) links.push({ url, text: $(el).text().trim().slice(0, 80) });
  });
  const defaultNavSelector =
    'nav a[href], header a[href], [role="navigation"] a[href], .menu a[href], [class*="menu"] a[href], [id*="menu"] a[href], .wp-block-navigation a[href]';
  const navElements = navSelectorOverride
    ? $(navSelectorOverride).filter('a[href]').add($(navSelectorOverride).find('a[href]'))
    : $(defaultNavSelector);
  const navLinks = [...new Set(navElements.map((_, el) => validLink(($(el).attr('href') || '').trim())).get().filter(Boolean))];
  const images = [];
  $('img').each((_, el) => {
    const raw = ($(el).attr('src') || $(el).attr('data-src') || $(el).attr('data-lazy-src') || '').trim();
    if (!raw || raw.startsWith('data:') || /[?#]/.test(raw) || /\/cdn-cgi\//i.test(raw)) return;
    const abs = absolute(raw, pageUrl);
    if (abs && /^https?:/.test(abs)) images.push({ url: abs, alt: $(el).attr('alt') });
  });
  const imgNoAlt = images.filter((i) => i.alt === undefined).length;

  // Teks halaman (tanpa script/style) untuk deteksi error & tahun copyright
  $('script, style, noscript').remove();
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  const errMatch = text.match(ERROR_TEXT);
  const keywords = [...new Set((suspiciousConfig.keywords || [])
    .map((word) => String(word).trim())
    .filter(Boolean)
    .filter((word) => text.toLowerCase().includes(word.toLowerCase())))].map((word) => {
      const i = text.toLowerCase().indexOf(word.toLowerCase());
      return { word, context: text.slice(Math.max(0, i - 60), Math.min(text.length, i + word.length + 60)) };
    });

  // Tahun copyright di footer (ambil tahun terbesar di sekitar © / copyright / hak cipta)
  const footerText = ($('footer').text() || text.slice(-3000)).replace(/\s+/g, ' ');
  let footerYear = null;
  const re = /(?:©|&copy;|copyright|hak cipta)[^0-9]{0,30}((?:19|20)\d{2})(?:\s*[-–—]\s*((?:19|20)\d{2}))?/gi;
  let m;
  while ((m = re.exec(footerText))) {
    const y = Math.max(Number(m[1]), Number(m[2] || 0));
    footerYear = Math.max(footerYear || 0, y);
  }

  return {
    title,
    desc,
    h1Count: h1s.length,
    h1: h1s[0] || '',
    canonical,
    lang,
    viewport,
    noindex: robots.includes('noindex'),
    ogTitle,
    ogImage,
    favicon,
    generator,
    mixed: [...new Set(mixed)],
    links,
    navLinks,
    images,
    imgNoAlt,
    errorText: errMatch ? errMatch[0] : '',
    suspicious: { keywords, hiddenLinks, externalEmbeds: [...new Set(externalEmbeds)] },
    textLength: text.length,
    footerYear,
  };
}

/** Ambil daftar URL dari sitemap XML (urlset atau sitemapindex). */
export function parseSitemap(xml) {
  const $ = cheerio.load(xml, { xmlMode: true });
  const isIndex = $('sitemapindex').length > 0;
  const locs = (sel) =>
    $(sel)
      .map((_, el) => ({
        loc: $(el).find('loc').first().text().trim(),
        lastmod: $(el).find('lastmod').first().text().trim(),
      }))
      .get()
      .filter((x) => x.loc);
  return isIndex ? { type: 'index', items: locs('sitemap') } : { type: 'urlset', items: locs('url') };
}

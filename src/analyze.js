// Analisis isi HTML satu halaman: SEO, branding, konten error, mixed content.
import * as cheerio from 'cheerio';
import { createHash } from 'node:crypto';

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
  const enabled = (name) => suspiciousConfig.patterns?.[name] !== false;
  const evidence = (source, index, length) =>
    source.slice(Math.max(0, index - 40), Math.min(source.length, index + length + 40)).replace(/\s+/g, ' ').slice(0, 120);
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
  const badInline = [];
  $('script:not([src])').each((_, el) => {
    const source = $(el).text();
    const patterns = [
      ['evalAtob', /eval\s*\(\s*atob\s*\(/gi],
      ['documentWriteUnescape', /document\.write\s*\(\s*unescape\s*\(/gi],
      ['longFromCharCode', /String\.fromCharCode\s*\(([^)]{80,})\)/gi],
      ['longBase64', /["'`]([A-Za-z0-9+/]{256,}={0,2})["'`]/g],
    ];
    for (const [name, pattern] of patterns) {
      if (!enabled(name)) continue;
      for (const match of source.matchAll(pattern)) {
        badInline.push({ pattern: name, evidence: evidence(source, match.index, match[0].length) });
      }
    }
    if (enabled('externalRedirect')) {
      const redirects = /(?:window\.)?location(?:\.href)?\s*=\s*['"](https?:\/\/[^'"]+)['"]/gi;
      for (const match of source.matchAll(redirects)) {
        if (externalUrl(match[1])) badInline.push({ pattern: 'externalRedirect', evidence: evidence(source, match.index, match[0].length) });
      }
    }
  });
  const metaRefresh = [];
  if (enabled('metaRefresh')) {
    $('meta[http-equiv]').each((_, el) => {
      if (($(el).attr('http-equiv') || '').trim().toLowerCase() !== 'refresh') return;
      const content = $(el).attr('content') || '';
      const match = content.match(/(?:^|;)\s*url\s*=\s*(?:"([^"]+)"|'([^']+)'|([^;]+))/i);
      const url = externalUrl((match?.[1] || match?.[2] || match?.[3] || '').trim());
      if (url && /^https?:/i.test(url)) metaRefresh.push({ url, evidence: content.slice(0, 120) });
    });
  }
  const externalForms = [];
  if (enabled('externalForms')) {
    $('form[action]').each((_, el) => {
      const action = ($(el).attr('action') || '').trim();
      const url = externalUrl(action);
      if (url && /^https?:/i.test(url)) externalForms.push({ url, evidence: action.slice(0, 120) });
    });
  }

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
    if (!raw || /^(mailto:|tel:|javascript:|#|data:|whatsapp:)/i.test(raw) || /\/cdn-cgi\//i.test(raw)) return null;
    const url = absolute(raw, pageUrl);
    if (!url || !/^https?:/i.test(url)) return null;
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const internal = host === pageHost || host === 'um.ac.id' || host.endsWith('.um.ac.id');
    const tracking = [...parsed.searchParams.keys()].some((key) => /^(utm_.*|fbclid|gclid)$/i.test(key));
    if (!internal && parsed.search && tracking) return null;
    return url;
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
  const addImage = (raw, alt) => {
    const value = (raw || '').trim();
    if (!value || /\/cdn-cgi\//i.test(value)) return;
    const abs = absolute(value, pageUrl);
    if (!abs || !/^https?:/i.test(abs)) return;
    const parsed = new URL(abs);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    const internal = host === pageHost || host === 'um.ac.id' || host.endsWith('.um.ac.id');
    const tracking = [...parsed.searchParams.keys()].some((key) => /^(utm_.*|fbclid|gclid)$/i.test(key));
    if (!internal && parsed.search && tracking) return;
    images.push({ url: abs, alt });
  };
  const addSrcset = (srcset, alt) => {
    let candidate = '';
    const candidates = [];
    for (const character of srcset || '') {
      if (character === ',') {
        if (/^\s*data:/i.test(candidate) && !candidate.includes(',')) {
          candidate += character;
          continue;
        }
        candidates.push(candidate);
        candidate = '';
      } else {
        candidate += character;
      }
    }
    candidates.push(candidate);
    for (const item of candidates) addImage(item.trim().split(/\s+/)[0], alt);
  };
  $('img').each((_, el) => {
    const alt = $(el).attr('alt');
    for (const attr of ['src', 'data-src', 'data-lazy-src']) addImage($(el).attr(attr), alt);
    for (const attr of ['srcset', 'data-srcset']) addSrcset($(el).attr(attr), alt);
  });
  $('source[srcset], source[data-srcset]').each((_, el) => {
    addSrcset($(el).attr('srcset'), undefined);
    addSrcset($(el).attr('data-srcset'), undefined);
  });
  $('[style]').each((_, el) => {
    const style = $(el).attr('style') || '';
    for (const match of style.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) addImage(match[2], undefined);
  });
  const uniqueImages = [...new Map(images.map((image) => [image.url, image])).values()];
  const imgNoAlt = $('img').filter((_, el) => $(el).attr('alt') === undefined).length;

  // Teks halaman (tanpa script/style) untuk deteksi error & tahun copyright
  $('script, style, noscript').remove();
  const text = $('body').text().replace(/\s+/g, ' ').trim();
  const contentHash = createHash('sha256').update(text).digest('hex');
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
    images: uniqueImages,
    imgNoAlt,
    errorText: errMatch ? errMatch[0] : '',
    suspicious: {
      keywords,
      hiddenLinks,
      externalEmbeds: [...new Set(externalEmbeds)],
      badInline,
      metaRefresh,
      externalForms,
    },
    textLength: text.length,
    contentHash,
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

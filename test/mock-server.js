// Situs WordPress tiruan untuk uji coba bot tanpa internet.
// Berisi beberapa masalah yang sengaja dibuat: halaman 404/500, gambar rusak,
// teks error WordPress, judul kembar, H1 ganda, footer usang, dan 30 halaman berita (untuk uji crawl).
import http from 'node:http';

const page = (title, body, extra = '') =>
  `<!doctype html><html lang="id"><head><title>${title}</title><meta name="viewport" content="width=device-width">` +
  `<meta name="generator" content="WordPress 6.1.1">${extra}<link rel="icon" href="/fav.ico"></head>` +
  `<body><header><nav class="primary-navigation"><ul>` +
  `<li><a href="/penerimaan/">Penerimaan</a></li><li><a href="/pendidikan/">Pendidikan</a><ul class="sub-menu">` +
  `<li><a href="/ppid/">PPID</a></li><li><a href="/kontak/">Kontak</a></li></ul></li>` +
  `<li><a href="http://localhost:8096/">Portal Subdomain</a></li></ul></nav></header><h1>${title}</h1>${body}` +
  `<footer>© 2023 Situs Uji</footer></body></html>`;

const NEWS = 30;
const SITEMAP_PAGES = Array.from({ length: 35 }, (_, i) => `/sitemap-only/${i + 1}/`);
let retryCount = 0;
export function startMockServer(port = 8099) {
  const server = http.createServer((req, res) => {
    const u = req.url.split('?')[0];
    const send = (code, body, type = 'text/html; charset=utf-8') => {
      res.writeHead(code, { 'content-type': type, server: 'Apache/2.4.41' });
      res.end(req.method === 'HEAD' ? '' : body);
    };
    if (u === '/')
      return send(200, page('Beranda Situs Uji',
        `<a href="/hilang/">Link mati</a><a href="https://www.instagram.com/um">IG</a><a href="/berita/1/">Berita terbaru</a>` +
        `<a href="/berita/?utm_source=mock">Query jangan dicek</a><a href="/#top">Anchor jangan dicek</a>` +
        `<a href="/cdn-cgi/l/email-protection">Cloudflare path</a><a href="mailto:test@example.com">Email</a>` +
        `<img src="/img/ok.png" alt="ok"><img src="/img/rusak.png" alt="rusak">`,
        '<meta name="description" content="Situs uji"><meta property="og:image" content="/img/ok.png">'));
    if (u === '/retry') {
      retryCount++;
      if (retryCount < 3) return send(503, 'Temporary unavailable');
      return send(200, page('Retry Site', '<p>Recovered after transient failures.</p>'));
    }
    if (u === '/robots.txt') return send(200, 'User-agent: *\nDisallow: /wp-admin/\nSitemap: /sitemap.xml', 'text/plain');
    if (u === '/sitemap.xml')
      return send(200, `<?xml version="1.0"?><urlset>${[
        ...['/penerimaan/', '/pendidikan/', '/ppid/', '/kontak/', '/berita/', '/rusak-server/'],
        ...SITEMAP_PAGES,
      ].map((p, i) => `<url><loc>http://localhost:${port}${p}</loc><lastmod>${new Date(Date.UTC(2026, 0, i + 1)).toISOString()}</lastmod></url>`).join('')}</urlset>`, 'application/xml');
    if (['/penerimaan/', '/pendidikan/', '/ppid/', '/kontak/'].includes(u))
      return send(200, page(u.slice(1, -1), '<p>Halaman menu</p>'));
    if (u === '/long-title/')
      return send(200, page('Judul contoh yang sengaja dibuat lebih dari enam puluh lima karakter untuk pengujian', '<p>Halaman uji judul.</p>'));
    if (u === '/long-description/')
      return send(200, page('Halaman uji meta description', '<p>Halaman uji meta description.</p>', `<meta name="description" content="${'Deskripsi panjang yang telah disetujui tim untuk tetap dianggap aman. '.repeat(4)}">`));
    if (SITEMAP_PAGES.includes(u))
      return send(200, page(`Sitemap ${u}`, '<p>Halaman berita dari sitemap</p>'));
    if (u === '/profil/') return send(200, page('Profil', '<p>Profil</p><h1>H1 kedua</h1>'));
    if (u === '/berita/')
      return send(200, page('Berita', Array.from({ length: 10 }, (_, i) => `<a href="/berita/${i + 1}/">Berita ${i + 1}</a>`).join('')));
    const m = u.match(/^\/berita\/(\d+)\/$/);
    if (m && +m[1] <= NEWS) {
      const n = +m[1];
      const next = n < NEWS ? `<a href="/berita/${n + 1}/">Berikutnya</a>` : '';
      const body = n === 17 ? '<p>There has been a critical error on this website.</p>' : n === 23 ? '<img src="/img/hilang-23.jpg" alt="">' : '<p>Isi berita</p>';
      const broken = n === 12 ? '<a href="/halaman-yang-dihapus/">tautan lama</a>' : '';
      return send(200, page(n === 5 ? 'Profil' : `Berita ${n}`, body + next + broken));
    }
    if (u === '/rusak-server/') return send(500, 'Internal Server Error');
    if (u === '/img/ok.png' || u === '/fav.ico') return send(200, 'x', 'image/png');
    if (u === '/readme.html') return send(200, '<html>WordPress readme</html>');
    return send(404, page('404 Not Found', '<p>Halaman tidak ditemukan</p>'));
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

/** Situs yang selalu menolak bot (meniru firewall/WAF) untuk menguji deteksi "DIBLOKIR". */
export function startBlockedServer(port = 8096) {
  const server = http.createServer((req, res) => {
    res.writeHead(403, { 'content-type': 'text/html', server: 'nginx' });
    res.end('<html><head><title>403 Forbidden</title></head><body><h1>Access denied</h1><p>Request blocked by security policy.</p></body></html>');
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

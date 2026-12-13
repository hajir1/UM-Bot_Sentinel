import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { checkSite } from '../src/checkSite.js';

test('treats successful non-image responses as broken but allows octet-stream, 403, and 429', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html><head><title>Test</title></head><body><h1>Test</h1><img src="/soft-404.jpg?ver=2"><img src="/download.bin"><img src="/forbidden.jpg"><img src="/limited.jpg"></body></html>');
      return;
    }
    if (req.url === '/robots.txt' || req.url.startsWith('/wp-sitemap.xml') || req.url.startsWith('/sitemap_index.xml') || req.url.startsWith('/sitemap.xml')) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end();
      return;
    }
    const responses = {
      '/soft-404.jpg?ver=2': [200, 'text/html'],
      '/download.bin': [200, 'application/octet-stream'],
      '/forbidden.jpg': [403, 'text/html'],
      '/limited.jpg': [429, 'text/html'],
    };
    const [status, contentType] = responses[req.url] || [404, 'text/plain'];
    res.writeHead(status, { 'content-type': contentType });
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    const result = await checkSite(
      { name: 'Situs Uji', url: `http://127.0.0.1:${port}/` },
      {
        concurrency: 2,
        delayMs: 0,
        timeoutMs: 2000,
        homeRetryDelayMs: 0,
        maxPages: 1,
        maxLinks: 0,
        maxImages: 4,
        sslWarnDays: 30,
        ignoreLinkHosts: [],
      },
      { mode: 'cepat' }
    );
    const image = (path) => result.images.find((item) => item.url.includes(path));

    assert.equal(image('soft-404.jpg').broken, true);
    assert.equal(image('soft-404.jpg').contentType, 'text/html');
    assert.equal(image('download.bin').broken, false);
    assert.equal(image('forbidden.jpg').broken, false);
    assert.equal(image('limited.jpg').broken, false);
    assert.match(result.issues.find((issue) => issue.masalah.includes('gambar rusak')).detail, /text\/html/);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

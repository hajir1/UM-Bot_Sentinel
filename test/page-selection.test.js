import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSite } from '../src/checkSite.js';
import { startMockServer, startBlockedServer } from './mock-server.js';

const settings = (maxPages) => ({
  concurrency: 4,
  delayMs: 0,
  timeoutMs: 2000,
  homeRetryDelayMs: 0,
  maxPages,
  newestSitemapPages: 2,
  maxLinks: 1,
  maxImages: 0,
  sslWarnDays: 30,
  ignoreLinkHosts: [],
});

test('quick mode checks all menu pages before newest sitemap pages and stays within maxPages', async () => {
  const server = await startMockServer(8099);
  const blocked = await startBlockedServer(8096);
  try {
    const result = await checkSite(
      { name: 'Situs Tiruan', url: 'http://localhost:8099/' },
      settings(8),
      { mode: 'cepat' }
    );
    assert.equal(result.pages.length, 8);
    assert.ok(result.pages.length <= 8);
    assert.deepEqual(result.pages.slice(1, 5).map((page) => page.from), ['menu', 'menu', 'menu', 'menu']);
    assert.deepEqual(result.pages.slice(5, 7).map((page) => page.from), ['sitemap', 'sitemap']);
    const missingDescription = result.issues.find((issue) => issue.masalah.startsWith('Meta description kosong'));
    assert.deepEqual(
      missingDescription.pageUrls.sort(),
      result.pages.filter((page) => page.status < 400 && page.desc === 0).map((page) => page.url).sort(),
    );
    assert.match(result.pages[5].url, /\/sitemap-only\/35\/$/);
    assert.equal(result.menuPagesNotChecked, 0);
    assert.equal(result.externalMenuLinks, 1);
    assert.ok(result.links.some((link) => link.url === 'http://localhost:8096/' && !link.internal));
    assert.ok(!result.pages.some((page) => /utm_source|cdn-cgi|#/.test(page.url)));
    assert.ok(!result.links.some((link) => /utm_source|cdn-cgi|#/.test(link.url)));
  } finally {
    await Promise.all([server, blocked].map((item) => new Promise((resolve) => item.close(resolve))));
  }
});

test('records menu pages that do not fit while never exceeding maxPages', async () => {
  const server = await startMockServer(8099);
  const blocked = await startBlockedServer(8096);
  try {
    const result = await checkSite(
      { name: 'Situs Tiruan', url: 'http://localhost:8099/' },
      settings(3),
      { mode: 'cepat' }
    );
    assert.equal(result.pages.length, 3);
    assert.ok(result.pages.length <= 3);
    assert.equal(result.menuPagesNotChecked, 2);
    assert.deepEqual(result.pages.slice(1).map((page) => page.from), ['menu', 'menu']);
  } finally {
    await Promise.all([server, blocked].map((item) => new Promise((resolve) => item.close(resolve))));
  }
});

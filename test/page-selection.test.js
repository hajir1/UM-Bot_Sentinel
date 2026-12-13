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
    assert.ok(result.pages.some((page) => page.status < 400 && page.desc === 0));
    assert.ok(!result.issues.some((issue) => issue.masalah.startsWith('Meta description kosong')));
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

test('does not report a long page title as an issue', async () => {
  const server = await startMockServer(8099);
  const blocked = await startBlockedServer(8096);
  try {
    const result = await checkSite(
      { name: 'Situs Tiruan', url: 'http://localhost:8099/long-title/' },
      settings(1),
      { mode: 'cepat' }
    );
    assert.ok(result.pages[0].titleLen > 65);
    assert.ok(!result.issues.some((issue) => issue.masalah.includes('Judul halaman terlalu panjang')));
  } finally {
    await Promise.all([server, blocked].map((item) => new Promise((resolve) => item.close(resolve))));
  }
});

test('does not report a long meta description as an issue', async () => {
  const server = await startMockServer(8099);
  const blocked = await startBlockedServer(8096);
  try {
    const result = await checkSite(
      { name: 'Situs Tiruan', url: 'http://localhost:8099/long-description/' },
      settings(1),
      { mode: 'cepat' }
    );
    assert.ok(result.pages[0].desc > 65);
    assert.ok(!result.issues.some((issue) => /meta description/i.test(issue.masalah)));
  } finally {
    await Promise.all([server, blocked].map((item) => new Promise((resolve) => item.close(resolve))));
  }
});

test('full crawl can resume from a saved 2-page checkpoint', async () => {
  const server = await startMockServer(8099);
  const blocked = await startBlockedServer(8096);
  let checkpoint;
  try {
    await assert.rejects(
      checkSite(
        { name: 'Situs Tiruan', url: 'http://localhost:8099/' },
        { ...settings(100), crawlMaxPages: 100 },
        {
          mode: 'penuh',
          crawlCheckpointPages: 2,
          onCrawlCheckpoint: async (state) => {
            checkpoint = state;
            throw new Error('simulated interruption');
          },
        }
      ),
      /simulated interruption/,
    );
    assert.ok(checkpoint);
    assert.equal(checkpoint.pages.length, 2);

    const resumed = await checkSite(
      { name: 'Situs Tiruan', url: 'http://localhost:8099/' },
      { ...settings(100), crawlMaxPages: 100 },
      { mode: 'penuh', crawlState: checkpoint },
    );
    assert.ok(resumed.pages.length > checkpoint.pages.length);
    assert.ok(resumed.pages.length < 100);
    assert.equal(resumed.pagesNotChecked, 0);
    assert.equal(new Set(resumed.pages.map((page) => page.url)).size, resumed.pages.length);
  } finally {
    await Promise.all([server, blocked].map((item) => new Promise((resolve) => item.close(resolve))));
  }
});

test('full crawl keeps URLs newly discovered since the saved checkpoint', async () => {
  const server = await startMockServer(8099);
  const blocked = await startBlockedServer(8096);
  try {
    const resumed = await checkSite(
      { name: 'Situs Tiruan', url: 'http://localhost:8099/' },
      { ...settings(100), crawlMaxPages: 100 },
      {
        mode: 'penuh',
        crawlState: {
          version: 1,
          site: 'Situs Tiruan',
          siteUrl: 'http://localhost:8099/',
          pages: [],
          analyses: [],
          queue: [],
          seen: [],
          foundOn: [],
        },
      }
    );
    assert.ok(resumed.pages.some((page) => page.from === 'sitemap'));
    assert.equal(resumed.pagesNotChecked, 0);
  } finally {
    await Promise.all([server, blocked].map((item) => new Promise((resolve) => item.close(resolve))));
  }
});

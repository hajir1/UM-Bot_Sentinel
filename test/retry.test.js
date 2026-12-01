import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSite } from '../src/checkSite.js';
import { startMockServer, startBlockedServer } from './mock-server.js';

test('retries homepage server errors and records the final attempt count', async () => {
  const server = await startMockServer(8100);
  try {
    const result = await checkSite(
      { name: 'Retry Site', url: 'http://localhost:8100/retry', tier: 1 },
      { concurrency: 2, delayMs: 0, timeoutMs: 1000, homeRetryDelayMs: 0, maxPages: 1, maxLinks: 0, maxImages: 0, sslWarnDays: 30, ignoreLinkHosts: [] },
      { mode: 'cepat' }
    );
    assert.equal(result.status, 'UP');
    assert.equal(result.homeAttempts, 3);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('does not retry a blocked homepage', async () => {
  const server = await startBlockedServer(8101);
  try {
    const result = await checkSite(
      { name: 'Blocked Site', url: 'http://localhost:8101/' },
      { concurrency: 1, delayMs: 0, timeoutMs: 1000, homeRetryDelayMs: 0, maxPages: 1, maxLinks: 0, maxImages: 0, sslWarnDays: 30, ignoreLinkHosts: [] },
      { mode: 'cepat' }
    );
    assert.equal(result.status, 'DIBLOKIR');
    assert.equal(result.homeAttempts, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzePage } from '../src/analyze.js';

test('detects keyword content, hidden foreign links, and unusual embeds', () => {
  const html = '<html><body><p>slot gacor hari ini</p><div style="display:none"><a href="https://spam.example/">visit</a></div><script src="https://odd-cdn.example/a.js"></script><iframe src="https://odd-frame.example/"></iframe><script src="https://static.cloudflareinsights.com/beacon.min.js"></script></body></html>';
  const result = analyzePage(html, 'https://um.ac.id/', { keywords: ['slot gacor'], trustedDomains: ['google.com'] });
  assert.equal(result.suspicious.keywords[0].word, 'slot gacor');
  assert.equal(result.suspicious.hiddenLinks[0].url, 'https://spam.example/');
  assert.equal(result.suspicious.externalEmbeds.length, 2);
  assert.ok(result.suspicious.externalEmbeds.every((url) => !url.includes('static.cloudflareinsights.com')));
});

test('does not flag trusted jsDelivr assets such as the Swiper CDN', () => {
  const html = '<script src="https://cdn.jsdelivr.net/npm/swiper@11/swiper-bundle.min.js"></script>';
  const result = analyzePage(html, 'https://um.ac.id/', { trustedDomains: ['jsdelivr.net'] });
  assert.deepEqual(result.suspicious.externalEmbeds, []);
});

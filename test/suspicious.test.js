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

test('keeps internal query URLs and collects responsive and inline background images', () => {
  const html = `
    <a href="/?p=123#section">query page</a>
    <a href="https://outside.example/foto.jpg?utm_source=menu">tracking</a>
    <img src="/foto.jpg?ver=2" srcset="/foto-small.jpg 1x, /foto-large.jpg 2x" data-srcset="/lazy.jpg 2x">
    <picture><source srcset="/picture.webp?ver=3 1x"></picture>
    <img srcset="data:image/png;base64,AAAA 1x, /real.jpg 2x">
    <div style="background-image: url('/background.jpg?ver=4')"></div>
    <img src="https://outside.example/image.jpg?fbclid=tracking">
  `;
  const result = analyzePage(html, 'https://um.ac.id/', {});

  assert.ok(result.links.some((link) => link.url === 'https://um.ac.id/?p=123'));
  assert.ok(!result.links.some((link) => link.url.includes('utm_source')));
  assert.deepEqual(result.images.map((image) => image.url), [
    'https://um.ac.id/foto.jpg?ver=2',
    'https://um.ac.id/foto-small.jpg',
    'https://um.ac.id/foto-large.jpg',
    'https://um.ac.id/lazy.jpg',
    'https://um.ac.id/real.jpg',
    'https://um.ac.id/picture.webp?ver=3',
    'https://um.ac.id/background.jpg?ver=4',
  ]);
});

test('detects suspicious inline code and external destinations, with per-pattern opt-outs', () => {
  const longBase64 = 'A'.repeat(260);
  const html = `
    <script>eval(atob("encoded"));</script>
    <script>document.write(unescape("encoded"));</script>
    <script>String.fromCharCode(${Array(30).fill('65').join(',')});</script>
    <script>const payload = "${longBase64}";</script>
    <script>window.location.href = "https://redirect.example/path";</script>
    <meta http-equiv="refresh" content="0;url=https://refresh.example/">
    <form action="https://form.example/login"></form>
    <form action="https://forms.google.com/"></form>
  `;
  const result = analyzePage(html, 'https://um.ac.id/', { trustedDomains: ['google.com'] });

  assert.deepEqual(result.suspicious.badInline.map((item) => item.pattern), [
    'evalAtob',
    'documentWriteUnescape',
    'longFromCharCode',
    'longBase64',
    'externalRedirect',
  ]);
  assert.ok(result.suspicious.badInline.every((item) => item.evidence.length <= 120));
  assert.equal(result.suspicious.metaRefresh[0].url, 'https://refresh.example/');
  assert.deepEqual(result.suspicious.externalForms.map((item) => item.url), ['https://form.example/login']);

  const disabled = analyzePage(html, 'https://um.ac.id/', {
    patterns: { evalAtob: false, documentWriteUnescape: false, longFromCharCode: false, longBase64: false, externalRedirect: false, metaRefresh: false, externalForms: false },
  });
  assert.deepEqual(disabled.suspicious.badInline, []);
  assert.deepEqual(disabled.suspicious.metaRefresh, []);
  assert.deepEqual(disabled.suspicious.externalForms, []);
});

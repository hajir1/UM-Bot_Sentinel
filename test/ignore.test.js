import test from 'node:test';
import assert from 'node:assert/strict';
import { applyIgnoreRules } from '../src/ignore.js';

const results = [{
  site: { name: 'FT' },
  issues: [
    { situs: 'FT', kategori: 'SEO', masalah: 'Meta description kosong', halaman: 'https://ft.um.ac.id/' },
    { situs: 'FMIPA', kategori: 'SEO', masalah: 'Meta description kosong', halaman: 'https://fmipa.um.ac.id/' },
  ],
}];

test('suppresses matching issues while retaining their reason', () => {
  const out = applyIgnoreRules(results, [{ situs: 'FT', jenis: 'SEO', url: 'ft.um.ac.id', alasan: 'Reviewed' }], new Date('2026-01-01T00:00:00Z'));
  assert.equal(out.results[0].issues.length, 1);
  assert.equal(out.ignored.length, 1);
  assert.equal(out.ignored[0].alasan, 'Reviewed');
});

test('supports regular-expression URL patterns', () => {
  const out = applyIgnoreRules(results, [{ situs: 'FT', url: '/^https:\\/\\/ft\\.um\\.ac\\.id\\//', alasan: 'Pattern match' }], new Date('2026-01-01T00:00:00Z'));
  assert.equal(out.ignored.length, 1);
});

test('expired rules do not suppress issues and are reported', () => {
  const out = applyIgnoreRules(results, [{ jenis: 'SEO', alasan: 'Expired', sampai: '2025-12-31' }], new Date('2026-01-01T00:00:00Z'));
  assert.equal(out.results[0].issues.length, 2);
  assert.equal(out.ignored.length, 0);
  assert.equal(out.expiredRules.length, 1);
});

test('rejects rules without a reason', () => {
  assert.throws(() => applyIgnoreRules(results, [{ jenis: 'SEO' }]), /wajib memiliki alasan/);
});

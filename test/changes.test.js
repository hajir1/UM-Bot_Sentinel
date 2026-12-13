import test from 'node:test';
import assert from 'node:assert/strict';
import { compareIssues, detectContentChanges } from '../src/changes.js';

test('does not mark page findings fixed when the checked scope changed', () => {
  const previous = {
    meta: { modeKey: 'lengkap' },
    sites: [{ name: 'UM', mode: 'lengkap', pages: 4 }],
    pages: [
      { situs: 'UM', url: 'https://um.example/' },
      { situs: 'UM', url: 'https://um.example/menu/' },
      { situs: 'UM', url: 'https://um.example/news/' },
      { situs: 'UM', url: 'https://um.example/old/' },
    ],
    issues: [{ situs: 'UM', kategori: 'Bug', tingkat: 'Tinggi', masalah: 'Halaman error HTTP 404', detail: 'https://um.example/old/' }],
  };
  const current = [{
    site: { name: 'UM' },
    pages: [{ url: 'https://um.example/' }, { url: 'https://um.example/menu/' }],
    issues: [],
    status: 'UP',
  }];
  const changes = compareIssues(previous, current, { modeKey: 'cepat' });
  assert.equal(changes.diperbaiki.length, 0);
  assert.deepEqual(changes.cakupanBerubah, [{
    situs: 'UM',
    dari: 'lengkap · 4 halaman',
    ke: 'cepat · 2 halaman',
  }]);
});

test('reports drastic text or static-title changes but ignores small and news-title updates', () => {
  const previous = {
    pages: [
      { situs: 'UM', url: 'https://um.example/profil/', title: 'Profil Universitas', textLength: 1000, contentHash: 'old-profile' },
      { situs: 'UM', url: 'https://um.example/berita/', title: 'Berita UM 2025', textLength: 1000, contentHash: 'old-news' },
      { situs: 'UM', url: 'https://um.example/kontak/', title: 'Kontak Universitas', textLength: 1000, contentHash: 'same-contact' },
    ],
  };
  const results = [{
    site: { name: 'UM' },
    pages: [
      { url: 'https://um.example/profil/', title: 'Sejarah Kampus', textLength: 1010, contentHash: 'new-profile' },
      { url: 'https://um.example/berita/', title: 'Berita UM 2026', textLength: 1010, contentHash: 'new-news' },
      { url: 'https://um.example/kontak/', title: 'Kontak Universitas', textLength: 1020, contentHash: 'same-contact' },
    ],
  }];

  const findings = detectContentChanges(previous, results);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].kategori, 'Perubahan konten');
  assert.match(findings[0].detail, /Title lama: "Profil Universitas" → title baru: "Sejarah Kampus"/);
});

test('uses the configured relative text-length threshold', () => {
  const previous = {
    pages: [{ situs: 'UM', url: 'https://um.example/', title: 'Beranda UM', textLength: 1000, contentHash: 'old' }],
  };
  const results = [{
    site: { name: 'UM' },
    pages: [{ url: 'https://um.example/', title: 'Beranda UM', textLength: 1500, contentHash: 'new' }],
  }];

  assert.equal(detectContentChanges(previous, results, 0.6).length, 0);
  assert.equal(detectContentChanges(previous, results, 0.4).length, 1);
});

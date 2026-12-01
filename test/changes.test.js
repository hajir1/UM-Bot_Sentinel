import test from 'node:test';
import assert from 'node:assert/strict';
import { compareIssues } from '../src/changes.js';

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

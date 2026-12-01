import test from 'node:test';
import assert from 'node:assert/strict';
import { selectSites } from '../src/siteSelection.js';

const sites = [{ name: 'UM (Utama)', tier: 1 }, { name: 'FMIPA', tier: 2 }, { name: 'Warta UM', tier: 3 }];

test('combines --only and --tier as an intersection', () => {
  const selected = selectSites(sites, 'FMIPA, UM (Utama)', '2');
  assert.deepEqual(selected.sites.map((site) => site.name), ['FMIPA']);
  assert.deepEqual(selected.checkedTiers, ['2']);
});

test('reports unknown names, invalid tiers, and empty intersections', () => {
  assert.throws(() => selectSites(sites, 'Unknown', ''), /Nama situs tidak ditemukan/);
  assert.throws(() => selectSites(sites, '', '4'), /Tier tidak valid/);
  assert.throws(() => selectSites(sites, 'FMIPA', '1'), /Tidak ada situs yang cocok/);
});

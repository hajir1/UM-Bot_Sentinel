import test from 'node:test';
import assert from 'node:assert/strict';
import { allocatePageBudget } from '../src/pageBudget.js';

test('allocates a total page cap across selected sites without exceeding site caps', () => {
  const sites = [
    { name: 'UM', maxPages: 40 },
    { name: 'FMIPA' },
    { name: 'Journal', maxPages: 3 },
  ];

  const allocated = allocatePageBudget(sites, 10, 12);

  assert.deepEqual(allocated.map((site) => site.maxPages), [4, 3, 3]);
  assert.equal(allocated.reduce((sum, site) => sum + site.maxPages, 0), 10);
});

test('rejects a page cap too small to include every selected site', () => {
  assert.throws(() => allocatePageBudget([{ name: 'UM' }, { name: 'FT' }], 1), /minimal 2/);
});

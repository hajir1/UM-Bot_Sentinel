export function allocatePageBudget(sites, totalPages, defaultMaxPages = 12) {
  if (!Number.isSafeInteger(totalPages) || totalPages < sites.length || !sites.length) {
    throw new Error(`Batas halaman total harus bilangan bulat dan minimal ${sites.length}.`);
  }
  if (!Number.isSafeInteger(defaultMaxPages) || defaultMaxPages < 1) {
    throw new Error('Batas halaman default harus bilangan bulat positif.');
  }

  const pagesPerSite = Math.floor(totalPages / sites.length);
  const remainder = totalPages % sites.length;
  return sites.map((site, index) => {
    const siteLimit = site.maxPages ?? defaultMaxPages;
    const budget = pagesPerSite + (index < remainder ? 1 : 0);
    return { ...site, maxPages: Math.min(siteLimit, budget) };
  });
}

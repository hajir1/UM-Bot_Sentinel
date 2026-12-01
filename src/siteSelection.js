function parseTierSelection(value) {
  const raw = String(value || '').trim();
  if (!raw) return [];
  const tiers = raw.split(',').map((tier) => tier.trim()).filter(Boolean);
  const invalid = tiers.filter((tier) => !['1', '2', '3'].includes(tier));
  if (invalid.length) throw new Error(`Tier tidak valid: ${invalid.join(', ')}. Pilih 1, 2, atau 3.`);
  return [...new Set(tiers)];
}

export function selectSites(allSites, onlyValue = '', tierValue = '', sitesFile = 'sites.yml') {
  const requestedNames = String(onlyValue || '').split(',').map((name) => name.trim()).filter(Boolean);
  const nameIndex = new Map(allSites.map((site) => [site.name.toLowerCase(), site]));
  const unknownNames = requestedNames.filter((name) => !nameIndex.has(name.toLowerCase()));
  if (unknownNames.length) throw new Error(`Nama situs tidak ditemukan: ${unknownNames.join(', ')}. Gunakan nama persis seperti di ${sitesFile}.`);
  const tierSelection = parseTierSelection(String(tierValue || ''));
  const onlySet = new Set(requestedNames.map((name) => name.toLowerCase()));
  const sites = allSites.filter((site) =>
    (!requestedNames.length || onlySet.has(site.name.toLowerCase())) &&
    (!tierSelection.length || tierSelection.includes(String(site.tier)))
  );
  if (!sites.length) throw new Error(`Tidak ada situs yang cocok dengan ONLY="${onlyValue}" dan TIER="${tierValue}". Periksa nama situs dan tier yang dipilih.`);
  const checkedTiers = [...new Set(sites.map((site) => site.tier).filter(Boolean).map(String))];
  return { sites, requestedNames, tierSelection, checkedTiers };
}

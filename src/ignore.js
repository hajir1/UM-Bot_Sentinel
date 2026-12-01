const normalize = (value) => String(value ?? '').trim().toLowerCase();

function urlMatcher(pattern) {
  if (typeof pattern !== 'string' || !pattern) return null;
  const match = pattern.match(/^\/(.*)\/([dgimsuvy]*)$/);
  if (match) return new RegExp(match[1], match[2]);
  return pattern.toLowerCase();
}

export function validateIgnoreRules(rules) {
  if (!Array.isArray(rules)) throw new Error('ignore.yml harus berisi daftar "rules".');
  return rules.map((rule, index) => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) throw new Error(`Aturan ignore #${index + 1} harus berupa objek.`);
    if (!String(rule.alasan || '').trim()) throw new Error(`Aturan ignore #${index + 1} wajib memiliki alasan.`);
    if (rule.sampai) {
      const date = String(rule.sampai);
      const parsed = Date.parse(`${date}T00:00:00.000Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date) {
        throw new Error(`Tanggal sampai pada aturan ignore #${index + 1} harus berupa tanggal valid berformat YYYY-MM-DD.`);
      }
    }
    const url = urlMatcher(rule.url);
    if (typeof rule.url === 'string' && !url) throw new Error(`Pola URL pada aturan ignore #${index + 1} tidak valid.`);
    return { ...rule, _urlMatcher: url, _index: index + 1 };
  });
}

function isExpired(rule, now) {
  if (!rule.sampai) return false;
  const until = Date.parse(`${rule.sampai}T23:59:59.999Z`);
  return !Number.isNaN(until) && until < now.getTime();
}

function matches(rule, issue, now) {
  if (isExpired(rule, now)) return false;
  if (rule.situs && normalize(rule.situs) !== normalize(issue.situs)) return false;
  for (const key of ['kode', 'jenis']) {
    if (!rule[key]) continue;
    const candidates = key === 'kode'
      ? [issue.kode, issue.kategori]
      : [issue.jenis, issue.kategori, issue.masalah];
    if (!candidates.some((value) => normalize(value) === normalize(rule[key]))) return false;
  }
  if (rule.url) {
    const matcher = rule._urlMatcher ?? urlMatcher(rule.url);
    const value = String(issue.url || issue.halaman || issue.detail || '');
    if (matcher instanceof RegExp) {
      matcher.lastIndex = 0;
      if (!matcher.test(value)) return false;
    } else if (!value.toLowerCase().includes(matcher)) return false;
  }
  return true;
}

export function applyIgnoreRules(results, rules, now = new Date()) {
  const checkedRules = validateIgnoreRules(rules);
  const ignored = [];
  const filteredResults = results.map((result) => {
    const issues = [];
    for (const issue of result.issues) {
      const rule = checkedRules.find((candidate) => matches(candidate, issue, now));
      if (rule) ignored.push({ ...issue, alasan: rule.alasan, sampai: rule.sampai || '', aturan: rule._index });
      else issues.push(issue);
    }
    return { ...result, issues };
  });
  const expiredRules = checkedRules.filter((rule) => isExpired(rule, now)).map(({ _urlMatcher, _index, ...rule }) => ({ ...rule, aturan: _index }));
  return { results: filteredResults, ignored, expiredRules };
}

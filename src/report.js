// Membuat laporan Excel (.xlsx) yang rapi dan ringkasan teks untuk Telegram.
import ExcelJS from 'exceljs';
import { healthScore, LEVELS } from './checkSite.js';

// ---------- Palet & gaya ----------
const C = {
  navy: 'FF1F3864', navy2: 'FF2F5597', gold: 'FFF2A900', white: 'FFFFFFFF', ink: 'FF1F2937', muted: 'FF6B7280',
  line: 'FFD9DEE7', zebra: 'FFF6F8FB', group: 'FFDCE3EF',
  okBg: 'FFE2F0D9', okFg: 'FF2E7D32', midBg: 'FFFFF2CC', midFg: 'FF8A6100', badBg: 'FFF8D7D3', badFg: 'FFB42318',
  highBg: 'FFFCE4D6', highFg: 'FFC2410C', lowBg: 'FFEDEFF3', lowFg: 'FF475569', blueBg: 'FFDDEBF7', blueFg: 'FF1F4E79',
};
const LV = {
  Kritis: [C.badBg, C.badFg], Tinggi: [C.highBg, C.highFg], Sedang: [C.midBg, C.midFg], Rendah: [C.lowBg, C.lowFg],
};
const FONT = 'Calibri';
const thin = { style: 'thin', color: { argb: C.line } };
const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

function badge(cell, bg, fg) {
  cell.fill = solid(bg);
  cell.font = { ...(cell.font || {}), name: FONT, size: 10, bold: true, color: { argb: fg } };
  cell.alignment = { ...(cell.alignment || {}), horizontal: 'center', vertical: 'middle' };
}
function scoreBadge(cell, v, good = 90, ok = 50) {
  if (typeof v !== 'number') return;
  if (v >= good) badge(cell, C.okBg, C.okFg);
  else if (v >= ok) badge(cell, C.midBg, C.midFg);
  else badge(cell, C.badBg, C.badFg);
}
const statusColor = (s) => (s === 'UP' ? [C.okBg, C.okFg] : s === 'DIBLOKIR' ? [C.blueBg, C.blueFg] : [C.badBg, C.badFg]);
const statusLabel = (s) => ({ UP: 'ONLINE', DOWN: 'DOWN', ERROR: 'ERROR', DIBLOKIR: 'DIBLOKIR' }[s] || s);

/** Judul sheet: baris 1 judul besar, baris 2 keterangan. */
function title(ws, text, sub, span) {
  ws.mergeCells(1, 1, 1, span);
  ws.mergeCells(2, 1, 2, span);
  const t = ws.getCell(1, 1);
  t.value = text;
  t.font = { name: FONT, size: 15, bold: true, color: { argb: C.navy } };
  t.alignment = { vertical: 'middle' };
  ws.getRow(1).height = 26;
  const s = ws.getCell(2, 1);
  s.value = sub;
  s.font = { name: FONT, size: 10, italic: true, color: { argb: C.muted } };
  ws.getRow(2).height = 16;
}

/**
 * Tabel bergaya: header biru tua, garis tipis, baris belang, filter, freeze panes.
 * columns: [{ header, key, width, align: 'left'|'center'|'right', wrap, numFmt, link: true, value: (row)=>any, style: (cell,row)=>void }]
 * groups (opsional): [{ label, from, to }] baris judul kelompok di atas header (index kolom 1-based).
 */
function table(ws, startRow, columns, rows, { groups, freezeCols = 1, empty = 'Tidak ada data.' } = {}) {
  columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width || 12));
  let hr = startRow;
  if (groups?.length) {
    const gr = ws.getRow(startRow);
    for (const g of groups) {
      if (g.to > g.from) ws.mergeCells(startRow, g.from, startRow, g.to);
      const cell = gr.getCell(g.from);
      cell.value = g.label;
      cell.fill = solid(C.group);
      cell.font = { name: FONT, size: 10, bold: true, color: { argb: C.navy } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      for (let k = g.from; k <= g.to; k++) gr.getCell(k).border = BORDER;
    }
    gr.height = 18;
    hr = startRow + 1;
  }
  const head = ws.getRow(hr);
  columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.fill = solid(C.navy);
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: C.white } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = { ...BORDER, bottom: { style: 'medium', color: { argb: C.gold } } };
  });
  head.height = 40;

  if (!rows.length) {
    ws.mergeCells(hr + 1, 1, hr + 1, columns.length);
    const c = ws.getCell(hr + 1, 1);
    c.value = empty;
    c.font = { name: FONT, size: 10, italic: true, color: { argb: C.muted } };
    c.alignment = { horizontal: 'center' };
  }
  rows.forEach((r, idx) => {
    const row = ws.getRow(hr + 1 + idx);
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      let v = c.value ? c.value(r, idx) : r[c.key];
      if (v === undefined || v === null) v = '';
      if (c.link && typeof v === 'string' && /^https?:\/\//.test(v)) {
        cell.value = { text: v, hyperlink: v };
        cell.font = { name: FONT, size: 10, color: { argb: 'FF1F4E99' }, underline: true };
      } else {
        cell.value = v;
        cell.font = { name: FONT, size: 10, color: { argb: C.ink } };
      }
      cell.alignment = { vertical: 'top', horizontal: c.align || 'left', wrapText: !!c.wrap };
      if (c.numFmt) cell.numFmt = c.numFmt;
      cell.border = BORDER;
      if (idx % 2 === 1) cell.fill = solid(C.zebra);
      if (c.style) c.style(cell, r);
    });
  });
  ws.autoFilter = { from: { row: hr, column: 1 }, to: { row: hr + Math.max(rows.length, 1), column: columns.length } };
  ws.views = [{ state: 'frozen', xSplit: freezeCols, ySplit: hr, showGridLines: false }];
  ws.pageSetup = { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${hr}:${hr}`, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } };
  ws.headerFooter = { oddFooter: '&L&8UM Web Monitor&R&8Halaman &P dari &N' };
  return hr;
}

const lvlStyle = (cell, r) => badge(cell, ...(LV[r.tingkat] || LV.Rendah));
const no = { header: 'No', width: 5, align: 'center', value: (_, i) => i + 1 };

export async function buildWorkbook(results, meta, changes = null, { ignored = [], expiredRules = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'UM Web Monitor';
  wb.created = new Date();
  const sub = `Waktu cek: ${meta.waktuWib} WIB  •  Mode: ${meta.mode}  •  ${results.length} situs  •  Durasi ${meta.durasiMenit} menit`;
  const order = Object.fromEntries(LEVELS.map((l, i) => [l, i]));

  // ================= 1. RINGKASAN =================
  const ws = wb.addWorksheet('Ringkasan', { properties: { tabColor: { argb: C.navy } } });
  const cols = [
    no,
    { header: 'Situs', key: 'situs', width: 18, value: (r) => r.site.name, style: (c) => (c.font = { ...c.font, bold: true }) },
    { header: 'URL', width: 30, link: true, value: (r) => r.site.url },
    { header: 'Status', width: 11, align: 'center', value: (r) => statusLabel(r.status), style: (c, r) => badge(c, ...statusColor(r.status)) },
    { header: 'Skor Kesehatan', width: 10, align: 'center', value: (r) => healthScore(r.issues, r.status) ?? '–', style: (c, r) => scoreBadge(c, healthScore(r.issues, r.status), 80, 50) },
    { header: 'Respons (detik)', width: 10, align: 'center', numFmt: '0.0', value: (r) => (r.responseMs != null && r.status !== 'DOWN' ? r.responseMs / 1000 : ''), style: (c, r) => r.responseMs != null && r.status === 'UP' && scoreBadge(c, -r.responseMs, -1500, -3000) },
    { header: 'SSL Sisa (hari)', width: 9, align: 'center', value: (r) => (r.ssl?.ok ? r.ssl.daysLeft : ''), style: (c, r) => r.ssl?.ok && scoreBadge(c, r.ssl.daysLeft, 31, 8) },
    { header: 'Halaman Dicek', width: 9, align: 'center', value: (r) => r.pages.length },
    { header: 'Menu Tak Dicek', width: 10, align: 'center', value: (r) => r.menuPagesNotChecked || 0 },
    { header: 'Link Menu Eksternal', width: 12, align: 'center', value: (r) => r.externalMenuLinks || 0 },
    { header: 'Halaman Error', width: 9, align: 'center', value: (r) => r.pages.filter((p) => p.status === 0 || p.status >= 400).length, style: (c) => c.value > 0 && badge(c, C.highBg, C.highFg) },
    { header: 'Link Rusak', width: 8, align: 'center', value: (r) => r.links.filter((l) => l.broken).length, style: (c) => c.value > 0 && badge(c, C.highBg, C.highFg) },
    { header: 'Gambar Rusak', width: 8, align: 'center', value: (r) => r.images.filter((i) => i.broken).length, style: (c) => c.value > 0 && badge(c, C.midBg, C.midFg) },
    ...LEVELS.map((l) => ({ header: l, width: 8, align: 'center', value: (r) => r.issues.filter((i) => i.tingkat === l).length, style: (c) => c.value > 0 && l !== 'Rendah' && badge(c, ...LV[l]) })),
    ...[['Performa', 'performance'], ['SEO', 'seo'], ['Aksesi-bilitas', 'accessibility'], ['Best Practices', 'bestPractices']].map(([h, k]) => ({
      header: h, width: 9, align: 'center', value: (r) => (r.lighthouse && !r.lighthouse.error ? r.lighthouse[k] : ''), style: (c) => scoreBadge(c, c.value),
    })),
    { header: 'Konten Terakhir (hari lalu)', width: 13, align: 'center', value: (r) => r.lastUpdateDays ?? '', style: (c) => typeof c.value === 'number' && scoreBadge(c, -c.value, -30, -90) },
    { header: 'Versi WordPress', width: 10, align: 'center', value: (r) => r.security?.wpVersion || '' },
    { header: 'Percobaan Beranda', width: 10, align: 'center', value: (r) => r.homeAttempts ?? 1 },
  ];
  title(ws, 'LAPORAN KESEHATAN WEBSITE UNIVERSITAS NEGERI MALANG', sub, cols.length);

  // Kartu KPI (baris 4–5)
  const up = results.filter((r) => r.status === 'UP').length;
  const blocked = results.filter((r) => r.status === 'DIBLOKIR').length;
  const scores = results.map((r) => healthScore(r.issues, r.status)).filter((x) => x !== null);
  const all = results.flatMap((r) => r.issues);
  const kpis = [
    ['Situs Online', `${up} / ${results.length}`, up === results.length - blocked ? C.okFg : C.badFg],
    ['Rata-rata Skor', scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : '–', C.navy],
    ['Masalah Kritis', all.filter((i) => i.tingkat === 'Kritis').length, C.badFg],
    ['Masalah Tinggi', all.filter((i) => i.tingkat === 'Tinggi').length, C.highFg],
    ['Halaman Error', results.reduce((n, r) => n + r.pages.filter((p) => p.status === 0 || p.status >= 400).length, 0), C.highFg],
    ['Link & Gambar Rusak', results.reduce((n, r) => n + r.links.filter((l) => l.broken).length + r.images.filter((i) => i.broken).length, 0), C.midFg],
  ];
  if (changes) kpis.push(['Masalah Baru / Diperbaiki', `${changes.baru.length} / ${changes.diperbaiki.length}`, C.navy]);
  if (blocked) kpis.push(['Diblokir Firewall', blocked, C.blueFg]);
  const kpiSpans = [[2, 3], [4, 5], [6, 7], [8, 9], [10, 11], [12, 13], [14, 15], [16, 17], [18, 19]];
  kpis.forEach(([label, val, color], i) => {
    const [a, b] = kpiSpans[i];
    ws.mergeCells(4, a, 4, b);
    ws.mergeCells(5, a, 5, b);
    const l = ws.getCell(4, a);
    l.value = label;
    l.font = { name: FONT, size: 9, bold: true, color: { argb: C.muted } };
    l.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    const v = ws.getCell(5, a);
    v.value = val;
    v.font = { name: FONT, size: 18, bold: true, color: { argb: color } };
    v.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let k = a; k <= b; k++) {
      ws.getCell(4, k).fill = solid(C.zebra);
      ws.getCell(5, k).fill = solid(C.zebra);
      ws.getCell(4, k).border = { top: { style: 'medium', color: { argb: C.gold } }, left: k === a ? thin : undefined, right: k === b ? thin : undefined };
      ws.getCell(5, k).border = { bottom: thin, left: k === a ? thin : undefined, right: k === b ? thin : undefined };
    }
  });
  ws.getRow(4).height = 26;
  ws.getRow(5).height = 30;

  const sorted = [...results].sort((a, b) => (healthScore(a.issues, a.status) ?? 101) - (healthScore(b.issues, b.status) ?? 101));
  const lvStart = 14;
  const hr = table(ws, 7, cols, sorted, {
    freezeCols: 2,
    groups: [
      { label: 'Situs', from: 1, to: 3 },
      { label: 'Ketersediaan', from: 4, to: 7 },
      { label: 'Temuan', from: 8, to: 13 },
      { label: 'Jumlah Masalah', from: lvStart, to: lvStart + 3 },
      { label: 'Lighthouse (mobile)', from: lvStart + 4, to: lvStart + 7 },
      { label: 'Pemeliharaan / retry', from: lvStart + 8, to: lvStart + 10 },
    ],
  });
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: hr, showGridLines: false }];
  const noteRow = hr + sorted.length + 2;
  const notes = [
    'Keterangan:',
    '• Skor Kesehatan = 100 − (30×Kritis + 10×Tinggi + 4×Sedang + 1×Rendah). Situs DOWN = 0. Situs DIBLOKIR (firewall menolak bot) tidak dinilai.',
    '• Lighthouse mengukur beranda 3 kali (median, min–max ditampilkan); aktif pada mode lengkap dan opsional di mode penuh. Hijau ≥ 90, kuning 50–89, merah < 50.',
    '• Detail setiap temuan ada di sheet "Masalah"; daftar URL rusak ada di sheet "Link Rusak".',
  ];
  notes.forEach((t, i) => {
    ws.mergeCells(noteRow + i, 1, noteRow + i, cols.length);
    const c = ws.getCell(noteRow + i, 1);
    c.value = t;
    c.font = { name: FONT, size: 9, bold: i === 0, color: { argb: C.muted } };
  });

  // ================= 2. PERUBAHAN =================
  if (changes) {
    const wc = wb.addWorksheet('Perubahan', { properties: { tabColor: { argb: C.gold } } });
    const rows = [
      ...changes.statusBerubah.map((s) => ({ status: 'STATUS BERUBAH', tingkat: s.ke === 'UP' ? '' : 'Kritis', situs: s.situs, kategori: 'Ketersediaan', masalah: `${statusLabel(s.dari)} → ${statusLabel(s.ke)}`, detail: '' })),
      ...changes.baru.map((i) => ({ status: 'BARU', ...i })).sort((a, b) => order[a.tingkat] - order[b.tingkat]),
      ...changes.diperbaiki.map((i) => ({ status: 'SUDAH DIPERBAIKI', ...i })).sort((a, b) => order[a.tingkat] - order[b.tingkat]),
      ...(changes.cakupanBerubah || []).map((s) => ({
        status: 'CAKUPAN BERUBAH',
        tingkat: '',
        situs: s.situs,
        kategori: 'Cakupan',
        masalah: `${s.dari} → ${s.ke}`,
        detail: 'Masalah yang hilang pada situs ini tidak dihitung sebagai sudah diperbaiki karena cakupan halaman berbeda.',
      })),
    ];
    title(wc, 'PERUBAHAN SEJAK LAPORAN SEBELUMNYA', `Dibandingkan dengan laporan ${changes.sejak ? new Date(changes.sejak).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB' : 'sebelumnya'}  •  ${changes.baru.length} masalah baru, ${changes.diperbaiki.length} sudah diperbaiki, ${(changes.cakupanBerubah || []).length} cakupan berbeda`, 7);
    table(wc, 4, [
      no,
      { header: 'Perubahan', key: 'status', width: 18, align: 'center', style: (c, r) => badge(c, ...(r.status === 'BARU' ? [C.badBg, C.badFg] : r.status === 'SUDAH DIPERBAIKI' ? [C.okBg, C.okFg] : [C.blueBg, C.blueFg])) },
      { header: 'Tingkat', key: 'tingkat', width: 9, align: 'center', style: (c, r) => r.tingkat && lvlStyle(c, r) },
      { header: 'Situs', key: 'situs', width: 16 },
      { header: 'Kategori', key: 'kategori', width: 13 },
      { header: 'Masalah', key: 'masalah', width: 50, wrap: true },
      { header: 'Detail', key: 'detail', width: 60, wrap: true },
    ], rows, { freezeCols: 2, empty: 'Tidak ada perubahan sejak laporan sebelumnya.' });
  }

  // ================= 3. MASALAH =================
  const issues = results.flatMap((r) => r.issues).sort((a, b) => order[a.tingkat] - order[b.tingkat] || a.situs.localeCompare(b.situs));
  const wm = wb.addWorksheet('Masalah', { properties: { tabColor: { argb: C.badFg } } });
  title(wm, 'DAFTAR MASALAH', `${issues.length} temuan, urut dari yang paling penting  •  ${sub}`, 8);
  table(wm, 4, [
    no,
    { header: 'Tingkat', key: 'tingkat', width: 9, align: 'center', style: lvlStyle },
    { header: 'Situs', key: 'situs', width: 15 },
    { header: 'Kategori', key: 'kategori', width: 13 },
    { header: 'Masalah', key: 'masalah', width: 42, wrap: true, style: (c) => (c.font = { ...c.font, bold: true }) },
    { header: 'Detail', key: 'detail', width: 55, wrap: true, style: (c) => (c.font = { ...c.font, size: 9, color: { argb: C.muted } }) },
    { header: 'Halaman', key: 'halaman', width: 36, link: true },
    { header: 'Saran Perbaikan', key: 'saran', width: 40, wrap: true },
  ], issues, { freezeCols: 2, empty: 'Tidak ada masalah ditemukan. 🎉' });

  // ================= 4. LINK RUSAK =================
  const broken = results.flatMap((r) => [
    ...r.pages.filter((p) => p.status === 0 || p.status >= 400).map((p) => ({ situs: r.site.name, jenis: 'Halaman error', url: p.url, status: p.status || 'gagal', error: p.error || '', teks: '', sumber: p.from || '' })),
    ...r.links.filter((l) => l.broken).map((l) => ({ situs: r.site.name, jenis: l.internal ? 'Link internal' : 'Link eksternal', url: l.url, status: l.status || 'gagal', error: l.error, teks: l.text, sumber: l.source })),
    ...r.images.filter((i) => i.broken).map((i) => ({ situs: r.site.name, jenis: 'Gambar', url: i.url, status: i.status || 'gagal', contentType: i.contentType || '', error: i.error, teks: '', sumber: i.source })),
  ]);
  const wl = wb.addWorksheet('Link Rusak', { properties: { tabColor: { argb: C.highFg } } });
  title(wl, 'LINK, GAMBAR & HALAMAN RUSAK', `${broken.length} temuan  •  "Ditemukan di" = halaman tempat link tersebut dipasang`, 9);
  table(wl, 4, [
    no,
    { header: 'Situs', key: 'situs', width: 15 },
    { header: 'Jenis', key: 'jenis', width: 14, align: 'center', style: (c, r) => badge(c, ...(r.jenis === 'Halaman error' ? [C.badBg, C.badFg] : r.jenis === 'Gambar' ? [C.midBg, C.midFg] : [C.highBg, C.highFg])) },
    { header: 'URL Rusak', key: 'url', width: 55, link: true },
    { header: 'HTTP', key: 'status', width: 8, align: 'center' },
    { header: 'Keterangan Error', key: 'error', width: 28, wrap: true },
    { header: 'Content-Type', key: 'contentType', width: 24, wrap: true },
    { header: 'Teks Link', key: 'teks', width: 24, wrap: true },
    { header: 'Ditemukan di', key: 'sumber', width: 50, link: true },
  ], broken, { freezeCols: 2, empty: 'Tidak ada link, gambar, atau halaman rusak. 🎉' });

  // ================= 5. HALAMAN =================
  const pages = results.flatMap((r) => r.pages.map((p) => ({ situs: r.site.name, ...p })));
  const wp = wb.addWorksheet('Halaman');
  title(wp, 'DETAIL HALAMAN YANG DICEK', `${pages.length} halaman`, 11);
  table(wp, 4, [
    no,
    { header: 'Situs', key: 'situs', width: 15 },
    { header: 'URL', key: 'url', width: 52, link: true },
    { header: 'HTTP', key: 'status', width: 7, align: 'center', style: (c, r) => badge(c, ...(r.status >= 200 && r.status < 400 ? [C.okBg, C.okFg] : [C.badBg, C.badFg])) },
    { header: 'Respons (detik)', width: 9, align: 'center', numFmt: '0.0', value: (r) => (r.ms != null ? r.ms / 1000 : ''), style: (c, r) => r.ms != null && scoreBadge(c, -r.ms, -1500, -3000) },
    { header: 'Judul (title)', key: 'title', width: 40, wrap: true },
    { header: 'Panjang Judul', key: 'titleLen', width: 8, align: 'center', style: (c) => c.value === 0 && badge(c, C.midBg, C.midFg) },
    { header: 'Panjang Meta Desc', key: 'desc', width: 9, align: 'center', style: (c) => c.value === 0 && badge(c, C.midBg, C.midFg) },
    { header: 'Jumlah H1', key: 'h1Count', width: 7, align: 'center', style: (c) => c.value !== 1 && c.value !== '' && badge(c, C.midBg, C.midFg) },
    { header: 'Noindex', width: 8, align: 'center', value: (r) => (r.noindex ? 'YA' : ''), style: (c) => c.value && badge(c, C.badBg, C.badFg) },
    { header: 'Ditemukan dari', key: 'from', width: 40, link: true },
  ], pages, { freezeCols: 3 });

  // ================= 6. KEAMANAN =================
  const wk = wb.addWorksheet('Keamanan');
  title(wk, 'KEAMANAN & PEMELIHARAAN (PASIF)', 'Dibaca dari header & file publik saja — bukan uji penetrasi', 15);
  const ok = (v) => (v ? '✓' : '✗');
  const okStyle = (c) => badge(c, ...(c.value === '✓' ? [C.okBg, C.okFg] : [C.midBg, C.midFg]));
  table(wk, 4, [
    no,
    { header: 'Situs', width: 15, value: (r) => r.site.name },
    { header: 'SSL Berlaku s.d.', width: 12, align: 'center', value: (r) => (r.ssl?.ok ? r.ssl.validTo.toISOString().slice(0, 10) : r.ssl?.error || '-') },
    { header: 'SSL Sisa (hari)', width: 9, align: 'center', value: (r) => (r.ssl?.ok ? r.ssl.daysLeft : ''), style: (c) => scoreBadge(c, c.value, 31, 8) },
    { header: 'Penerbit SSL', width: 16, value: (r) => r.ssl?.issuer || '' },
    { header: 'HTTP → HTTPS', width: 9, align: 'center', value: (r) => ok(String(r.security?.httpRedirect || '').startsWith('https:')), style: okStyle },
    { header: 'HSTS', width: 7, align: 'center', value: (r) => ok(r.security?.hsts), style: okStyle },
    { header: 'CSP', width: 7, align: 'center', value: (r) => ok(r.security?.csp), style: okStyle },
    { header: 'Anti Clickjacking', width: 10, align: 'center', value: (r) => ok(r.security?.xfo || /frame-ancestors/i.test(r.security?.csp || '')), style: okStyle },
    { header: 'X-Content-Type', width: 10, align: 'center', value: (r) => ok(r.security?.xcto), style: okStyle },
    { header: 'Referrer Policy', width: 9, align: 'center', value: (r) => ok(r.security?.referrer), style: okStyle },
    { header: 'Header Server', width: 20, value: (r) => [r.security?.server, r.security?.poweredBy].filter(Boolean).join(' | ') },
    { header: 'CMS / Generator', width: 26, wrap: true, value: (r) => r.security?.generator || (r.security?.isWordPress ? 'WordPress' : '') },
    { header: 'robots.txt', width: 9, align: 'center', value: (r) => (r.robots === 'ada' ? '✓' : r.status === 'UP' ? '✗' : ''), style: (c) => c.value && okStyle(c) },
    { header: 'Sitemap', width: 36, link: true, value: (r) => r.sitemap || (r.status === 'UP' ? 'tidak ada' : '') },
  ], results.filter((r) => r.status !== 'DOWN' || r.ssl), { freezeCols: 2 });

  // ================= 7. LIGHTHOUSE =================
  const lhRows = results.filter((r) => r.lighthouse);
  if (lhRows.length) {
    const wh = wb.addWorksheet('Lighthouse');
    title(wh, 'PERFORMA BERANDA (LIGHTHOUSE, MOBILE)', 'Ideal: LCP ≤ 2,5 dtk • CLS ≤ 0,1 • TBT ≤ 200 ms', 15);
    const lh = (k) => (r) => (r.lighthouse.error ? '' : r.lighthouse[k]);
    table(wh, 4, [
      no,
      { header: 'Situs', width: 15, value: (r) => r.site.name },
      { header: 'URL', width: 30, link: true, value: (r) => r.finalUrl },
      ...[['Performa', 'performance'], ['Aksesi-bilitas', 'accessibility'], ['Best Practices', 'bestPractices'], ['SEO', 'seo']].map(([h, k]) => ({ header: h, width: 9, align: 'center', value: lh(k), style: (c) => scoreBadge(c, c.value) })),
      { header: 'FCP (dtk)', width: 8, align: 'center', value: lh('fcp') },
      { header: 'LCP (dtk)', width: 8, align: 'center', value: lh('lcp'), style: (c) => typeof c.value === 'number' && scoreBadge(c, -c.value, -2.5, -4) },
      { header: 'TBT (ms)', width: 8, align: 'center', value: lh('tbt'), style: (c) => typeof c.value === 'number' && scoreBadge(c, -c.value, -200, -600) },
      { header: 'CLS', width: 7, align: 'center', value: lh('cls'), style: (c) => typeof c.value === 'number' && scoreBadge(c, -c.value, -0.1, -0.25) },
      { header: 'Speed Index (dtk)', width: 9, align: 'center', value: lh('speedIndex') },
      { header: 'Ukuran (KB)', width: 9, align: 'center', value: lh('pageWeightKb'), numFmt: '#,##0' },
      {
        header: 'Rentang min-max (3 run)',
        width: 70,
        wrap: true,
        value: (r) => Object.entries(r.lighthouse.ranges || {})
          .map(([key, range]) => `${key}: ${range.min}–${range.max}`)
          .join('; '),
      },
      { header: 'Error / Catatan', width: 30, wrap: true, value: (r) => r.lighthouse.error || r.lighthouse.warning || '' },
    ], lhRows, { freezeCols: 2 });
  }

  // ================= 8. TEMUAN DIABAIKAN =================
  const ignoredRows = [
    ...ignored.map((issue) => ({ ...issue, statusAturan: 'Diabaikan' })),
    ...expiredRules.map((rule) => ({
      situs: rule.situs || '',
      tingkat: '',
      kode: rule.kode || rule.jenis || '',
      masalah: 'Aturan suppression kedaluwarsa',
      detail: rule.url || '',
      halaman: '',
      alasan: rule.alasan || '',
      sampai: rule.sampai || '',
      statusAturan: 'Kedaluwarsa',
    })),
  ];
  const wi = wb.addWorksheet('Diabaikan', { properties: { tabColor: { argb: C.muted } } });
  title(wi, 'TEMUAN YANG DIABAIKAN', `${ignored.length} temuan cocok, ${expiredRules.length} aturan kedaluwarsa`, 9);
  table(wi, 4, [
    no,
    { header: 'Status aturan', key: 'statusAturan', width: 15 },
    { header: 'Situs', key: 'situs', width: 18 },
    { header: 'Tingkat', key: 'tingkat', width: 9 },
    { header: 'Kode / jenis', width: 18, value: (r) => r.kode || r.kategori || r.jenis || '' },
    { header: 'Masalah', key: 'masalah', width: 40, wrap: true },
    { header: 'Detail / pola URL', width: 48, wrap: true, value: (r) => r.detail || r.url || '' },
    { header: 'Alasan', key: 'alasan', width: 35, wrap: true },
    { header: 'Sampai', key: 'sampai', width: 13, align: 'center' },
  ], ignoredRows, { freezeCols: 2, empty: 'Tidak ada temuan yang diabaikan atau aturan kedaluwarsa.' });

  return wb;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Ringkasan HTML untuk pesan Telegram (maks ±4000 karakter). */
export function telegramSummary(results, meta, changes = null) {
  const down = results.filter((r) => r.status === 'DOWN' || r.status === 'ERROR');
  const blocked = results.filter((r) => r.status === 'DIBLOKIR');
  const all = results.flatMap((r) => r.issues);
  const n = (l) => all.filter((i) => i.tingkat === l).length;
  const rusak = results.reduce((s, r) => s + r.links.filter((l) => l.broken).length + r.images.filter((i) => i.broken).length, 0);
  const pageErr = results.reduce((s, r) => s + r.pages.filter((p) => p.status === 0 || p.status >= 400).length, 0);
  const sslSoon = results.filter((r) => r.ssl?.ok && r.ssl.daysLeft <= 30);

  const L = [];
  L.push(`<b>📊 Laporan Web UM</b>`);
  L.push(`${esc(meta.waktuWib)} WIB · mode <b>${esc(meta.mode)}</b> · ${results.length} situs`);
  L.push(`🙈 Temuan diabaikan: <b>${meta.ignoredCount ?? 0}</b>`);
  L.push('');
  L.push(`${down.length ? '🔴' : '✅'} Online: <b>${results.filter((r) => r.status === 'UP').length}/${results.length}</b>${blocked.length ? ` · 🛡️ diblokir: ${blocked.length}` : ''}`);
  L.push(`🚨 Kritis ${n('Kritis')} · 🟠 Tinggi ${n('Tinggi')} · 🟡 Sedang ${n('Sedang')} · ⚪ Rendah ${n('Rendah')}`);
  L.push(`📄 Halaman dicek: ${results.reduce((s, r) => s + r.pages.length, 0)} · error: ${pageErr} · link/gambar rusak: ${rusak}`);
  if (changes) L.push(`🔄 Sejak laporan lalu: <b>${changes.baru.length}</b> masalah baru · <b>${changes.diperbaiki.length}</b> sudah diperbaiki`);

  if (down.length) {
    L.push('', '<b>🔴 Tidak bisa diakses:</b>');
    for (const r of down) L.push(`• ${esc(r.site.name)}: ${esc(r.issues.find((i) => i.kategori === 'Ketersediaan')?.detail || r.httpStatus)}`);
  }
  if (blocked.length) {
    L.push('', `<b>🛡️ Bot ditolak firewall</b> (${blocked.map((r) => esc(r.site.name)).join(', ')})`);
    L.push('Situs ini tidak bisa dinilai. Minta UPT TIK mem-whitelist bot.');
  }
  if (sslSoon.length) {
    L.push('', '<b>🔒 SSL segera habis:</b>');
    for (const r of sslSoon) L.push(`• ${esc(r.site.name)}: ${r.ssl.daysLeft} hari (${r.ssl.validTo.toISOString().slice(0, 10)})`);
  }
  const fresh = changes?.baru.filter((i) => i.tingkat === 'Kritis' || i.tingkat === 'Tinggi') || [];
  if (fresh.length) {
    L.push('', '<b>🆕 Masalah penting yang baru muncul:</b>');
    for (const i of fresh.slice(0, 8)) L.push(`• ${i.tingkat === 'Kritis' ? '🚨' : '🟠'} <b>${esc(i.situs)}</b>: ${esc(i.masalah)}`);
  }
  const top = all.filter((i) => (i.tingkat === 'Kritis' || i.tingkat === 'Tinggi') && !['Ketersediaan', 'Bot'].includes(i.kategori));
  if (top.length && !fresh.length) {
    L.push('', '<b>⚠️ Masalah penting:</b>');
    for (const i of top.slice(0, 10)) L.push(`• ${i.tingkat === 'Kritis' ? '🚨' : '🟠'} <b>${esc(i.situs)}</b>: ${esc(i.masalah)}`);
    if (top.length > 10) L.push(`… +${top.length - 10} lainnya (lihat file)`);
  }
  if (changes?.diperbaiki.length) {
    L.push('', `<b>✅ Sudah diperbaiki:</b> ${changes.diperbaiki.slice(0, 6).map((i) => `${esc(i.situs)} – ${esc(i.masalah)}`).join('; ')}${changes.diperbaiki.length > 6 ? ` … +${changes.diperbaiki.length - 6}` : ''}`);
  }

  L.push('', '<b>Skor kesehatan:</b>');
  const sorted = [...results].sort((a, b) => (healthScore(a.issues, a.status) ?? 101) - (healthScore(b.issues, b.status) ?? 101));
  for (const r of sorted) {
    const s = healthScore(r.issues, r.status);
    const icon = r.status === 'DIBLOKIR' ? '🛡️' : r.status !== 'UP' ? '🔴' : s >= 80 ? '🟢' : s >= 50 ? '🟡' : '🟠';
    const lh = r.lighthouse && !r.lighthouse.error ? ` · perf ${r.lighthouse.performance}` : '';
    L.push(`${icon} ${esc(r.site.name)}: ${s ?? 'tidak dinilai'}${lh}`);
  }

  L.push('', '📎 Detail lengkap di file Excel.');
  const sheetUrl = String(meta.spreadsheetUrl || '');
  if (/^https:\/\/docs\.google\.com\/spreadsheets\//.test(sheetUrl)) {
    L.push(`📊 <a href="${esc(sheetUrl)}">Buka Google Sheets</a>`);
  }

  const limit = 3900;
  const suffix = '\n… Ringkasan dipotong; buka file Excel untuk detail lengkap.';
  const lines = [];
  for (const line of L) {
    const next = [...lines, line].join('\n');
    if (next.length + suffix.length > limit) break;
    lines.push(line);
  }
  return lines.length === L.length ? lines.join('\n') : `${lines.join('\n')}${suffix}`;
}

export function telegramEventAlert(events, meta) {
  const lines = ['<b>⚠️ Alert perubahan Web UM</b>', `${esc(meta.waktuWib)} WIB · ${esc(meta.trigger || 'lokal')}`];
  const items = [
    ...events.status.map((item) => `• Status ${esc(item.situs)}: ${esc(item.dari)} → ${esc(item.ke)}`),
    ...events.critical.map((item) => `• Kritis baru ${esc(item.situs)}: ${esc(item.masalah)}`),
    ...events.ssl.map((item) => `• SSL ${esc(item.situs)} melewati ambang ${item.threshold} hari (tersisa ${item.days} hari)`),
  ];
  lines.push(...items.slice(0, 12));
  if (items.length > 12) lines.push(`… +${items.length - 12} perubahan lainnya`);
  return lines.join('\n');
}

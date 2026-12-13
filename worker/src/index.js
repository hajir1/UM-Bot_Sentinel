const TELEGRAM_API = 'https://api.telegram.org';
const GITHUB_API = 'https://api.github.com';
const MODES = new Set(['cepat', 'lengkap', 'penuh']);
const FULL_CRAWL_SITE = 'UM (Utama)';
const DAILY_RUN_LIMIT = 10;
const DAILY_FULL_LIMIT = 1;
const RUN_COOLDOWN_SECONDS = 60;
export const SITE_NAMES = [
  'UM (Utama)', 'FMIPA', 'FEB', 'FT', 'FIK', 'FIS', 'FPsi', 'FV', 'FK', 'FIP',
  'Sastra', 'Pascasarjana', 'Sustainability', 'LP2M', 'PMB / Seleksi', 'Warta UM', 'Journal UM',
];

export function parseCommand(text) {
  const match = String(text || '').trim().match(/^\/([a-z0-9_]+)(?:@[A-Za-z0-9_]+)?(?:\s+([\s\S]*))?$/);
  return match ? { name: match[1], args: (match[2] || '').trim() } : null;
}

export function parseSiteCheck(args) {
  const parts = String(args || '').trim().split(/\s+/).filter(Boolean);
  let mode = 'cepat';
  if (MODES.has(parts.at(-1))) mode = parts.pop();
  const requested = parts.join(' ');
  const site = SITE_NAMES.find((name) => name.toLowerCase() === requested.toLowerCase());
  return site ? { site, mode } : null;
}

export function isAuthorized(update, env) {
  const message = update.message || update.callback_query?.message;
  const user = update.message?.from || update.callback_query?.from;
  const allowedChats = String(env.ALLOWED_CHAT_IDS || '').split(',').map((id) => id.trim()).filter(Boolean);
  const allowedUsers = String(env.ALLOWED_USER_IDS || '').split(',').map((id) => id.trim()).filter(Boolean);
  return !!message && allowedChats.includes(String(message.chat?.id ?? '')) &&
    (!allowedUsers.length || allowedUsers.includes(String(user?.id ?? '')));
}

function constantTimeEqual(a, b) {
  const left = new TextEncoder().encode(String(a));
  const right = new TextEncoder().encode(String(b));
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i] ^ right[i];
  return difference === 0;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function repoName(env) {
  const repo = String(env.GITHUB_REPO || '');
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('config');
  if (!env.GITHUB_TOKEN_DISPATCH) throw new Error('config');
  return repo;
}

async function githubRequest(env, pathname, options = {}) {
  const repo = repoName(env);
  let response;
  try {
    response = await fetch(`${GITHUB_API}/repos/${repo}${pathname}`, {
      ...options,
      headers: {
        authorization: `Bearer ${env.GITHUB_TOKEN_DISPATCH}`,
        accept: options.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'um-web-monitor-worker',
        ...(options.body ? { 'content-type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new Error('network');
  }
  if (!response.ok) throw Object.assign(new Error('github'), { status: response.status });
  return response;
}

function friendlyGithubError(error) {
  if (error.message === 'config') return 'Konfigurasi GitHub Worker belum lengkap. Hubungi admin.';
  if (error.status === 401) return 'Token GitHub tidak valid. Hubungi admin.';
  if (error.status === 403) return 'Token GitHub belum memiliki izin yang dibutuhkan.';
  if (error.status === 404) return 'Repo atau workflow tidak ditemukan. Periksa GITHUB_REPO.';
  if (error.status === 422) return 'GitHub menolak input run. Periksa mode, tier, dan nama situs.';
  return 'GitHub API sedang tidak dapat dihubungi. Coba lagi nanti.';
}

async function sendTelegram(env, method, body) {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error('Telegram belum dikonfigurasi.');
  try {
    const response = await fetch(`${TELEGRAM_API}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('Telegram API error.');
    const result = await response.json();
    if (!result.ok) throw new Error('Telegram API error.');
    return result;
  } catch {
    throw new Error('Telegram API tidak dapat dihubungi.');
  }
}

async function reply(env, chatId, text, extra = {}) {
  return sendTelegram(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...extra });
}

function triggerName(user) {
  return `telegram:${user?.username ? `@${user.username}` : `user-${user?.id ?? 'unknown'}`}`;
}

function jakartaDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

async function checkUsage(env, user, mode) {
  if (!env.BOT_STATE) return { error: 'Penyimpanan kuota belum dikonfigurasi. Hubungi admin.' };
  const userId = String(user?.id ?? '');
  if (!userId) return { error: 'ID pengguna Telegram tidak tersedia.' };
  const cooldownKey = `cooldown:${userId}`;
  const quotaKey = `quota:${jakartaDate()}:${userId}:${mode === 'penuh' ? 'penuh' : 'standar'}`;
  try {
    if (await env.BOT_STATE.get(cooldownKey)) return { error: 'Tunggu satu menit sebelum meminta pengecekan lagi.' };
    const used = Number(await env.BOT_STATE.get(quotaKey) || 0);
    const limit = mode === 'penuh' ? DAILY_FULL_LIMIT : DAILY_RUN_LIMIT;
    if (used >= limit) {
      return {
        error: mode === 'penuh'
          ? 'Kuota crawl penuh kamu hari ini sudah digunakan. Coba lagi besok WIB.'
          : `Kuota pengecekan harian (${DAILY_RUN_LIMIT} kali) kamu sudah digunakan. Coba lagi besok WIB.`,
      };
    }
    return { cooldownKey, quotaKey, used };
  } catch {
    return { error: 'Penyimpanan kuota tidak dapat diakses. Coba lagi nanti atau hubungi admin.' };
  }
}

async function recordUsage(env, usage) {
  try {
    await env.BOT_STATE.put(usage.quotaKey, String(usage.used + 1), { expirationTtl: 172800 });
    await env.BOT_STATE.put(usage.cooldownKey, '1', { expirationTtl: RUN_COOLDOWN_SECONDS });
  } catch {
    throw new Error('Run dimulai, tetapi kuota tidak dapat dicatat. Hubungi admin.');
  }
}

async function dispatch(env, { mode, tier = '', only = '', user }) {
  try {
    const pending = [];
    for (const status of ['in_progress', 'queued']) {
      const response = await githubRequest(env, `/actions/workflows/monitor.yml/runs?status=${status}&per_page=1`);
      const payload = await response.json();
      pending.push(...(payload.workflow_runs || []));
    }
    if (pending.length) return { busy: true };
    await githubRequest(env, '/actions/workflows/monitor.yml/dispatches', {
      method: 'POST',
      body: JSON.stringify({ ref: 'main', inputs: { mode, tier, only, trigger: triggerName(user) } }),
    });
    return { started: true };
  } catch (error) {
    return { error: friendlyGithubError(error) };
  }
}

async function startRun(env, chatId, user, options) {
  const usage = await checkUsage(env, user, options.mode);
  if (usage.error) return reply(env, chatId, usage.error);
  const result = await dispatch(env, { ...options, user });
  if (result.busy) return reply(env, chatId, 'Sudah ada run yang sedang berjalan atau mengantre. Coba lagi setelah run selesai.');
  if (result.error) return reply(env, chatId, result.error);
  await recordUsage(env, usage);
  const siteLabel = options.only || (options.tier ? `Tier ${options.tier}` : 'semua situs');
  return reply(env, chatId, `Pengecekan ${escapeHtml(options.mode)} untuk ${escapeHtml(siteLabel)} dimulai, hasil menyusul.`);
}

async function showStatus(env, chatId) {
  try {
    const response = await githubRequest(env, '/actions/workflows/monitor.yml/runs?per_page=5');
    const runs = (await response.json()).workflow_runs || [];
    const run = runs.find((item) => item.status !== 'completed') || runs[0];
    if (!run) return reply(env, chatId, 'Belum ada run untuk workflow Monitor Web UM.');
    const status = run.status === 'completed' ? `selesai: ${run.conclusion || 'status tidak diketahui'}` : `sedang ${run.status}`;
    return reply(env, chatId, `Run ${escapeHtml(status)} · <a href="${escapeHtml(run.html_url)}">lihat di GitHub</a>`);
  } catch (error) {
    return reply(env, chatId, friendlyGithubError(error));
  }
}

async function showReport(env, chatId) {
  try {
    const response = await githubRequest(env, '/contents/data.json?ref=data', { raw: true });
    const data = JSON.parse(await response.text());
    const sites = data.sites || [];
    const down = sites.filter((site) => ['DOWN', 'ERROR'].includes(site.status));
    const critical = sites.reduce((sum, site) => sum + (site.issues?.Kritis || 0), 0);
    return reply(env, chatId, [
      '<b>Ringkasan laporan terakhir</b>',
      `Waktu: ${escapeHtml(data.meta?.generatedAt || 'tidak diketahui')}`,
      `Situs online: ${sites.filter((site) => site.status === 'UP').length}/${sites.length}`,
      `Situs down/error: ${down.length}`,
      `Temuan kritis: ${critical}`,
    ].join('\n'));
  } catch (error) {
    if (error.status === 404) return reply(env, chatId, 'Belum ada laporan di branch data.');
    return reply(env, chatId, friendlyGithubError(error));
  }
}

function helpText() {
  return [
    '<b>Perintah UM Web Monitor</b>',
    '/cepat · /lengkap · /penuh — semua situs (penuh perlu konfirmasi)',
    '/um — Tier 1, mode lengkap',
    '/fakultas — Tier 2, mode cepat',
    '/lainnya — Tier 3, mode cepat',
    '/cek &lt;nama situs&gt; [cepat|lengkap|penuh] — satu situs',
    '/status — run aktif/terakhir',
    '/laporan — ringkasan hasil terakhir',
    '/help — bantuan',
  ].join('\n');
}

async function handleCallback(update, env) {
  const query = update.callback_query;
  const chatId = query.message.chat.id;
  await sendTelegram(env, 'answerCallbackQuery', { callback_query_id: query.id });
  if (query.data === 'full:no') return reply(env, chatId, 'Pengecekan penuh dibatalkan.');
  if (query.data === 'full:yes') return startRun(env, chatId, query.from, { mode: 'penuh', tier: '1' });
  return null;
}

async function handleMessage(update, env) {
  const message = update.message;
  const chatId = message.chat.id;
  const command = parseCommand(message.text);
  if (!command) return null;
  const { name, args } = command;
  if (name === 'help') return reply(env, chatId, helpText());
  if (name === 'status') return showStatus(env, chatId);
  if (name === 'laporan') return showReport(env, chatId);
  if (name === 'penuh') {
    return reply(env, chatId, 'Crawl penuh UM (Tier 1) dapat memakan waktu lama. Kuota: 1 kali per pengguna per hari WIB. Jalankan?', {
      reply_markup: { inline_keyboard: [[
        { text: 'Ya, jalankan', callback_data: 'full:yes' },
        { text: 'Batal', callback_data: 'full:no' },
      ]] },
    });
  }
  if (name === 'cek') {
    const check = parseSiteCheck(args);
    if (!check) return reply(env, chatId, 'Nama situs tidak dikenal atau format perintah salah. Gunakan /help untuk daftar situs dan mode.');
    if (check.mode === 'penuh' && check.site !== FULL_CRAWL_SITE) {
      return reply(env, chatId, 'Mode penuh lewat Telegram hanya tersedia untuk UM (Utama).');
    }
    return startRun(env, chatId, message.from, { mode: check.mode, only: check.site });
  }
  const presets = {
    cepat: { mode: 'cepat' },
    lengkap: { mode: 'lengkap' },
    um: { mode: 'lengkap', tier: '1' },
    fakultas: { mode: 'cepat', tier: '2' },
    lainnya: { mode: 'cepat', tier: '3' },
  };
  if (presets[name]) return startRun(env, chatId, message.from, presets[name]);
  return reply(env, chatId, 'Perintah tidak dikenali. Gunakan /help.');
}

export async function handleUpdate(update, env) {
  if (!isAuthorized(update, env)) return null;
  if (update.callback_query) return handleCallback(update, env);
  if (update.message) return handleMessage(update, env);
  return null;
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    const supplied = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (!env.WEBHOOK_SECRET || !constantTimeEqual(supplied, env.WEBHOOK_SECRET)) return new Response('Unauthorized', { status: 401 });
    let update;
    try {
      update = await request.json();
    } catch {
      return new Response('Bad request', { status: 400 });
    }
    try {
      await handleUpdate(update, env);
    } catch {
      // Avoid leaking tokens or internal API details to webhook responses.
      return new Response('Internal error', { status: 500 });
    }
    return new Response('ok');
  },
};

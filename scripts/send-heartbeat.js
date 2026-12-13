import path from 'node:path';
import { fileURLToPath } from 'node:url';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

export async function sendHeartbeat({
  token,
  chatIds,
  status,
  runUrl,
  trigger,
  fetchImpl = fetch,
}) {
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN belum diatur; heartbeat tidak dapat dikirim.');
  if (!chatIds.length) throw new Error('TELEGRAM_CHAT_ID belum diatur; heartbeat tidak dapat dikirim.');

  const failed = status !== 'success';
  const text = [
    `<b>${failed ? '🚨 Alert kegagalan' : '💓 Heartbeat audit'} Bot-Sentinel</b>`,
    `Status: ${escapeHtml(status)}`,
    `Pemicu: ${escapeHtml(trigger || 'manual')}`,
    `<a href="${escapeHtml(runUrl)}">Lihat run GitHub Actions</a>`,
  ].join('\n');

  for (const chatId of chatIds) {
    let response;
    try {
      response = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
    } catch {
      throw new Error(`Gagal mengirim heartbeat ke Telegram chat ${chatId}: koneksi gagal.`);
    }
    if (!response.ok) throw new Error(`Telegram menolak heartbeat untuk chat ${chatId} (HTTP ${response.status}).`);
    const result = await response.json();
    if (!result.ok) throw new Error(`Telegram gagal mengirim heartbeat untuk chat ${chatId}.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  sendHeartbeat({
    token: process.env.TELEGRAM_BOT_TOKEN,
    chatIds: (process.env.TELEGRAM_CHAT_ID || '').split(',').map((id) => id.trim()).filter(Boolean),
    status: process.env.JOB_STATUS,
    runUrl: process.env.RUN_URL,
    trigger: process.env.RUN_TRIGGER,
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

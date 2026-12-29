// Telegram alerts (optional). Same bot/chat can be shared with other monitors.
const token = () => process.env.TELEGRAM_BOT_TOKEN || '';
const chat = () => process.env.TELEGRAM_CHAT_ID || '';
const configured = () => !!(token() && chat());
const esc = s => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const inr = n => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Returns true if sent, false if not configured. Throws on Telegram error.
async function send(html) {
  if (!configured()) return false;
  const r = await fetch(`https://api.telegram.org/bot${token()}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat(), text: html, parse_mode: 'HTML', disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(j.description || 'Telegram HTTP ' + r.status);
  return true;
}

const msg = {
  low: (m, s) => {
    const short = s.threshold - m.balance;
    return `🔴 <b>ELECTRICITY – LOW BALANCE, RECHARGE NOW</b>\n<b>${esc(m.place || m.name)}</b>\nCA <code>${esc(m.ca)}</code>${m.division ? ' · ' + esc(m.division) : ''}\nBalance: <b>${inr(m.balance)}</b> (limit ${inr(s.threshold)})\nRecharge at least: <b>${inr(Math.max(short, 0))}</b>\nhttps://wss.sbpdcl.co.in/cportal/#/guest/secure/searchbill`;
  },
  fail: m => `🟠 <b>ELECTRICITY – cannot read meter</b>\n<b>${esc(m.place || m.name)}</b> · CA <code>${esc(m.ca)}</code>\nThe last ${m.fails} checks failed, so its balance is NOT being watched.\n${esc(m.error || '')}`,
  test: '🧪 <b>TEST</b>\nSBPDCL electricity monitor can reach you on Telegram.',
};
module.exports = { send, configured, msg };

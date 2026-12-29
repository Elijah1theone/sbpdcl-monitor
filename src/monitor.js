const store = require('./store');
const { checkMeter, closeBrowser } = require('./scraper');
const mailer = require('./mailer');
const tpl = require('./template');
const tg = require('./telegram');

const FAIL_ALERT_AFTER = 3; // consecutive failed runs before emailing "can't read this meter"

const splitList = s => String(s || '').split(/[,;\s]+/).filter(Boolean);

function settings() {
  const s = store.settings();
  return {
    threshold: Number(s.threshold ?? process.env.THRESHOLD ?? 5000),
    alertTo: s.alertTo ?? process.env.ALERT_TO ?? '',
    alertCc: s.alertCc ?? process.env.ALERT_CC ?? '',
    intervalMin: Number(s.intervalMin ?? process.env.CHECK_INTERVAL_MIN ?? 60),
  };
}

const state = { running: false, lastRun: null, lastRunMs: 0, lastMailError: '', nextRun: null };
const log = m => console.log(`[${new Date().toISOString()}] ${m}`);

// To = main alert address(es). CC = common CC list + this meter's own contacts (de-duplicated).
function recipients(m) {
  const s = settings();
  const to = splitList(s.alertTo);
  const seen = new Set(to.map(x => x.toLowerCase()));
  const cc = [];
  for (const e of [...splitList(s.alertCc), ...(m ? m.contacts || [] : [])]) {
    if (!seen.has(e.toLowerCase())) { seen.add(e.toLowerCase()); cc.push(e); }
  }
  return { to: to.join(', '), cc: cc.join(', ') };
}

// Sends one email and records it in the email log. Never throws.
async function deliver({ kind, to, cc, mail, ca }) {
  const rec = { ts: Date.now(), kind, ca: ca || '', subject: mail.subject, to, cc: cc || '', ok: false, error: '' };
  if (!to) rec.error = 'No recipient configured';
  else {
    try {
      if (await mailer.send(to, mail.subject, mail, cc)) rec.ok = true;
      else rec.error = 'SMTP not configured';
    } catch (e) { rec.error = e.message; }
  }
  state.lastMailError = rec.ok ? '' : rec.error;
  await store.addEmail(rec).catch(e => log(`could not log email: ${e.message}`));
  log(rec.ok ? `Emailed "${mail.subject}" -> ${to}${cc ? ' cc ' + cc : ''}` : `Email FAILED "${mail.subject}": ${rec.error}`);
  return rec;
}

async function checkOne(m) {
  const now = Date.now();
  try {
    const r = await checkMeter(m.ca);
    const p = { type: r.type || m.type, name: r.name || m.name, division: r.division || m.division,
      lastChecked: now, lastOk: now, error: '', fails: 0, failAlerted: false, tgFailAlerted: false };
    if (r.balance === null) { // postpaid etc: nothing to track
      Object.assign(p, { balance: null, status: 'no-balance', alerted: false });
    } else {
      Object.assign(p, { balance: r.balance, connection: r.connection, status: r.balance < settings().threshold ? 'low' : 'ok' });
      if (p.status === 'ok') { p.alerted = false; p.tgAlerted = false; } // topped up -> re-arm
    }
    if (await store.updateMeter(m.ca, p) && r.balance !== null) await store.pushHistory(m.ca, r.balance);
    log(`${m.ca} ${m.place}: ${p.type} ${p.balance ?? '-'}`);
  } catch (e) {
    const p = { lastChecked: now, error: e.message, fails: (m.fails || 0) + 1 };
    if (m.status !== 'low' && m.status !== 'ok') p.status = 'error';
    await store.updateMeter(m.ca, p);
    log(`${m.ca} ${m.place}: ERROR ${e.message}`);
  }
}

// One Telegram message per meter per spell; logged alongside emails so the dashboard shows it.
async function telegramOnce(m, flag, text, kind) {
  const rec = { ts: Date.now(), kind: 'telegram-' + kind, ca: m.ca, subject: text.split('\n')[0].replace(/<[^>]+>/g, '') + ' – ' + (m.place || m.ca), to: 'Telegram', cc: '', ok: false, error: '' };
  try { await tg.send(text); rec.ok = true; await store.updateMeter(m.ca, { [flag]: true }); }
  catch (e) { rec.error = e.message; }
  await store.addEmail(rec).catch(() => {});
  log(rec.ok ? `Telegram sent: ${rec.subject}` : `Telegram FAILED: ${rec.error}`);
}

async function sendAlerts() {
  const s = settings();
  const fresh = await store.allMeters(); // re-read so contacts edited during the scan are honoured
  for (const m of fresh.filter(x => x.monitor && x.status === 'low' && (!x.alerted || !x.tgAlerted))) {
    if (!m.alerted) {
      const { to, cc } = recipients(m);
      const rec = await deliver({ kind: 'low-balance', to, cc, ca: m.ca, mail: tpl.lowBalance(m, s) });
      if (rec.ok) await store.updateMeter(m.ca, { alerted: true });
    }
    if (!m.tgAlerted && tg.configured()) await telegramOnce(m, 'tgAlerted', tg.msg.low(m, s), 'low-balance');
  }
  for (const m of fresh.filter(x => x.monitor && x.fails >= FAIL_ALERT_AFTER && (!x.failAlerted || !x.tgFailAlerted))) {
    if (!m.failAlerted) {
      const { to, cc } = recipients(m);
      const rec = await deliver({ kind: 'read-failure', to, cc, ca: m.ca, mail: tpl.readFailure(m) });
      if (rec.ok) await store.updateMeter(m.ca, { failAlerted: true });
    }
    if (!m.tgFailAlerted && tg.configured()) await telegramOnce(m, 'tgFailAlerted', tg.msg.fail(m), 'read-failure');
  }
}

async function runAll(only) {
  if (state.running) return false;
  state.running = true;
  const t0 = Date.now();
  try {
    const list = (await store.allMeters()).filter(m => m.monitor && (!only || m.ca === only));
    for (const m of list) await checkOne(m);
    await sendAlerts();
  } finally {
    state.running = false; state.lastRun = Date.now(); state.lastRunMs = Date.now() - t0;
    await closeBrowser(); // free ~300MB of RAM between runs
  }
  return true;
}

let timer = null;
function schedule() {
  clearTimeout(timer);
  const ms = Math.max(5, settings().intervalMin) * 60 * 1000;
  state.nextRun = Date.now() + ms;
  timer = setTimeout(async () => { await runAll().catch(e => log(`run failed: ${e.message}`)); schedule(); }, ms);
}
function start() {
  setTimeout(() => runAll().catch(e => log(`run failed: ${e.message}`)), 3000);
  schedule();
}

module.exports = { start, schedule, runAll, settings, state, deliver, recipients, splitList };

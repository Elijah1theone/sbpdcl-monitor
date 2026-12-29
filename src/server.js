const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Minimal .env loader (no extra dependency). Real environment variables win.
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/i);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}

const express = require('express');
const store = require('./store');
const monitor = require('./monitor');
const mailer = require('./mailer');
const tg = require('./telegram');
const tpl = require('./template');

const PORT = Number(process.env.PORT || 3000);
const USER = process.env.ADMIN_USER || 'admin';
const PASS = process.env.ADMIN_PASS || '';
// Without a password, only listen on localhost so it can't be exposed by accident.
const HOST = process.env.HOST || (PASS ? '0.0.0.0' : '127.0.0.1');

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// 'a@x.com, b@y.com' -> array, or null if any entry is invalid.
const parseEmails = v => { const l = monitor.splitList(Array.isArray(v) ? v.join(',') : v); return l.every(e => EMAIL_RE.test(e)) ? [...new Set(l)] : null; };
const wrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '50kb' }));

const eq = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};
app.get('/healthz', wrap(async (req, res) => { await store.ping(); res.json({ ok: true }); }));
app.use((req, res, next) => {
  if (!PASS) return next();
  const h = req.headers.authorization || '';
  const [u, ...p] = Buffer.from(h.replace(/^Basic /, ''), 'base64').toString().split(':');
  if (h.startsWith('Basic ') && eq(u, USER) && eq(p.join(':'), PASS)) return next();
  res.set('WWW-Authenticate', 'Basic realm="SBPDCL Monitor"').status(401).send('Login required');
});

const publicMeter = (m, spark) => ({
  ca: m.ca, place: m.place, name: m.name, division: m.division, type: m.type,
  monitor: m.monitor, contacts: m.contacts || [], balance: m.balance, connection: m.connection, status: m.status,
  error: m.error, lastChecked: m.lastChecked, lastOk: m.lastOk, alerted: m.alerted, spark: spark || [],
});

app.get('/api/state', wrap(async (req, res) => {
  const meters = await store.allMeters();
  const [sparks, emails] = await Promise.all([store.sparks(meters.map(m => m.ca)), store.recentEmails(30)]);
  res.json({
    now: Date.now(), settings: monitor.settings(), smtpConfigured: mailer.configured(), telegramConfigured: tg.configured(),
    running: monitor.state.running, lastRun: monitor.state.lastRun, nextRun: monitor.state.nextRun,
    lastMailError: monitor.state.lastMailError, emails,
    meters: meters.map(m => publicMeter(m, sparks[m.ca])),
  });
}));

app.get('/api/history/:ca', wrap(async (req, res) => res.json(await store.history(req.params.ca))));

app.post('/api/refresh', (req, res) => {
  if (monitor.state.running) return res.status(409).json({ error: 'A check is already running' });
  monitor.runAll().catch(() => {});
  res.json({ started: true });
});

app.post('/api/meters', wrap(async (req, res) => {
  const ca = String(req.body.ca || '').trim();
  if (!/^\d{6,20}$/.test(ca)) return res.status(400).json({ error: 'CA number must be 6-20 digits' });
  const contacts = parseEmails(req.body.contacts || '');
  if (!contacts) return res.status(400).json({ error: 'One of the contact emails is invalid' });
  const m = store.newMeter(ca, String(req.body.place || '').slice(0, 80), '');
  m.contacts = contacts;
  if (!(await store.insertMeter(m))) return res.status(409).json({ error: 'Already added' });
  res.json({ ok: true });
}));

app.patch('/api/meters/:ca', wrap(async (req, res) => {
  const patch = {};
  if (typeof req.body.place === 'string') patch.place = req.body.place.slice(0, 80);
  if (typeof req.body.monitor === 'boolean') patch.monitor = req.body.monitor;
  if (req.body.contacts !== undefined) {
    const c = parseEmails(req.body.contacts);
    if (!c) return res.status(400).json({ error: 'One of the contact emails is invalid' });
    patch.contacts = c;
  }
  if (!Object.keys(patch).length) return res.status(400).json({ error: 'Nothing to update' });
  if (!(await store.updateMeter(req.params.ca, patch))) return res.status(404).json({ error: 'Not found' });
  res.json({ ok: true });
}));

app.delete('/api/meters/:ca', wrap(async (req, res) => { await store.deleteMeter(req.params.ca); res.json({ ok: true }); }));

app.put('/api/settings', wrap(async (req, res) => {
  const { threshold, alertTo, alertCc, intervalMin } = req.body;
  const patch = {};
  if (threshold !== undefined) {
    const t = Number(threshold);
    if (!(t >= 0 && t < 1e7)) return res.status(400).json({ error: 'Bad threshold' });
    patch.threshold = t;
  }
  if (alertTo !== undefined) {
    const l = parseEmails(alertTo);
    if (!l || !l.length) return res.status(400).json({ error: 'Bad email address' });
    patch.alertTo = l.join(', ');
  }
  if (alertCc !== undefined) {
    const l = parseEmails(alertCc);
    if (!l) return res.status(400).json({ error: 'Bad CC email address' });
    patch.alertCc = l.join(', ');
  }
  if (intervalMin !== undefined) {
    const i = Number(intervalMin);
    if (!(i >= 5 && i <= 1440)) return res.status(400).json({ error: 'Interval must be 5-1440 minutes' });
    patch.intervalMin = i;
  }
  await store.setSettings(patch);
  if (patch.threshold !== undefined) { // re-evaluate existing readings against the new threshold
    for (const m of await store.allMeters()) {
      if (m.balance === null || !m.monitor) continue;
      const status = m.balance < patch.threshold ? 'low' : 'ok';
      await store.updateMeter(m.ca, status === 'ok' ? { status, alerted: false, tgAlerted: false } : { status });
    }
  }
  if (patch.intervalMin !== undefined) monitor.schedule();
  res.json({ ok: true, settings: monitor.settings() });
}));

let testBusy = false;
const sampleMeter = () => ({ place: 'Sample Meter (preview)', ca: '100000000', name: 'SAMPLE CONSUMER', division: 'PATLIPUTRA', balance: 3718.45, connection: 'Connected', lastChecked: Date.now(), fails: 3, error: 'Balance did not load' });

// Test email goes ONLY to the address you give (default: the main alert address). Never to the CC list or meter contacts.
app.post('/api/test-email', wrap(async (req, res) => {
  if (!mailer.configured()) return res.status(400).json({ error: 'SMTP is not configured on the server (.env)' });
  if (testBusy) return res.status(409).json({ error: 'A test email is already being sent' });
  const to = parseEmails(req.body.to || monitor.settings().alertTo);
  if (!to || !to.length) return res.status(400).json({ error: 'Enter a valid email address to send the test to' });
  testBusy = true;
  try {
    const mail = req.body.kind === 'fail' ? tpl.readFailure(sampleMeter(), { test: true }) : tpl.lowBalance(sampleMeter(), monitor.settings(), { test: true });
    const rec = await monitor.deliver({ kind: 'test', to: to.join(', '), cc: '', mail });
    if (!rec.ok) return res.status(502).json({ error: rec.error });
    res.json({ ok: true, to: rec.to });
  } finally { testBusy = false; }
}));

app.post('/api/test-telegram', wrap(async (req, res) => {
  if (!tg.configured()) return res.status(400).json({ error: 'Telegram is not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID in .env)' });
  try { await tg.send(tg.msg.test); res.json({ ok: true }); } catch (e) { res.status(502).json({ error: e.message }); }
}));

app.get('/api/email-preview', (req, res) => {
  const mail = req.query.kind === 'fail' ? tpl.readFailure(sampleMeter(), { test: true }) : tpl.lowBalance(sampleMeter(), monitor.settings(), { test: true });
  res.type('html').send(mail.html);
});

app.use(express.static(path.join(__dirname, '..', 'public')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Server error: ' + err.message }); });

(async () => {
  try { await store.init(); }
  catch (e) { console.error(`Cannot connect to MongoDB at ${(process.env.MONGO_URL || 'mongodb://127.0.0.1:27017').replace(/\/\/[^@]*@/, '//***@')}: ${e.message}`); process.exit(1); }
  app.listen(PORT, HOST, () => {
    console.log(`SBPDCL Monitor on http://${HOST}:${PORT}  (MongoDB OK, auth ${PASS ? 'ON' : 'OFF - localhost only'}, SMTP ${mailer.configured() ? 'ready' : 'NOT configured'})`);
    monitor.start();
  });
})();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await store.close(); process.exit(0); });

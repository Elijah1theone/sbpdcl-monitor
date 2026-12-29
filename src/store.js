// MongoDB storage. Collections:
//   meters   one doc per CA number (_id = ca)
//   history  one doc per reading {ca, ts, at, balance}   (TTL: 1 year)
//   emails   one doc per email sent/attempted
//   settings single doc {_id:'main', threshold, alertTo, alertCc, intervalMin}
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const URL = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017';
const DBNAME = process.env.MONGO_DB || 'sbpdcl';
const LEGACY_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');

let client = null;
const C = {};
let settingsCache = {};

const strip = d => { if (d) delete d._id; return d; };

function newMeter(ca, place, type) {
  return {
    ca, place: place || '', type: type || '', monitor: true, contacts: [],
    name: '', division: '', balance: null, connection: '',
    status: 'pending', error: '', lastChecked: null, lastOk: null,
    alerted: false, fails: 0, failAlerted: false, tgAlerted: false, tgFailAlerted: false,
  };
}

async function init() {
  client = new MongoClient(URL, { serverSelectionTimeoutMS: 8000 });
  await client.connect();
  const d = client.db(DBNAME);
  C.meters = d.collection('meters');
  C.history = d.collection('history');
  C.emails = d.collection('emails');
  C.settings = d.collection('settings');
  await C.history.createIndex({ ca: 1, ts: -1 });
  await C.history.createIndex({ at: 1 }, { expireAfterSeconds: 365 * 24 * 3600 });
  await C.emails.createIndex({ ts: -1 });
  await seedIfEmpty();
  settingsCache = strip(await C.settings.findOne({ _id: 'main' })) || {};
}

// First start with an empty database: import the old data/db.json if present, else seed.csv.
async function seedIfEmpty() {
  if (await C.meters.estimatedDocumentCount() > 0) return;
  const legacy = path.join(LEGACY_DIR, 'db.json');
  if (fs.existsSync(legacy)) {
    let old = null;
    try { old = JSON.parse(fs.readFileSync(legacy, 'utf8')); } catch (e) { console.error('db.json unreadable:', e.message); }
    if (old && Array.isArray(old.meters) && old.meters.length) {
      const meters = old.meters.map(m => ({ ...newMeter(m.ca), ...m, contacts: Array.isArray(m.contacts) ? m.contacts : [], _id: m.ca }));
      await C.meters.insertMany(meters);
      const hist = [];
      for (const [ca, pts] of Object.entries(old.history || {})) for (const [ts, balance] of pts) hist.push({ ca, ts, at: new Date(ts), balance });
      if (hist.length) await C.history.insertMany(hist);
      const emails = (old.emails || []).map(e => ({ ...e }));
      if (emails.length) await C.emails.insertMany(emails);
      if (old.settings && Object.keys(old.settings).length) await C.settings.replaceOne({ _id: 'main' }, { _id: 'main', ...old.settings }, { upsert: true });
      fs.renameSync(legacy, legacy + '.migrated');
      console.log(`Imported db.json -> MongoDB: ${meters.length} meters, ${hist.length} history points, ${emails.length} emails, settings ${old.settings && Object.keys(old.settings).length ? 'yes' : 'no'} (file renamed to db.json.migrated)`);
      return;
    }
  }
  const seed = path.join(__dirname, '..', 'seed.csv');
  if (fs.existsSync(seed)) {
    const docs = [];
    for (const line of fs.readFileSync(seed, 'utf8').trim().split(/\r?\n/).slice(1)) {
      const [ca, place, type] = line.split(',').map(s => (s || '').trim());
      if (ca) docs.push({ ...newMeter(ca, place, type), _id: ca });
    }
    if (docs.length) { await C.meters.insertMany(docs); console.log(`Seeded ${docs.length} meters from seed.csv`); }
  }
}

/* ---- meters ---- */
const allMeters = async () => (await C.meters.find().toArray()).map(strip);
async function insertMeter(m) {
  try { await C.meters.insertOne({ ...m, _id: m.ca }); return true; }
  catch (e) { if (e.code === 11000) return false; throw e; }
}
// $set only the given fields so a running scan never overwrites an edit made in the UI. Returns true if the meter exists.
async function updateMeter(ca, fields) { return (await C.meters.updateOne({ _id: ca }, { $set: fields })).matchedCount > 0; }
async function deleteMeter(ca) { await C.meters.deleteOne({ _id: ca }); await C.history.deleteMany({ ca }); }

/* ---- history ---- */
const pushHistory = (ca, balance) => C.history.insertOne({ ca, ts: Date.now(), at: new Date(), balance });
async function sparks(cas, n = 48) {
  const out = {};
  await Promise.all(cas.map(async ca => {
    const rows = await C.history.find({ ca }, { projection: { balance: 1 } }).sort({ ts: -1 }).limit(n).toArray();
    out[ca] = rows.map(r => r.balance).reverse();
  }));
  return out;
}
async function history(ca) { return (await C.history.find({ ca }).sort({ ts: 1 }).toArray()).map(r => [r.ts, r.balance]); }

/* ---- emails ---- */
const addEmail = rec => C.emails.insertOne({ ...rec });
const recentEmails = async (n = 30) => (await C.emails.find().sort({ ts: -1 }).limit(n).toArray()).map(strip);

/* ---- settings (cached: read synchronously everywhere) ---- */
const settings = () => settingsCache;
async function setSettings(patch) {
  settingsCache = { ...settingsCache, ...patch };
  await C.settings.replaceOne({ _id: 'main' }, { _id: 'main', ...settingsCache }, { upsert: true });
}

const close = () => client && client.close();
const ping = async () => { await client.db(DBNAME).command({ ping: 1 }); };

module.exports = { init, close, ping, newMeter, allMeters, insertMeter, updateMeter, deleteMeter,
  pushHistory, sparks, history, addEmail, recentEmails, settings, setSettings };

// Reads the public SBPDCL "Search Bill" guest page, exactly as a person would:
// enter CA number -> Search -> (prepaid only) "Get Current Balance". Never touches payment.
const { chromium } = require('playwright');

const URL = 'https://wss.sbpdcl.co.in/cportal/#/guest/secure/searchbill';
let browser = null;

async function getBrowser() {
  if (!browser || !browser.isConnected()) {
    browser = await chromium.launch({ args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  }
  return browser;
}
async function closeBrowser() { if (browser) { await browser.close().catch(() => {}); browser = null; } }

async function attempt(ca) {
  const ctx = await (await getBrowser()).newContext();
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  let bal = null, connection = '';
  page.on('response', async r => {
    if (!/SpmIntegrationsData/.test(r.url())) return;
    try {
      const j = JSON.parse(await r.text());
      const d = j[0] && j[0].data;
      if (d && d.current_balance !== undefined && String(d.consumer_id) === ca) {
        bal = parseFloat(d.current_balance);
        connection = d.connection_status || '';
      }
    } catch { /* not the response we want */ }
  });
  try {
    await page.goto(URL, { waitUntil: 'networkidle' });
    await page.waitForSelector('#mat-input-0');
    await page.fill('#mat-input-0', ca);
    await page.getByRole('button', { name: 'Search' }).click();
    await page.getByText('Consumer Type').first().waitFor();

    const text = await page.innerText('body');
    const pick = re => ((text.match(re) || [])[1] || '').trim();
    const type = pick(/Consumer Type\s+(\w+)/);
    const out = {
      type,
      name: pick(/Name\s+([^\n\t]+?)\s*(?:\n|\t|$)/),
      division: pick(/Division\s+([^\n\t]+)/),
      balance: null, connection: '',
    };
    if (/^prepaid$/i.test(type)) {
      await page.getByText('Get Current Balance').first().click();
      for (let i = 0; i < 40 && bal === null; i++) await page.waitForTimeout(500);
      if (bal === null || Number.isNaN(bal)) throw new Error('Balance did not load');
      out.balance = bal; out.connection = connection;
    }
    return out;
  } finally {
    await ctx.close().catch(() => {});
  }
}

// Up to 3 tries; throws the last error.
async function checkMeter(ca) {
  let err;
  for (let i = 1; i <= 3; i++) {
    try { return await attempt(ca); }
    catch (e) { err = e; await new Promise(r => setTimeout(r, 2000 * i)); }
  }
  throw new Error(String(err.message).split('\n')[0]);
}

module.exports = { checkMeter, closeBrowser };

// HTML + text email templates. Email clients never run JS, so the "tech" feel is CSS-only:
//  - Apple Mail / iOS Mail / Thunderbird: animated scan bar, flickering balance, pulsing dot, gauge shine.
//  - Gmail / Outlook: strip animations, so everything is designed to look good as a static image too.
const PORTAL = 'https://wss.sbpdcl.co.in/cportal/#/guest/secure/searchbill';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inr = n => (n < 0 ? '-' : '') + '\u20B9' + Math.abs(Number(n)).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = t => new Date(t || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';

const FONT = "'SF Mono','JetBrains Mono',Consolas,Menlo,'Courier New',monospace";
const SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const CSS = `
@keyframes scan{0%{background-position:-200% 0}100%{background-position:200% 0}}
@keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.7)}}
@keyframes flicker{0%,18%,22%,25%,53%,57%,100%{opacity:1;text-shadow:0 0 12px var(--glow),0 0 28px var(--glow)}20%,24%,55%{opacity:.55;text-shadow:none}}
@keyframes shine{0%{transform:translateX(-120%)}100%{transform:translateX(320%)}}
@keyframes zap{0%,92%,100%{opacity:.25}94%,98%{opacity:1}}
.scanbar{background:linear-gradient(90deg,transparent 0%,#22d3ee 25%,#a78bfa 50%,#22d3ee 75%,transparent 100%);background-size:200% 100%;animation:scan 3s linear infinite}
.dot{animation:pulse 1.4s ease-in-out infinite}
.flick{animation:flicker 4s infinite}
.shine{animation:shine 2.2s ease-in-out infinite}
.zap{animation:zap 3.5s infinite}
@media (prefers-reduced-motion:reduce){.scanbar,.dot,.flick,.shine,.zap{animation:none!important}}
@media (max-width:480px){.px{padding-left:16px!important;padding-right:16px!important}.big{font-size:36px!important}}
`;

function shell({ preheader, accent, glow, tag, tagText, body, footer }) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark">
<title>${esc(tagText)}</title>
<style>:root{--glow:${glow}}${CSS}</style></head>
<body style="margin:0;padding:0;background:#05070d;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#05070d;">${esc(preheader)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#05070d;background-image:radial-gradient(ellipse at 50% -10%,#10223d 0%,#05070d 60%);">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#0b1020;border:1px solid #1d2a47;border-radius:14px;overflow:hidden;font-family:${SANS};color:#dbe4f5;">
  <tr><td class="scanbar" style="height:3px;line-height:3px;font-size:0;background-color:#22d3ee;">&nbsp;</td></tr>
  <tr><td class="px" style="padding:20px 28px 0 28px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="font-family:${FONT};font-size:12px;letter-spacing:2px;color:#67e8f9;"><span class="zap" style="font-size:16px;">&#9889;</span>&nbsp; SBPDCL<span style="color:#475a7e;"> // </span>BALANCE MONITOR</td>
      <td align="right" style="font-family:${FONT};font-size:11px;color:#7b8db0;white-space:nowrap;"><span class="dot" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${accent};box-shadow:0 0 8px ${accent};vertical-align:middle;"></span>&nbsp; ${esc(tag)}</td>
    </tr></table>
  </td></tr>
  ${body}
  <tr><td class="px" style="padding:20px 28px 26px 28px;border-top:1px solid #16213a;font-family:${FONT};font-size:11px;line-height:1.7;color:#5d6f93;">${footer}</td></tr>
</table>
</td></tr></table></body></html>`;
}

const row = (k, v) => `<tr><td style="padding:9px 0;border-bottom:1px solid #16213a;font-family:${FONT};font-size:11px;letter-spacing:1px;color:#6f82a8;text-transform:uppercase;">${esc(k)}</td><td align="right" style="padding:9px 0;border-bottom:1px solid #16213a;font-family:${FONT};font-size:13px;color:#e6edf9;">${v}</td></tr>`;

const btn = (href, label, primary) => `<a href="${esc(href)}" style="display:inline-block;padding:13px 22px;margin:0 8px 8px 0;border-radius:9px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:1.5px;text-decoration:none;text-transform:uppercase;${primary ? 'background:linear-gradient(135deg,#22d3ee,#6366f1);color:#04101c;' : 'background:#111a31;color:#9fb3d9;border:1px solid #27385e;'}">${esc(label)}</a>`;

// m: meter (place, ca, name, division, balance, connection, lastChecked)   s: {threshold}
function lowBalance(m, s, { test = false, publicUrl = process.env.PUBLIC_URL } = {}) {
  const neg = m.balance < 0;
  const accent = neg ? '#ff4d5e' : '#fbbf24';
  const glow = neg ? 'rgba(255,77,94,.9)' : 'rgba(251,191,36,.85)';
  const level = neg ? 'CRITICAL // NEGATIVE BALANCE' : 'WARNING // LOW BALANCE';
  const label = m.place || m.name || m.ca;
  const pct = Math.max(2, Math.min(100, (m.balance / s.threshold) * 100));
  const short = Math.max(0, s.threshold - m.balance);
  const subject = `${test ? '[TEST] ' : ''}${neg ? '\u26A0 Negative balance' : '\u26A1 Low balance'}: ${label} ${inr(m.balance)}`;

  const body = `
  <tr><td class="px" style="padding:26px 28px 6px 28px;">
    ${test ? `<div style="font-family:${FONT};font-size:11px;letter-spacing:2px;color:#a78bfa;border:1px dashed #4c3f86;border-radius:6px;padding:6px 10px;margin-bottom:16px;text-align:center;">TEST MESSAGE &mdash; NOT A REAL ALERT</div>` : ''}
    <div style="font-family:${FONT};font-size:11px;letter-spacing:3px;color:${accent};">&#9656; ${level}</div>
    <div style="font-size:22px;font-weight:700;color:#f4f8ff;margin:8px 0 2px 0;line-height:1.25;">${esc(label)}</div>
    <div style="font-family:${FONT};font-size:12px;color:#7b8db0;">CA ${esc(m.ca)}${m.division ? ' &middot; ' + esc(m.division) : ''}</div>
  </td></tr>
  <tr><td class="px" style="padding:18px 28px 4px 28px;">
    <div style="background:#080d1a;border:1px solid #1d2a47;border-radius:12px;padding:20px 20px 18px 20px;">
      <div style="font-family:${FONT};font-size:10px;letter-spacing:3px;color:#6f82a8;">AVAILABLE BALANCE</div>
      <div class="big flick" style="font-family:${FONT};font-size:46px;font-weight:700;line-height:1.15;color:${accent};text-shadow:0 0 12px ${glow},0 0 28px ${glow};margin:6px 0 14px 0;">${inr(m.balance)}</div>
      <div style="position:relative;height:12px;background:#111a31;border:1px solid #1d2a47;border-radius:7px;overflow:hidden;">
        <div style="position:absolute;left:0;top:0;bottom:0;width:${pct.toFixed(1)}%;background:linear-gradient(90deg,${accent},${neg ? '#ff8a6b' : '#fde68a'});border-radius:7px;box-shadow:0 0 12px ${glow};overflow:hidden;">
          <div class="shine" style="position:absolute;top:0;bottom:0;width:30%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.65),transparent);"></div>
        </div>
      </div>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px;"><tr>
        <td style="font-family:${FONT};font-size:10px;color:#5d6f93;">&#8377;0</td>
        <td align="right" style="font-family:${FONT};font-size:10px;color:#5d6f93;">ALERT LEVEL ${inr(s.threshold)}</td>
      </tr></table>
    </div>
  </td></tr>
  <tr><td class="px" style="padding:12px 28px 4px 28px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row('Shortfall to alert level', `<span style="color:${accent};font-weight:700;">${inr(short)}</span>`)}
      ${m.name ? row('Consumer', esc(m.name)) : ''}
      ${row('Meter link', esc(m.connection || 'n/a'))}
      ${row('Reading taken', esc(when(m.lastChecked)))}
    </table>
  </td></tr>
  <tr><td class="px" style="padding:20px 28px 6px 28px;">
    ${btn(PORTAL, 'Recharge now \u2192', true)}${publicUrl ? btn(publicUrl, 'Open dashboard', false) : ''}
    <div style="font-family:${FONT};font-size:11px;color:#5d6f93;margin-top:6px;">Enter CA <span style="color:#9fb3d9;">${esc(m.ca)}</span> on the SBPDCL page to recharge.</div>
  </td></tr>`;

  const footer = `AUTO-GENERATED by SBPDCL Balance Monitor &middot; ${esc(when())}<br>
    You are on the alert list for this meter. You will not get another email for it until it is recharged above ${inr(s.threshold)} and drops again.`;

  const text = [
    test ? '*** TEST MESSAGE - NOT A REAL ALERT ***' : '',
    level, '',
    `Meter:     ${label}`, `CA number: ${m.ca}`, m.division ? `Division:  ${m.division}` : '',
    `Balance:   ${inr(m.balance)}`, `Alert at:  below ${inr(s.threshold)}`, `Shortfall: ${inr(short)}`,
    `Reading:   ${when(m.lastChecked)}`, '', `Recharge: ${PORTAL}`, publicUrl ? `Dashboard: ${publicUrl}` : '',
  ].filter(x => x !== '').join('\n');

  return { subject, html: shell({ preheader: `${label}: ${inr(m.balance)} (alert level ${inr(s.threshold)})`, accent, glow, tag: neg ? 'CRITICAL' : 'WARNING', tagText: subject, body, footer }), text };
}

function readFailure(m, { test = false, publicUrl = process.env.PUBLIC_URL } = {}) {
  const label = m.place || m.name || m.ca;
  const accent = '#a78bfa', glow = 'rgba(167,139,250,.85)';
  const subject = `${test ? '[TEST] ' : ''}\u26A0 Cannot read balance: ${label}`;
  const body = `
  <tr><td class="px" style="padding:26px 28px 8px 28px;">
    ${test ? `<div style="font-family:${FONT};font-size:11px;letter-spacing:2px;color:#a78bfa;border:1px dashed #4c3f86;border-radius:6px;padding:6px 10px;margin-bottom:16px;text-align:center;">TEST MESSAGE &mdash; NOT A REAL ALERT</div>` : ''}
    <div style="font-family:${FONT};font-size:11px;letter-spacing:3px;color:${accent};">&#9656; SIGNAL LOST // METER NOT READABLE</div>
    <div style="font-size:22px;font-weight:700;color:#f4f8ff;margin:8px 0 2px 0;">${esc(label)}</div>
    <div style="font-family:${FONT};font-size:12px;color:#7b8db0;">CA ${esc(m.ca)}</div>
  </td></tr>
  <tr><td class="px" style="padding:14px 28px 4px 28px;">
    <div style="background:#080d1a;border:1px solid #1d2a47;border-left:3px solid ${accent};border-radius:10px;padding:16px 18px;font-family:${FONT};font-size:12px;line-height:1.7;color:#c4b5fd;">
      The monitor failed to read this meter ${esc(m.fails)} times in a row.<br>
      <span style="color:#7b8db0;">last error:</span> ${esc(m.error || 'unknown')}
    </div>
    <p style="font-size:13px;line-height:1.6;color:#9fb3d9;">The SBPDCL website may be down or may have changed. Balance alerts for this meter are paused until reads succeed again.</p>
  </td></tr>
  <tr><td class="px" style="padding:6px 28px 6px 28px;">${btn(PORTAL, 'Check on SBPDCL \u2192', true)}${publicUrl ? btn(publicUrl, 'Open dashboard', false) : ''}</td></tr>`;
  const footer = `AUTO-GENERATED by SBPDCL Balance Monitor &middot; ${esc(when())}`;
  const text = `${test ? '*** TEST MESSAGE ***\n' : ''}SIGNAL LOST - cannot read ${label} (CA ${m.ca}) after ${m.fails} tries.\nError: ${m.error}\n${PORTAL}`;
  return { subject, html: shell({ preheader: `Cannot read ${label}`, accent, glow, tag: 'NO SIGNAL', tagText: subject, body, footer }), text };
}

module.exports = { lowBalance, readFailure, PORTAL };

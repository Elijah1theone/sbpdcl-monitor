# SBPDCL Balance Monitor

Live dashboard and email alerts for **prepaid smart-meter balances** of South Bihar Power
Distribution Co. Ltd. (SBPDCL) consumers. Add your CA numbers, and the monitor reads each
balance on a schedule and emails the right people when one drops below a threshold.

> Unofficial. Not affiliated with SBPDCL. It reads the same public "Search Bill" page you can
> open in a browser, so use a sensible check interval (default: hourly) and keep it read-only.
> If SBPDCL changes that page, only `src/scraper.js` needs updating.

## Features
- **Live dashboard**: balance, charge gauge, trend line and status per meter; electric-themed UI.
- **Per-meter alerts**: one email per meter containing only that meter's details.
  Recipients = main address + common CC list + that meter's own contacts (e.g. the centre head).
- **Smart behaviour**: one email per low spell, re-arms after a recharge; postpaid meters are
  detected automatically; a "cannot read this meter" email after 3 failed runs.
- **Styled HTML emails** (CSS animation in Apple Mail / iOS Mail, clean static fallback in Gmail/Outlook).
- **Safe testing**: test emails go only to the address you type; email log with delivery status.
- **MongoDB storage**, Docker-ready, optional HTTP Basic auth.

## Quick start (Docker)
```bash
git clone https://github.com/<you>/sbpdcl-monitor.git && cd sbpdcl-monitor
cp .env.example .env            # set ADMIN_PASS, MONGO_PASSWORD, SMTP_*, ALERT_TO / ALERT_CC
cp seed.example.csv seed.csv    # optional: replace with your own CA numbers (imported on first start)
docker compose up -d --build
```
Open http://localhost:3000 (login: `ADMIN_USER` / `ADMIN_PASS`). Meters can also be added in the UI.

## Run without Docker
Requires Node 20+ and a MongoDB instance.
```bash
npm install && npx playwright install chromium
cp .env.example .env            # point MONGO_URL at your MongoDB
npm start
```

## Configuration (`.env`)
| Variable | Purpose |
|---|---|
| `ADMIN_USER` / `ADMIN_PASS` | Dashboard login. **If `ADMIN_PASS` is empty the app only listens on localhost.** |
| `MONGO_URL`, `MONGO_DB`, `MONGO_PASSWORD` | MongoDB connection (compose builds the URL for you) |
| `ALERT_TO`, `ALERT_CC` | Main recipient and common CC list (editable later in the UI) |
| `THRESHOLD`, `CHECK_INTERVAL_MIN` | Alert level in rupees (default 5000) and minutes between checks (default 60) |
| `SMTP_HOST/PORT/USER/PASS`, `MAIL_FROM` | Outgoing mail server |
| `PUBLIC_URL` | Optional: adds an "Open dashboard" button to emails |

Settings saved from the dashboard override these values.

## Telegram alerts (optional)

Besides email, a low balance (and an unreadable meter) can be sent to Telegram, once per meter per low spell.

1. In Telegram, message **@BotFather**, send `/newbot`, and copy the token.
2. Send any message to your new bot, then open `https://api.telegram.org/bot<TOKEN>/getUpdates` and copy `chat.id`.
3. Put `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env` and restart. Use **Test Telegram** on the dashboard to check.

Treat the token like a password; never commit it.

## Security notes
- Never commit `.env` (it is git-ignored). Put the app behind HTTPS (Caddy, nginx, Cloudflare Tunnel) before exposing it,
  because the login is HTTP Basic auth.
- `seed.csv` and `data/` are git-ignored so your CA numbers and centre contacts stay private.

## Project layout
```
src/server.js    HTTP API, auth, static files
src/monitor.js   scheduler, alert rules, per-meter recipients
src/scraper.js   Playwright reader for the SBPDCL page
src/template.js  HTML + text email templates
src/store.js     MongoDB access and first-run import
public/          dashboard (single HTML file)
```

## License
MIT. See `LICENSE`.

const nodemailer = require('nodemailer');

function configured() {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transport = null;
function getTransport() {
  if (!transport) {
    const port = Number(process.env.SMTP_PORT || 587);
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 30000,
    });
  }
  return transport;
}

// body = { text, html }. Returns true if sent, false if SMTP isn't configured. Throws on SMTP failure.
async function send(to, subject, body, cc) {
  if (!configured()) return false;
  await getTransport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to, cc: cc || undefined, subject, text: body.text, html: body.html,
  });
  return true;
}

module.exports = { send, configured };

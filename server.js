const express = require('express');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, Browsers } = require('@whiskeysockets/baileys');

const app = express();
app.use(express.static(__dirname));

async function startPair(number, res) {
  const sessionPath = path.join(__dirname, 'sessions', number);
  fs.rmSync(sessionPath, { recursive: true, force: true });

  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: Browsers.macOS('Chrome')
  });
  sock.ev.on('creds.update', saveCreds);

  let codeSent = false;
  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr && !codeSent) {
      codeSent = true;
      try {
        const code = await sock.requestPairingCode(number, 'DOMINATE');
        if (res && !res.headersSent) res.json({ code: code.match(/.{1,4}/g).join('-') });
      } catch (e) {
        console.log('Pair error:', e.message);
        if (res && !res.headersSent) res.json({ error: 'WhatsApp refused: ' + e.message + '. Wait 5 minutes, do not spam it.' });
      }
    }

    if (connection === 'open') {
      try {
        const creds = fs.readFileSync(path.join(sessionPath, 'creds.json'));
        const sessionId = 'DOMINATE-MD~' + Buffer.from(creds).toString('base64');
        await sock.sendMessage(number + '@s.whatsapp.net', {
          text: '*DOMINATE MD CONNECTED*\n\nYour SESSION_ID:\n\n' + sessionId + '\n\nDo not share this with anyone.'
        });
      } catch (e) { console.log(e); }
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      console.log('Closed:', code);
      if (code === DisconnectReason.restartRequired || code === 515) {
        startPairReconnect(number, sessionPath);
      }
    }
  });
}

async function startPairReconnect(number, sessionPath) {
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: Browsers.macOS('Chrome')
  });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async ({ connection }) => {
    if (connection === 'open') {
      const creds = fs.readFileSync(path.join(sessionPath, 'creds.json'));
      const sessionId = 'DOMINATE-MD~' + Buffer.from(creds).toString('base64');
      await sock.sendMessage(number + '@s.whatsapp.net', {
        text: '*DOMINATE MD CONNECTED*\n\nYour SESSION_ID:\n\n' + sessionId + '\n\nDo not share this with anyone.'
      });
    }
  });
}

app.get('/pair', async (req, res) => {
  let number = (req.query.number || '').replace(/\D/g, '');
  if (number.startsWith('0')) number = '27' + number.slice(1);
  if (!number || number.length < 10) return res.json({ error: 'Enter number with country code, e.g. 27821234567' });
  startPair(number, res);
});

app.listen(process.env.PORT || 3000, () => console.log('Dominate MD Pair running'));

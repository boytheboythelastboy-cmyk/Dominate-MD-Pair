const express = require('express');
const pino = require('pino');
const fs = require('fs');
const path = require('path');
const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');

const app = express();
app.use(express.static(__dirname));

app.get('/pair', async (req, res) => {
  let number = (req.query.number || '').replace(/\D/g, '');
  if (!number) return res.json({ error: 'Enter number with country code, e.g. 27821234567' });

  const sessionPath = path.join(__dirname, 'sessions', number);
  const { state, saveCreds } = await useMultiFileAuthState(sessionPath);
  const sock = makeWASocket({
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    browser: ['Dominate MD', 'Chrome', '1.0.0']
  });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') {
      const creds = fs.readFileSync(path.join(sessionPath, 'creds.json'));
      const sessionId = 'DOMINATE-MD~' + Buffer.from(creds).toString('base64');
      await sock.sendMessage(number + '@s.whatsapp.net', {
        text: '*DOMINATE MD CONNECTED*\n\nYour SESSION_ID:\n\n' + sessionId + '\n\nDo not share this with anyone.'
      });
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code !== DisconnectReason.loggedOut) {
        // user can request a new code if needed
      }
    }
  });

  if (!sock.authState.creds.registered) {
    await new Promise(r => setTimeout(r, 3000));
    try {
      const code = await sock.requestPairingCode(number);
      return res.json({ code: code.match(/.{1,4}/g).join('-') });
    } catch (e) {
      return res.json({ error: 'Failed. Check number and try again in 1 minute.' });
    }
  } else {
    return res.json({ error: 'Already paired. Delete session and try again.' });
  }
});

app.listen(process.env.PORT || 3000, () => console.log('Dominate MD Pair running'));

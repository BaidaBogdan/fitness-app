// Локальний мок API для розробки фронтенду: той самий код Apps Script у пам'яті,
// з імпортованою історією. Дані зникають після перезапуску.
//   npm run mock-api   ->  http://localhost:8787   token: dev-token
const http = require('node:http');
const { loadGas } = require('./test/gas-mock');
const tabs = require('./test/fixtures/legacy-tabs.json');

const PORT = Number(process.env.PORT || 8787);
const TOKEN = 'dev-token';

const w = loadGas({ legacyTabs: tabs, props: { API_TOKEN: TOKEN, LEGACY_SPREADSHEET_ID: 'legacy' } });
w.ctx.setup();
w.ctx.importLegacy();

// трохи фейкових зважувань для u1, щоб було що показати на графіку
const today = new Date();
for (let i = 40; i >= 1; i--) {
  if (i % 9 === 0) continue; // пропуски
  const d = new Date(today);
  d.setDate(d.getDate() - i);
  const kg = Math.round((82 - (40 - i) * 0.06 + Math.sin(i) * 0.4) * 10) / 10;
  w.call({ token: TOKEN, action: 'upsertWeight', user_id: 'u1', date: d.toISOString().slice(0, 10), weight_kg: kg });
}

http
  .createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'GET') {
      res.setHeader('Content-Type', 'application/json');
      return res.end(w.ctx.doGet().body);
    }
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const out = w.ctx.doPost({ postData: { contents: body } }).body;
      res.setHeader('Content-Type', 'application/json');
      setTimeout(() => res.end(out), 250); // імітація затримки Apps Script
    });
  })
  .listen(PORT, () => console.log(`mock API on http://localhost:${PORT}  token=${TOKEN}`));

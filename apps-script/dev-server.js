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

// фейкова їжа за 10 днів для u1 (так її записав би Claude Project)
const fromDate = (daysAgo) => { const d = new Date(today); d.setDate(d.getDate() - daysAgo); return d.toISOString().slice(0, 10); };
w.call({ token: TOKEN, action: 'upsertFoodTargets', user_id: 'u1', kcal: 2400, protein: 165, fat: 80, carbs: 255, from_date: fromDate(30) });
w.call({ token: TOKEN, action: 'upsertFoodTargets', user_id: 'u1', kcal: 2650, protein: 165, fat: 85, carbs: 305, from_date: fromDate(1) });
const MEALS = [
  ['snidanok', 'Сніданок', [['3 яйця', 150, 215, 19, 14.5, 1], ['Канапки (хліб 60 г, камамбер 30 г)', 90, 240, 12.5, 8, 31], ['Хумус', 20, 45, 1.5, 3, 3], ['Хамон', 20, 50, 6, 3, 0]]],
  ['obid', 'Обід', [['Курка гриль', 200, 330, 50, 14, 0], ['Рис', 180, 230, 4.5, 0.5, 50], ['Салат з оливковою олією', 150, 130, 2, 11, 6]]],
  ['perekus', 'Перекус', [['Грецький йогурт 2%', 200, 150, 20, 4, 8], ['Банан', 120, 105, 1.3, 0.4, 27]]],
  ['vecheria', 'Вечеря', [['Лосось', 150, 310, 31, 20, 0], ['Картопля печена', 250, 230, 5, 0.5, 52]]]
];
const foodRows = [];
for (let i = 9; i >= 0; i--) {
  const d = new Date(today);
  d.setDate(d.getDate() - i);
  const date = d.toISOString().slice(0, 10);
  const meals = i === 0 ? MEALS.slice(0, 2) : MEALS.slice(0, 2 + (i % 3));
  meals.forEach(([id, meal, items]) =>
    items.forEach(([item, grams, kcal, p, f, c], j) =>
      foodRows.push({ entry_id: `${date}-${id}-${j}`, user_id: 'u1', date, meal_id: `${date}-${id}`, meal, item, grams, kcal, protein: p, fat: f, carbs: c, note: '', created_at: '' })
    )
  );
}
// FOOD_TSV=data/food_import.tsv npm run mock-api — показати справжню їжу з імпорту замість фейкової
if (process.env.FOOD_TSV) {
  const [head, ...lines] = require('node:fs').readFileSync(process.env.FOOD_TSV, 'utf8').trim().split('\n');
  const cols = head.split('\t');
  w.ctx.appendRows('Food', lines.map((l) => Object.fromEntries(l.split('\t').map((v, i) => [cols[i], v]))));
} else {
  w.ctx.appendRows('Food', foodRows);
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

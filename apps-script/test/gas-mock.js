// Мінімальний мок Apps Script (SpreadsheetApp, LockService, ...) для інтеграційних тестів у Node.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Range {
  constructor(sheet, row, col, nr, nc) { Object.assign(this, { sheet, row, col, nr, nc }); }
  getValues() {
    const out = [];
    for (let r = 0; r < this.nr; r++) {
      const line = [];
      for (let c = 0; c < this.nc; c++) {
        const v = (this.sheet.data[this.row - 1 + r] || [])[this.col - 1 + c];
        line.push(v === undefined ? '' : v);
      }
      out.push(line);
    }
    return out;
  }
  getDisplayValues() { return this.getValues().map((r) => r.map((v) => String(v))); }
  setValues(values) {
    if (values.length !== this.nr || values.some((r) => r.length !== this.nc)) throw new Error('setValues: розмір не збігається');
    values.forEach((r, i) => r.forEach((v, j) => {
      const ri = this.row - 1 + i;
      this.sheet.data[ri] = this.sheet.data[ri] || [];
      this.sheet.data[ri][this.col - 1 + j] = v;
    }));
    return this;
  }
  clearContent() {
    for (let r = 0; r < this.nr; r++) for (let c = 0; c < this.nc; c++) {
      const row = this.sheet.data[this.row - 1 + r];
      if (row) row[this.col - 1 + c] = '';
    }
    return this;
  }
  setNumberFormat() { return this; }
  setFontWeight() { return this; }
}

class Sheet {
  constructor(name, data) { this.name = name; this.data = data || []; }
  getName() { return this.name; }
  getRange(r, c, nr = 1, nc = 1) { return new Range(this, r, c, nr, nc); }
  getLastRow() {
    for (let i = this.data.length - 1; i >= 0; i--) {
      if ((this.data[i] || []).some((v) => v !== '' && v !== undefined)) return i + 1;
    }
    return 0;
  }
  getMaxRows() { return 1000; }
  getDataRange() {
    const nc = Math.max(0, ...this.data.map((r) => r.length));
    return new Range(this, 1, 1, this.getLastRow(), nc);
  }
  setFrozenRows() {}
}

class Spreadsheet {
  constructor(sheets = []) { this.sheets = sheets; }
  getSheetByName(n) { return this.sheets.find((s) => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  getSheets() { return this.sheets; }
  deleteSheet(s) { this.sheets = this.sheets.filter((x) => x !== s); }
}

// Utilities.formatDate з підтримкою часового поясу для шаблонів 'yyyy-MM-dd' і 'HH:mm'.
function formatDate(d, tz = 'UTC', fmt = 'yyyy-MM-dd') {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  );
  return fmt.replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', parts.hour).replace('mm', parts.minute);
}

function loadGas({ legacyTabs = [], props: initialProps = {}, pushStatus = () => 201 } = {}) {
  const active = new Spreadsheet([new Sheet('Sheet1')]);
  const legacy = new Spreadsheet(legacyTabs.map((t) => new Sheet(t.name, t.values.map((r) => r.slice()))));
  const props = { ...initialProps };
  let uuid = 0;
  const fetches = [];
  const triggers = [];
  const ctx = {
    SpreadsheetApp: { getActiveSpreadsheet: () => active, openById: () => legacy },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    Utilities: {
      getUuid: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}`,
      formatDate,
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (_alg, str) => [...require('node:crypto').createHash('sha256').update(String(str)).digest()].map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes, type) => ({ bytes: Uint8Array.from(bytes, (b) => b & 255), type, getBytes: () => bytes })
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        const code = pushStatus(url);
        fetches.push({ url, opts, code });
        return { getResponseCode: () => code };
      }
    },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h })),
      newTrigger: (h) => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push(h) }) }) })
    },
    Session: { getScriptTimeZone: () => 'Europe/Kyiv' },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (s) => ({ body: s, setMimeType() { return this; } })
    },
    Logger: { log: () => {} },
    console: { ...console, warn: () => {} }
  };
  vm.createContext(ctx);
  for (const f of ['Db.gs', 'Legacy.gs', 'WebPush.gs', 'Push.gs', 'Code.gs']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), ctx, { filename: f });
  }
  const call = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).body);
  return { ctx, active, call, fetches, triggers, props };
}

module.exports = { loadGas };

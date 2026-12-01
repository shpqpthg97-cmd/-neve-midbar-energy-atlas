/* File handling for the education electricity module: type sniffing, safe ZIP reading,
   table extraction from Excel (.xlsx), Word (.docx) and CSV, and a small .xlsx writer for exports.
   Runs unchanged in the browser, the Worker and Node tests. No third-party parser is used.
   PDF, images and scanned documents are stored but NOT parsed: there is no OCR here. */
(function (root) {
  'use strict';
  const LIMITS = {file: 10 * 1024 * 1024, entries: 3000, inflated: 60 * 1024 * 1024, rows: 20000, cell: 2000};
  const KINDS = {
    excel: 'קובץ Excel', csv: 'קובץ CSV', word: 'מסמך Word', pdf: 'מסמך PDF', image: 'תמונה או מסמך סרוק', survey: 'סקר הנדסי',
    bill: 'חשבון חשמל', maintenance: 'דוח תחזוקה', fuel: 'דוח צריכת סולר', link: 'קישור לאתר', manual: 'הזנה ידנית', api: 'חיבור API (עתידי)', other: 'אחר'
  };
  const EXT = {xlsx: 'xlsx', csv: 'csv', txt: 'csv', docx: 'docx', pdf: 'pdf', png: 'png', jpg: 'jpg', jpeg: 'jpg', xls: 'xls', doc: 'doc'};
  const MIME = {xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', csv: 'text/csv; charset=utf-8', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', xls: 'application/vnd.ms-excel', doc: 'application/msword'};
  const startsWith = (b, sig) => sig.every((v, i) => b[i] === v);

  /** Decides the real file format from its bytes, not only from its name. */
  function sniff(name, bytes) {
    const ext = String(name || '').toLowerCase().split('.').pop();
    const format = EXT[ext];
    if (!format) return {ok: false, reason: 'סוג הקובץ אינו נתמך. ניתן להעלות xlsx, csv, docx, pdf, png או jpg.'};
    if (!bytes || !bytes.length) return {ok: false, reason: 'הקובץ ריק.'};
    if (bytes.length > LIMITS.file) return {ok: false, reason: 'הקובץ גדול מ־10MB.'};
    const zip = startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]), ole = startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]);
    const checks = {xlsx: zip, docx: zip, pdf: startsWith(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]), png: startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]), jpg: startsWith(bytes, [0xff, 0xd8, 0xff]), xls: ole, doc: ole,
      csv: !zip && !ole && !bytes.subarray(0, 65536).includes(0)};
    if (!checks[format]) return {ok: false, reason: 'תוכן הקובץ אינו תואם לסיומת שלו. הקובץ נחסם.'};
    return {ok: true, format, mime: MIME[format]};
  }

  // ---------- ZIP (read) ----------
  async function inflateRaw(data, limit) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader(), chunks = []; let size = 0;
    for (;;) { const {done, value} = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel(); throw Error('zip_too_large'); } chunks.push(value); }
    const out = new Uint8Array(size); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; } return out;
  }
  async function unzip(bytes, wanted) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1; for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) throw Error('zip_invalid');
    const count = dv.getUint16(eocd + 10, true); let off = dv.getUint32(eocd + 16, true);
    if (count > LIMITS.entries) throw Error('zip_entries');
    const names = [], files = {}; let total = 0; const dec = new TextDecoder();
    for (let i = 0; i < count; i++) {
      if (off + 46 > bytes.length || dv.getUint32(off, true) !== 0x02014b50) throw Error('zip_invalid');
      const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true), usize = dv.getUint32(off + 24, true);
      const nlen = dv.getUint16(off + 28, true), elen = dv.getUint16(off + 30, true), clen = dv.getUint16(off + 32, true), local = dv.getUint32(off + 42, true);
      const name = dec.decode(bytes.subarray(off + 46, off + 46 + nlen)); names.push(name);
      off += 46 + nlen + elen + clen;
      if (!wanted(name)) continue;
      total += usize; if (total > LIMITS.inflated) throw Error('zip_too_large');
      if (local + 30 > bytes.length || dv.getUint32(local, true) !== 0x04034b50) throw Error('zip_invalid');
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true), raw = bytes.subarray(start, start + csize);
      if (method === 0) files[name] = raw; else if (method === 8) files[name] = await inflateRaw(raw, Math.min(LIMITS.inflated, usize + 1024)); else throw Error('zip_method');
    }
    return {names, files};
  }
  const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
  const xmlText = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m);
  const td = b => new TextDecoder().decode(b);
  const macro = names => names.some(n => /vbaProject\.bin$|\.bin$/i.test(n) && /vba/i.test(n)) || names.some(n => /^(xl|word)\/activeX\//i.test(n));

  // ---------- Excel (.xlsx) ----------
  const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function readXlsx(bytes) {
    const {names, files} = await unzip(bytes, n => /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)$/.test(n));
    if (macro(names)) throw Error('macro');
    if (!files['xl/workbook.xml']) throw Error('not_xlsx');
    const shared = files['xl/sharedStrings.xml'] ? [...td(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => xmlText([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''))) : [];
    const rels = Object.fromEntries([...td(files['xl/_rels/workbook.xml.rels'] || new Uint8Array()).matchAll(/<Relationship\b[^>]*>/g)].map(m => [(/Id="([^"]+)"/.exec(m[0]) || [])[1], (/Target="([^"]+)"/.exec(m[0]) || [])[1]]));
    const sheets = [...td(files['xl/workbook.xml']).matchAll(/<sheet\b[^>]*>/g)].map(m => ({name: xmlText((/name="([^"]*)"/.exec(m[0]) || [])[1] || ''), rid: (/r:id="([^"]+)"/.exec(m[0]) || [])[1]}));
    const out = [];
    for (const s of sheets) {
      const target = String(rels[s.rid] || '').replace(/^\/?xl\//, '').replace(/^\//, ''), file = files['xl/' + target];
      if (!file) continue;
      const rows = [];
      for (const r of td(file).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>|<row\b[^>]*\/>/g)) {
        if (rows.length >= LIMITS.rows) break;
        const row = [];
        for (const c of (r[1] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const attrs = c[1], body = c[2] || '', ref = (/r="([A-Z]+\d+)"/.exec(attrs) || [])[1], type = (/t="(\w+)"/.exec(attrs) || [])[1];
          const v = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1];
          let value = '';
          if (type === 's') value = shared[+v] ?? '';
          else if (type === 'inlineStr') value = xmlText([...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''));
          else if (type === 'str' || type === 'e') value = xmlText(v || '');
          else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
          else value = v === undefined ? '' : Number(v);
          row[ref ? colIndex(ref) : row.length] = typeof value === 'string' ? value.slice(0, LIMITS.cell) : value;
        }
        rows.push(Array.from(row, x => x ?? ''));
      }
      out.push({name: s.name, rows});
    }
    return out;
  }

  // ---------- Word (.docx): tables only ----------
  async function readDocx(bytes) {
    const {names, files} = await unzip(bytes, n => n === 'word/document.xml');
    if (macro(names)) throw Error('macro');
    const doc = files['word/document.xml']; if (!doc) throw Error('not_docx');
    const xml = td(doc), tables = [];
    for (const t of xml.matchAll(/<w:tbl>([\s\S]*?)<\/w:tbl>/g)) {
      const rows = [...t[1].matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)].map(r => [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map(c => xmlText([...c[1].matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)].map(x => x[1]).join(' ')).trim().slice(0, LIMITS.cell)));
      tables.push({name: 'טבלה ' + (tables.length + 1), rows});
    }
    const paragraphs = (xml.match(/<w:p[ >]/g) || []).length;
    return {tables, paragraphs};
  }

  // ---------- CSV ----------
  function decodeText(bytes) {
    try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes).replace(/^﻿/, ''); }
    catch { try { return new TextDecoder('windows-1255').decode(bytes); } catch { return new TextDecoder().decode(bytes); } }
  }
  function parseCsv(text) {
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = [',', ';', '\t', '|'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
      if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell.slice(0, LIMITS.cell)); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell.slice(0, LIMITS.cell)); rows.push(row); row = []; cell = ''; if (rows.length >= LIMITS.rows) break; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }

  // ---------- Tables → observations ----------
  /** Finds the header row (first of the top 15 rows with an institution column and at least one data column). */
  function mapTable(rows, M) {
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const cols = rows[h].map(c => M.headerField(c));
      const ident = cols.filter(c => c?.ident && ['code', 'name'].includes(c.ident)).length, data = cols.filter(c => c?.field).length;
      if (ident && data) return {headerRow: h, cols, headers: rows[h].map(String)};
    }
    return null;
  }
  /** Converts extracted tables into candidate observations. Nothing is accepted here. */
  function tablesToObservations(tables, M, base, defaults = {}) {
    const report = {tables: tables.length, tablesUsed: 0, rows: 0, matched: 0, uncertain: 0, unmatched: [], unknownColumns: new Set(), partialColumns: new Set(), invalid: [], institutions: new Set()};
    const obs = [];
    for (const t of tables) {
      const map = mapTable(t.rows, M); if (!map) continue; report.tablesUsed++;
      map.cols.forEach((c, i) => { if (!c && String(map.headers[i]).trim()) report.unknownColumns.add(map.headers[i].trim()); if (c?.partial) report.partialColumns.add(map.headers[i].trim() + ' ← ' + M.fieldMap[c.field].label); });
      const seen = new Set();
      for (let r = map.headerRow + 1; r < t.rows.length; r++) {
        const row = t.rows[r], id = {};
        map.cols.forEach((c, i) => { if (c?.ident) id[c.ident] = row[i]; });
        if (!String(id.code ?? '').trim() && !String(id.name ?? '').trim()) continue;
        report.rows++;
        const match = M.matchInstitution(base, id);
        if (match.id && match.certain) report.matched++; else if (match.id || match.candidates.length) report.uncertain++; else report.unmatched.push({row: r + 1, name: String(id.name ?? ''), code: String(id.code ?? ''), town: String(id.town ?? ''), note: match.note});
        if (match.id) report.institutions.add(match.id);
        const date = id.date !== undefined ? M.parseDate(id.date) : null, basisRaw = M.norm(id.basis || '');
        const basis = /אומדן|הערכה/.test(basisRaw) ? 'estimate' : /תחזית/.test(basisRaw) ? 'forecast' : /בפועל|מדוד|חשבון/.test(basisRaw) ? 'actual' : defaults.basis || 'reported';
        map.cols.forEach((c, i) => {
          if (!c?.field) return;
          const parsed = M.parseValue(c.field, row[i]);
          if (parsed.empty) return;
          const key = (match.id || 'row' + r) + '|' + c.field;
          if (!parsed.ok) { report.invalid.push({row: r + 1, column: map.headers[i], reason: parsed.reason}); }
          const duplicateInFile = seen.has(key + '|' + parsed.value); seen.add(key + '|' + parsed.value);
          if (duplicateInFile) return;
          obs.push({row_ref: `${t.name || ''}:${r + 1}`, raw_name: String(id.name ?? '').slice(0, 200), raw_town: String(id.town ?? '').slice(0, 120), raw_code: String(id.code ?? '').slice(0, 20),
            institution_id: match.id, match_method: match.method, match_certain: match.certain && !c.partial, candidates: match.candidates, match_note: [match.note, c.partial ? `העמודה "${map.headers[i]}" זוהתה באופן חלקי כ"${M.fieldMap[c.field].label}"` : ''].filter(Boolean).join(' · '),
            field: c.field, value: parsed.ok ? parsed.value : String(row[i]).slice(0, 300), valid: parsed.ok, invalid_reason: parsed.ok ? '' : parsed.reason, basis, observed_on: date || defaults.observed_on || ''});
        });
      }
    }
    return {observations: obs, report: {...report, unknownColumns: [...report.unknownColumns].slice(0, 60), partialColumns: [...report.partialColumns], institutions: report.institutions.size, unmatched: report.unmatched.slice(0, 300), invalid: report.invalid.slice(0, 300)}};
  }

  /** Full extraction for an uploaded file. Returns {status, message, tables}. */
  async function extract(format, bytes) {
    try {
      if (format === 'xlsx') { const sheets = await readXlsx(bytes); return {status: 'parsed', tables: sheets, message: `נקראו ${sheets.length} גיליונות.`}; }
      if (format === 'csv') { const rows = parseCsv(decodeText(bytes)); return {status: 'parsed', tables: [{name: 'CSV', rows}], message: `נקראו ${rows.length} שורות.`}; }
      if (format === 'docx') { const d = await readDocx(bytes); return d.tables.length ? {status: 'parsed', tables: d.tables, message: `נקראו ${d.tables.length} טבלאות מהמסמך. טקסט חופשי (${d.paragraphs} פסקאות) אינו מחולץ אוטומטית.`} : {status: 'manual_only', tables: [], message: 'במסמך אין טבלאות. טקסט חופשי אינו מחולץ אוטומטית, ולכן יש להזין את הנתונים ידנית מתוך המסמך.'}; }
      if (format === 'pdf') return {status: 'manual_only', tables: [], message: 'קובצי PDF נשמרים במערכת, אבל אין כרגע חילוץ אוטומטי מהם. יש להזין את הנתונים ידנית מתוך המסמך, או להעלות את הטבלה כ־Excel או CSV.'};
      if (format === 'png' || format === 'jpg') return {status: 'manual_only', tables: [], message: 'תמונות ומסמכים סרוקים נשמרים במערכת, אבל אין במערכת זיהוי טקסט (OCR). יש להזין את הנתונים ידנית מתוך המסמך.'};
      if (format === 'xls' || format === 'doc') return {status: 'manual_only', tables: [], message: 'פורמט Office ישן (xls/doc) נשמר, אבל אינו נקרא אוטומטית. יש לשמור אותו מחדש כ־xlsx או docx ולהעלות שוב.'};
      return {status: 'manual_only', tables: [], message: 'הקובץ נשמר ללא חילוץ אוטומטי.'};
    } catch (e) {
      const msg = {macro: 'הקובץ מכיל פקודות מאקרו או רכיבים פעילים ולכן נחסם.', zip_too_large: 'הקובץ דחוס מדי או גדול מדי לפריסה בטוחה.', zip_entries: 'הקובץ מכיל יותר מדי רכיבים.'}[e.message];
      return {status: 'failed', tables: [], blocked: e.message === 'macro', message: msg || 'לא ניתן היה לקרוא את הקובץ. ייתכן שהוא פגום או מוגן בסיסמה.'};
    }
  }

  // ---------- ZIP + XLSX (write, for exports) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = b => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zipStore(entries) {
    const enc = new TextEncoder(), parts = [], central = []; let offset = 0;
    for (const [name, content] of entries) {
      const data = typeof content === 'string' ? enc.encode(content) : content, nb = enc.encode(name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(h.buffer), nb, data);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nb); offset += 30 + nb.length + data.length;
    }
    const size = central.reduce((n, p) => n + p.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true); e.setUint32(12, size, true); e.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let p = 0; for (const a of all) { out.set(a, p); p += a.length; } return out;
  }
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  /** sheets: [{name, rows: [[cell...]...]}] — first row is the header. Numbers stay numeric. */
  function writeXlsx(sheets) {
    const safe = sheets.map((s, i) => ({name: String(s.name || 'גיליון ' + (i + 1)).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31), rows: s.rows}));
    const sheetXml = rows => '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetData>' +
      rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => { const ref = colName(ci) + (ri + 1); return typeof v === 'number' && Number.isFinite(v) ? `<c r="${ref}"><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`; }).join('') + '</row>').join('') + '</sheetData></worksheet>';
    const entries = [
      ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + safe.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + safe.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + safe.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${safe.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0"/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>'],
      ...safe.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s.rows)])
    ];
    return zipStore(entries);
  }

  const api = {LIMITS, KINDS, MIME, sniff, unzip, readXlsx, readDocx, parseCsv, decodeText, mapTable, tablesToObservations, extract, writeXlsx, zipStore, crc32};
  root.NMEduExtract = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

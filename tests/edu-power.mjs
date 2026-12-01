// Module "electricity connections in education institutions": model, file extraction, intake rules,
// review, manual entry, revert, projects, barriers, settings, roles and isolation from the atlas.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomBytes, createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {createWorker} from '../worker/gate.mjs';
import {localDatabase} from '../scripts/sqlite-preview.mjs';
import {projectCatalog} from '../scripts/project-catalog.mjs';
const M = globalThis.NMEduPower, X = globalThis.NMEduExtract;
const records = JSON.parse(fs.readFileSync('web/data.json', 'utf8')), before = JSON.stringify(records);

// ---- Pure model: classification never guesses ----
const F = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, {value: v}]));
assert.equal(M.classify(F({})).key, 'unknown');
assert.equal(M.classify(F({has_generator: 'yes'})).key, 'unknown', 'a generator alone does not mean off-grid');
assert.equal(M.classify(F({main_supply: 'generator'})).key, 'unknown', 'generator supply without verified grid status');
assert.equal(M.classify(F({grid_connected: 'no', main_supply: 'generator'})).key, 'generator');
assert.equal(M.classify(F({grid_connected: 'no', has_generator: 'yes', generator_role: 'main'})).key, 'generator');
assert.equal(M.classify(F({grid_connected: 'no'})).key, 'unknown');
assert.equal(M.classify(F({grid_connected: 'yes', has_solar: 'no', has_generator: 'yes', generator_role: 'backup'})).key, 'grid');
assert.equal(M.classify(F({grid_connected: 'yes', has_solar: 'yes', solar_status: 'active'})).key, 'grid_solar_active');
assert.equal(M.classify(F({grid_connected: 'yes', has_solar: 'yes', solar_status: 'not_activated'})).key, 'grid_solar_inactive');
assert.equal(M.classify(F({grid_connected: 'yes', has_solar: 'yes'})).key, 'unknown');
assert.equal(M.classify(F({grid_connected: 'yes', main_supply: 'generator'})).key, 'unknown');
assert.equal(M.classify({grid_connected: {value: 'no', conflict: true}, main_supply: {value: 'generator'}}).key, 'unknown');
assert.deepEqual([M.parseValue('grid_connected', 'כן').value, M.parseValue('grid_connected', 'לא מחובר').value, M.parseValue('grid_connected', 'אולי').ok], ['yes', 'no', false]);
assert.equal(M.parseValue('solar_status', 'לא פעילה').value, 'inactive');
assert.equal(M.parseValue('solar_status', 'פעילה').value, 'active');
assert.equal(M.parseValue('main_supply', 'גנרטור דיזל').value, 'generator');
assert.equal(M.parseValue('diesel_price', '7.20 ₪').value, '7.2');
assert.equal(M.parseValue('students', 'לא ידוע').empty, true);
assert.equal(M.parseDate('15/03/2026'), '2026-03-15');
assert.equal(M.parseDate('31/02/2026'), null);

// ---- Economics: net savings subtract future grid costs; missing inputs are listed ----
let e = M.economics(F({diesel_l_year: 10000, diesel_price: 7, gen_maintenance_year: 5000, kwh_year: 30000, grid_tariff: 0.6, connection_cost: 200000}));
assert.equal(e.current, 75000); assert.equal(e.future, 18000); assert.equal(e.net, 57000); assert.equal(Math.round(e.scenarios.base.payback * 100) / 100, 3.51);
assert.equal(e.scenarios.base.cumulative[10], 570000 - 200000);
e = M.economics(F({diesel_cost_year: 50000}));
assert.equal(e.net, null); assert.ok(e.missing.length >= 2); assert.equal(e.scenarios.base, null);
e = M.economics(F({diesel_l_month: 100, diesel_price: 7}), {kwh_per_liter: 3, grid_tariff: 0.5});
assert.equal(e.current, 8400); assert.equal(e.future, 1800); assert.ok(e.assumptions.length === 3);

// ---- Prioritisation: safety first; score only with >= 3 criteria ----
const pr = M.prioritize([
  {id: 'a', facts: F({students: 100, reliability: 'fair', feasibility: 'feasible'}), econ: {current: 50000, net: 20000}},
  {id: 'b', facts: F({students: 50, safety_alert: 'yes'}), econ: {current: null, net: null}},
  {id: 'c', facts: F({}), econ: {current: null, net: null}}]);
assert.equal(pr[0].id, 'b'); assert.equal(pr[0].urgency, 'safety'); assert.equal(pr.find(p => p.id === 'c').score, null); assert.ok(pr.find(p => p.id === 'a').score > 0);

// ---- Extraction: xlsx round trip, csv, docx, sniffing ----
const sheet = [['סמל מוסד', 'שם מוסד', 'יישוב', 'מחובר לרשת', 'מקור אספקה', 'גנרטור', 'מערכת סולארית', 'מספר תלמידים', 'צריכת סולר שנתית', 'מחיר סולר', 'עמודה לא מוכרת'],
  ['600007', "אלמג'ד", 'אבו קרינאת', 'לא', 'גנרטור', 'כן', 'לא', 420, 12000, 7.1, 'x'],
  ['611152', "אלנג'אח", 'קצר א-סר', 'כן', 'רשת', 'כן', 'כן', 380, '', '', ''],
  ['', 'בית ספר שלא קיים', 'שום מקום', 'כן', '', '', '', '', '', '', ''],
  ['', 'אלמוסתקבל', 'אבו תלול', 'כן', '', '', '', '', '', '', ''],
  ['618033', 'אבו קרינאת', '', 'אולי', '', '', '', '', '', '', '']];
const xlsx = X.writeXlsx([{name: 'מוסדות', rows: sheet}]);
assert.equal(X.sniff('a.xlsx', xlsx).format, 'xlsx');
assert.equal(X.sniff('a.pdf', xlsx).ok, false, 'content must match the extension');
assert.equal(X.sniff('a.exe', xlsx).ok, false);
assert.equal(X.sniff('a.csv', new Uint8Array([65, 0, 66])).ok, false);
const back = await X.readXlsx(xlsx); assert.deepEqual(back[0].rows[1].slice(0, 4), ['600007', "אלמג'ד", 'אבו קרינאת', 'לא']); assert.equal(back[0].rows[1][7], 420);
const base = M.baseInstitutions(records); assert.equal(base.length, 205);
const t = X.tablesToObservations(back, M, base, {});
assert.equal(t.report.rows, 5); assert.equal(t.report.unmatched.length, 1); assert.ok(t.report.unknownColumns.includes('עמודה לא מוכרת'));
assert.ok(t.observations.some(o => o.field === 'grid_connected' && !o.valid), 'unrecognised value kept for review, not guessed');
assert.ok(t.observations.filter(o => o.raw_name === 'אלמוסתקבל').every(o => !o.match_certain && !o.institution_id), 'ambiguous name (13 records) is never auto-matched');
const csv = new TextEncoder().encode('﻿סמל מוסד;מצב מערכת סולארית;קיימת מערכת סולארית\r\n611152;"לא פעילה";כן\r\n');
assert.equal(X.parseCsv(X.decodeText(csv))[1][1], 'לא פעילה');
const docXml = '<w:document><w:body><w:p/><w:tbl><w:tr><w:tc><w:p><w:r><w:t>סמל מוסד</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>חיבור לרשת</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>618108</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>לא</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
const docx = X.zipStore([['word/document.xml', docXml]]);
const dx = await X.extract('docx', docx); assert.equal(dx.status, 'parsed'); assert.deepEqual(dx.tables[0].rows[1], ['618108', 'לא']);
const macro = X.zipStore([['xl/workbook.xml', '<workbook/>'], ['xl/vbaProject.bin', 'x']]);
assert.equal((await X.extract('xlsx', macro)).blocked, true);
assert.equal((await X.extract('xlsx', new Uint8Array([0x50, 0x4b, 3, 4, 1, 2]))).status, 'failed');
assert.equal((await X.extract('pdf', new TextEncoder().encode('%PDF-1.4'))).status, 'manual_only');

// ---- API with SQLite ----
const env = {DB: localDatabase(), ATLAS_ACCESS_HASH: createHash('sha256').update('EDUPOWERTESTSETS').digest('hex'), ATLAS_SESSION_KEY: randomBytes(32).toString('hex'), ATLAS_INITIAL_GUEST_CODE: '58215821'};
const assets = {'/index.html': {type: 'text/html', body: gzipSync('home').toString('base64')}}, worker = createWorker(assets, '<!--ERROR--><!--CONTENT-->', projectCatalog());
let ip = 0; const origin = 'https://atlas.test';
const cookie = r => r.headers.get('set-cookie').split(';')[0];
const form = (p, body) => new Request(origin + p, {method: 'POST', headers: {origin, 'CF-Connecting-IP': String(++ip), 'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(body)});
const owner = cookie(await worker.fetch(form('/access/setup', {setup: 'EDUPOWERTESTSETS', email: 'owner@example.test', password: 'Edu power passphrase 2026', confirm: 'Edu power passphrase 2026'}), env));
const guest = cookie(await worker.fetch(form('/access/guest', {code: '58215821'}), env));
const call = (p, body, c = owner, o = origin) => worker.fetch(new Request(origin + p, {method: 'POST', headers: {origin: o, 'Content-Type': 'application/json', cookie: c}, body: JSON.stringify(body)}), env);
const get = (p, c = owner) => worker.fetch(new Request(origin + p, {headers: c ? {cookie: c} : {}}), env);
const upload = (meta, bytes, c = owner) => worker.fetch(new Request(origin + '/api/edu-power/sources/upload?meta=' + encodeURIComponent(JSON.stringify(meta)), {method: 'POST', headers: {origin, 'Content-Type': 'application/octet-stream', cookie: c}, body: bytes}), env);

// Before the module tables exist, the API says so explicitly (no simulated operation).
let r = await get('/api/edu-power/state'); assert.equal(r.status, 503); assert.equal((await r.json()).code, 'module_db_missing');
const atlasSchema = env.DB.sqlite.prepare("SELECT sql FROM sqlite_schema WHERE name GLOB 'atlas_*' ORDER BY name").all();
env.DB.sqlite.exec(fs.readFileSync('db/edu-power.sql', 'utf8'));
assert.deepEqual(env.DB.sqlite.prepare("SELECT sql FROM sqlite_schema WHERE name GLOB 'atlas_*' ORDER BY name").all(), atlasSchema, 'atlas tables unchanged');

assert.equal((await get('/api/edu-power/state', null)).status, 401);
r = await get('/api/edu-power/state', guest); assert.equal(r.status, 200); let s = await r.json(); assert.equal(s.institutions.length, 205); assert.equal(s.observations.length, 0);
assert.equal((await upload({name: 'x', kind: 'excel', file_name: 'a.xlsx'}, xlsx, guest)).status, 403);
assert.equal((await call('/api/edu-power/settings', {weights: M.defaults.weights}, owner, 'https://evil.test')).status, 403);
assert.equal((await upload({name: 'x', kind: 'excel', file_name: 'a.pdf'}, xlsx)).status, 415);

// Untrusted source: everything waits for approval.
r = await upload({name: 'סקר אגף החינוך', provider: 'אגף החינוך', kind: 'excel', file_name: 'survey.xlsx', produced_on: '2026-10-01'}, xlsx);
assert.equal(r.status, 201); let up = await r.json(); assert.equal(up.status, 'needs_review'); assert.equal(up.report.accepted, 0); assert.ok(up.report.pending > 0); assert.equal(up.report.unmatched.length, 1);
assert.equal((await upload({name: 'שוב', kind: 'excel', file_name: 'survey.xlsx'}, xlsx)).status, 409, 'duplicate file detected');
s = await (await get('/api/edu-power/state')).json();
let model = M.build(records, s.observations); assert.equal(model.rows.filter(x => x.category !== 'unknown').length, 0, 'nothing classified before approval');
// Approve the clear values of 600007 → category 4.
const ids600 = s.observations.filter(o => o.institution_id === '600007' && o.status === 'pending').map(o => o.id);
r = await call('/api/edu-power/observations/decide', {ids: ids600, action: 'accept', note: 'אומת מול מנהל המוסד'}); assert.equal((await r.json()).changed, ids600.length);
s = await (await get('/api/edu-power/state')).json(); model = M.build(records, s.observations, {sources: s.sources});
let row = model.rows.find(x => x.id === '600007'); assert.equal(row.category, 'generator'); assert.equal(row.students, 420); assert.equal(row.econ.current, 12000 * 7.1);
assert.equal((await get('/api/edu-power/file?id=' + up.id, guest)).status, 403);
r = await get('/api/edu-power/file?id=' + up.id); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /attachment/); assert.equal(new Uint8Array(await r.arrayBuffer()).length, xlsx.length);

// Trusted source with a contradicting value → pending conflict; a clear new value is auto-accepted.
const sheet2 = [['סמל מוסד', 'חיבור לרשת', 'מצב מערכת סולארית'], ['600007', 'כן', ''], ['611152', 'כן', 'לא פעילה']];
r = await upload({name: 'דוח תחזוקה', kind: 'maintenance', file_name: 'maint.xlsx', trusted: true}, X.writeXlsx([{name: 'a', rows: sheet2}]));
up = await r.json(); assert.equal(up.report.conflicts, 1); assert.ok(up.report.accepted >= 2);
s = await (await get('/api/edu-power/state')).json(); model = M.build(records, s.observations);
assert.equal(model.rows.find(x => x.id === '600007').category, 'generator', 'conflicting value waits; category unchanged');
const conflict = s.observations.find(o => o.institution_id === '600007' && o.field === 'grid_connected' && o.status === 'pending');
assert.match(conflict.reason, /סותר/);
// Manual entry with replace semantics and history.
r = await call('/api/edu-power/manual', {institution_id: '611152', values: {has_solar: 'כן', grid_connected: 'כן'}, basis: 'actual', observed_on: '2026-11-20', note: 'סיור שטח'}); assert.equal(r.status, 200);
assert.equal((await call('/api/edu-power/manual', {institution_id: '611152', values: {students: 'הרבה'}})).status, 400);
s = await (await get('/api/edu-power/state')).json(); model = M.build(records, s.observations);
assert.equal(model.rows.find(x => x.id === '611152').category, 'grid_solar_inactive');
// Revert the untrusted survey: 600007 returns to unknown; history kept.
const surveyId = s.sources.find(x => x.name === 'סקר אגף החינוך').id;
assert.equal((await call('/api/edu-power/sources/revert', {id: surveyId, note: 'קובץ שגוי'})).status, 200);
s = await (await get('/api/edu-power/state')).json(); model = M.build(records, s.observations);
assert.equal(model.rows.find(x => x.id === '600007').category, 'unknown');
assert.equal(s.sources.find(x => x.id === surveyId).status, 'reverted');
assert.ok(env.DB.sqlite.prepare("SELECT COUNT(*) n FROM edupwr_observations WHERE status='reverted'").get().n > 0);

// Sources without files: link, future API.
assert.equal((await call('/api/edu-power/sources/create', {kind: 'link', name: 'אתר משרד האנרגיה', url: 'javascript:alert(1)'})).status, 400);
r = await call('/api/edu-power/sources/create', {kind: 'api', name: 'API חברת החשמל', url: 'https://example.test/api'}); assert.equal(r.status, 201);

// Projects: one per institution, plan template, dependencies, version check.
r = await call('/api/edu-power/projects/open', {institution_id: '600007', owner: 'ממונה אנרגיה'}); assert.equal(r.status, 201);
assert.equal((await call('/api/edu-power/projects/open', {institution_id: '600007'})).status, 409);
assert.equal((await call('/api/edu-power/projects/open', {institution_id: 'nope'})).status, 400);
s = await (await get('/api/edu-power/state')).json(); let p = s.projects[0];
assert.equal(p.payload.tasks.length, M.planStages.reduce((n, x) => n + x[2].length, 0));
let task = p.payload.tasks[1];
assert.equal((await call('/api/edu-power/projects/update', {id: p.id, version: p.version, kind: 'task', task: {...task, state: 'done'}})).status, 409, 'dependency not done');
r = await call('/api/edu-power/projects/update', {id: p.id, version: p.version, kind: 'task', task: {...p.payload.tasks[0], state: 'done', owner: 'רכז', start: '2026-11-01', due: '2026-11-30'}}); assert.equal(r.status, 200);
assert.equal((await call('/api/edu-power/projects/update', {id: p.id, version: p.version, kind: 'task', task: {...p.payload.tasks[0], state: 'done'}})).status, 409, 'stale version');
assert.equal((await call('/api/edu-power/projects/update', {id: p.id, version: p.version + 1, kind: 'meta', title: 'x', status: 'completed'})).status, 400);

// Barriers and settings.
r = await call('/api/edu-power/barriers/save', {title: 'אין תשתית מתח גבוה ביישוב', category: 'grid', severity: 'high', institutions: ['600007', '618033', 'bad'], responsible: 'חברת החשמל', opened_on: '2026-11-01'}); assert.equal(r.status, 201);
assert.equal((await call('/api/edu-power/barriers/save', {title: 'x', category: 'nope', severity: 'high'})).status, 400);
assert.equal((await call('/api/edu-power/settings', {weights: {safety: 0, maturity: 0, students: 0, cost: 0, savings: 0}})).status, 400);
r = await call('/api/edu-power/settings', {weights: {safety: 40, maturity: 20, students: 20, cost: 10, savings: 10}, grid_tariff: 0.62, kwh_per_liter: '', scenarios: M.defaults.scenarios}); assert.equal(r.status, 200);
s = await (await get('/api/edu-power/state')).json();
assert.equal(s.settings.weights.safety, 40); assert.equal(s.barriers[0].institutions.length, 2); assert.ok(s.audit.length >= 8);
model = M.build(records, s.observations, {settings: s.settings, projects: s.projects, barriers: s.barriers, sources: s.sources});
const d = M.dashboard(model); assert.equal(d.total, 205); assert.equal(d.unknown + d.gridOnly + d.solarActive + d.solarInactive + d.notConnected, 205);
assert.ok(M.insights({...model, barriersAll: s.barriers}).some(i => i.kind === 'missing'));

// Atlas isolation: source records unchanged, existing project API untouched.
assert.equal(JSON.stringify(records), before);
assert.equal((await get('/api/projects')).status, 200);
console.log('Passed edu-power: cautious classification, economics/priority rules, xlsx/csv/docx extraction and sniffing, explicit missing-DB state, roles/CSRF, untrusted vs trusted intake, conflicts, duplicate files, manual entry, revert with history, admin-only documents, projects with dependencies, barriers, settings and atlas isolation.');

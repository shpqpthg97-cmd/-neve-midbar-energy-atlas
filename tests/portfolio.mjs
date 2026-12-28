// Module "general projects": health rules, dashboard figures, API, documents, roles and isolation.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {randomBytes, createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {createWorker} from '../worker/gate.mjs';
import {localDatabase} from '../scripts/sqlite-preview.mjs';
import {projectCatalog} from '../scripts/project-catalog.mjs';
const M = globalThis.NMPortfolio;

// ---- Health: computed with reasons; missing planning data is never shown as "on time" ----
const now = Date.parse('2027-01-10T09:00:00Z') / 1000, day = '2027-01-10';
const base = {stage: 'execution', status: 'active', target: '2027-06-01', budget: null, spent: null, updated_at: now};
const H = (p, ms = [{state: 'open', due: '2027-03-01'}], risks = []) => M.health({...base, ...p}, ms, risks, day, now);
assert.equal(H({}).key, 'green');
assert.equal(H({target: ''}).key, 'gray'); assert.equal(H({}, []).key, 'gray');
assert.equal(H({target: '2027-01-09'}).key, 'red'); assert.equal(H({target: day}, [{state: 'done', due: ''}]).key, 'gray');
assert.equal(H({}, [{state: 'open', due: '2027-01-05'}]).key, 'amber'); assert.equal(H({}, [{state: 'open', due: '2026-12-01'}]).key, 'red');
assert.equal(H({}, [{state: 'done', due: '2026-12-01'}]).key, 'green', 'a finished milestone is not late');
assert.equal(H({budget: 100, spent: 101}).key, 'red'); assert.equal(H({budget: 100, spent: 95}).key, 'amber'); assert.equal(H({budget: 100, spent: 95, stage: 'handover'}).key, 'green'); assert.equal(H({budget: 0, spent: 5}).key, 'red');
assert.equal(H({}, undefined, [{state: 'open', level: 'high'}]).key, 'red'); assert.equal(H({}, undefined, [{state: 'closed', level: 'high'}]).key, 'green'); assert.equal(H({}, undefined, [{state: 'open', level: 'low'}]).key, 'green');
assert.equal(H({updated_at: now - 31 * 86400}).key, 'amber');
assert.equal(H({stage: 'done', target: '2020-01-01'}).key, 'done'); assert.equal(H({status: 'on_hold', target: '2020-01-01'}).key, 'paused');
assert.equal(M.today(Date.parse('2026-12-28T22:30:00Z')), '2026-12-29', 'dates follow Israel time');
const enc = s => new TextEncoder().encode(s);
assert.equal(M.checkFile('a.pdf', enc('%PDF-1.4')).ok, true); assert.equal(M.checkFile('a.pdf', enc('hello')).ok, false); assert.equal(M.checkFile('a.exe', enc('MZ')).ok, false); assert.equal(M.checkFile('a.txt', enc('MZ..')).ok, false); assert.equal(M.checkFile('a.html', enc('<b>')).ok, false); assert.equal(M.checkFile('a.svg', enc('<svg>')).ok, false);
for (const [id, , icon] of M.TOPICS) { assert.ok(M.TEMPLATES[id].length); assert.ok(M.ICONS.includes(icon)); }

// ---- API ----
const env = {DB: localDatabase(), ATLAS_ACCESS_HASH: createHash('sha256').update('PMOTESTSETSABCDE').digest('hex'), ATLAS_SESSION_KEY: randomBytes(32).toString('hex'), ATLAS_INITIAL_GUEST_CODE: '58215821'};
const worker = createWorker({'/index.html': {type: 'text/html', body: gzipSync('home').toString('base64')}}, '<!--ERROR--><!--CONTENT-->', projectCatalog());
const origin = 'https://atlas.test', cookie = r => r.headers.get('set-cookie').split(';')[0]; let ip = 0;
const form = (p, body) => new Request(origin + p, {method: 'POST', headers: {origin, 'CF-Connecting-IP': String(++ip), 'Content-Type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams(body)});
const owner = cookie(await worker.fetch(form('/access/setup', {setup: 'PMOTESTSETSABCDE', email: 'owner@example.test', password: 'Portfolio passphrase 26', confirm: 'Portfolio passphrase 26'}), env));
const guest = cookie(await worker.fetch(form('/access/guest', {code: '58215821'}), env));
const post = (p, body, c = owner, o = origin) => worker.fetch(new Request(origin + '/api/portfolio' + p, {method: 'POST', headers: {origin: o, 'Content-Type': 'application/json', cookie: c}, body: body instanceof Uint8Array ? body : JSON.stringify(body)}), env);
const get = (p, c = owner) => worker.fetch(new Request(origin + '/api/portfolio' + p, {headers: c ? {cookie: c} : {}}), env);
const state = async c => (await get('/state', c)).json();
const ok = async (p, body) => { const r = await post(p, body), j = await r.json(); assert.ok(r.status < 300, p + ' ' + JSON.stringify(j)); return j; };
const fails = async (status, p, body, c, o) => { const r = await post(p, body, c, o); assert.equal(r.status, status, p); assert.ok((await r.json()).error); };

let r = await get('/state'); assert.equal(r.status, 503); assert.equal((await r.json()).code, 'module_db_missing');
const others = () => env.DB.prepare("SELECT sql FROM sqlite_schema WHERE name NOT LIKE 'pmo_%' AND sql IS NOT NULL ORDER BY name").all();
const pg = !!process.env.ATLAS_TEST_PG, before = pg ? null : await others();
if (pg) env.DB.sqlite.exec(fs.readFileSync('hosting/portfolio-schema.sql', 'utf8').replace('SET search_path = atlas;', '').replace(/DO \$\$[\s\S]*$/, ''));
else { for (let i = 0; i < 2; i++) env.DB.sqlite.exec(fs.readFileSync('db/portfolio.sql', 'utf8')); assert.deepEqual(await others(), before, 'no other table changed'); }
assert.equal((await get('/state', null)).status, 401);
let s = await state(); assert.deepEqual(s.topics.map(t => [t.id, t.name, t.icon]), M.TOPICS, 'the five requested topics'); assert.equal(s.projects.length, 0, 'no invented projects');

await fails(400, '/projects/save', {name: 'x', topic_id: 'nope'}); await fails(400, '/projects/save', {name: ' ', topic_id: 'solar'}); await fails(400, '/projects/save', {name: 'x', topic_id: 'solar', budget: -4}); await fails(400, '/projects/save', {name: 'x', topic_id: 'solar', target: '2027-02-30'});
await fails(400, '/projects/save', {name: 'x', topic_id: 'solar', target: '2027-01-01', start_on: '2027-02-01'}); await fails(400, '/projects/save', {name: 'x', topic_id: 'solar', stage: 'toString'}); await fails(400, '/projects/save', {name: {a: 1}, topic_id: 'solar'});
await fails(403, '/projects/save', {name: 'x', topic_id: 'solar'}, guest); await fails(403, '/projects/save', {name: 'x', topic_id: 'solar'}, owner, 'https://evil.test');
const {id} = await ok('/projects/save', {name: 'גגות סולאריים', topic_id: 'solar', budget: '500000', spent: 120000, funding: 'קול קורא', target: '2099-06-01', template: true});
const plain = await ok('/projects/save', {name: 'שדרוג תחנה', topic_id: 'pumps', stage: 'done'});
s = await state(); let p = s.projects.find(x => x.id === id);
assert.equal(p.budget, 500000); assert.equal(s.milestones.filter(m => m.project_id === id).length, M.TEMPLATES.solar.length); assert.ok(s.milestones.every(m => !m.due && !m.owner), 'template carries no invented dates');
assert.ok(s.projects.find(x => x.id === plain.id).finished_on);

await ok('/projects/progress', {id, version: p.version, stage: 'tender', situation: 'המכרז פורסם', next_step: 'פתיחת הצעות'}); await fails(409, '/projects/progress', {id, version: p.version, stage: 'idea'}); await fails(409, '/projects/save', {...p, name: 'אחר'});
await ok('/projects/progress', {id, version: p.version + 1, stage: 'execution'});
p = (await state()).projects.find(x => x.id === id); assert.equal(p.situation, 'המכרז פורסם', 'changing only the stage keeps the text'); assert.equal(p.stage, 'execution');
await ok('/projects/save', {...p, budget: ''}); p = (await state()).projects.find(x => x.id === id); assert.equal(p.budget, null, 'an emptied amount is unknown, not zero'); assert.equal(p.stage, 'execution', 'editing details keeps the stage');

let ms = (await state()).milestones.filter(m => m.project_id === id).sort((a, b) => a.position - b.position);
await ok('/milestones/save', {id: ms[0].id, state: 'done'}); await ok('/milestones/save', {id: ms[1].id, due: '2020-01-01', owner: 'דנה'}); await ok('/milestones/save', {project_id: id, title: 'חדשה'}); await ok('/milestones/delete', {id: ms[2].id});
await fails(404, '/milestones/delete', {id: ms[2].id}); await fails(404, '/milestones/save', {project_id: 'none', title: 'x'});
s = await state(); ms = s.milestones.filter(m => m.project_id === id); assert.equal(ms.length, M.TEMPLATES.solar.length); assert.ok(ms.find(m => m.state === 'done').done_on); assert.equal(ms.find(m => m.owner === 'דנה').title, M.TEMPLATES.solar[1]);

const up = (meta, bytes, c) => post('/documents/upload?meta=' + encodeURIComponent(JSON.stringify(meta)), bytes, c), pdf = new Uint8Array([...enc('%PDF-1.4\n'), 0, 255, 128, 10]);
r = await up({project_id: id, kind: 'contract', file_name: "חוזה 'א'.pdf"}, pdf); assert.equal(r.status, 201); const doc = (await r.json()).id;
assert.equal((await up({project_id: id, kind: 'contract', file_name: 'a.pdf'}, pdf, guest)).status, 403); assert.equal((await up({project_id: id, kind: 'contract', file_name: 'a.png'}, pdf)).status, 415); assert.equal((await up({project_id: 'x', kind: 'contract', file_name: 'a.pdf'}, pdf)).status, 404); assert.equal((await up({project_id: id, kind: 'plan', file_name: 'a.pdf'}, new Uint8Array(M.LIMITS.file + 1))).status, 413);
r = await get('/file?id=' + doc); assert.equal(r.status, 200); assert.match(r.headers.get('content-disposition'), /^attachment/); assert.match(r.headers.get('content-security-policy'), /sandbox/); assert.deepEqual(new Uint8Array(await r.arrayBuffer()), pdf, 'binary content survives the round trip');
r = await get('/file?id=' + doc + '&view=1'); assert.equal(r.headers.get('content-type'), 'application/pdf'); assert.match(r.headers.get('content-disposition'), /^inline/); assert.equal((await get('/file?id=' + doc, guest)).status, 403); assert.equal((await get('/file?id=' + doc, null)).status, 401);
await fails(400, '/documents/link', {project_id: id, title: 'x', kind: 'plan', url: 'javascript:alert(1)'}); await ok('/documents/link', {project_id: id, title: 'תיקייה', kind: 'plan', url: 'https://example.com/a'});
await ok('/notes/save', {project_id: id, body: 'סוכם עם הקבלן'}); await fails(400, '/notes/save', {project_id: id, body: '  '});
await ok('/risks/save', {project_id: id, title: 'חסר אישור', level: 'high'}); s = await state(); await ok('/notes/save', {id: s.notes[0].id, pinned: true});
assert.equal(s.storage.used, pdf.length); assert.equal(M.build(s).projects.find(x => x.id === id).health.key, 'red');
const dash = M.dashboard(M.build(s)); assert.equal(dash.late.length, 1); assert.equal(dash.risks.length, 1); assert.equal(dash.live.length, 1); assert.deepEqual([dash.budget.known, dash.spent.known, dash.budget.of], [0, 1, 2]); assert.equal(dash.byTopic.length, 5);
await ok('/risks/save', {id: s.risks[0].id, state: 'closed'}); assert.ok((await state()).risks[0].closed_at);

// Guests: read only, without documents, notes, budgets, history or archived projects.
let g = await state(guest); assert.equal(g.projects.length, 2); assert.ok(g.projects.every(x => x.budget === null && x.spent === null && x.funding === '')); assert.deepEqual([g.documents, g.notes, g.history, g.storage], [[], [], [], null]);
await ok('/projects/archive', {id, archived: true}); g = await state(guest); assert.equal(g.projects.length, 1); assert.equal(g.milestones.length, 0); assert.equal(g.risks.length, 0);
await ok('/projects/archive', {id, archived: false});

await fails(409, '/topics/archive', {id: 'solar', archived: true}); await ok('/topics/archive', {id: 'gis', archived: true}); await ok('/topics/archive', {id: 'gis', archived: false});
await fails(409, '/topics/save', {name: 'גנרטורים', icon: 'sun'}); const t = await ok('/topics/save', {name: 'כבישים', icon: 'truck'}); await ok('/topics/save', {id: t.id, name: 'כבישים ותשתיות', icon: 'truck'}); await ok('/projects/save', {name: 'כביש גישה', topic_id: t.id, template: true});
s = await state(); assert.equal(s.topics.at(-1).name, 'כבישים ותשתיות'); assert.equal(s.projects.length, 3);
await ok('/documents/delete', {id: doc}); assert.equal((await get('/file?id=' + doc)).status, 404); assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM pmo_files').first()).n, 0);
assert.ok((await state()).history.some(x => x.text.includes('נמחק מסמך'))); assert.equal((await get('/nothing')).status, 404); await fails(404, '/nothing', {});
console.log('Passed general projects: health rules, five topics, projects, stages, milestones, documents, notes, blockers, dashboard, guest limits and isolation.');

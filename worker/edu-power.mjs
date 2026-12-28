// API of the module "electricity connections in education institutions".
// Separate tables (edupwr_*); the atlas institutions file is imported read only.
// Reads: any signed-in user. Writes and document downloads: administrator only.
import '../web/edu-power-model.js';
import '../web/edu-power-extract.js';
import records from '../web/data.json' with {type: 'json'};

const M = globalThis.NMEduPower, X = globalThis.NMEduExtract;
const base = M.baseInstitutions(records), baseIds = new Set(base.map(b => b.id));
const NOT_READY = 'מסד הנתונים של המודול טרם הוקם בשרת. הנתונים אינם נשמרים עד להשלמת ההקמה.';
const isDate = v => v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v);
const str = (v, max, required = false) => typeof v === 'string' && v.length <= max && (!required || v.trim().length > 0);
const hex = b => Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); }
function unb64(s) { const bin = atob(s), out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; }
async function readBytes(request, limit) {
  const reader = request.body?.getReader(); if (!reader) return new Uint8Array();
  const chunks = []; let size = 0;
  for (;;) { const {done, value} = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel(); throw Error('body_limit'); } chunks.push(value); }
  const out = new Uint8Array(size); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; } return out;
}
const OBS_COLS = ['id', 'source_id', 'row_ref', 'institution_id', 'raw_name', 'raw_town', 'raw_code', 'match_method', 'match_certain', 'candidates', 'field', 'value', 'basis', 'observed_on', 'status', 'reason', 'created_at', 'decided_at', 'decided_by'];
const SOURCE_PUBLIC = 'id,name,provider,kind,trusted,produced_on,uploaded_at,updated_at,uploaded_by,status,status_message,file_name,file_format,file_size,url,note,report,replaces_id,version';

export async function eduPowerApi(request, env, auth, {json, random}) {
  const url = new URL(request.url), path = url.pathname.replace(/\/+$/, ''), now = Math.floor(Date.now() / 1000), DB = env.DB;
  if (!auth) return json({error: 'יש להתחבר מחדש.'}, 401);
  const admin = auth.role === 'admin', actor = admin ? (auth.record.email || 'מנהל המערכת') : (auth.record.name || 'אורח');
  try { await DB.prepare('SELECT key FROM edupwr_settings LIMIT 1').all(); }
  catch { return json({error: NOT_READY, code: 'module_db_missing'}, 503); }
  const audit = (action, entity, id, detail = '') => DB.prepare('INSERT INTO edupwr_audit (id,at,actor,action,entity,entity_id,detail) VALUES (?,?,?,?,?,?,?)').bind(random(12), now, actor, action, entity, id, String(detail).slice(0, 2000));
  const settings = async () => { const r = await DB.prepare('SELECT key,value FROM edupwr_settings').all(); const s = {}; for (const x of r.results) { try { s[x.key] = JSON.parse(x.value); } catch {} } return {...M.defaults, ...s}; };
  const accepted = async () => (await DB.prepare("SELECT id,institution_id,field,value,basis,observed_on,source_id,created_at,status FROM edupwr_observations WHERE status='accepted'").all()).results;

  if (request.method === 'GET') {
    if (path === '/api/edu-power/state') {
      const [sources, obs, projects, barriers, log, st] = await Promise.all([
        DB.prepare(`SELECT ${SOURCE_PUBLIC} FROM edupwr_sources ORDER BY uploaded_at DESC`).all(),
        DB.prepare("SELECT * FROM edupwr_observations WHERE status<>'reverted' ORDER BY created_at DESC LIMIT 30000").all(),
        DB.prepare('SELECT * FROM edupwr_projects ORDER BY updated_at DESC').all(),
        DB.prepare('SELECT * FROM edupwr_barriers ORDER BY updated_at DESC').all(),
        DB.prepare('SELECT * FROM edupwr_audit ORDER BY at DESC LIMIT 300').all(), settings()]);
      return json({ready: true, role: auth.role, institutions: base, settings: st,
        sources: sources.results.map(s => ({...s, trusted: !!s.trusted, report: safeJson(s.report, {})})),
        observations: obs.results.map(o => ({...o, match_certain: !!o.match_certain, candidates: safeJson(o.candidates, [])})),
        projects: projects.results.map(p => ({...p, payload: safeJson(p.payload, {tasks: [], history: []})})),
        barriers: barriers.results.map(b => ({...b, institutions: safeJson(b.institutions, [])})),
        audit: admin ? log.results : [], serverTime: now});
    }
    if (path === '/api/edu-power/file') {
      if (!admin) return json({error: 'הורדת מסמכי מקור זמינה למנהל המערכת בלבד.'}, 403);
      const id = url.searchParams.get('id') || '';
      const s = await DB.prepare('SELECT file_name,file_format FROM edupwr_sources WHERE id=?').bind(id).first(), f = s && await DB.prepare('SELECT content FROM edupwr_files WHERE source_id=?').bind(id).first();
      if (!f) return json({error: 'המסמך לא נמצא.'}, 404);
      return new Response(unb64(f.content), {headers: {'Content-Type': 'application/octet-stream', 'Content-Disposition': "attachment; filename=\"source." + s.file_format + "\"; filename*=UTF-8''" + encodeURIComponent(s.file_name), 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox", 'Cache-Control': 'no-store, private'}});
    }
    return json({error: 'הנתיב לא נמצא.'}, 404);
  }
  if (request.method !== 'POST') return json({error: 'Method not allowed'}, 405);
  if (!admin) return json({error: 'עדכון נתוני המודול זמין למנהל המערכת בלבד.'}, 403);

  // ---------- File upload ----------
  if (path === '/api/edu-power/sources/upload') {
    let meta; try { meta = JSON.parse(url.searchParams.get('meta') || ''); if (!meta || typeof meta !== 'object') throw Error(); } catch { return json({error: 'פרטי המקור חסרים.'}, 400); }
    const bad = validateMeta(meta); if (bad) return json({error: bad}, 400);
    let bytes; try { bytes = await readBytes(request, X.LIMITS.file); } catch { return json({error: 'הקובץ גדול מ־10MB.'}, 413); }
    const fileName = String(meta.file_name || '').slice(0, 200);
    const sniff = X.sniff(fileName, bytes); if (!sniff.ok) return json({error: sniff.reason}, 415);
    const sha = hex(await crypto.subtle.digest('SHA-256', bytes));
    const dup = await DB.prepare("SELECT id,name FROM edupwr_sources WHERE file_sha256=? AND status NOT IN ('reverted','replaced')").bind(sha).first();
    if (dup) return json({error: `הקובץ הזה כבר נקלט כמקור "${dup.name}". כדי לעדכן מקור קיים יש לבחור "עדכון מקור קיים".`, duplicate: dup.id}, 409);
    let replaced = null;
    if (meta.replaces_id) { replaced = await DB.prepare('SELECT id,name,status FROM edupwr_sources WHERE id=?').bind(meta.replaces_id).first(); if (!replaced || ['reverted', 'replaced'].includes(replaced.status)) return json({error: 'המקור שמבקשים לעדכן לא נמצא או כבר בוטל.'}, 400); }
    const ex = await X.extract(sniff.format, bytes);
    if (ex.blocked) return json({error: ex.message}, 415);
    const id = random(16), st = await settings();
    let candidates = [], report = {message: ex.message};
    if (ex.status === 'parsed') {
      const t = X.tablesToObservations(ex.tables, M, base, {basis: ['actual', 'estimate', 'forecast', 'reported'].includes(meta.basis) ? meta.basis : 'reported', observed_on: meta.produced_on || ''});
      candidates = t.observations; report = {...report, ...t.report};
      if (!t.report.tablesUsed) report.message += ' לא נמצאה בקובץ טבלה עם עמודת מוסד (סמל או שם) ועמודת נתונים מוכרת, ולכן לא נקלטו נתונים. יש להזין ידנית או להתאים את כותרות העמודות.';
    }
    const statements = [], decided = await decide(DB, candidates, {trusted: !!meta.trusted, sourceId: id, now, actor, random, ignoreSource: replaced?.id});
    report = {...report, ...decided.summary, before: decided.before};
    const status = ex.status === 'failed' ? 'failed' : ex.status === 'manual_only' ? 'manual_only' : decided.summary.pending || decided.summary.invalid ? 'needs_review' : candidates.length ? 'processed' : 'manual_only';
    if (replaced) {
      statements.push(DB.prepare("UPDATE edupwr_observations SET status='reverted',reason=?,decided_at=?,decided_by=? WHERE source_id=? AND status IN ('accepted','pending','invalid')").bind('הוחלף בגרסה חדשה של המקור', now, actor, replaced.id));
      statements.push(DB.prepare("UPDATE edupwr_sources SET status='replaced',status_message=?,updated_at=?,version=version+1 WHERE id=?").bind('הוחלף בגרסה חדשה', now, replaced.id));
    }
    statements.push(DB.prepare('INSERT INTO edupwr_sources (id,name,provider,kind,trusted,produced_on,uploaded_at,updated_at,uploaded_by,status,status_message,file_name,file_format,file_size,file_sha256,url,note,report,replaces_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, meta.name.trim(), (meta.provider || '').trim(), meta.kind, meta.trusted ? 1 : 0, meta.produced_on || '', now, now, actor, status, report.message, fileName, sniff.format, bytes.length, sha, '', (meta.note || '').trim(), JSON.stringify(report), replaced?.id || ''));
    statements.push(DB.prepare('INSERT INTO edupwr_files (source_id,content) VALUES (?,?)').bind(id, b64(bytes)));
    statements.push(...insertObservations(DB, decided.rows), ...decided.supersede);
    statements.push(audit('upload', 'source', id, `${fileName} · ${status} · ${decided.summary.accepted} נקלטו, ${decided.summary.pending} לאישור`));
    await DB.batch(statements);
    report.after = await categoriesNow(DB, decided.touched);
    await DB.prepare('UPDATE edupwr_sources SET report=? WHERE id=?').bind(JSON.stringify(report), id).run();
    return json({ok: true, id, status, report}, 201);
  }

  let b; try { b = JSON.parse(new TextDecoder().decode(await readBytes(request, 256 * 1024))); if (!b || typeof b !== 'object' || Array.isArray(b)) throw Error(); } catch { return json({error: 'הבקשה אינה תקינה או גדולה מדי.'}, 400); }

  if (path === '/api/edu-power/sources/create') {
    if (!['link', 'manual', 'api', 'other', 'survey', 'bill', 'maintenance', 'fuel'].includes(b.kind)) return json({error: 'סוג מקור לא תקין.'}, 400);
    const bad = validateMeta(b); if (bad) return json({error: bad}, 400);
    if (b.url && !/^https?:\/\/[^\s]{3,1000}$/i.test(b.url)) return json({error: 'כתובת הקישור אינה תקינה.'}, 400);
    if (['link', 'api'].includes(b.kind) && !b.url) return json({error: 'יש להזין כתובת.'}, 400);
    const id = random(16), msg = {link: 'הקישור נשמר. המערכת אינה קוראת אתרים חיצוניים באופן אוטומטי; יש להזין ידנית את הנתונים מהאתר.', api: 'נשמר כמקור עתידי. חיבור API חי טרם הוקם, ולכן לא נשלפים ממנו נתונים.', manual: 'מקור להזנה ידנית. הנתונים נקלטים מכרטיסי המוסדות.'}[b.kind] || 'המקור נשמר ללא קובץ. יש להזין ידנית את הנתונים.';
    await DB.batch([DB.prepare('INSERT INTO edupwr_sources (id,name,provider,kind,trusted,produced_on,uploaded_at,updated_at,uploaded_by,status,status_message,url,note,report) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, b.name.trim(), (b.provider || '').trim(), b.kind, b.trusted ? 1 : 0, b.produced_on || '', now, now, actor, b.kind === 'api' ? 'not_connected' : b.kind === 'manual' ? 'processed' : 'manual_only', msg, b.url || '', (b.note || '').trim(), JSON.stringify({message: msg})), audit('create', 'source', id, b.name)]);
    return json({ok: true, id}, 201);
  }
  if (path === '/api/edu-power/sources/update') {
    const s = await DB.prepare('SELECT * FROM edupwr_sources WHERE id=?').bind(String(b.id || '')).first(); if (!s) return json({error: 'המקור לא נמצא.'}, 404);
    const bad = validateMeta({...b, kind: s.kind}); if (bad) return json({error: bad}, 400);
    if (b.url && !/^https?:\/\/[^\s]{3,1000}$/i.test(b.url)) return json({error: 'כתובת הקישור אינה תקינה.'}, 400);
    await DB.batch([DB.prepare('UPDATE edupwr_sources SET name=?,provider=?,produced_on=?,note=?,trusted=?,url=?,updated_at=?,version=version+1 WHERE id=?').bind(b.name.trim(), (b.provider || '').trim(), b.produced_on || '', (b.note || '').trim(), b.trusted ? 1 : 0, b.url || s.url, now, s.id), audit('update', 'source', s.id, b.name)]);
    return json({ok: true});
  }
  if (path === '/api/edu-power/sources/revert') {
    const s = await DB.prepare('SELECT * FROM edupwr_sources WHERE id=?').bind(String(b.id || '')).first(); if (!s) return json({error: 'המקור לא נמצא.'}, 404);
    if (!str(b.note || '', 500)) return json({error: 'הערה ארוכה מדי.'}, 400);
    const touched = (await DB.prepare("SELECT DISTINCT institution_id FROM edupwr_observations WHERE source_id=? AND status='accepted'").bind(s.id).all()).results.map(r => r.institution_id);
    await DB.batch([DB.prepare("UPDATE edupwr_observations SET status='reverted',reason=?,decided_at=?,decided_by=? WHERE source_id=? AND status IN ('accepted','pending','invalid')").bind('קליטת המקור בוטלה' + (b.note ? ': ' + b.note : ''), now, actor, s.id),
      DB.prepare("UPDATE edupwr_sources SET status='reverted',status_message=?,updated_at=?,version=version+1 WHERE id=?").bind('הקליטה בוטלה. הנתונים נשמרו בהיסטוריה ואינם משפיעים על הסיווג.', now, s.id), audit('revert', 'source', s.id, b.note || '')]);
    return json({ok: true, institutions: touched.length});
  }
  if (path === '/api/edu-power/observations/decide') {
    const ids = Array.isArray(b.ids) ? b.ids.filter(x => typeof x === 'string').slice(0, 2000) : [];
    if (!ids.length || !['accept', 'accept_replace', 'reject', 'assign'].includes(b.action) || !str(b.note || '', 500)) return json({error: 'בקשה לא תקינה.'}, 400);
    if (b.action === 'assign' && !baseIds.has(String(b.institution_id || ''))) return json({error: 'יש לבחור מוסד מהמאגר.'}, 400);
    const rows = [];
    for (let i = 0; i < ids.length; i += 200) { const part = ids.slice(i, i + 200); rows.push(...(await DB.prepare(`SELECT * FROM edupwr_observations WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all()).results); }
    const st = [], errors = [];
    for (const o of rows) {
      if (b.action === 'assign') { if (!['pending', 'invalid'].includes(o.status)) continue; st.push(DB.prepare('UPDATE edupwr_observations SET institution_id=?,match_method=?,match_certain=1,reason=? WHERE id=?').bind(b.institution_id, 'manual', 'שויך ידנית למוסד', o.id)); continue; }
      if (o.status !== 'pending') { errors.push('רק רשומות שממתינות לאישור ניתנות להכרעה.'); continue; }
      if (b.action === 'reject') { st.push(DB.prepare("UPDATE edupwr_observations SET status='rejected',reason=?,decided_at=?,decided_by=? WHERE id=?").bind(b.note || 'נדחה בבדיקה ידנית', now, actor, o.id)); continue; }
      if (!o.institution_id) { errors.push(`"${o.raw_name || o.raw_code}": יש לשייך למוסד לפני אישור.`); continue; }
      if (!M.parseValue(o.field, o.value).ok) { errors.push('ערך לא תקין אינו ניתן לאישור.'); continue; }
      st.push(DB.prepare("UPDATE edupwr_observations SET status='accepted',reason=?,decided_at=?,decided_by=? WHERE id=?").bind(b.note || 'אושר בבדיקה ידנית', now, actor, o.id));
      if (b.action === 'accept_replace') st.push(DB.prepare("UPDATE edupwr_observations SET status='superseded',reason=?,decided_at=?,decided_by=? WHERE institution_id=? AND field=? AND status='accepted' AND value<>? AND id<>?").bind('הוחלף בערך שאושר ממקור אחר', now, actor, o.institution_id, o.field, o.value, o.id));
    }
    if (st.length) await DB.batch([...st, audit(b.action, 'observations', ids.slice(0, 5).join(','), `${st.length} רשומות · ${b.note || ''}`)]);
    return json({ok: true, changed: st.length, errors: [...new Set(errors)].slice(0, 10)});
  }
  if (path === '/api/edu-power/manual') {
    const inst = String(b.institution_id || ''); if (!baseIds.has(inst)) return json({error: 'מוסד לא מוכר.'}, 400);
    if (!b.values || typeof b.values !== 'object' || Array.isArray(b.values)) return json({error: 'לא הוזנו ערכים.'}, 400);
    if (!isDate(b.observed_on || '') || !['actual', 'estimate', 'forecast', 'reported'].includes(b.basis || 'reported') || !str(b.note || '', 500)) return json({error: 'תאריך, בסיס הנתון או ההערה אינם תקינים.'}, 400);
    const entries = Object.entries(b.values).slice(0, 80), errs = [], parsed = [];
    for (const [k, v] of entries) {
      if (!M.fieldMap[k]) { errs.push('שדה לא מוכר: ' + k); continue; }
      if (v === null || v === '') { parsed.push([k, null]); continue; }
      const p = M.parseValue(k, v); if (!p.ok) errs.push(M.fieldMap[k].label + ': ' + p.reason); else parsed.push([k, p.value]);
    }
    if (errs.length) return json({error: errs.join(' · ')}, 400);
    let sourceId = String(b.source_id || '');
    const st = [];
    if (sourceId) { if (!await DB.prepare("SELECT id FROM edupwr_sources WHERE id=? AND status NOT IN ('reverted','replaced')").bind(sourceId).first()) return json({error: 'מקור המידע לא נמצא.'}, 400); }
    else { sourceId = random(16); st.push(DB.prepare('INSERT INTO edupwr_sources (id,name,provider,kind,trusted,produced_on,uploaded_at,updated_at,uploaded_by,status,status_message,note,report) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(sourceId, 'הזנה ידנית · ' + (base.find(x => x.id === inst)?.name || inst), 'מנהל המערכת', 'manual', 1, b.observed_on || '', now, now, actor, 'processed', 'הזנה ידנית מכרטיס המוסד', (b.note || '').trim(), '{}')); }
    const rows = [];
    for (const [k, v] of parsed) {
      st.push(DB.prepare("UPDATE edupwr_observations SET status='superseded',reason=?,decided_at=?,decided_by=? WHERE institution_id=? AND field=? AND status='accepted'" + (v === null ? '' : ' AND value<>?')).bind(...['עודכן ידנית', now, actor, inst, k, ...(v === null ? [] : [v])]));
      if (v !== null) rows.push({id: random(12), source_id: sourceId, row_ref: 'manual', institution_id: inst, raw_name: '', raw_town: '', raw_code: inst, match_method: 'manual', match_certain: 1, candidates: '[]', field: k, value: v, basis: b.basis || 'reported', observed_on: b.observed_on || '', status: 'accepted', reason: (b.note || 'הזנה ידנית').slice(0, 500), created_at: now, decided_at: now, decided_by: actor});
    }
    st.push(...insertObservations(DB, rows), audit('manual', 'institution', inst, parsed.map(([k, v]) => M.fieldMap[k].label + '=' + (v ?? 'נמחק')).join(', ')));
    await DB.batch(st);
    return json({ok: true, saved: parsed.length});
  }
  if (path === '/api/edu-power/projects/open') {
    const inst = String(b.institution_id || ''), b0 = base.find(x => x.id === inst); if (!b0) return json({error: 'מוסד לא מוכר.'}, 400);
    if (!str(b.owner || '', 120)) return json({error: 'שם האחראי ארוך מדי.'}, 400);
    const existing = await DB.prepare('SELECT id FROM edupwr_projects WHERE institution_id=?').bind(inst).first();
    if (existing) return json({error: 'כבר קיים פרויקט חיבור למוסד הזה. ממשיכים בתיק הקיים.', id: existing.id}, 409);
    const id = random(16), payload = {tasks: M.newPlan(), history: [{at: now, by: actor, text: 'נפתח פרויקט חיבור לרשת. תוכנית העבודה הראשונית נוצרה אוטומטית.'}]};
    const r = await DB.prepare('INSERT INTO edupwr_projects (id,institution_id,title,owner,status,payload,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(institution_id) DO NOTHING').bind(id, inst, 'חיבור לרשת החשמל · ' + b0.name, (b.owner || '').trim(), 'active', JSON.stringify(payload), now, now).run();
    if (!r.meta.changes) return json({error: 'כבר קיים פרויקט חיבור למוסד הזה.'}, 409);
    await audit('open', 'project', id, b0.name + ' (' + inst + ')').run();
    return json({ok: true, id}, 201);
  }
  if (path === '/api/edu-power/projects/update') {
    const p = await DB.prepare('SELECT * FROM edupwr_projects WHERE id=?').bind(String(b.id || '')).first(); if (!p) return json({error: 'הפרויקט לא נמצא.'}, 404);
    if (!Number.isInteger(b.version) || b.version !== p.version) return json({error: 'הפרויקט עודכן במסך אחר. יש לרענן לפני שמירה.'}, 409);
    const payload = safeJson(p.payload, {tasks: [], history: []}); let text = '', title = p.title, owner = p.owner, status = p.status;
    if (b.kind === 'task') {
      const t = payload.tasks.find(x => x.id === b.task?.id), n = b.task || {};
      if (!t) return json({error: 'המשימה לא נמצאה.'}, 404);
      if (!Object.hasOwn(M.taskStates, n.state) || !str(n.owner || '', 120) || !isDate(n.start || '') || !isDate(n.due || '') || !str(n.docs || '', 1000) || !str(n.note || '', 1500) || !(n.budget === '' || n.budget === undefined || (Number.isFinite(+n.budget) && +n.budget >= 0))) return json({error: 'פרטי המשימה אינם תקינים.'}, 400);
      if (n.start && n.due && n.due < n.start) return json({error: 'תאריך היעד מוקדם מתאריך ההתחלה.'}, 400);
      const deps = Array.isArray(n.depends_on) ? n.depends_on.filter(d => payload.tasks.some(x => x.id === d) && d !== t.id).slice(0, 10) : t.depends_on;
      if (n.state === 'done') { const open = deps.map(d => payload.tasks.find(x => x.id === d)).filter(d => d && !['done', 'na'].includes(d.state)); if (open.length) return json({error: 'לא ניתן לסמן כבוצע לפני שהושלמו המשימות שהיא תלויה בהן: ' + open.map(d => d.title).join(', ')}, 409); }
      if (['blocked', 'na'].includes(n.state) && !String(n.note || '').trim()) return json({error: 'יש לתעד סיבה בהערות לפני סימון חסום או לא רלוונטי.'}, 400);
      Object.assign(t, {owner: (n.owner || '').trim(), start: n.start || '', due: n.due || '', state: n.state, depends_on: deps, docs: (n.docs || '').trim(), budget: n.budget === undefined ? '' : String(n.budget), note: (n.note || '').trim(), updatedAt: now});
      text = 'משימה "' + t.title + '": ' + M.taskStates[t.state];
    } else if (b.kind === 'meta') {
      if (!str(b.title, 160, true) || !str(b.owner || '', 120) || !Object.hasOwn(M.projectStatuses, b.status)) return json({error: 'פרטי הפרויקט אינם תקינים.'}, 400);
      if (b.status === 'completed' && M.planProgress({payload}).done < M.planProgress({payload}).total) return json({error: 'לסגירת הפרויקט יש להשלים את כל המשימות או לסמן אותן כלא רלוונטיות.'}, 400);
      title = b.title.trim(); owner = (b.owner || '').trim(); status = b.status; text = 'עודכנו פרטי הפרויקט · ' + M.projectStatuses[status];
    } else return json({error: 'סוג עדכון לא מוכר.'}, 400);
    payload.history = [{at: now, by: actor, text}, ...(payload.history || [])].slice(0, 200);
    const r = await DB.prepare('UPDATE edupwr_projects SET title=?,owner=?,status=?,payload=?,updated_at=?,version=version+1 WHERE id=? AND version=?').bind(title, owner, status, JSON.stringify(payload), now, p.id, b.version).run();
    if (!r.meta.changes) return json({error: 'הפרויקט עודכן במקביל. יש לרענן.'}, 409);
    await audit('update', 'project', p.id, text).run();
    return json({ok: true});
  }
  if (path === '/api/edu-power/barriers/save') {
    const v = b;
    if (!str(v.title, 200, true) || !Object.hasOwn(M.barrierTypes, v.category) || !Object.hasOwn(M.severities, v.severity) || !Object.hasOwn(M.barrierStates, v.status || 'open') || !isDate(v.opened_on || '') || !isDate(v.target_on || '')) return json({error: 'יש להזין כותרת, סוג, חומרה ותאריכים תקינים.'}, 400);
    for (const k of ['description', 'responsible', 'actions', 'impact_schedule', 'impact_budget']) if (!str(v[k] || '', k === 'responsible' ? 160 : 2000)) return json({error: 'אחד השדות ארוך מדי.'}, 400);
    const inst = Array.isArray(v.institutions) ? [...new Set(v.institutions.map(String))].filter(x => baseIds.has(x)).slice(0, 205) : [];
    const values = [v.title.trim(), v.category, (v.description || '').trim(), JSON.stringify(inst), (v.responsible || '').trim(), v.severity, v.opened_on || '', v.target_on || '', (v.actions || '').trim(), v.status || 'open', (v.impact_schedule || '').trim(), (v.impact_budget || '').trim()];
    if (v.id) {
      const r = await DB.prepare('UPDATE edupwr_barriers SET title=?,category=?,description=?,institutions=?,responsible=?,severity=?,opened_on=?,target_on=?,actions=?,status=?,impact_schedule=?,impact_budget=?,updated_at=?,version=version+1 WHERE id=? AND version=?').bind(...values, now, String(v.id), Number(v.version)).run();
      if (!r.meta.changes) return json({error: 'החסם עודכן במקביל או לא נמצא. יש לרענן.'}, 409);
      await audit('update', 'barrier', v.id, v.title).run(); return json({ok: true, id: v.id});
    }
    const id = random(16);
    await DB.batch([DB.prepare('INSERT INTO edupwr_barriers (title,category,description,institutions,responsible,severity,opened_on,target_on,actions,status,impact_schedule,impact_budget,created_at,updated_at,id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...values, now, now, id), audit('create', 'barrier', id, v.title)]);
    return json({ok: true, id}, 201);
  }
  if (path === '/api/edu-power/settings') {
    const w = b.weights || {}, out = {};
    if (M.criteria.some(([k]) => !(Number.isFinite(+w[k]) && +w[k] >= 0 && +w[k] <= 100)) || M.criteria.reduce((n, [k]) => n + +w[k], 0) <= 0) return json({error: 'משקלים חייבים להיות מספרים בין 0 ל־100, ולפחות אחד חיובי.'}, 400);
    out.weights = Object.fromEntries(M.criteria.map(([k]) => [k, +w[k]]));
    for (const k of ['grid_tariff', 'kwh_per_liter']) { const n = b[k]; if (n === null || n === '' || n === undefined) out[k] = null; else if (Number.isFinite(+n) && +n > 0 && +n < 1000) out[k] = +n; else return json({error: 'ערך הנחה לא תקין.'}, 400); }
    const sc = b.scenarios || M.defaults.scenarios; out.scenarios = {};
    for (const k of ['conservative', 'base', 'optimistic']) { const s = sc[k] || {}; if (!(+s.savings > 0 && +s.savings <= 3 && +s.investment > 0 && +s.investment <= 3)) return json({error: 'מקדמי התרחישים אינם תקינים.'}, 400); out.scenarios[k] = {savings: +s.savings, investment: +s.investment}; }
    await DB.batch([...Object.entries(out).map(([k, v]) => DB.prepare('INSERT INTO edupwr_settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at').bind(k, JSON.stringify(v), now)), audit('settings', 'settings', 'module', JSON.stringify(out))]);
    return json({ok: true, settings: out});
  }
  return json({error: 'הנתיב לא נמצא.'}, 404);
}

function safeJson(s, fallback) { try { return JSON.parse(s); } catch { return fallback; } }
function validateMeta(m) {
  if (!str(m.name, 200, true)) return 'יש להזין שם למקור (עד 200 תווים).';
  if (!Object.hasOwn(X.KINDS, m.kind)) return 'סוג מקור לא תקין.';
  if (!str(m.provider || '', 160) || !str(m.note || '', 1000)) return 'שם הגוף או ההערה ארוכים מדי.';
  if (!isDate(m.produced_on || '')) return 'תאריך הפקת המידע אינו תקין.';
  return '';
}
function insertObservations(DB, rows) {
  const out = [];
  for (let i = 0; i < rows.length; i += 40) {
    const part = rows.slice(i, i + 40);
    out.push(DB.prepare(`INSERT INTO edupwr_observations (${OBS_COLS.join(',')}) VALUES ${part.map(() => '(' + OBS_COLS.map(() => '?').join(',') + ')').join(',')}`).bind(...part.flatMap(r => OBS_COLS.map(c => c === 'match_certain' ? (r[c] ? 1 : 0) : r[c] ?? (['decided_at', 'created_at'].includes(c) ? 0 : '')))));
  }
  return out;
}
async function categoriesNow(DB, ids) {
  if (!ids.length) return {};
  const obs = (await DB.prepare("SELECT institution_id,field,value,basis,observed_on,source_id,created_at,status FROM edupwr_observations WHERE status='accepted'").all()).results;
  const facts = M.factsFor(obs), out = {};
  for (const id of ids) out[id] = M.classify(facts.get(id) || {}).key;
  return out;
}
/** Applies the intake rules to candidate observations. Clear values from an approved source
    are accepted; uncertain matches, contradictions and unknown values wait for the administrator. */
async function decide(DB, candidates, {trusted, sourceId, now, actor, random, ignoreSource}) {
  const current = (await DB.prepare("SELECT o.institution_id,o.field,o.value,o.source_id,o.basis,o.observed_on,o.created_at,o.status,s.name source_name FROM edupwr_observations o LEFT JOIN edupwr_sources s ON s.id=o.source_id WHERE o.status='accepted'").all()).results.filter(o => o.source_id !== ignoreSource);
  const facts = M.factsFor(current), before = {};
  const key = (i, f) => i + '|' + f, existing = new Map(current.map(o => [key(o.institution_id, o.field), o]));
  const inFile = new Map(); for (const c of candidates) if (c.institution_id && c.valid) { const k = key(c.institution_id, c.field); (inFile.get(k) || inFile.set(k, new Set()).get(k)).add(c.value); }
  const summary = {values: candidates.length, accepted: 0, pending: 0, invalid: 0, newValues: 0, duplicates: 0, conflicts: 0, unmatchedValues: 0, statusChanges: 0}, rows = [], touched = new Set();
  for (const c of candidates) {
    let status = 'pending', reason = '';
    const k = key(c.institution_id, c.field), have = existing.get(k), internal = (inFile.get(k)?.size || 0) > 1;
    if (!c.valid) { status = 'invalid'; reason = c.invalid_reason; summary.invalid++; }
    else if (!c.institution_id) { reason = c.match_note || 'לא נמצאה התאמה למוסד'; summary.unmatchedValues++; }
    else if (!c.match_certain) reason = 'התאמה לא ודאית: ' + (c.match_note || c.match_method);
    else if (internal) { reason = 'בקובץ עצמו מופיעים ערכים שונים לאותו מוסד ושדה'; summary.conflicts++; }
    else if (have && have.value !== c.value) { reason = `סותר ערך קיים "${M.display(c.field, have.value)}" ממקור "${have.source_name || have.source_id}"`; summary.conflicts++; }
    else if (!trusted) reason = 'המקור לא סומן כמקור מאושר, ולכן כל נתון דורש אישור';
    else { status = 'accepted'; reason = have ? 'תואם לערך קיים (אימות נוסף)' : 'נקלט אוטומטית ממקור מאושר'; }
    if (status === 'accepted') { summary.accepted++; touched.add(c.institution_id); if (have) summary.duplicates++; else summary.newValues++; }
    if (status === 'pending') summary.pending++;
    if (c.institution_id && !(c.institution_id in before)) before[c.institution_id] = M.classify(facts.get(c.institution_id) || {}).key;
    rows.push({id: random(12), source_id: sourceId, row_ref: c.row_ref, institution_id: c.institution_id || '', raw_name: c.raw_name, raw_town: c.raw_town, raw_code: c.raw_code, match_method: c.match_method, match_certain: c.match_certain, candidates: JSON.stringify(c.candidates || []), field: c.field, value: c.value, basis: c.basis, observed_on: c.observed_on, status, reason: reason.slice(0, 500), created_at: now, decided_at: status === 'accepted' ? now : 0, decided_by: status === 'accepted' ? 'כללי קליטה אוטומטיים' : ''});
  }
  return {rows, summary, before, touched: [...touched], supersede: []};
}

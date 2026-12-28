// API of the general projects module (tab 21). Separate pmo_* tables.
// Reads: any signed-in user, but guests do not receive documents, notes, budgets or history.
// Writes and file downloads: administrator only.
import '../web/portfolio-model.js';

const M = globalThis.NMPortfolio;
const NOT_READY = 'מסד הנתונים של המודול טרם הוקם בשרת. הנתונים אינם נשמרים עד להשלמת ההקמה.';
const isDate = v => v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v);
const has = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
class Bad extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
const text = (v, max, label, required = false) => {
  const s = typeof v === 'string' ? v.trim() : v === undefined || v === null ? '' : NaN;
  if (typeof s !== 'string') throw new Bad(label + ': ערך לא תקין.');
  if (required && !s) throw new Bad('יש להזין ' + label + '.');
  if (s.length > max) throw new Bad(`${label}: עד ${max} תווים.`);
  return s;
};
const date = (v, label) => { const s = v ?? ''; if (!isDate(s)) throw new Bad(label + ': תאריך לא תקין.'); return s; };
const pick = (v, options, label) => { if (!has(options, v)) throw new Bad(label + ': בחירה לא תקינה.'); return v; };
const money = (v, label) => { if (v === '' || v === null || v === undefined) return null; const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 1e11) throw new Bad(label + ': יש להזין סכום חיובי.'); return Math.round(n); };
async function readBytes(request, limit) {
  const reader = request.body?.getReader(); if (!reader) return new Uint8Array();
  const chunks = []; let size = 0;
  for (;;) { const {done, value} = await reader.read(); if (done) break; size += value.length; if (size > limit) { await reader.cancel(); throw new Bad('הקובץ או הבקשה גדולים מדי.', 413); } chunks.push(value); }
  const out = new Uint8Array(size); let p = 0; for (const c of chunks) { out.set(c, p); p += c.length; } return out;
}
const INLINE = {pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp'};

export async function portfolioApi(request, env, auth, {json, random}) {
  if (!auth) return json({error: 'יש להתחבר מחדש.'}, 401);
  const url = new URL(request.url), route = url.pathname.replace(/\/+$/, '').slice('/api/portfolio'.length), DB = env.DB, now = Math.floor(Date.now() / 1000);
  const admin = auth.role === 'admin', actor = admin ? auth.record.email || 'מנהל המערכת' : '';
  try { await DB.prepare('SELECT id FROM pmo_topics LIMIT 1').all(); }
  catch { return json({error: NOT_READY, code: 'module_db_missing'}, 503); }
  const rows = async sql => (await DB.prepare(sql).all()).results;
  const one = (table, id) => DB.prepare(`SELECT * FROM ${table} WHERE id=?`).bind(String(id || '')).first();
  const project = async id => { const p = await one('pmo_projects', id); if (!p) throw new Bad('הפרויקט לא נמצא.', 404); return p; };
  const child = async (table, id) => { const r = await one(table, id); if (!r) throw new Bad('הרשומה לא נמצאה. יש לרענן.', 404); return r; };
  const log = (id, line) => DB.prepare('INSERT INTO pmo_history (id,project_id,at,actor,text) VALUES (?,?,?,?,?)').bind(random(12), id, now, actor, line.slice(0, 1000));
  // Work on a project's content counts as an update of the project.
  const touch = id => DB.prepare('UPDATE pmo_projects SET updated_at=? WHERE id=?').bind(now, id);

  try {
    if (request.method === 'GET') {
      if (route === '/state') {
        const [topics, projects, milestones, risks] = await Promise.all([rows('SELECT * FROM pmo_topics ORDER BY position,name'), rows('SELECT * FROM pmo_projects ORDER BY updated_at DESC'), rows('SELECT * FROM pmo_milestones'), rows('SELECT * FROM pmo_risks ORDER BY created_at DESC')]);
        if (!admin) {
          const visible = projects.filter(p => !p.archived).map(p => ({...p, budget: null, spent: null, funding: ''})), ids = new Set(visible.map(p => p.id)), mine = r => ids.has(r.project_id);
          return json({role: auth.role, topics, projects: visible, milestones: milestones.filter(mine), risks: risks.filter(mine), documents: [], notes: [], history: [], storage: null});
        }
        const [documents, notes, history] = await Promise.all([rows('SELECT * FROM pmo_documents ORDER BY created_at DESC'), rows('SELECT * FROM pmo_notes ORDER BY pinned DESC,created_at DESC'), rows('SELECT * FROM pmo_history ORDER BY at DESC LIMIT 5000')]);
        return json({role: auth.role, topics, projects, milestones, risks, documents, notes, history, storage: {used: documents.reduce((n, d) => n + d.file_size, 0), total: M.LIMITS.total}});
      }
      if (route === '/file') {
        if (!admin) throw new Bad('מסמכי הפרויקטים זמינים למנהל המערכת בלבד.', 403);
        const d = await one('pmo_documents', url.searchParams.get('id')), f = d && await DB.prepare('SELECT content FROM pmo_files WHERE document_id=?').bind(d.id).first();
        if (!f) throw new Bad('המסמך לא נמצא.', 404);
        const type = url.searchParams.get('view') === '1' && INLINE[M.extension(d.file_name)];
        const headers = {'Content-Type': type || 'application/octet-stream', 'Content-Disposition': (type ? 'inline' : 'attachment') + "; filename=\"document." + M.extension(d.file_name) + "\"; filename*=UTF-8''" + encodeURIComponent(d.file_name).replace(/'/g, '%27'), 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store, private'};
        // The browser's PDF viewer does not open under a sandbox policy.
        if (type !== 'application/pdf') headers['Content-Security-Policy'] = "default-src 'none'; sandbox";
        return new Response(new Uint8Array(f.content), {headers});
      }
      throw new Bad('הנתיב לא נמצא.', 404);
    }
    if (request.method !== 'POST') return json({error: 'Method not allowed'}, 405);
    if (!admin) throw new Bad('עדכון פרויקטים זמין למנהל המערכת בלבד.', 403);

    if (route === '/documents/upload') {
      let meta; try { meta = JSON.parse(url.searchParams.get('meta')); if (!meta || typeof meta !== 'object') throw 0; } catch { throw new Bad('פרטי המסמך חסרים.'); }
      const p = await project(meta.project_id), name = text(meta.file_name, 200, 'שם הקובץ', true), kind = pick(meta.kind, M.DOC_KINDS, 'סוג המסמך'), title = text(meta.title, 200, 'שם המסמך') || name;
      const bytes = await readBytes(request, M.LIMITS.file), check = M.checkFile(name, bytes);
      if (!check.ok) throw new Bad(check.reason, 415);
      const used = Number((await DB.prepare('SELECT COALESCE(SUM(file_size),0) AS n FROM pmo_documents').first()).n);
      if (used + bytes.length > M.LIMITS.total) throw new Bad('שטח האחסון של המסמכים מלא. אפשר למחוק מסמכים ישנים או להוסיף את המסמך כקישור.', 413);
      const id = random(16);
      await DB.batch([DB.prepare('INSERT INTO pmo_documents (id,project_id,title,kind,file_name,file_size,created_at,created_by) VALUES (?,?,?,?,?,?,?,?)').bind(id, p.id, title, kind, name, bytes.length, now, actor),
        DB.prepare('INSERT INTO pmo_files (document_id,content) VALUES (?,?)').bind(id, bytes), log(p.id, `צורף מסמך: ${title}`), touch(p.id)]);
      return json({ok: true, id}, 201);
    }

    let b; try { b = JSON.parse(new TextDecoder().decode(await readBytes(request, 64 * 1024))); if (!b || typeof b !== 'object' || Array.isArray(b)) throw 0; } catch (e) { if (e instanceof Bad) throw e; throw new Bad('הבקשה אינה תקינה.'); }

    if (route === '/topics/save') {
      const name = text(b.name, 60, 'שם הנושא', true); if (!M.ICONS.includes(b.icon)) throw new Bad('יש לבחור סמל.');
      if ((await rows('SELECT id,name FROM pmo_topics')).some(t => t.name === name && t.id !== b.id)) throw new Bad('כבר קיים נושא בשם הזה.', 409);
      if (b.id) { const r = await DB.prepare('UPDATE pmo_topics SET name=?,icon=? WHERE id=?').bind(name, b.icon, String(b.id)).run(); if (!r.meta.changes) throw new Bad('הנושא לא נמצא.', 404); return json({ok: true, id: b.id}); }
      const id = random(8), last = await DB.prepare('SELECT COALESCE(MAX(position),0) AS n FROM pmo_topics').first();
      await DB.prepare('INSERT INTO pmo_topics (id,name,icon,position) VALUES (?,?,?,?)').bind(id, name, b.icon, Number(last.n) + 1).run();
      return json({ok: true, id}, 201);
    }
    if (route === '/topics/archive') {
      const t = await child('pmo_topics', b.id);
      if (b.archived && Number((await DB.prepare('SELECT COUNT(*) AS n FROM pmo_projects WHERE topic_id=? AND archived=0').bind(t.id).first()).n)) throw new Bad('יש בנושא פרויקטים. לפני הסתרת הנושא יש להעביר אותם לנושא אחר או לארכיון.', 409);
      await DB.prepare('UPDATE pmo_topics SET archived=? WHERE id=?').bind(b.archived ? 1 : 0, t.id).run();
      return json({ok: true});
    }
    if (route === '/projects/save') {
      const topic = await one('pmo_topics', b.topic_id); if (!topic) throw new Bad('יש לבחור נושא.');
      const v = {topic_id: topic.id, name: text(b.name, 160, 'שם הפרויקט', true), description: text(b.description, 3000, 'תיאור ומטרה'), location: text(b.location, 200, 'מיקום'), owner: text(b.owner, 120, 'מנהל הפרויקט'), partner: text(b.partner, 200, 'קבלן או ספק'),
        status: pick(b.status ?? 'active', M.STATUSES, 'מצב'), priority: pick(b.priority ?? 'normal', M.PRIORITIES, 'עדיפות'), start_on: date(b.start_on, 'תאריך התחלה'), target: date(b.target, 'תאריך יעד'), budget: money(b.budget, 'תקציב מאושר'), spent: money(b.spent, 'בוצע בפועל'), funding: text(b.funding, 200, 'מקור מימון')};
      if (v.start_on && v.target && v.target < v.start_on) throw new Bad('תאריך היעד מוקדם מתאריך ההתחלה.');
      const keys = Object.keys(v);
      if (b.id) {
        const p = await project(b.id), changed = keys.filter(k => (p[k] ?? null) !== v[k]);
        if (!changed.length) return json({ok: true, id: p.id});
        const r = await DB.prepare(`UPDATE pmo_projects SET ${keys.map(k => k + '=?').join(',')},updated_at=?,version=version+1 WHERE id=? AND version=?`).bind(...keys.map(k => v[k]), now, p.id, Number(b.version)).run();
        if (!r.meta.changes) throw new Bad('הפרויקט עודכן במסך אחר. יש לרענן לפני שמירה.', 409);
        const names = {topic_id: 'נושא', name: 'שם', description: 'תיאור', location: 'מיקום', owner: 'מנהל', partner: 'קבלן', status: 'מצב', priority: 'עדיפות', start_on: 'התחלה', target: 'יעד', budget: 'תקציב', spent: 'בוצע בפועל', funding: 'מימון'};
        const show = (k, x) => k === 'status' ? M.STATUSES[x] : k === 'priority' ? M.PRIORITIES[x] : x === null || x === '' ? 'ריק' : String(x);
        await log(p.id, 'עודכנו פרטים: ' + changed.map(k => ['topic_id', 'description'].includes(k) ? names[k] : `${names[k]} (${show(k, p[k] ?? null)} ← ${show(k, v[k])})`).join(', ')).run();
        return json({ok: true, id: p.id});
      }
      const id = random(16), stage = pick(b.stage ?? 'idea', M.stageLabel, 'שלב'), titles = b.template ? M.TEMPLATES[topic.id] || M.TEMPLATES.general : [];
      await DB.batch([DB.prepare(`INSERT INTO pmo_projects (${keys.join(',')},stage,finished_on,created_at,updated_at,id) VALUES (${keys.map(() => '?').join(',')},?,?,?,?,?)`).bind(...keys.map(k => v[k]), stage, stage === 'done' ? M.today() : '', now, now, id),
        ...titles.map((t, i) => DB.prepare('INSERT INTO pmo_milestones (id,project_id,title,position,created_at) VALUES (?,?,?,?,?)').bind(random(12), id, t, i + 1, now)),
        log(id, 'הפרויקט נפתח בשלב ' + M.stageLabel[stage])]);
      return json({ok: true, id}, 201);
    }
    // "Where it stands": stage, current situation and next step, saved together.
    if (route === '/projects/progress') {
      const p = await project(b.id), stage = pick(b.stage ?? p.stage, M.stageLabel, 'שלב'), situation = text(b.situation ?? p.situation, 1500, 'מצב נוכחי'), next = text(b.next_step ?? p.next_step, 500, 'הצעד הבא');
      const lines = [stage !== p.stage && `שלב: ${M.stageLabel[p.stage]} ← ${M.stageLabel[stage]}`, situation !== p.situation && 'מצב נוכחי: ' + (situation || 'נמחק'), next !== p.next_step && 'הצעד הבא: ' + (next || 'נמחק')].filter(Boolean);
      if (!lines.length) return json({ok: true});
      const r = await DB.prepare('UPDATE pmo_projects SET stage=?,situation=?,next_step=?,finished_on=?,updated_at=?,version=version+1 WHERE id=? AND version=?').bind(stage, situation, next, stage === 'done' ? p.finished_on || M.today() : '', now, p.id, Number(b.version)).run();
      if (!r.meta.changes) throw new Bad('הפרויקט עודכן במסך אחר. יש לרענן לפני שמירה.', 409);
      await DB.batch(lines.map(l => log(p.id, l)));
      return json({ok: true});
    }
    if (route === '/projects/archive') {
      const p = await project(b.id);
      await DB.batch([DB.prepare('UPDATE pmo_projects SET archived=?,updated_at=?,version=version+1 WHERE id=?').bind(b.archived ? 1 : 0, now, p.id), log(p.id, b.archived ? 'הפרויקט הועבר לארכיון' : 'הפרויקט שוחזר מהארכיון')]);
      return json({ok: true});
    }
    if (route === '/milestones/save') {
      const m = b.id ? await child('pmo_milestones', b.id) : null, p = await project(m?.project_id || b.project_id);
      const v = {title: text(b.title ?? m?.title, 200, 'שם אבן הדרך', true), owner: text(b.owner ?? m?.owner, 120, 'אחראי'), due: date(b.due ?? m?.due, 'תאריך יעד'), state: pick(b.state ?? m?.state ?? 'open', M.TASK_STATES, 'מצב')};
      const done = v.state === 'done' ? m?.done_on || M.today() : '';
      if (m) await DB.batch([DB.prepare('UPDATE pmo_milestones SET title=?,owner=?,due=?,state=?,done_on=? WHERE id=?').bind(v.title, v.owner, v.due, v.state, done, m.id), log(p.id, `אבן דרך "${v.title}": ${M.TASK_STATES[v.state]}${v.due ? ', יעד ' + v.due : ''}`), touch(p.id)]);
      else {
        const last = await DB.prepare('SELECT COALESCE(MAX(position),0) AS n FROM pmo_milestones WHERE project_id=?').bind(p.id).first();
        await DB.batch([DB.prepare('INSERT INTO pmo_milestones (id,project_id,title,owner,due,state,done_on,position,created_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(random(12), p.id, v.title, v.owner, v.due, v.state, done, Number(last.n) + 1, now), log(p.id, `נוספה אבן דרך: ${v.title}`), touch(p.id)]);
      }
      return json({ok: true});
    }
    if (route === '/documents/link') {
      const p = await project(b.project_id), title = text(b.title, 200, 'שם המסמך', true), kind = pick(b.kind, M.DOC_KINDS, 'סוג המסמך'), link = text(b.url, 1000, 'קישור', true);
      if (!/^https?:\/\/[^\s]+$/i.test(link) || !URL.canParse(link)) throw new Bad('הקישור צריך להתחיל ב־https://');
      const id = random(16);
      await DB.batch([DB.prepare('INSERT INTO pmo_documents (id,project_id,title,kind,url,created_at,created_by) VALUES (?,?,?,?,?,?,?)').bind(id, p.id, title, kind, link, now, actor), log(p.id, `נוסף קישור למסמך: ${title}`), touch(p.id)]);
      return json({ok: true, id}, 201);
    }
    if (route === '/notes/save') {
      if (b.id) { const n = await child('pmo_notes', b.id); await DB.prepare('UPDATE pmo_notes SET pinned=? WHERE id=?').bind(b.pinned ? 1 : 0, n.id).run(); return json({ok: true}); }
      const p = await project(b.project_id), body = text(b.body, 4000, 'הערה', true);
      await DB.batch([DB.prepare('INSERT INTO pmo_notes (id,project_id,body,created_at,created_by) VALUES (?,?,?,?,?)').bind(random(12), p.id, body, now, actor), log(p.id, 'נוספה הערה'), touch(p.id)]);
      return json({ok: true}, 201);
    }
    if (route === '/risks/save') {
      const r = b.id ? await child('pmo_risks', b.id) : null, p = await project(r?.project_id || b.project_id);
      const v = {title: text(b.title ?? r?.title, 300, 'תיאור החסם', true), level: pick(b.level ?? r?.level, M.RISK_LEVELS, 'חומרה'), owner: text(b.owner ?? r?.owner, 120, 'אחראי'), action: text(b.action ?? r?.action, 1000, 'פעולה נדרשת'), state: pick(b.state ?? r?.state ?? 'open', {open: 1, closed: 1}, 'מצב')};
      const closed = v.state === 'closed' ? r?.closed_at || now : 0;
      if (r) await DB.batch([DB.prepare('UPDATE pmo_risks SET title=?,level=?,owner=?,action=?,state=?,closed_at=? WHERE id=?').bind(v.title, v.level, v.owner, v.action, v.state, closed, r.id), log(p.id, `חסם "${v.title}": ${v.state === 'closed' ? 'נסגר' : 'פתוח, חומרה ' + M.RISK_LEVELS[v.level]}`), touch(p.id)]);
      else await DB.batch([DB.prepare('INSERT INTO pmo_risks (id,project_id,title,level,owner,action,state,created_at,closed_at) VALUES (?,?,?,?,?,?,?,?,?)').bind(random(12), p.id, v.title, v.level, v.owner, v.action, v.state, now, closed), log(p.id, `נפתח חסם: ${v.title}`), touch(p.id)]);
      return json({ok: true});
    }
    const removal = {'/milestones/delete': ['pmo_milestones', r => 'נמחקה אבן דרך: ' + r.title], '/documents/delete': ['pmo_documents', r => 'נמחק מסמך: ' + r.title], '/notes/delete': ['pmo_notes', () => 'נמחקה הערה']}[route];
    if (removal) {
      const [table, line] = removal, r = await child(table, b.id);
      await DB.batch([...(table === 'pmo_documents' ? [DB.prepare('DELETE FROM pmo_files WHERE document_id=?').bind(r.id)] : []), DB.prepare(`DELETE FROM ${table} WHERE id=?`).bind(r.id), log(r.project_id, line(r)), touch(r.project_id)]);
      return json({ok: true});
    }
    throw new Bad('הנתיב לא נמצא.', 404);
  } catch (e) {
    if (e instanceof Bad) return json({error: e.message}, e.status);
    throw e;
  }
}

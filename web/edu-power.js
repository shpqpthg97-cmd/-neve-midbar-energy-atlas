/* Module: electricity connections in education institutions (tab 20).
   Self-contained: its own data (/api/edu-power/*), its own map instance, its own styles (edu-power.css).
   It reads the atlas institutions only through the server, read only, and changes nothing else in the atlas. */
(() => {
  'use strict';
  const M = NMEduPower, X = NMEduExtract, TAB = 20, C = M.categories;
  const PAGES = [['dashboard', 'תמונת מצב ניהולית'], ['registry', 'מאגר מוסדות חינוך'], ['sources', 'מקורות מידע'], ['map', 'מפת חיבורי חשמל'], ['priority', 'מוסדות ללא חיבור לרשת'], ['plan', 'תוכנית עבודה'], ['barriers', 'ניהול חסמים'], ['economics', 'ניתוח כלכלי ותובנות'], ['reports', 'דוחות ובקרה']];
  const PROVIDERS = ['אגף ההנדסה', 'אגף החינוך', 'מחלקת התחזוקה', 'אגף הגזברות', 'מחלקת הרכש', 'חברת החשמל', 'בעל רשת חלוקה', 'משרד החינוך', 'משרד האנרגיה והתשתיות', 'מינהל התכנון', 'ספק גנרטורים וסולר', 'חברת תחזוקה סולארית', 'סקר שטח'];
  const SOURCE_STATUS = {processed: 'עובד ונקלט', needs_review: 'ממתין לאישור', manual_only: 'נשמר – נדרשת הזנה ידנית', failed: 'קריאה נכשלה', reverted: 'הקליטה בוטלה', replaced: 'הוחלף בגרסה חדשה', not_connected: 'טרם חובר'};
  const OBS_STATUS = {accepted: 'מאושר', pending: 'ממתין לאישור', invalid: 'ערך לא מזוהה', rejected: 'נדחה', superseded: 'הוחלף', reverted: 'בוטל'};
  const S = {page: 'dashboard', state: null, model: null, error: '', code: '', loading: false, f: {}, sort: {key: 'name', dir: 1}, planView: 'table', planProject: '', lastReport: null, map: null, mapLayer: null};
  const active = () => !!document.querySelector(`[data-tab="${TAB}"].active`);
  const isAdmin = () => S.state?.role === 'admin';
  const h = esc, nf = n => n === null || n === undefined || !Number.isFinite(+n) ? '—' : Math.round(+n).toLocaleString('he-IL'), money = n => n === null || n === undefined || !Number.isFinite(+n) ? '—' : '₪' + nf(n);
  const pct = n => n === null || n === undefined ? '—' : (n > 0 && n < 10 ? n.toFixed(1) : Math.round(n)) + '%';
  const date = s => s ? new Date(s * 1000).toLocaleDateString('he-IL') : '';
  const cat = k => `<span class="ep-cat" style="--c:${C[k].color}"><i aria-hidden="true"></i>${h(C[k].n ? C[k].n + ' · ' : '')}${h(C[k].name)}</span>`;
  const byId = id => S.model?.rows.find(r => r.id === id);
  const instName = id => { const r = byId(id) || S.state?.institutions.find(i => i.id === id); return r ? `${r.name} (${r.id})` : id; };

  // ---------- Data ----------
  async function api(path, body, raw) {
    const opt = body === undefined ? {credentials: 'same-origin'} : {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': raw ? 'application/octet-stream' : 'application/json'}, body: raw ? body : JSON.stringify(body)};
    const r = await fetch(path, opt); let j = {}; try { j = await r.json(); } catch {}
    if (!r.ok) { const e = Error(j.error || (r.status === 401 ? 'יש להתחבר מחדש.' : 'הפעולה נכשלה (' + r.status + ').')); e.code = j.code; e.status = r.status; e.data = j; throw e; }
    return j;
  }
  async function load() {
    if (S.loading) return; S.loading = true; S.error = ''; mount();
    try { S.state = await api('/api/edu-power/state'); rebuild(); }
    catch (e) { S.error = e.message; S.code = e.code || ''; }
    finally { S.loading = false; if (active()) mount(); }
  }
  function rebuild() {
    const s = S.state, recs = s.institutions.map(i => ({SEMEL_MOSAD: i.id, SHEM_MOSAD: i.name, ISV_SHEM_ISHUV: i.town, SHEM_RASHUT: 'נווה מדבר', TEUR_TAT_SUG_MISGERET: i.type, TEUR_SHLAV_HINUH: i.stage, TEUR_SUG_CHINUCH: i.special ? 'מיוחד' : 'רגיל', X: i.x, Y: i.y, RAMAT_DIYUK_MIKUM: i.accuracy}));
    S.model = M.build(recs, s.observations, {settings: s.settings, projects: s.projects, barriers: s.barriers, sources: s.sources});
    S.model.barriersAll = s.barriers; S.dash = M.dashboard(S.model); S.insights = M.insights(S.model);
  }
  async function act(fn, ok) { try { const r = await fn(); if (ok) toast(ok); await reloadQuiet(); return r; } catch (e) { toast(e.message, true); throw e; } }
  async function reloadQuiet() { try { S.state = await api('/api/edu-power/state'); rebuild(); } catch (e) { S.error = e.message; } if (active()) mount(); }
  function toast(text, bad) { const t = document.createElement('div'); t.className = 'ep-toast' + (bad ? ' bad' : ''); t.setAttribute('role', bad ? 'alert' : 'status'); t.textContent = text; document.body.append(t); setTimeout(() => t.remove(), bad ? 7000 : 3500); }

  // ---------- Shell ----------
  function mount() {
    const root = document.getElementById('eduPower'); if (!root) return;
    if (S.page !== 'map' && S.map) { S.map.remove(); S.map = null; }
    let body;
    if (S.error) body = S.code === 'module_db_missing' ? `<div class="notice ep-warn"><b>המודול מותקן, אבל מסד הנתונים שלו טרם הוקם.</b> ${h(S.error)} עד להשלמת ההקמה לא נשמר שום נתון, והמערכת לא מציגה נתונים מדומים.</div>` : `<div class="notice ep-warn">${h(S.error)} <button data-act="reload">לנסות שוב</button></div>`;
    else if (!S.model) body = '<p class="muted">טוען את נתוני המודול…</p>';
    else body = ({dashboard, registry, sources, map: mapPage, priority, plan, barriers, economics, reports})[S.page]();
    root.innerHTML = `<nav class="ep-sub" aria-label="עמודי המודול">${PAGES.map(([id, n]) => `<button type="button" data-page="${id}" aria-pressed="${S.page === id}">${n}</button>`).join('')}</nav><div class="ep-body">${body}</div>`;
    if (S.page === 'map' && S.model) drawMap();
  }
  function go(page, filter) { S.page = page; if (filter) S.f = {...filter}; mount(); document.getElementById('eduPower')?.scrollIntoView({block: 'start'}); }

  // ---------- 1. Dashboard ----------
  function dashboard() {
    const d = S.dash, rows = S.model.rows;
    const tile = (label, value, note, filter, tone = '') => `<button class="ep-kpi ${tone}" data-list='${h(JSON.stringify(filter || {}))}' data-title="${h(label)}"><span>${h(label)}</span><strong>${value}</strong><small>${note || ''}</small></button>`;
    const known = (x, f = nf) => x.known ? f(x.value) + (x.known < x.of ? `<em> · לפי ${x.known} מתוך ${x.of}</em>` : '') : 'אין נתונים';
    const tiles = [
      tile('מוסדות חינוך', nf(d.total), 'כל המוסדות במאגר האטלס', {}),
      tile('מחוברים לרשת', `${nf(d.connected)} · ${pct(d.connectedShare * 100)}`, 'אומת חיבור לרשת', {grid: 'yes'}),
      tile('סולארי פעיל', nf(d.solarActive), 'קטגוריה 2', {category: 'grid_solar_active'}),
      tile('סולארי לא פעיל', nf(d.solarInactive), 'קטגוריה 3', {category: 'grid_solar_inactive'}, 'warn'),
      tile('ללא חיבור לרשת (גנרטור)', nf(d.notConnected), 'קטגוריה 4 · קבוצת היעד', {category: 'generator'}, 'red'),
      tile('תלמידים במוסדות המוזנים מגנרטור', known(d.studentsRed), '', {category: 'generator'}),
      tile('טרם סווגו', nf(d.unknown), 'מידע חסר או נדרש אימות', {category: 'unknown'}, 'gray'),
      tile('פרויקטים פעילים', nf(d.activeProjects), '', {project: 'active'}),
      tile('חוברו לרשת במסגרת פרויקט', nf(d.connectedByProject), '', {project: 'connected'}),
      tile('חסמים פתוחים', nf(S.state.barriers.filter(b => b.status !== 'resolved').length), '', {barrier: 'open'}),
      tile('עלות שנתית של גנרטורים', known(d.generatorCost, money), 'קטגוריה 4', {category: 'generator', econ: 'current'}),
      tile('פוטנציאל חיסכון שנתי נטו', known(d.savings, money), 'אחרי הפחתת עלות החשמל העתידית', {category: 'generator', econ: 'net'}),
      tile('תקציב נדרש לחיבור', known(d.budgetRequired, money), '', {category: 'generator', econ: 'budget'}),
      tile('השלמת איסוף הנתונים', pct(d.dataCompletion), `ממוצע ${M.CORE.length} שדות מרכזיים`, {}),
      tile('ביצוע תוכנית העבודה', d.planCompletion === null ? 'אין פרויקטים' : pct(d.planCompletion), 'משימות שבוצעו', {project: 'any'})
    ].join('');
    const empty = !S.state.observations.some(o => o.status === 'accepted');
    const intro = empty ? `<div class="notice ep-info"><b>עדיין לא נקלט אף נתון על חיבורי חשמל.</b> כל ${d.total} המוסדות מסומנים "מידע חסר" עד שיועלו מקורות. המערכת לא ממלאת נתונים בהשערות. <button class="primary" data-page="sources">+ הוספת מקור מידע</button></div>` : '';
    const groupChart = (title, keyFn) => {
      const g = {}; for (const r of rows) { const k = keyFn(r) || 'לא ידוע'; (g[k] ||= {total: 0}); g[k].total++; g[k][r.category] = (g[k][r.category] || 0) + 1; }
      const list = Object.entries(g).sort((a, b) => b[1].total - a[1].total), max = Math.max(...list.map(([, v]) => v.total));
      return `<section class="panel ep-chart"><h3>${h(title)}</h3>${legend()}<div class="ep-bars">${list.map(([k, v]) => `<div class="ep-bar-row"><span class="ep-bar-label">${h(k)}</span><div class="ep-bar" style="width:${v.total / max * 100}%">${Object.keys(C).filter(c => v[c]).map(c => `<i style="flex:${v[c]};background:${C[c].color}" title="${h(k)} · ${h(C[c].name)}: ${v[c]}"></i>`).join('')}</div><b>${v.total}</b></div>`).join('')}</div></section>`;
    };
    const statusChart = () => {
      const g = {}; for (const r of rows) { const k = M.display('treatment', M.val(r.facts, 'treatment')) || 'לא הוגדר'; g[k] = (g[k] || 0) + 1; }
      const list = Object.entries(g).sort((a, b) => b[1] - a[1]), max = Math.max(...list.map(x => x[1]));
      return `<section class="panel ep-chart"><h3>לפי סטטוס טיפול</h3><div class="ep-bars">${list.map(([k, v]) => `<div class="ep-bar-row"><span class="ep-bar-label">${h(k)}</span><div class="ep-bar" style="width:${v / max * 100}%"><i style="flex:1;background:var(--primary)" title="${h(k)}: ${v}"></i></div><b>${v}</b></div>`).join('')}</div></section>`;
    };
    const costChart = () => {
      const g = {}; for (const r of rows.filter(r => r.category === 'generator' && r.econ.current !== null)) g[r.town] = (g[r.town] || 0) + r.econ.current;
      const list = Object.entries(g).sort((a, b) => b[1] - a[1]), max = Math.max(1, ...list.map(x => x[1]));
      return `<section class="panel ep-chart"><h3>עלות שנתית של גנרטורים לפי יישוב</h3>${list.length ? `<div class="ep-bars">${list.map(([k, v]) => `<div class="ep-bar-row"><span class="ep-bar-label">${h(k)}</span><div class="ep-bar" style="width:${v / max * 100}%"><i style="flex:1;background:${C.generator.color}" title="${h(k)}: ${money(v)}"></i></div><b>${money(v)}</b></div>`).join('')}</div>` : '<p class="muted">אין עדיין נתוני עלות גנרטורים.</p>'}</section>`;
    };
    const total = rows.length;
    const stack = `<section class="panel"><h3>חלוקת המוסדות לפי קטגוריה אנרגטית</h3><div class="ep-stack" role="img" aria-label="חלוקה לפי קטגוריה">${Object.keys(C).map(k => { const n = rows.filter(r => r.category === k).length; return n ? `<button style="flex:${n};background:${C[k].color}" data-list='${h(JSON.stringify({category: k}))}' data-title="${h(C[k].name)}" title="${h(C[k].name)}: ${n}"></button>` : ''; }).join('')}</div><ul class="ep-legend">${Object.keys(C).map(k => `<li><button class="ep-link" data-list='${h(JSON.stringify({category: k}))}' data-title="${h(C[k].name)}">${cat(k)} <b>${rows.filter(r => r.category === k).length}</b> (${pct(rows.filter(r => r.category === k).length / total * 100)})</button></li>`).join('')}</ul></section>`;
    return `${intro}<div class="ep-kpis">${tiles}</div>${stack}<div class="ep-charts">${groupChart('לפי יישוב', r => r.town)}${groupChart('לפי סוג מוסד', r => r.type)}${statusChart()}${costChart()}</div><p class="muted">לחיצה על כל מדד פותחת את רשימת המוסדות שמרכיבים אותו. המדדים מחושבים מחדש בכל קליטת מידע או שינוי סטטוס.</p>`;
  }
  const legend = () => `<ul class="ep-legend small">${Object.keys(C).map(k => `<li>${cat(k)}</li>`).join('')}</ul>`;
  function listFilter(f) {
    return S.model.rows.filter(r => (!f.category || r.category === f.category) && (!f.grid || M.val(r.facts, 'grid_connected') === f.grid) && (!f.town || r.town === f.town) && (!f.type || r.type === f.type) &&
      (!f.project || (f.project === 'active' ? r.project?.status === 'active' : f.project === 'connected' ? (r.project && (r.project.status === 'completed' || M.val(r.facts, 'treatment') === 'connected')) : !!r.project)) &&
      (!f.barrier || r.barriers.some(b => b.status !== 'resolved')) && (!f.econ || (f.econ === 'current' ? r.econ.current !== null : f.econ === 'net' ? r.econ.net !== null : true)) &&
      (!f.solar || M.val(r.facts, 'has_solar') === f.solar || (f.solar === 'active' && M.val(r.facts, 'solar_status') === 'active') || (f.solar === 'inactive' && ['inactive', 'faulty', 'not_activated'].includes(M.val(r.facts, 'solar_status')))) &&
      (!f.priority || r.priority?.urgency === f.priority) && (!f.treatment || M.val(r.facts, 'treatment') === f.treatment) &&
      (!f.q || (r.name + ' ' + r.id + ' ' + r.town).includes(f.q)));
  }
  function showList(title, f) {
    const rows = listFilter(f);
    dialog(title + ' · ' + rows.length, rows.length ? `<div class="tablebox ep-table"><table><thead><tr><th>מוסד</th><th>סמל</th><th>יישוב</th><th>קטגוריה</th><th>תלמידים</th></tr></thead><tbody>${rows.map(r => `<tr tabindex="0" data-card="${h(r.id)}"><td><b>${h(r.name)}</b></td><td>${h(r.id)}</td><td>${h(r.town)}</td><td>${cat(r.category)}</td><td>${nf(r.students)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">אין מוסדות במדד זה.</p>');
  }

  // ---------- 2. Registry ----------
  const regCols = [['name', 'שם מוסד'], ['id', 'סמל'], ['town', 'יישוב'], ['type', 'סוג מוסד'], ['students', 'תלמידים'], ['grid_connected', 'חיבור לרשת'], ['main_supply', 'מקור אספקה'], ['has_solar', 'סולארי'], ['solar_status', 'מצב סולארי'], ['has_generator', 'גנרטור'], ['category', 'קטגוריה'], ['priority', 'עדיפות'], ['treatment', 'סטטוס טיפול'], ['sources', 'מקור המידע'], ['lastVerified', 'אימות אחרון'], ['completeness', 'שלמות נתונים']];
  const cell = (r, k) => {
    if (['grid_connected', 'main_supply', 'has_solar', 'solar_status', 'has_generator', 'treatment'].includes(k)) { const f = r.facts[k]; return f ? h(M.display(k, f.value)) + (f.conflict ? ' <span class="ep-flag" title="ערכים סותרים ממקורות שונים">סתירה</span>' : '') : '<span class="muted">—</span>'; }
    if (k === 'category') return cat(r.category);
    if (k === 'priority') return r.priority ? (r.priority.safety ? '<span class="ep-flag red">בטיחות</span> ' : '') + (r.priority.score ?? '—') : '<span class="muted">—</span>';
    if (k === 'students') return nf(r.students);
    if (k === 'sources') return h(r.sources.join(', ')) || '<span class="muted">—</span>';
    if (k === 'completeness') return `<span class="ep-meter"><i style="width:${r.completeness}%"></i></span> ${r.completeness}%`;
    return h(r[k]);
  };
  const sortVal = (r, k) => k === 'students' ? r.students ?? -1 : k === 'completeness' ? r.completeness : k === 'priority' ? r.priority?.score ?? -1 : k === 'category' ? C[r.category].n : r.facts[k] ? M.display(k, r.facts[k].value) : String(r[k] ?? '');
  function filterBar(extra = '') {
    const rows = S.model.rows, f = S.f, opts = (list, v) => list.map(([k, l]) => `<option value="${h(k)}" ${v === k ? 'selected' : ''}>${h(l)}</option>`).join('');
    const towns = [...new Set(rows.map(r => r.town))].sort(), types = [...new Set(rows.map(r => r.type))].sort();
    return `<div class="ep-filters"><label>חיפוש<input type="search" data-f="q" value="${h(f.q || '')}" placeholder="שם או סמל"></label>
      <label>יישוב<select data-f="town"><option value="">הכול</option>${opts(towns.map(t => [t, t]), f.town)}</select></label>
      <label>סוג מוסד<select data-f="type"><option value="">הכול</option>${opts(types.map(t => [t, t]), f.type)}</select></label>
      <label>קטגוריה<select data-f="category"><option value="">הכול</option>${opts(Object.keys(C).map(k => [k, C[k].name]), f.category)}</select></label>
      <label>חיבור לרשת<select data-f="grid"><option value="">הכול</option>${opts([['yes', 'מחובר'], ['no', 'לא מחובר']], f.grid)}</select></label>
      <label>מצב סולארי<select data-f="solar"><option value="">הכול</option>${opts([['yes', 'קיימת מערכת'], ['no', 'אין מערכת'], ['active', 'פעילה'], ['inactive', 'לא פעילה']], f.solar)}</select></label>
      <label>רמת דחיפות<select data-f="priority"><option value="">הכול</option>${opts(Object.entries(M.urgencyLabels), f.priority)}</select></label>${extra}
      <button type="button" data-act="clear">ניקוי סינון</button></div>`;
  }
  function registry() {
    const rows = listFilter(S.f).sort((a, b) => { const x = sortVal(a, S.sort.key), y = sortVal(b, S.sort.key); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'he')) * S.sort.dir; });
    return `<section class="panel"><h3>מאגר מוסדות החינוך · ${rows.length} מתוך ${S.model.rows.length}</h3><p class="muted">פרטי הזיהוי (שם, סמל, יישוב, סוג) נקראים ממאגר מוסדות החינוך של האטלס ואינם משתנים. נתוני החשמל מגיעים רק ממקורות שנקלטו במודול.</p>${filterBar()}
      <div class="ep-actions"><button data-act="export-registry">ייצוא ל־Excel</button></div>
      <div class="tablebox ep-table ep-wide"><table><thead><tr>${regCols.map(([k, l]) => `<th><button class="ep-sort" data-sort="${k}" aria-sort="${S.sort.key === k ? (S.sort.dir > 0 ? 'ascending' : 'descending') : 'none'}">${l}${S.sort.key === k ? (S.sort.dir > 0 ? ' ▲' : ' ▼') : ''}</button></th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr tabindex="0" data-card="${h(r.id)}">${regCols.map(([k]) => `<td>${k === 'name' ? '<b>' + cell(r, k) + '</b>' : cell(r, k)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }

  // ---------- Institution card ----------
  function card(id) {
    const r = byId(id); if (!r) return;
    const obs = S.state.observations.filter(o => o.institution_id === id);
    const fieldRow = f => { const x = r.facts[f.key]; return `<div class="ep-fact"><dt>${h(f.label)}</dt><dd>${x ? `<b>${h(M.display(f.key, x.value))}</b> <small>${h(M.basisLabels[x.basis] || x.basis)}${x.observed_on ? ' · ' + h(x.observed_on) : ''} · ${h(S.state.sources.find(s => s.id === x.source_id)?.name || '')}</small>${x.conflict ? ` <span class="ep-flag">סתירה: ${h(x.values.map(v => M.display(f.key, v)).join(' / '))}</span>` : ''}` : '<span class="muted">לא ידוע</span>'}${obs.some(o => o.field === f.key) ? ` <button class="ep-link" data-history="${h(id)}|${f.key}">היסטוריה</button>` : ''}</dd></div>`; };
    const section = ([g, title]) => `<section class="ep-card-sec"><div class="ep-sec-head"><h3>${String.fromCharCode(1488 + M.groups.findIndex(x => x[0] === g))}. ${h(title)}</h3>${isAdmin() ? `<button data-edit="${h(id)}|${g}">עדכון נתונים</button>` : ''}</div>${g === 'identity' ? `<dl class="ep-facts"><div class="ep-fact"><dt>שם וסמל</dt><dd><b>${h(r.name)}</b> · ${h(r.id)}</dd></div><div class="ep-fact"><dt>יישוב</dt><dd>${h(r.town)}</dd></div><div class="ep-fact"><dt>סוג מוסד</dt><dd>${h(r.type)}${r.stage && r.stage !== 'לא רלוונטי' ? ' · ' + h(r.stage) : ''}${r.special ? ' · חינוך מיוחד' : ''}</dd></div><div class="ep-fact"><dt>מיקום גאוגרפי</dt><dd>${r.x ? `ITM ${nf(r.x)}, ${nf(r.y)} · ` : ''}דיוק: ${h(r.accuracy)}${r.precise ? '' : ' <span class="ep-flag">ברמת יישוב בלבד</span>'}</dd></div>` : '<dl class="ep-facts">'}${M.fields.filter(f => f.group === g).map(fieldRow).join('')}</dl>${g === 'feasibility' ? econBox(r) : ''}${g === 'management' ? manageBox(r) : ''}</section>`;
    dialog(`${r.name} · ${r.id}`, `<div class="ep-card-top">${cat(r.category)}<span>שלמות נתונים: <b>${r.completeness}%</b></span>${r.priority ? `<span>ציון תעדוף: <b>${r.priority.score ?? 'אין מספיק נתונים'}</b></span>` : ''}${r.lastVerified ? `<span>מידע עדכני ל־${h(r.lastVerified)}</span>` : ''}</div>
      <div class="notice ep-info"><b>למה הקטגוריה הזו?</b> ${h(r.reasons.join(' · '))}</div>${M.groups.map(section).join('')}`, 'wide');
  }
  function econBox(r) {
    const e = r.econ;
    return `<div class="ep-econ-mini"><h4>השוואת עלויות (מחושב)</h4><p>עלות שנתית כיום: <b>${money(e.current)}</b> · אחרי חיבור: <b>${money(e.future)}</b> · חיסכון נטו: <b>${money(e.net)}</b> · השקעה: <b>${money(e.investment)}</b>${e.scenarios.base?.payback ? ` · החזר: <b>${e.scenarios.base.payback.toFixed(1)} שנים</b>` : ''}</p>${e.missing.length ? `<p class="muted">חסר לחישוב: ${h(e.missing.join(' · '))}</p>` : ''}${e.assumptions.length ? `<p class="muted">הנחות: ${h(e.assumptions.join(' · '))}</p>` : ''}</div>`;
  }
  function manageBox(r) {
    const p = r.project, prog = p && M.planProgress(p);
    const timeline = [...(p?.payload.history || []).map(x => ({at: x.at, by: x.by, text: x.text})),
      ...S.state.observations.filter(o => o.institution_id === r.id && o.status === 'accepted').map(o => ({at: o.decided_at || o.created_at, by: o.decided_by, text: `נקלט "${M.fieldMap[o.field]?.label}": ${M.display(o.field, o.value)}`})),
      ...S.state.audit.filter(a => a.entity_id === r.id).map(a => ({at: a.at, by: a.actor, text: a.detail}))].sort((a, b) => b.at - a.at).slice(0, 40);
    return `<div class="ep-manage"><h4>פרויקט חיבור לרשת</h4>${p ? `<p><b>${h(p.title)}</b> · ${h(M.projectStatuses[p.status])} · שלב נוכחי: ${h(prog.stage)} · ${prog.done}/${prog.total} משימות${prog.late.length ? ` · <span class="ep-flag red">${prog.late.length} באיחור</span>` : ''}</p><button data-goplan="${h(p.id)}">מעבר לתוכנית העבודה</button>
      <p class="muted">משימות פתוחות: ${h(p.payload.tasks.filter(t => !['done', 'na'].includes(t.state)).slice(0, 5).map(t => t.title).join(' · ') || 'אין')}</p>` : `<p class="muted">לא נפתח פרויקט.</p>${isAdmin() ? `<button class="primary" data-open-project="${h(r.id)}">פתיחת פרויקט חיבור לרשת</button>` : ''}`}
      <h4>חסמים</h4>${r.barriers.length ? `<ul>${r.barriers.map(b => `<li>${h(b.title)} · ${h(M.barrierTypes[b.category])} · חומרה ${h(M.severities[b.severity])} · ${h(M.barrierStates[b.status])}</li>`).join('')}</ul>` : '<p class="muted">לא תועדו חסמים.</p>'}
      <h4>מסמכים ומקורות</h4>${r.sources.length ? `<p>${h(r.sources.join(' · '))}</p>` : '<p class="muted">אין.</p>'}
      <h4>ציר זמן</h4>${timeline.length ? `<ol class="ep-timeline">${timeline.map(t => `<li><time>${date(t.at)}</time> ${h(t.text)} <small>${h(t.by || '')}</small></li>`).join('')}</ol>` : '<p class="muted">אין פעולות מתועדות.</p>'}</div>`;
  }
  function history(id, key) {
    const list = S.state.observations.filter(o => o.institution_id === id && o.field === key).sort((a, b) => b.created_at - a.created_at);
    dialog(`היסטוריה · ${M.fieldMap[key].label} · ${instName(id)}`, `<div class="tablebox ep-table"><table><thead><tr><th>ערך</th><th>סטטוס</th><th>מקור</th><th>תאריך המידע</th><th>נקלט</th><th>בסיס</th><th>הערה</th></tr></thead><tbody>${list.map(o => `<tr><td>${h(M.display(key, o.value) || o.value)}</td><td>${h(OBS_STATUS[o.status] || o.status)}</td><td>${h(S.state.sources.find(s => s.id === o.source_id)?.name || '')}</td><td>${h(o.observed_on)}</td><td>${date(o.created_at)}</td><td>${h(M.basisLabels[o.basis] || '')}</td><td>${h(o.reason)}</td></tr>`).join('')}</tbody></table></div>`);
  }
  function editForm(id, group) {
    const r = byId(id), fields = M.fields.filter(f => f.group === group);
    const input = f => { const v = r.facts[f.key]?.value ?? ''; return `<label>${h(f.label)}${f.options ? `<select name="${f.key}"><option value="">לא ידוע / ללא שינוי</option>${Object.entries(f.options).map(([k, l]) => `<option value="${k}" ${v === k ? 'selected' : ''}>${h(l)}</option>`).join('')}</select>` : `<input name="${f.key}" value="${h(v)}" ${f.type === 'date' ? 'placeholder="YYYY-MM-DD"' : f.type === 'number' || f.type === 'money' ? 'inputmode="decimal"' : ''}>`}</label>`; };
    const srcs = S.state.sources.filter(s => !['reverted', 'replaced'].includes(s.status));
    dialog(`עדכון נתונים · ${M.groups.find(g => g[0] === group)[1]} · ${r.name}`, `<form class="ep-form" data-form="manual" data-id="${h(id)}" data-group="${group}"><div class="ep-grid">${fields.map(input).join('')}</div>
      <div class="ep-grid"><label>בסיס הנתון<select name="_basis">${Object.entries(M.basisLabels).map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></label><label>תאריך המידע<input name="_date" type="date"></label>
      <label>מקור המידע<select name="_source"><option value="">הזנה ידנית חדשה</option>${srcs.map(s => `<option value="${h(s.id)}">${h(s.name)}</option>`).join('')}</select></label><label>הערה / אסמכתה<input name="_note" maxlength="500"></label></div>
      <p class="muted">רק שדות ששונו נשמרים. ערך שנמחק מסומן כ"הוחלף" ונשאר בהיסטוריה. ערך שהוזן ידנית מחליף את הערך המאושר הקודם.</p><button class="primary" type="submit">שמירה</button></form>`);
  }

  // ---------- Generic dialog ----------
  function dialog(title, html, size = '') {
    let d = document.getElementById('epDialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'epDialog'; d.setAttribute('dir', 'rtl'); document.body.append(d); d.addEventListener('click', handler); d.addEventListener('submit', submit); d.addEventListener('close', () => { d.innerHTML = ''; }); }
    d.className = 'ep-dialog ' + size;
    d.innerHTML = `<div class="ep-dialog-head"><h2>${h(title)}</h2><button type="button" data-act="close" aria-label="סגירה">✕</button></div><div class="ep-dialog-body">${html}</div>`;
    if (!d.open) d.showModal();
  }
  const closeDialog = () => document.getElementById('epDialog')?.close();

  // ---------- 3. Sources ----------
  function sources() {
    const st = S.state, pending = st.observations.filter(o => o.status === 'pending'), invalid = st.observations.filter(o => o.status === 'invalid');
    const rowsHtml = st.sources.map(s => { const rep = s.report || {}, n = st.observations.filter(o => o.source_id === s.id); return `<tr><td><b>${h(s.name)}</b>${s.trusted ? ' <span class="ep-flag green">מאושר</span>' : ''}${s.note ? `<br><small>${h(s.note)}</small>` : ''}</td><td>${h(s.provider)}</td><td>${h(X.KINDS[s.kind] || s.kind)}${s.file_format ? ' · ' + h(s.file_format) : ''}</td><td>${h(s.produced_on)}</td><td>${date(s.uploaded_at)}</td><td>${date(s.updated_at)}</td><td>${nf(new Set(n.filter(o => o.institution_id).map(o => o.institution_id)).size)}</td><td>${nf(n.filter(o => o.status === 'accepted').length)}</td><td>${nf(n.filter(o => ['pending', 'invalid'].includes(o.status)).length)}</td><td><span class="ep-status ${h(s.status)}">${h(SOURCE_STATUS[s.status] || s.status)}</span><br><small>${h(s.status_message)}</small></td><td>${s.file_name ? (isAdmin() ? `<a href="/api/edu-power/file?id=${encodeURIComponent(s.id)}" download>${h(s.file_name)}</a>` : h(s.file_name)) : s.url ? `<a href="${h(s.url)}" target="_blank" rel="noopener noreferrer">קישור ↗</a>` : '—'}</td><td>${h(s.uploaded_by)}</td>
      <td class="ep-row-actions">${rep.values !== undefined ? `<button data-report="${h(s.id)}">תוצאות קליטה</button>` : ''}${isAdmin() && !['reverted', 'replaced'].includes(s.status) ? `<button data-edit-source="${h(s.id)}">עריכה</button><button data-revert="${h(s.id)}" class="ds-danger">ביטול קליטה</button>` : ''}</td></tr>`; }).join('');
    return `<section class="panel ep-sources-head"><div><h3>מקורות מידע וקליטת נתונים</h3><p>כל קובץ נשמר עם המקור, הגוף שסיפק אותו ותאריך המידע. המערכת מחלצת אוטומטית טבלאות מ־Excel, CSV ו־Word, מצליבה לפי סמל מוסד, שם, יישוב ומיקום, ומסווגת מחדש. <b>PDF, תמונות ומסמכים סרוקים נשמרים, אבל אין במערכת זיהוי טקסט (OCR)</b>, ולכן את הנתונים מהם מזינים ידנית בכרטיס המוסד.</p></div>${isAdmin() ? '<button class="primary ep-big" data-act="add-source">+ הוספת מקור מידע</button>' : '<p class="muted">הוספת מקורות זמינה למנהל המערכת.</p>'}</section>
      ${S.lastReport ? reportView(S.lastReport) : ''}
      ${pending.length || invalid.length ? reviewQueue(pending, invalid) : '<div class="notice ep-info">אין רשומות שממתינות לאישור.</div>'}
      <section class="panel"><h3>מקורות שנקלטו · ${st.sources.length}</h3>${st.sources.length ? `<div class="tablebox ep-table ep-wide"><table><thead><tr><th>שם המקור</th><th>גוף מספק</th><th>סוג</th><th>תאריך המידע</th><th>הועלה</th><th>עודכן</th><th>מוסדות שזוהו</th><th>נתונים שנקלטו</th><th>דורשים אימות</th><th>סטטוס עיבוד</th><th>מסמך מקורי</th><th>הועלה ע"י</th><th></th></tr></thead><tbody>${rowsHtml}</tbody></table></div>` : '<p class="muted">טרם נקלטו מקורות.</p>'}</section>
      <section class="panel"><h3>איך להכין קובץ לקליטה אוטומטית</h3><p>שורה לכל מוסד. עמודה עם <b>סמל מוסד</b> (מומלץ) או <b>שם מוסד</b> ו<b>יישוב</b>, ועמודות נתונים עם כותרות כמו: ${h(M.fields.filter(f => M.CORE.includes(f.key)).map(f => f.label).join(' · '))}. ערכים כמו "כן/לא", "גנרטור/רשת", "פעילה/לא פעילה/תקולה/טרם הופעלה" מזוהים אוטומטית. ערך שלא זוהה לא נקלט ומוצג לבדיקה.</p><button data-act="template">הורדת קובץ Excel לדוגמה (כותרות בלבד)</button></section>`;
  }
  function reviewQueue(pending, invalid) {
    const groups = {};
    for (const o of pending) { const k = o.source_id; (groups[k] ||= []).push(o); }
    const row = o => `<tr><td><input type="checkbox" data-pick="${h(o.id)}" aria-label="בחירה"></td><td>${o.institution_id ? `<button class="ep-link" data-card="${h(o.institution_id)}">${h(instName(o.institution_id))}</button>` : `<span class="ep-flag">ללא התאמה</span> ${h(o.raw_name || o.raw_code)} ${h(o.raw_town)}`}${!o.institution_id || !o.match_certain ? `<br><select data-assign="${h(o.id)}" aria-label="שיוך למוסד"><option value="">שיוך למוסד…</option>${(o.candidates.length ? o.candidates : []).map(c => `<option value="${h(c)}">${h(instName(c))}</option>`).join('')}<option value="__all">בחירה מכל המאגר…</option></select>` : ''}</td><td>${h(M.fieldMap[o.field]?.label || o.field)}</td><td><b>${h(M.display(o.field, o.value) || o.value)}</b></td><td>${h(o.reason)}</td><td>${h(o.row_ref)}</td></tr>`;
    return `<section class="panel"><h3>ממתינים לאישור מנהל · ${pending.length}</h3><p class="muted">נתונים ממקור שלא סומן כמאושר, התאמות לא ודאיות וסתירות לא נקלטים עד להכרעה. "אישור והחלפה" מסמן ערכים קודמים כמוחלפים ושומר אותם בהיסטוריה.</p>
      ${isAdmin() ? '<div class="ep-actions"><button data-decide="accept">אישור הנבחרים</button><button data-decide="accept_replace">אישור והחלפת ערך קודם</button><button data-decide="reject" class="ds-danger">דחיית הנבחרים</button><label class="ep-inline"><input type="checkbox" data-act="pick-all"> בחירת הכול</label></div>' : ''}
      ${Object.entries(groups).map(([sid, list]) => `<details open><summary>${h(S.state.sources.find(s => s.id === sid)?.name || sid)} · ${list.length}</summary><div class="tablebox ep-table"><table><thead><tr><th></th><th>מוסד</th><th>שדה</th><th>ערך</th><th>סיבה</th><th>שורה</th></tr></thead><tbody>${list.slice(0, 400).map(row).join('')}</tbody></table>${list.length > 400 ? `<p class="muted">מוצגות 400 הראשונות מתוך ${list.length}.</p>` : ''}</div></details>`).join('')}
      ${invalid.length ? `<details><summary>ערכים שלא זוהו ולא נקלטו · ${invalid.length}</summary><p class="muted">יש לבדוק במסמך המקורי ולהזין ידנית בכרטיס המוסד.</p><div class="tablebox ep-table"><table><thead><tr><th>מוסד</th><th>שדה</th><th>ערך במקור</th><th>סיבה</th></tr></thead><tbody>${invalid.slice(0, 300).map(o => `<tr><td>${h(o.institution_id ? instName(o.institution_id) : o.raw_name || o.raw_code)}</td><td>${h(M.fieldMap[o.field]?.label)}</td><td>${h(o.value)}</td><td>${h(o.reason)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}</section>`;
  }
  function reportView(src) {
    const r = src.report || {}, before = r.before || {}, after = r.after || {};
    const changes = Object.keys(after).filter(id => before[id] !== undefined && before[id] !== after[id]);
    const n = S.state.observations.filter(o => o.source_id === src.id);
    const matched = [...new Set(n.filter(o => o.institution_id && o.match_certain).map(o => o.institution_id))];
    const li = (t, v, body) => `<details ${v ? '' : ''}><summary>${t}: <b>${nf(v)}</b></summary>${body || ''}</details>`;
    return `<section class="panel ep-report"><div class="ep-sec-head"><h3>תוצאות קליטה · ${h(src.name)}</h3><button data-act="close-report">סגירה</button></div><p>${h(r.message || '')}</p>
      <div class="ep-report-grid">
      ${li('מוסדות שזוהו בהצלחה', matched.length, `<p>${matched.slice(0, 80).map(id => `<button class="ep-link" data-card="${h(id)}">${h(instName(id))}</button>`).join(' · ')}</p>`)}
      ${li('נתונים חדשים שנקלטו', r.newValues)}
      ${li('שינויים בקטגוריית מוסדות', changes.length, `<ul>${changes.map(id => `<li>${h(instName(id))}: ${h(C[before[id]].name)} ← ${h(C[after[id]].name)}</li>`).join('')}</ul>`)}
      ${li('ערכים כפולים (תואמים לקיים)', r.duplicates)}
      ${li('התאמות לא ודאיות (ממתינות לשיוך או אישור)', r.uncertain)}
      ${li('שורות ללא התאמה למוסד', (r.unmatched || []).length, `<ul>${(r.unmatched || []).slice(0, 100).map(u => `<li>שורה ${u.row}: ${h(u.name || u.code)} ${h(u.town)} · ${h(u.note)}</li>`).join('')}</ul>`)}
      ${li('סתירות בין מקורות', r.conflicts)}
      ${li('נתונים הדורשים אימות ידני', r.pending)}
      ${li('ערכים שלא זוהו', r.invalid, `<ul>${(r.invalid || []).slice(0, 60).map(u => `<li>שורה ${u.row} · ${h(u.column)}: ${h(u.reason)}</li>`).join('')}</ul>`)}
      ${li('עמודות שלא זוהו (לא נקלטו)', (r.unknownColumns || []).length, `<p>${h((r.unknownColumns || []).join(' · '))}</p>`)}
      </div>${(r.partialColumns || []).length ? `<p class="muted">עמודות שזוהו חלקית (דורשות אישור): ${h(r.partialColumns.join(' · '))}</p>` : ''}</section>`;
  }
  function sourceForm(edit) {
    const s = edit ? S.state.sources.find(x => x.id === edit) : null, kinds = Object.entries(X.KINDS);
    const live = S.state.sources.filter(x => x.file_name && !['reverted', 'replaced'].includes(x.status));
    dialog(s ? 'עריכת מקור מידע' : '+ הוספת מקור מידע', `<form class="ep-form" data-form="${s ? 'source-edit' : 'source'}" data-id="${h(s?.id || '')}"><div class="ep-grid">
      ${s ? '' : `<label>סוג המקור<select name="kind" required>${kinds.map(([k, l]) => `<option value="${k}">${h(l)}</option>`).join('')}</select></label>`}
      <label>שם המקור<input name="name" required maxlength="200" value="${h(s?.name || '')}"></label>
      <label>הגוף שסיפק את המידע<input name="provider" list="epProviders" maxlength="160" value="${h(s?.provider || '')}"><datalist id="epProviders">${PROVIDERS.map(p => `<option value="${h(p)}">`).join('')}</datalist></label>
      <label>תאריך הפקת המידע<input name="produced_on" type="date" value="${h(s?.produced_on || '')}"></label>
      ${s ? '' : `<label>בסיס הנתונים בקובץ<select name="basis">${Object.entries(M.basisLabels).map(([k, l]) => `<option value="${k}" ${k === 'reported' ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`}
      <label>כתובת (לקישור או API)<input name="url" type="url" dir="ltr" value="${h(s?.url || '')}" placeholder="https://"></label>
      ${s ? '' : `<label>קובץ (xlsx, csv, docx, pdf, png, jpg · עד 10MB)<input name="file" type="file" accept=".xlsx,.csv,.txt,.docx,.pdf,.png,.jpg,.jpeg,.xls,.doc"></label>
      <label>עדכון מקור קיים (אופציונלי)<select name="replaces_id"><option value="">מקור חדש</option>${live.map(x => `<option value="${h(x.id)}">${h(x.name)}</option>`).join('')}</select></label>`}
      <label>הערה<input name="note" maxlength="1000" value="${h(s?.note || '')}"></label></div>
      <label class="ep-inline"><input type="checkbox" name="trusted" ${s?.trusted ? 'checked' : ''}> מקור מאושר: נתונים ברורים וחד־משמעיים ייקלטו אוטומטית. התאמות לא ודאיות וסתירות יועברו לאישור בכל מקרה.</label>
      <p class="muted">החלפת מקור קיים מבטלת את הנתונים של הגרסה הקודמת (הם נשמרים בהיסטוריה) וקולטת את הקובץ החדש.</p>
      <button class="primary" type="submit">${s ? 'שמירה' : 'העלאה וקליטה'}</button></form>`);
  }

  // ---------- 4. Map ----------
  function mapPage() {
    return `<section class="panel"><h3>מפת חיבורי חשמל</h3>${filterBar()}<div class="ep-map-wrap"><div id="epMap" class="ep-map" role="region" aria-label="מפת מוסדות לפי קטגוריה"></div><aside class="ep-map-side">${legend()}<div id="epMapNote"></div></aside></div>
      <div class="notice ep-info">${S.model.rows.filter(r => !r.precise).length} מתוך ${S.model.rows.length} מוסדות ממוקמים במאגר משרד החינוך <b>ברמת יישוב בלבד</b>. הם מוצגים בעיגול חלול ומפוזרים סביב מרכז היישוב רק כדי שיהיה אפשר ללחוץ עליהם; זה לא מיקומם האמיתי. אין במערכת שכבת תשתיות חשמל (קווים ושנאים). כשיתקבל מקור כזה הוא יתווסף.</div></section>
      <section class="panel"><h3>קבוצות מוסדות סמוכים</h3>${nearbyHtml()}</section>`;
  }
  function nearbyHtml() {
    const rows = listFilter(S.f), groups = M.nearbyGroups(rows, 1500), towns = {};
    for (const r of rows.filter(r => r.category === 'generator')) (towns[r.town] ||= []).push(r);
    const townList = Object.entries(towns).filter(([, l]) => l.length >= 2);
    return `<p class="muted">הזדמנויות לפרויקט תשתית משותף, בכפוף לבדיקת היתכנות הנדסית. קבוצות לפי מרחק מחושבות רק למוסדות עם מיקום מדויק (עד 1.5 ק"מ).</p>
      <h4>מוסדות ללא חיבור באותו יישוב</h4>${townList.length ? `<ul>${townList.map(([t, l]) => `<li><b>${h(t)}</b> · ${l.length} מוסדות: ${l.map(r => `<button class="ep-link" data-card="${h(r.id)}">${h(r.name)}</button>`).join(', ')}</li>`).join('')}</ul>` : '<p class="muted">אין עדיין יישוב עם שני מוסדות או יותר שאומת שאינם מחוברים.</p>'}
      <h4>מוסדות סמוכים (מיקום מדויק)</h4>${groups.length ? `<ul>${groups.map(g => `<li>${g.map(id => `<button class="ep-link" data-card="${h(id)}">${h(instName(id))}</button>`).join(' · ')}</li>`).join('')}</ul>` : '<p class="muted">אין קבוצות בסינון הנוכחי.</p>'}`;
  }
  function drawMap() {
    const el = document.getElementById('epMap'); if (!el) return;
    if (typeof L === 'undefined' || typeof proj4 === 'undefined') { el.innerHTML = '<div class="empty">ספריית המפה לא נטענה. הנתונים זמינים במאגר המוסדות.</div>'; return; }
    try {
      if (!proj4.defs('EPSG:2039')) proj4.defs('EPSG:2039', '+proj=tmerc +lat_0=31.73439361111111 +lon_0=35.20451694444445 +k=1.0000067 +x_0=219529.584 +y_0=626907.39 +ellps=GRS80 +towgs84=-48,55,52,0,0,0,0 +units=m +no_defs');
      if (S.map) S.map.remove();
      S.map = L.map(el).setView([31.2, 34.95], 11);
      if (typeof setupMapBackground === 'function') setupMapBackground(S.map);
      const layer = L.layerGroup().addTo(S.map), bounds = [], spots = {};
      const rows = listFilter(S.f);
      for (const r of rows) {
        if (!r.x || !r.y) continue;
        let [lon, lat] = proj4('EPSG:2039', 'EPSG:4326', [r.x, r.y]);
        if (!r.precise) { const k = r.x + ',' + r.y, i = spots[k] = (spots[k] || 0) + 1, a = i * 2.4, d = 0.0009 * Math.sqrt(i); lat += Math.sin(a) * d; lon += Math.cos(a) * d; }
        const c = C[r.category].color;
        L.circleMarker([lat, lon], {radius: r.category === 'generator' ? 9 : 7, color: c, weight: 2, fillColor: c, fillOpacity: r.precise ? 0.85 : 0.15})
          .bindTooltip(`${h(r.name)} (${h(r.id)}) · ${h(C[r.category].name)}${r.precise ? '' : ' · מיקום ברמת יישוב'}`).on('click', () => card(r.id)).addTo(layer);
        bounds.push([lat, lon]);
      }
      if (bounds.length) S.map.fitBounds(bounds, {padding: [30, 30], maxZoom: 14});
      document.getElementById('epMapNote').innerHTML = `<p>מוצגים ${bounds.length} מוסדות.</p><p class="muted">עיגול מלא: מיקום מדויק. עיגול חלול: ברמת יישוב.</p>`;
      setTimeout(() => S.map && S.map.invalidateSize(), 60);
    } catch { el.innerHTML = '<div class="empty">המפה לא נטענה. הנתונים זמינים במאגר המוסדות.</div>'; }
  }

  // ---------- 5. Priority ----------
  function priority() {
    const rows = S.model.rows.filter(r => r.category === 'generator').sort((a, b) => (b.priority?.safety - a.priority?.safety) || ((b.priority?.score ?? -1) - (a.priority?.score ?? -1)));
    const w = S.state.settings.weights;
    const lvl = v => v ? h(M.levelLabels[v] || v) : '<span class="muted">—</span>';
    return `<section class="panel"><h3>מוסדות ללא חיבור לרשת החשמל · ${rows.length}</h3><p>מוסדות שאומת שאינם מחוברים לרשת ומוזנים מגנרטורים (קטגוריה 4). הרשימה מתעדכנת אוטומטית בכל קליטה. התראות בטיחות מוצגות ראשונות, בלי קשר לציון. מוסד עם חסמים לא יוצא מהרשימה.</p>
      ${rows.length ? `<div class="tablebox ep-table ep-wide"><table><thead><tr><th>מוסד</th><th>יישוב</th><th>תלמידים</th><th>עלות גנרטורים בשנה</th><th>מצב תשתיות</th><th>חסמים</th><th>היתכנות</th><th>תקציב נדרש</th><th>חיסכון נטו בשנה</th><th>דחיפות</th><th>בשלות</th><th>כדאיות</th><th>ציון</th><th>שלמות נתונים</th><th>סטטוס טיפול</th><th>הפעולה הבאה</th><th></th></tr></thead><tbody>${rows.map(r => { const p = r.priority || {}; return `<tr><td><button class="ep-link" data-card="${h(r.id)}"><b>${h(r.name)}</b></button><br><small>${h(r.id)}</small></td><td>${h(r.town)}</td><td>${nf(r.students)}</td><td>${money(r.econ.current)}</td><td>${h(M.display('infra_condition', M.val(r.facts, 'infra_condition'))) || '—'}</td><td>${r.barriers.filter(b => b.status !== 'resolved').map(b => h(b.title)).join('<br>') || '—'}</td><td>${h(M.display('feasibility', M.val(r.facts, 'feasibility'))) || '—'}</td><td>${money(M.num(r.facts, 'budget_required') ?? r.econ.investment)}</td><td>${money(r.econ.net)}</td><td>${p.urgency ? `<span class="ep-flag ${p.urgency === 'safety' || p.urgency === 'high' ? 'red' : ''}">${h(M.urgencyLabels[p.urgency])}</span>` : '—'}</td><td>${lvl(p.maturityLevel)}</td><td>${lvl(p.economicLevel)}</td><td title="${h(M.criteria.map(([k, l]) => l + ': ' + (p.sub?.[k] === null || p.sub?.[k] === undefined ? 'אין נתון' : Math.round(p.sub[k]))).join(' · '))}"><b>${p.score ?? 'אין מספיק נתונים'}</b>${p.score !== null && p.score !== undefined ? `<br><small>לפי ${p.coverage}% מהמשקל</small>` : ''}</td><td>${r.completeness}%</td><td>${h(M.display('treatment', M.val(r.facts, 'treatment'))) || (r.project ? h(M.projectStatuses[r.project.status]) : '—')}</td><td>${h(M.val(r.facts, 'next_action') || (r.project ? M.planProgress(r.project).stage : ''))}</td><td>${r.project ? `<button data-goplan="${h(r.project.id)}">לתוכנית</button>` : isAdmin() ? `<button class="primary" data-open-project="${h(r.id)}">פתיחת פרויקט חיבור לרשת</button>` : ''}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="notice ep-info">עדיין אין מוסדות שאומת שאינם מחוברים לרשת. כדי שמוסד יופיע כאן נדרש מידע מאומת על שני דברים: שאינו מחובר לרשת, ושמקור האספקה הראשי שלו הוא גנרטור. <button data-page="sources">למקורות המידע</button></div>'}</section>
      <section class="panel"><h3>מנגנון התעדוף</h3><p>הציון (0–100) מחושב רק כשיש נתונים לפחות לשלושה קריטריונים, ורק מהקריטריונים שיש להם נתונים. רכיבי "תלמידים", "עלויות" ו"חיסכון" יחסיים למוסד הגבוה ביותר בקבוצה.</p>
      <form class="ep-form" data-form="weights"><div class="ep-grid">${M.criteria.map(([k, l]) => `<label>${h(l)} (משקל)<input name="${k}" type="number" min="0" max="100" value="${w[k]}" ${isAdmin() ? '' : 'disabled'}></label>`).join('')}</div>${isAdmin() ? '<button type="submit">שמירת המשקלים</button>' : ''}</form></section>`;
  }

  // ---------- 6. Work plan ----------
  function plan() {
    const projects = S.state.projects, sel = projects.find(p => p.id === S.planProject) || null;
    const list = sel ? [sel] : projects, today = new Date().toISOString().slice(0, 10);
    const tasks = list.flatMap(p => p.payload.tasks.map(t => ({...t, project: p})));
    const views = [['table', 'טבלה'], ['kanban', 'לוח Kanban'], ['gantt', 'תרשים Gantt']];
    const head = `<section class="panel"><h3>תוכנית עבודה לחיבור מוסדות לרשת</h3>${projects.length ? `<div class="ep-filters"><label>פרויקט<select data-plan-project><option value="">כל הפרויקטים (${projects.length})</option>${projects.map(p => `<option value="${h(p.id)}" ${p.id === S.planProject ? 'selected' : ''}>${h(p.title)}</option>`).join('')}</select></label><div class="ep-seg">${views.map(([k, l]) => `<button type="button" data-view="${k}" aria-pressed="${S.planView === k}">${l}</button>`).join('')}</div><button data-act="export-plan">ייצוא ל־Excel</button></div>` : ''}
      ${!projects.length ? '<div class="notice ep-info">עדיין לא נפתחו פרויקטים. פרויקט נפתח מעמוד "מוסדות ללא חיבור לרשת" או מכרטיס המוסד, ותוכנית עבודה ראשונית בת 6 שלבים נוצרת אוטומטית.</div>' : ''}</section>`;
    if (!projects.length) return head;
    const summary = list.map(p => { const g = M.planProgress(p, today); return `<div class="ep-proj"><div><b>${h(p.title)}</b><small>${h(M.projectStatuses[p.status])} · אחראי: ${h(p.owner || '—')} · שלב: ${h(g.stage)}</small></div><span class="ep-meter wide"><i style="width:${g.percent}%"></i></span><span>${g.percent}%</span>${g.late.length ? `<span class="ep-flag red">${g.late.length} באיחור</span>` : ''}${g.blocked.length ? `<span class="ep-flag">${g.blocked.length} חסומות</span>` : ''}${isAdmin() ? `<button data-edit-project="${h(p.id)}">פרטי פרויקט</button>` : ''}</div>`; }).join('');
    let view = '';
    const stageName = s => M.planStages.find(x => x[0] === s)[1];
    if (S.planView === 'table') view = `<div class="tablebox ep-table ep-wide"><table><thead><tr>${sel ? '' : '<th>פרויקט</th>'}<th>שלב</th><th>משימה</th><th>אחראי</th><th>התחלה</th><th>יעד</th><th>סטטוס</th><th>תלויה ב־</th><th>מסמכים</th><th>תקציב</th><th>הערות</th></tr></thead><tbody>${tasks.map(t => `<tr ${isAdmin() ? `tabindex="0" data-task="${h(t.project.id)}|${h(t.id)}"` : ''} class="${t.due && t.due < today && t.state !== 'done' ? 'ep-late' : ''}">${sel ? '' : `<td>${h(t.project.title)}</td>`}<td>${h(stageName(t.stage))}</td><td>${h(t.title)}</td><td>${h(t.owner)}</td><td>${h(t.start)}</td><td>${h(t.due)}</td><td><span class="ep-status t-${t.state}">${h(M.taskStates[t.state])}</span></td><td>${h(t.depends_on.map(d => t.project.payload.tasks.find(x => x.id === d)?.title).filter(Boolean).join(', '))}</td><td>${h(t.docs)}</td><td>${t.budget ? money(t.budget) : ''}</td><td>${h(t.note)}</td></tr>`).join('')}</tbody></table></div>`;
    if (S.planView === 'kanban') view = `<div class="ep-kanban">${Object.entries(M.taskStates).map(([k, l]) => { const col = tasks.filter(t => t.state === k); return `<section><h4>${h(l)} · ${col.length}</h4>${col.slice(0, 120).map(t => `<button class="ep-kcard" ${isAdmin() ? `data-task="${h(t.project.id)}|${h(t.id)}"` : 'disabled'}><b>${h(t.title)}</b><small>${h(sel ? stageName(t.stage) : t.project.title)}${t.due ? ' · יעד ' + h(t.due) : ''}${t.owner ? ' · ' + h(t.owner) : ''}</small></button>`).join('')}</section>`; }).join('')}</div>`;
    if (S.planView === 'gantt') {
      const dated = tasks.filter(t => t.start || t.due);
      if (!dated.length) view = '<p class="muted">לתרשים Gantt נדרשים תאריכי התחלה או יעד במשימות. יש לעדכן תאריכים בטבלה.</p>';
      else {
        const ds = dated.flatMap(t => [t.start, t.due].filter(Boolean)).sort(), min = Date.parse(ds[0]), max = Date.parse(ds.at(-1)) + 86400000 * 7, span = max - min, pos = d => (Date.parse(d) - min) / span * 100;
        const months = []; for (let d = new Date(min); d <= max; d.setUTCMonth(d.getUTCMonth() + 1, 1)) months.push(new Date(d));
        view = `<div class="ep-gantt"><div class="ep-gantt-scale">${months.map(m => `<span style="right:${pos(m.toISOString().slice(0, 10))}%">${m.toLocaleDateString('he-IL', {month: 'short', year: '2-digit'})}</span>`).join('')}<i class="ep-today" style="right:${Math.min(100, Math.max(0, pos(today)))}%" title="היום"></i></div>${dated.map(t => { const s = t.start || t.due, e = t.due || t.start; return `<div class="ep-gantt-row"><span class="ep-gantt-label">${h(t.title)}${sel ? '' : ' · ' + h(t.project.title)}</span><div class="ep-gantt-track"><i class="t-${t.state}" style="right:${pos(s)}%;width:${Math.max(1, pos(e) - pos(s) + 1)}%" title="${h(t.title)}: ${h(s)} – ${h(e)} · ${h(M.taskStates[t.state])}"></i></div></div>`; }).join('')}</div>`;
      }
    }
    return head + `<section class="panel">${summary}</section><section class="panel">${view}${isAdmin() ? '<p class="muted">לחיצה על משימה פותחת עדכון: אחראי, תאריכים, סטטוס, תלות, מסמכים, תקציב והערות.</p>' : ''}</section>`;
  }
  function taskForm(pid, tid) {
    const p = S.state.projects.find(x => x.id === pid), t = p?.payload.tasks.find(x => x.id === tid); if (!t) return;
    dialog('עדכון משימה · ' + t.title, `<form class="ep-form" data-form="task" data-id="${h(pid)}" data-task="${h(tid)}"><div class="ep-grid">
      <label>סטטוס<select name="state">${Object.entries(M.taskStates).map(([k, l]) => `<option value="${k}" ${t.state === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>אחראי<input name="owner" maxlength="120" value="${h(t.owner)}"></label><label>תאריך התחלה<input name="start" type="date" value="${h(t.start)}"></label><label>תאריך יעד<input name="due" type="date" value="${h(t.due)}"></label>
      <label>תקציב (₪)<input name="budget" inputmode="decimal" value="${h(t.budget)}"></label><label>מסמכים<input name="docs" maxlength="1000" value="${h(t.docs)}"></label></div>
      <label>תלויה במשימות<select name="depends_on" multiple size="5">${p.payload.tasks.filter(x => x.id !== tid).map(x => `<option value="${h(x.id)}" ${t.depends_on.includes(x.id) ? 'selected' : ''}>${h(x.title)}</option>`).join('')}</select></label>
      <label>הערות<textarea name="note" maxlength="1500" rows="3">${h(t.note)}</textarea></label><button class="primary" type="submit">שמירה</button></form>`);
  }
  function projectForm(pid) {
    const p = S.state.projects.find(x => x.id === pid); if (!p) return;
    dialog('פרטי פרויקט', `<form class="ep-form" data-form="project" data-id="${h(pid)}"><div class="ep-grid"><label>שם הפרויקט<input name="title" required maxlength="160" value="${h(p.title)}"></label><label>אחראי מטעם המועצה<input name="owner" maxlength="120" value="${h(p.owner)}"></label><label>סטטוס<select name="status">${Object.entries(M.projectStatuses).map(([k, l]) => `<option value="${k}" ${p.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <h4>היסטוריה</h4><ol class="ep-timeline">${p.payload.history.slice(0, 40).map(x => `<li><time>${date(x.at)}</time> ${h(x.text)} <small>${h(x.by)}</small></li>`).join('')}</ol><button class="primary" type="submit">שמירה</button></form>`);
  }

  // ---------- 7. Barriers ----------
  function barriers() {
    const list = S.state.barriers, f = S.bf || {};
    const rows = list.filter(b => (!f.category || b.category === f.category) && (!f.status || b.status === f.status));
    const shared = list.filter(b => b.status !== 'resolved' && b.institutions.length >= 2);
    const common = {}; for (const b of list.filter(b => b.status !== 'resolved')) { const k = b.category + '|' + (b.responsible || ''); (common[k] ||= []).push(b); }
    const commonList = Object.entries(common).filter(([, l]) => l.length >= 2);
    return `<section class="panel"><div class="ep-sec-head"><h3>מאגר חסמים · ${list.length}</h3>${isAdmin() ? '<button class="primary" data-act="add-barrier">+ חסם חדש</button>' : ''}</div>
      <div class="ep-filters"><label>סוג<select data-bf="category"><option value="">הכול</option>${Object.entries(M.barrierTypes).map(([k, l]) => `<option value="${k}" ${f.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label><label>סטטוס<select data-bf="status"><option value="">הכול</option>${Object.entries(M.barrierStates).map(([k, l]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      ${rows.length ? `<div class="tablebox ep-table ep-wide"><table><thead><tr><th>חסם</th><th>סוג</th><th>מוסדות מושפעים</th><th>גוף אחראי</th><th>חומרה</th><th>נפתח</th><th>יעד להסרה</th><th>פעולות שבוצעו</th><th>סטטוס</th><th>השפעה על לו"ז</th><th>השפעה על תקציב</th></tr></thead><tbody>${rows.map(b => `<tr ${isAdmin() ? `tabindex="0" data-barrier="${h(b.id)}"` : ''}><td><b>${h(b.title)}</b><br><small>${h(b.description)}</small></td><td>${h(M.barrierTypes[b.category])}</td><td>${b.institutions.map(id => h(instName(id))).join('<br>')}${b.institutions.length >= 2 ? ' <span class="ep-flag green">רוחבי</span>' : ''}</td><td>${h(b.responsible)}</td><td><span class="ep-flag ${b.severity === 'high' ? 'red' : ''}">${h(M.severities[b.severity])}</span></td><td>${h(b.opened_on)}</td><td>${h(b.target_on)}</td><td>${h(b.actions)}</td><td>${h(M.barrierStates[b.status])}</td><td>${h(b.impact_schedule)}</td><td>${h(b.impact_budget)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">לא תועדו חסמים.</p>'}</section>
      <section class="panel"><h3>חסמים משותפים לטיפול רוחבי</h3>${shared.length ? `<ul>${shared.map(b => `<li><b>${h(b.title)}</b> · ${b.institutions.length} מוסדות · ${h(b.responsible || 'ללא גוף אחראי')}</li>`).join('')}</ul>` : '<p class="muted">אין חסם פתוח שמשויך ליותר ממוסד אחד.</p>'}
      ${commonList.length ? `<h4>חסמים מאותו סוג ואותו גוף אחראי</h4><ul>${commonList.map(([k, l]) => `<li>${h(M.barrierTypes[k.split('|')[0]])} · ${h(k.split('|')[1] || 'ללא גוף אחראי')}: ${l.length} חסמים. כדאי לבחון טיפול מאוחד.</li>`).join('')}</ul>` : ''}</section>`;
  }
  function barrierForm(id) {
    const b = id ? S.state.barriers.find(x => x.id === id) : {institutions: [], severity: 'medium', status: 'open', category: 'grid', opened_on: new Date().toISOString().slice(0, 10)};
    const opts = S.model.rows.slice().sort((a, c) => (a.category === 'generator' ? -1 : 0) - (c.category === 'generator' ? -1 : 0) || a.name.localeCompare(c.name, 'he'));
    dialog(id ? 'עריכת חסם' : 'חסם חדש', `<form class="ep-form" data-form="barrier" data-id="${h(id || '')}" data-version="${h(b.version || '')}"><div class="ep-grid">
      <label>כותרת<input name="title" required maxlength="200" value="${h(b.title || '')}"></label><label>סוג<select name="category">${Object.entries(M.barrierTypes).map(([k, l]) => `<option value="${k}" ${b.category === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>הגוף האחראי לפתרון<input name="responsible" maxlength="160" value="${h(b.responsible || '')}" list="epProviders"></label><label>חומרה<select name="severity">${Object.entries(M.severities).map(([k, l]) => `<option value="${k}" ${b.severity === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>מועד פתיחה<input name="opened_on" type="date" value="${h(b.opened_on || '')}"></label><label>תאריך יעד להסרה<input name="target_on" type="date" value="${h(b.target_on || '')}"></label>
      <label>סטטוס<select name="status">${Object.entries(M.barrierStates).map(([k, l]) => `<option value="${k}" ${b.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>השפעה על לוחות הזמנים<input name="impact_schedule" maxlength="2000" value="${h(b.impact_schedule || '')}"></label><label>השפעה על התקציב<input name="impact_budget" maxlength="2000" value="${h(b.impact_budget || '')}"></label></div>
      <label>תיאור<textarea name="description" rows="2" maxlength="2000">${h(b.description || '')}</textarea></label><label>פעולות שבוצעו<textarea name="actions" rows="2" maxlength="2000">${h(b.actions || '')}</textarea></label>
      <label>מוסדות מושפעים (Ctrl לבחירה מרובה)<select name="institutions" multiple size="8">${opts.map(r => `<option value="${h(r.id)}" ${b.institutions.includes(r.id) ? 'selected' : ''}>${h(r.name)} · ${h(r.town)} · ${h(r.id)}${r.category === 'generator' ? ' · ללא חיבור' : ''}</option>`).join('')}</select></label>
      <datalist id="epProviders">${PROVIDERS.map(p => `<option value="${h(p)}">`).join('')}</datalist><button class="primary" type="submit">שמירה</button></form>`);
  }

  // ---------- 8. Economics & insights ----------
  function economics() {
    const rows = S.model.rows.filter(r => r.category === 'generator'), st = S.state.settings, sc = st.scenarios;
    const tot = k => { const v = rows.map(r => r.econ[k]).filter(x => x !== null); return v.length ? money(v.reduce((a, b) => a + b, 0)) + (v.length < rows.length ? ` <small>(לפי ${v.length} מתוך ${rows.length})</small>` : '') : '—'; };
    const ins = S.insights;
    return `<section class="panel"><h3>השוואת עלויות: גנרטורים מול חיבור לרשת</h3><p>חיסכון שנתי נטו = עלות האספקה הנוכחית פחות עלות האספקה הצפויה אחרי החיבור. הוצאות הגנרטור לא מוצגות כחיסכון מלא. כל רכיב מסומן כ"בפועל", "אומדן" או "תחזית" לפי המקור. כשחסר נתון, התוצאה לא מחושבת.</p>
      <div class="ep-kpis small"><div class="ep-kpi static"><span>עלות שנתית כיום</span><strong>${tot('current')}</strong></div><div class="ep-kpi static"><span>עלות צפויה אחרי חיבור</span><strong>${tot('future')}</strong></div><div class="ep-kpi static"><span>חיסכון שנתי נטו</span><strong>${tot('net')}</strong></div><div class="ep-kpi static"><span>השקעה ראשונית</span><strong>${tot('investment')}</strong></div></div>
      ${rows.length ? `<div class="tablebox ep-table ep-wide"><table><thead><tr><th>מוסד</th><th>עלות כיום</th><th>פירוט</th><th>עלות אחרי חיבור</th><th>חיסכון נטו</th><th>השקעה</th><th>החזר (שנים)</th><th>מצטבר 5</th><th>מצטבר 10</th><th>מצטבר 20</th><th>שמרני / אופטימי (שנתי)</th><th>חסר / הנחות</th></tr></thead><tbody>${rows.map(r => { const e = r.econ, b = e.scenarios.base; return `<tr><td><button class="ep-link" data-card="${h(r.id)}">${h(r.name)}</button></td><td>${money(e.current)}</td><td><small>${e.currentParts.map(p => `${h(p.label)} ${money(p.value)} (${h(M.basisLabels[p.basis] || p.basis)})`).join('<br>')}</small></td><td>${money(e.future)}</td><td><b>${money(e.net)}</b></td><td>${money(e.investment)}</td><td>${b?.payback ? b.payback.toFixed(1) : '—'}</td><td>${money(b?.cumulative[5])}</td><td>${money(b?.cumulative[10])}</td><td>${money(b?.cumulative[20])}</td><td>${e.scenarios.conservative ? money(e.scenarios.conservative.net) + ' / ' + money(e.scenarios.optimistic.net) : '—'}</td><td><small>${h([...e.missing, ...e.assumptions].join(' · '))}</small></td></tr>`; }).join('')}</tbody></table></div>` : '<p class="muted">אין עדיין מוסדות בקטגוריה 4, ולכן אין מה לנתח.</p>'}</section>
      <section class="panel"><h3>הנחות החישוב</h3><form class="ep-form" data-form="econ"><div class="ep-grid">
      <label>תעריף חשמל לקוט"ש (₪) · משמש רק כשאין תעריף בכרטיס המוסד<input name="grid_tariff" inputmode="decimal" value="${h(st.grid_tariff ?? '')}" placeholder="ריק = לא מניחים" ${isAdmin() ? '' : 'disabled'}></label>
      <label>קוט"ש לליטר סולר · להערכת צריכה עתידית כשאין נתון צריכה<input name="kwh_per_liter" inputmode="decimal" value="${h(st.kwh_per_liter ?? '')}" placeholder="ריק = לא מניחים" ${isAdmin() ? '' : 'disabled'}></label>
      ${['conservative', 'base', 'optimistic'].map(k => `<label>תרחיש ${({conservative: 'שמרני', base: 'בסיסי', optimistic: 'אופטימי'})[k]}: מקדם חיסכון / מקדם השקעה<span class="ep-pair"><input name="${k}_s" inputmode="decimal" value="${sc[k].savings}" ${isAdmin() ? '' : 'disabled'}><input name="${k}_i" inputmode="decimal" value="${sc[k].investment}" ${isAdmin() ? '' : 'disabled'}></span></label>`).join('')}</div>
      <p class="muted">ברירת המחדל: אין הנחת תעריף ואין הנחת המרה, כדי שלא יוצג חיסכון שאינו מבוסס. משקלי התעדוף נשמרים יחד עם ההנחות.</p>${isAdmin() ? '<button type="submit">שמירת ההנחות</button>' : ''}</form></section>
      <section class="panel"><h3>תובנות אוטומטיות · ${ins.length}</h3>${ins.length ? ins.map(i => `<article class="ep-insight"><h4>${h(i.title)}</h4><p><b>על מה זה מבוסס:</b> ${h(i.basis)}</p><p><b>פעולה מומלצת:</b> ${h(i.action)}</p>${i.ids.length ? `<button class="ep-link" data-list='${h(JSON.stringify({ids: i.ids}))}' data-title="${h(i.title)}">${i.ids.length} מוסדות ←</button>` : ''}</article>`).join('') : '<p class="muted">אין תובנות. תובנות נוצרות רק כשיש נתונים שתומכים בהן.</p>'}</section>`;
  }

  // ---------- 9. Reports ----------
  const REPORTS = [
    ['status', 'תמונת מצב רשותית'], ['no_grid', 'רשימת מוסדות ללא חיבור לרשת'], ['by_town', 'מוסדות לפי יישוב'], ['annual_plan', 'תוכנית עבודה שנתית'], ['priority', 'דוח תעדוף'], ['barriers', 'דוח חסמים'],
    ['gen_costs', 'דוח עלויות גנרטורים'], ['savings', 'דוח חיסכון צפוי'], ['solar_inactive', 'דוח מערכות סולאריות לא פעילות'], ['progress', 'דוח התקדמות פרויקטים'], ['missing', 'דוח נתונים חסרים'], ['monthly', 'דוח מנהלים חודשי']];
  function reportData(id) {
    const rows = S.model.rows, red = rows.filter(r => r.category === 'generator'), d = S.dash, V = (r, k) => M.display(k, M.val(r.facts, k)), n = v => v === null || v === undefined ? '' : Math.round(v);
    const base = ['מוסד', 'סמל', 'יישוב', 'סוג'], b = r => [r.name, r.id, r.town, r.type];
    const statusRows = [['מדד', 'ערך'], ['מוסדות חינוך', d.total], ['מחוברים לרשת', d.connected], ['סולארי פעיל', d.solarActive], ['סולארי לא פעיל', d.solarInactive], ['ללא חיבור (גנרטור)', d.notConnected], ['טרם סווגו', d.unknown], ['תלמידים במוסדות על גנרטור (ידוע)', d.studentsRed.value], ['פרויקטים פעילים', d.activeProjects], ['חסמים פתוחים', S.state.barriers.filter(x => x.status !== 'resolved').length], ['עלות גנרטורים שנתית (ידוע)', n(d.generatorCost.value)], ['חיסכון נטו שנתי (ידוע)', n(d.savings.value)], ['השלמת נתונים %', d.dataCompletion], ['ביצוע תוכנית %', d.planCompletion ?? '']];
    const towns = [...new Set(rows.map(r => r.town))].sort().map(t => { const l = rows.filter(r => r.town === t); return [t, l.length, ...Object.keys(C).map(k => l.filter(r => r.category === k).length)]; });
    const tasks = S.state.projects.flatMap(p => p.payload.tasks.map(t => [p.title, M.planStages.find(s => s[0] === t.stage)[1], t.title, t.owner, t.start, t.due, M.taskStates[t.state], t.budget ? +t.budget : '', t.note]));
    const planHead = ['פרויקט', 'שלב', 'משימה', 'אחראי', 'התחלה', 'יעד', 'סטטוס', 'תקציב', 'הערות'];
    const map = {
      status: [statusRows],
      no_grid: [[[...base, 'תלמידים', 'עלות גנרטורים', 'מצב תשתיות', 'היתכנות', 'דחיפות', 'ציון', 'סטטוס טיפול', 'הפעולה הבאה'], ...red.map(r => [...b(r), r.students ?? '', n(r.econ.current), V(r, 'infra_condition'), V(r, 'feasibility'), M.urgencyLabels[r.priority?.urgency] || '', r.priority?.score ?? '', V(r, 'treatment'), M.val(r.facts, 'next_action') || ''])]],
      by_town: [[['יישוב', 'סה"כ', ...Object.keys(C).map(k => C[k].name)], ...towns]],
      annual_plan: [[planHead, ...tasks]],
      priority: [[[...base, 'ציון', 'כיסוי משקל %', ...M.criteria.map(c => c[1]), 'דחיפות', 'בשלות', 'כדאיות'], ...red.map(r => [...b(r), r.priority?.score ?? '', r.priority?.coverage ?? '', ...M.criteria.map(([k]) => r.priority?.sub[k] === null || r.priority?.sub[k] === undefined ? '' : Math.round(r.priority.sub[k])), M.urgencyLabels[r.priority?.urgency] || '', M.levelLabels[r.priority?.maturityLevel] || '', M.levelLabels[r.priority?.economicLevel] || ''])]],
      barriers: [[['חסם', 'סוג', 'מוסדות', 'גוף אחראי', 'חומרה', 'נפתח', 'יעד', 'סטטוס', 'פעולות', 'השפעה על לו"ז', 'השפעה על תקציב'], ...S.state.barriers.map(x => [x.title, M.barrierTypes[x.category], x.institutions.map(instName).join('; '), x.responsible, M.severities[x.severity], x.opened_on, x.target_on, M.barrierStates[x.status], x.actions, x.impact_schedule, x.impact_budget])]],
      gen_costs: [[[...base, 'עלות שנתית', 'פירוט', 'חסר'], ...red.map(r => [...b(r), n(r.econ.current), r.econ.currentParts.map(p => `${p.label} ${Math.round(p.value)} (${M.basisLabels[p.basis] || p.basis})`).join('; '), r.econ.missing.join('; ')])]],
      savings: [[[...base, 'עלות כיום', 'עלות אחרי חיבור', 'חיסכון נטו', 'השקעה', 'החזר (שנים)', 'מצטבר 5', 'מצטבר 10', 'מצטבר 20', 'חיסכון שמרני', 'חיסכון אופטימי', 'הנחות'], ...red.map(r => { const e = r.econ, s = e.scenarios.base; return [...b(r), n(e.current), n(e.future), n(e.net), n(e.investment), s?.payback ? +s.payback.toFixed(1) : '', n(s?.cumulative[5]), n(s?.cumulative[10]), n(s?.cumulative[20]), n(e.scenarios.conservative?.net), n(e.scenarios.optimistic?.net), e.assumptions.join('; ')]; })]],
      solar_inactive: [[[...base, 'מצב', 'הספק kWp', 'סיבת אי-פעילות', 'תקלות', 'קבלן', 'פעולות נדרשות'], ...rows.filter(r => r.category === 'grid_solar_inactive').map(r => [...b(r), V(r, 'solar_status'), M.val(r.facts, 'solar_kwp') || '', V(r, 'solar_inactive_reason'), V(r, 'solar_faults'), V(r, 'solar_contractor'), V(r, 'solar_actions')])]],
      progress: [[['פרויקט', 'מוסד', 'סטטוס', 'אחראי', 'שלב נוכחי', 'משימות שבוצעו', 'סה"כ משימות', '%', 'באיחור', 'חסומות'], ...S.state.projects.map(p => { const g = M.planProgress(p); return [p.title, instName(p.institution_id), M.projectStatuses[p.status], p.owner, g.stage, g.done, g.total, g.percent, g.late.length, g.blocked.length]; })]],
      missing: [[[...base, 'קטגוריה', 'שלמות %', 'שדות מרכזיים חסרים', 'סיבת אי-סיווג'], ...rows.filter(r => r.completeness < 100).map(r => [...b(r), C[r.category].name, r.completeness, M.CORE.filter(k => M.val(r.facts, k) === undefined).map(k => M.fieldMap[k].label).join('; '), r.category === 'unknown' ? r.reasons.join('; ') : ''])]],
    };
    map.monthly = [statusRows, map.no_grid[0], map.barriers[0].slice(0, 1).concat(S.state.barriers.filter(x => x.status !== 'resolved').map(x => [x.title, M.barrierTypes[x.category], x.institutions.map(instName).join('; '), x.responsible, M.severities[x.severity], x.opened_on, x.target_on, M.barrierStates[x.status], x.actions, x.impact_schedule, x.impact_budget])), map.progress[0], [['תובנה', 'בסיס', 'פעולה מומלצת'], ...S.insights.map(i => [i.title, i.basis, i.action])]];
    return map[id];
  }
  const sheetNames = {monthly: ['תמונת מצב', 'ללא חיבור', 'חסמים פתוחים', 'התקדמות', 'תובנות']};
  function reports() {
    return `<section class="panel"><h3>דוחות ובקרה</h3><p>כל דוח מופק מהנתונים הנוכחיים במודול. Excel יורד כקובץ xlsx. PDF נפתח בחלון ההדפסה של הדפדפן: בוחרים "שמירה כ־PDF".</p>
      <div class="ep-reports">${REPORTS.map(([id, l]) => `<div class="ep-report-item"><b>${h(l)}</b><span>${nf(reportData(id).reduce((n, t) => n + Math.max(0, t.length - 1), 0))} שורות</span><button data-xlsx="${id}">Excel</button><button data-pdf="${id}">PDF</button></div>`).join('')}</div></section>
      <section class="panel"><h3>יומן שינויים</h3><div class="tablebox ep-table"><table><thead><tr><th>מועד</th><th>משתמש</th><th>פעולה</th><th>פרטים</th></tr></thead><tbody>${S.state.audit.slice(0, 100).map(a => `<tr><td>${new Date(a.at * 1000).toLocaleString('he-IL')}</td><td>${h(a.actor)}</td><td>${h(a.action)} · ${h(a.entity)}</td><td>${h(a.detail)}</td></tr>`).join('') || '<tr><td colspan="4">אין</td></tr>'}</tbody></table></div></section>`;
  }
  function download(name, bytes) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], {type: X.MIME.xlsx})); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  function exportReport(id) { const l = REPORTS.find(r => r[0] === id)[1], data = reportData(id); download(`${l} ${new Date().toISOString().slice(0, 10)}.xlsx`, X.writeXlsx(data.map((rows, i) => ({name: sheetNames[id]?.[i] || l, rows})))); }
  function printReport(id) {
    const l = REPORTS.find(r => r[0] === id)[1], data = reportData(id);
    let p = document.getElementById('epPrint'); if (!p) { p = document.createElement('div'); p.id = 'epPrint'; p.setAttribute('dir', 'rtl'); document.body.append(p); }
    p.innerHTML = `<h1>${h(l)}</h1><p>מנהלת ידע ואנרגיה · אטלס נווה מדבר · אגף ההנדסה · הופק ${new Date().toLocaleString('he-IL')}</p><p>הנתונים מבוססים רק על מקורות שנקלטו ואושרו במודול. ערך חסר מסומן בתא ריק.</p>${data.map((rows, i) => `${sheetNames[id] ? `<h2>${h(sheetNames[id][i])}</h2>` : ''}<table><thead><tr>${rows[0].map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${h(c)}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${rows[0].length}">אין נתונים</td></tr>`}</tbody></table>`).join('')}`;
    document.body.classList.add('ep-printing'); const done = () => { document.body.classList.remove('ep-printing'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done); window.print(); setTimeout(done, 1500);
  }

  // ---------- Events ----------
  async function handler(e) {
    const t = e.target.closest('button, tr[data-card], tr[data-task], tr[data-barrier], [data-card]'); if (!t) return;
    const d = t.dataset;
    if (d.page) return go(d.page);
    if (d.act === 'close') return closeDialog();
    if (d.act === 'reload') return load();
    if (d.list) { const f = JSON.parse(d.list); if (f.ids) { const ids = new Set(f.ids); dialog(d.title + ' · ' + ids.size, `<ul class="ep-idlist">${[...ids].map(id => `<li><button class="ep-link" data-card="${h(id)}">${h(instName(id))}</button></li>`).join('')}</ul>`); return; } return showList(d.title, f); }
    if (d.card) return card(d.card);
    if (d.history) { const [i, k] = d.history.split('|'); return history(i, k); }
    if (d.edit) { const [i, g] = d.edit.split('|'); return editForm(i, g); }
    if (d.sort) { S.sort = {key: d.sort, dir: S.sort.key === d.sort ? -S.sort.dir : 1}; return mount(); }
    if (d.act === 'clear') { S.f = {}; return mount(); }
    if (d.act === 'export-registry') { const rows = listFilter(S.f); download(`מאגר מוסדות חינוך – חיבורי חשמל ${new Date().toISOString().slice(0, 10)}.xlsx`, X.writeXlsx([{name: 'מוסדות', rows: [[...regCols.map(c => c[1]), ...M.fields.map(f => f.label)], ...rows.map(r => [r.name, r.id, r.town, r.type, r.students ?? '', ...['grid_connected', 'main_supply', 'has_solar', 'solar_status', 'has_generator'].map(k => M.display(k, M.val(r.facts, k))), C[r.category].name, r.priority?.score ?? '', M.display('treatment', M.val(r.facts, 'treatment')), r.sources.join('; '), r.lastVerified, r.completeness, ...M.fields.map(f => { const v = M.val(r.facts, f.key); return v === undefined ? '' : f.type === 'number' || f.type === 'money' ? +v : M.display(f.key, v); })])]}])); return; }
    if (d.act === 'add-source') return sourceForm();
    if (d.editSource) return sourceForm(d.editSource);
    if (d.report) { S.lastReport = S.state.sources.find(s => s.id === d.report); return mount(); }
    if (d.act === 'close-report') { S.lastReport = null; return mount(); }
    if (d.act === 'template') return download('תבנית קליטה – חיבורי חשמל.xlsx', X.writeXlsx([{name: 'מוסדות', rows: [['סמל מוסד', 'שם מוסד', 'יישוב', 'תאריך מידע', ...M.fields.map(f => f.label)]]}]));
    if (d.revert) { const s = S.state.sources.find(x => x.id === d.revert); const note = prompt(`ביטול קליטת "${s.name}". הנתונים יוסרו מהסיווג ויישמרו בהיסטוריה. סיבה:`); if (note === null) return; return act(() => api('/api/edu-power/sources/revert', {id: s.id, note}), 'הקליטה בוטלה'); }
    if (d.decide) { const ids = [...document.querySelectorAll('[data-pick]:checked')].map(c => c.dataset.pick); if (!ids.length) return toast('לא נבחרו רשומות.', true); const note = d.decide === 'reject' ? prompt('סיבת הדחייה:') : ''; if (note === null) return; const r = await act(() => api('/api/edu-power/observations/decide', {ids, action: d.decide, note: note || ''}), 'עודכן'); if (r?.errors?.length) toast(r.errors.join(' · '), true); return; }
    if (d.openProject) { const owner = prompt('אחראי מטעם המועצה (אפשר להשאיר ריק):', ''); if (owner === null) return; closeDialog(); try { const r = await api('/api/edu-power/projects/open', {institution_id: d.openProject, owner}); toast('נפתח פרויקט עם תוכנית עבודה ראשונית'); await reloadQuiet(); S.planProject = r.id; go('plan'); } catch (err) { toast(err.message, true); if (err.data?.id) { S.planProject = err.data.id; go('plan'); } } return; }
    if (d.goplan) { closeDialog(); S.planProject = d.goplan; return go('plan'); }
    if (d.view) { S.planView = d.view; return mount(); }
    if (d.act === 'export-plan') return exportReport('annual_plan');
    if (d.task) { const [p, k] = d.task.split('|'); return taskForm(p, k); }
    if (d.editProject) return projectForm(d.editProject);
    if (d.act === 'add-barrier') return barrierForm();
    if (d.barrier) return barrierForm(d.barrier);
    if (d.xlsx) return exportReport(d.xlsx);
    if (d.pdf) return printReport(d.pdf);
  }
  function onChange(e) {
    const t = e.target;
    if (t.dataset.f !== undefined) { S.f = {...S.f, [t.dataset.f]: t.value}; if (!t.value) delete S.f[t.dataset.f]; const pos = t.selectionStart; mount(); const n = document.querySelector(`[data-f="${t.dataset.f}"]`); if (n && t.type === 'search') { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} } return; }
    if (t.dataset.act === 'pick-all') { document.querySelectorAll('[data-pick]').forEach(c => c.checked = t.checked); return; }
    if (t.dataset.bf !== undefined) { S.bf = {...(S.bf || {}), [t.dataset.bf]: t.value}; return mount(); }
    if (t.matches('[data-plan-project]')) { S.planProject = t.value; return mount(); }
    if (t.dataset.assign !== undefined) {
      if (t.value === '__all') { const id = prompt('סמל המוסד במאגר (מספר):'); if (!id) { t.value = ''; return; } if (!byId(id.trim())) { toast('סמל לא נמצא במאגר.', true); t.value = ''; return; } return act(() => api('/api/edu-power/observations/decide', {ids: [t.dataset.assign], action: 'assign', institution_id: id.trim()}), 'שויך למוסד. עכשיו אפשר לאשר.'); }
      if (t.value) return act(() => api('/api/edu-power/observations/decide', {ids: [t.dataset.assign], action: 'assign', institution_id: t.value}), 'שויך למוסד. עכשיו אפשר לאשר.');
    }
  }
  async function submit(e) {
    const form = e.target.closest('form[data-form]'); if (!form) return; e.preventDefault();
    const fd = new FormData(form), v = Object.fromEntries(fd.entries()), kind = form.dataset.form, btn = form.querySelector('[type=submit]');
    if (btn) btn.disabled = true;
    try {
      if (kind === 'source') {
        const file = fd.get('file'), meta = {name: v.name, provider: v.provider, kind: v.kind, produced_on: v.produced_on, trusted: !!v.trusted, note: v.note, basis: v.basis, replaces_id: v.replaces_id || ''};
        if (file && file.size) {
          if (file.size > X.LIMITS.file) throw Error('הקובץ גדול מ־10MB.');
          meta.file_name = file.name; btn.textContent = 'מעלה וקולט…';
          const r = await api('/api/edu-power/sources/upload?meta=' + encodeURIComponent(JSON.stringify(meta)), new Uint8Array(await file.arrayBuffer()), true);
          closeDialog(); await reloadQuiet(); S.lastReport = S.state.sources.find(s => s.id === r.id); S.page = 'sources'; mount(); toast('המקור נקלט: ' + (SOURCE_STATUS[r.status] || r.status));
        } else {
          if (['excel', 'csv', 'word', 'pdf', 'image'].includes(v.kind)) throw Error('לסוג מקור זה יש לבחור קובץ.');
          await api('/api/edu-power/sources/create', {...meta, url: v.url}); closeDialog(); await reloadQuiet(); toast('המקור נשמר');
        }
      } else if (kind === 'source-edit') { await api('/api/edu-power/sources/update', {id: form.dataset.id, name: v.name, provider: v.provider, produced_on: v.produced_on, note: v.note, trusted: !!v.trusted, url: v.url}); closeDialog(); await reloadQuiet(); toast('נשמר'); }
      else if (kind === 'manual') {
        const r = byId(form.dataset.id), values = {};
        for (const f of M.fields.filter(x => x.group === form.dataset.group)) { const nv = (v[f.key] ?? '').trim(), ov = r.facts[f.key]?.value ?? ''; if (nv !== String(ov)) values[f.key] = nv === '' ? null : nv; }
        if (!Object.keys(values).length) throw Error('לא שונה אף ערך.');
        await api('/api/edu-power/manual', {institution_id: form.dataset.id, values, basis: v._basis, observed_on: v._date || '', source_id: v._source || '', note: v._note || ''});
        await reloadQuiet(); card(form.dataset.id); toast('הנתונים נשמרו והסיווג עודכן');
      } else if (kind === 'task') {
        const p = S.state.projects.find(x => x.id === form.dataset.id), t = p.payload.tasks.find(x => x.id === form.dataset.task);
        await api('/api/edu-power/projects/update', {id: p.id, version: p.version, kind: 'task', task: {id: t.id, state: v.state, owner: v.owner, start: v.start, due: v.due, budget: v.budget, docs: v.docs, note: v.note, depends_on: fd.getAll('depends_on')}});
        closeDialog(); await reloadQuiet(); toast('המשימה עודכנה');
      } else if (kind === 'project') {
        const p = S.state.projects.find(x => x.id === form.dataset.id);
        await api('/api/edu-power/projects/update', {id: p.id, version: p.version, kind: 'meta', title: v.title, owner: v.owner, status: v.status}); closeDialog(); await reloadQuiet(); toast('נשמר');
      } else if (kind === 'barrier') {
        await api('/api/edu-power/barriers/save', {id: form.dataset.id || undefined, version: form.dataset.version ? +form.dataset.version : undefined, ...v, institutions: fd.getAll('institutions')}); closeDialog(); await reloadQuiet(); toast('החסם נשמר');
      } else if (kind === 'weights' || kind === 'econ') {
        const st = S.state.settings, weights = kind === 'weights' ? Object.fromEntries(M.criteria.map(([k]) => [k, +v[k]])) : st.weights;
        const scenarios = kind === 'econ' ? Object.fromEntries(['conservative', 'base', 'optimistic'].map(k => [k, {savings: +v[k + '_s'], investment: +v[k + '_i']}])) : st.scenarios;
        await api('/api/edu-power/settings', {weights, scenarios, grid_tariff: kind === 'econ' ? v.grid_tariff : st.grid_tariff, kwh_per_liter: kind === 'econ' ? v.kwh_per_liter : st.kwh_per_liter}); await reloadQuiet(); toast('ההגדרות נשמרו והחישובים עודכנו');
      }
    } catch (err) { toast(err.message, true); }
    finally { if (btn?.isConnected) { btn.disabled = false; } }
  }
  function keydown(e) { if (e.key === 'Enter' && e.target.matches('tr[data-card], tr[data-task], tr[data-barrier]')) handler(e); }

  // ---------- Registration: one navigation entry ----------
  tabs[TAB] = 'חיבורי חשמל במוסדות החינוך';
  $('nav').insertAdjacentHTML('beforeend', `<button data-tab="${TAB}">${tabs[TAB]}</button>`);
  const previousTab = tab;
  tab = function (index) {
    previousTab(index);
    if (index !== TAB || !active()) { if (S.map) { S.map.remove(); S.map = null; } return; }
    $('title').textContent = tabs[TAB];
    $('subtitle').textContent = 'ניהול, סיווג ותעדוף חיבור מוסדות החינוך לרשת החשמל';
    $('stats').hidden = true;
    $('other').innerHTML = '<section id="eduPower" dir="rtl" aria-label="ניהול חיבורי חשמל במוסדות החינוך"></section>';
    const root = $('eduPower'); root.addEventListener('click', handler); root.addEventListener('change', onChange); root.addEventListener('input', e => { if (e.target.type === 'search') onChange(e); }); root.addEventListener('submit', submit); root.addEventListener('keydown', keydown);
    if (S.state) mount(); else load();
  };
})();

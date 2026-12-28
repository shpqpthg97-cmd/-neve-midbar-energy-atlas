/* Module: general projects (tab 21). Topics, project cards, project file, board, timeline, dashboard.
   Self-contained: its own data (/api/portfolio/*), rules (portfolio-model.js) and styles (portfolio.css). */
(() => {
  'use strict';
  const M = NMPortfolio, X = NMEduExtract, TAB = 21, h = esc;
  const VIEWS = [['projects', 'פרויקטים', 'layout-grid'], ['board', 'לוח שלבים', 'columns-3'], ['timeline', 'לוח זמנים', 'chart-gantt'], ['dashboard', 'דשבורד', 'layout-dashboard']];
  const HEALTH_ICON = {red: 'circle-alert', amber: 'triangle-alert', gray: 'circle-help', green: 'circle-check', paused: 'circle-pause', done: 'flag', cancelled: 'archive'};
  const S = {state: null, model: null, error: '', loading: false, view: 'projects', topic: '', q: '', health: '', archived: false, project: '', tab: 'overview', drafts: {}, busy: ''};
  const active = () => !!document.querySelector(`[data-tab="${TAB}"].active`);
  const isAdmin = () => S.state?.role === 'admin';
  const icon = n => `<svg class="ds-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${NMPortfolioIcons[n] || ''}</svg>`;
  const nf = n => Math.round(n).toLocaleString('he-IL'), money = n => n === null || n === undefined ? 'לא הוזן' : nf(n) + '\u00a0₪';
  const date = s => s ? s.split('-').reverse().map(Number).join('.') : '';
  const when = n => new Date(n * 1000).toLocaleString('he-IL', {timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'short'});
  const size = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const options = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${h(k)}" ${k === v ? 'selected' : ''}>${h(l)}</option>`).join('');
  const pill = k => `<span class="pf-health ${k}">${icon(HEALTH_ICON[k])}${M.HEALTH[k]}</span>`;
  const plural = (n, one, many) => n === 1 ? one : nf(n) + ' ' + many;
  const find = id => S.model?.projects.find(p => p.id === id);
  const draft = (form, name, value = '') => S.drafts[form + '|' + name] ?? value;
  const clearDrafts = form => { for (const k of Object.keys(S.drafts)) if (k.startsWith(form + '|')) delete S.drafts[k]; };

  // ---------- Data ----------
  async function api(path, body, raw) {
    const r = await fetch('/api/portfolio' + path, body === undefined ? {credentials: 'same-origin'} : {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': raw ? 'application/octet-stream' : 'application/json'}, body: raw ? body : JSON.stringify(body)});
    let j = {}; try { j = await r.json(); } catch {}
    if (!r.ok) { const e = Error(j.error || (r.status === 401 ? 'יש להתחבר מחדש.' : 'הפעולה נכשלה. יש לנסות שוב.')); e.code = j.code; e.status = r.status; throw e; }
    return j;
  }
  async function refresh() { S.state = await api('/state'); S.model = M.build(S.state); S.error = ''; }
  async function load() {
    if (S.loading) return; S.loading = true; S.error = ''; mount();
    try { await refresh(); } catch (e) { S.error = e.message; } finally { S.loading = false; if (active()) mount(); }
  }
  // After a write that failed on a conflict the current data is fetched, but the typed text is kept.
  async function save(path, body, ok) {
    try { const r = await api(path, body); await refresh(); mount(); if (ok) toast(ok); return r; }
    catch (e) { if (e.status === 409 || e.status === 404) await refresh().catch(() => {}); mount(); toast(e.message, true); return null; }
  }
  function toast(message, bad) { document.querySelectorAll('.pf-toast').forEach(t => t.remove()); const t = document.createElement('div'); t.className = 'pf-toast' + (bad ? ' bad' : ''); t.setAttribute('role', bad ? 'alert' : 'status'); t.textContent = message; (document.querySelector('dialog[open]') || document.body).append(t); setTimeout(() => t.remove(), bad ? 7000 : 3500); }

  // ---------- Shell ----------
  function mount() {
    const root = document.getElementById('portfolio'); if (!root) return;
    if (S.error) { root.innerHTML = `<div class="notice">${h(S.error)} <button type="button" data-act="reload">לנסות שוב</button></div>`; return; }
    if (!S.model) { root.innerHTML = '<p class="muted">טוען את הפרויקטים…</p>'; return; }
    const p = S.project && find(S.project);
    if (S.project && !p) S.project = '';
    root.innerHTML = p ? projectPage(p) : `<div class="pf-toolbar"><nav class="pf-views" aria-label="תצוגות">${VIEWS.map(([k, l, i]) => `<button type="button" data-view="${k}" aria-pressed="${S.view === k}">${icon(i)}${l}</button>`).join('')}</nav>${isAdmin() ? `<div class="pf-actions"><button type="button" data-act="topics">ניהול נושאים</button><button type="button" class="primary" data-act="new">${icon('plus')}פרויקט חדש</button></div>` : ''}</div>${topicTiles()}${({projects: projectsView, board, timeline, dashboard})[S.view]()}`;
  }
  const visible = () => S.model.projects.filter(p => !!p.archived === S.archived && (!S.topic || p.topic_id === S.topic) && (!S.health || p.health.key === S.health) && (!S.q || [p.name, p.location, p.owner, p.partner, p.situation, p.next_step].join(' ').toLowerCase().includes(S.q.toLowerCase())));
  function topicTiles() {
    const live = S.model.projects.filter(p => !p.archived), tile = (id, name, ic, rows) => {
      const red = rows.filter(p => p.health.key === 'red').length;
      return `<button type="button" class="pf-topic" data-topic="${h(id)}" aria-pressed="${S.topic === id}"><span class="pf-topic-icon">${icon(ic)}</span><b>${h(name)}</b><span class="pf-topic-count">${plural(rows.length, 'פרויקט אחד', 'פרויקטים')}</span>${red ? `<span class="pf-topic-red">${icon('circle-alert')}${red === 1 ? 'אחד דורש טיפול' : red + ' דורשים טיפול'}</span>` : ''}</button>`;
    };
    return `<div class="pf-topics" role="group" aria-label="נושאים">${tile('', 'כל הנושאים', 'folder-kanban', live)}${S.model.topics.filter(t => !t.archived).map(t => tile(t.id, t.name, t.icon, live.filter(p => p.topic_id === t.id))).join('')}</div>`;
  }

  // ---------- Projects ----------
  const steps = p => { const i = M.stageIndex(p.stage); return `<span class="pf-steps" role="img" aria-label="שלב ${i + 1} מתוך ${M.STAGES.length}: ${M.stageLabel[p.stage]}">${M.STAGES.map((_, n) => `<i class="${n < i || p.stage === 'done' ? 'past' : n === i ? 'now' : ''}"></i>`).join('')}</span>`; };
  function card(p) {
    const late = p.target && p.target < S.model.day && p.stage !== 'done';
    return `<article class="pf-card ${p.health.key}"><div class="pf-card-top">${pill(p.health.key)}${p.priority === 'high' ? '<span class="pf-tag">עדיפות גבוהה</span>' : ''}</div>
      <h4><button type="button" data-open="${h(p.id)}">${h(p.name)}</button></h4>
      <div class="pf-stage">${steps(p)}<small>${M.stageLabel[p.stage]}</small></div>
      <p class="pf-clamp">${p.situation ? h(p.situation) : '<span class="muted">טרם נכתב מצב נוכחי</span>'}</p>
      ${p.next_step ? `<p class="pf-next"><b>הצעד הבא:</b> ${h(p.next_step)}</p>` : ''}
      <dl class="pf-mini"><div><dt>מנהל</dt><dd>${h(p.owner) || 'לא נקבע'}</dd></div><div><dt>יעד</dt><dd class="${late ? 'pf-late' : ''}">${date(p.target) || 'לא נקבע'}</dd></div><div><dt>אבני דרך</dt><dd>${p.progress.total ? `${p.progress.done} מתוך ${p.progress.total}` : 'אין'}</dd></div></dl>
      ${isAdmin() ? `<div class="pf-card-foot"><button type="button" data-open="${h(p.id)}" data-ptab="documents">${icon('paperclip')}${plural(p.documents.length, 'מסמך אחד', 'מסמכים')}</button><button type="button" data-open="${h(p.id)}" data-ptab="notes">${icon('message-square')}${plural(p.notes.length, 'הערה אחת', 'הערות')}</button></div>` : ''}</article>`;
  }
  function projectsView() {
    const rows = visible(), topics = S.model.topics.filter(t => S.topic ? t.id === S.topic : (!t.archived || rows.some(p => p.topic_id === t.id)));
    const filtering = S.q || S.health || S.archived;
    const filters = `<div class="pf-filters"><label>חיפוש<input type="search" data-f="q" value="${h(S.q)}" placeholder="שם, מיקום, מנהל או קבלן"></label><label>מצב<select data-f="health"><option value="">הכול</option>${options(M.HEALTH, S.health)}</select></label>${isAdmin() ? `<label class="pf-check"><input type="checkbox" data-f="archived" ${S.archived ? 'checked' : ''}>הצגת הארכיון</label>` : ''}</div>`;
    const sections = topics.map(t => {
      const list = rows.filter(p => p.topic_id === t.id).sort((a, b) => M.HEALTH_ORDER.indexOf(a.health.key) - M.HEALTH_ORDER.indexOf(b.health.key) || b.updated_at - a.updated_at);
      if (!list.length && filtering) return '';
      return `<section class="pf-section"><header><h3>${icon(t.icon)}${h(t.name)}<span class="pf-count">${list.length}</span></h3>${isAdmin() && !t.archived && !S.archived ? `<button type="button" data-act="new" data-topic-id="${h(t.id)}">${icon('plus')}הוספת פרויקט</button>` : ''}</header>${list.length ? `<div class="pf-cards">${list.map(card).join('')}</div>` : `<p class="pf-none">אין עדיין פרויקטים בנושא הזה.</p>`}</section>`;
    }).join('');
    return filters + (sections || `<p class="pf-none">${S.archived ? 'אין פרויקטים בארכיון שמתאימים לסינון.' : 'אין פרויקטים שמתאימים לסינון.'} <button type="button" data-act="clear">ניקוי הסינון</button></p>`);
  }

  // ---------- Board ----------
  function board() {
    const rows = S.model.projects.filter(p => !p.archived && p.status !== 'cancelled' && (!S.topic || p.topic_id === S.topic));
    return `${isAdmin() ? '<p class="muted">גוררים כרטיס לעמודה אחרת, או בוחרים שלב בתחתית הכרטיס.</p>' : ''}<div class="pf-board" tabindex="0" role="region" aria-label="לוח שלבים">${M.STAGES.map(([k, l]) => { const list = rows.filter(p => p.stage === k); return `<section data-drop="${k}"><h4>${l}<span class="pf-count">${list.length}</span></h4>${list.map(p => `<div class="pf-kcard" ${isAdmin() ? `draggable="true" data-drag="${h(p.id)}"` : ''}>${pill(p.health.key)}<button type="button" class="pf-link" data-open="${h(p.id)}">${h(p.name)}</button><small>${h(p.topic?.name)}${p.target ? ' · יעד ' + date(p.target) : ''}</small>${isAdmin() ? `<select data-stage-of="${h(p.id)}" aria-label="שלב הפרויקט ${h(p.name)}">${options(M.stageLabel, p.stage)}</select>` : ''}</div>`).join('')}</section>`; }).join('')}</div>`;
  }
  async function setStage(id, stage) {
    const p = find(id); if (!p || p.stage === stage) return;
    const open = p.milestones.filter(m => m.state !== 'done').length;
    if (stage === 'done' && open && !confirm(`${open === 1 ? 'נותרה אבן דרך פתוחה' : `נותרו ${open} אבני דרך פתוחות`} בפרויקט. לסמן אותו כהושלם בכל זאת?`)) return mount();
    await save('/projects/progress', {id, version: p.version, stage}, 'השלב עודכן: ' + M.stageLabel[stage]);
  }

  // ---------- Timeline ----------
  function timeline() {
    const rows = S.model.projects.filter(p => !p.archived && p.status !== 'cancelled' && (!S.topic || p.topic_id === S.topic)), day = S.model.day;
    const from = p => p.start_on || M.today(p.created_at * 1000), dated = rows.filter(p => p.target), missing = rows.filter(p => !p.target);
    if (!dated.length) return '<p class="pf-none">לוח הזמנים מציג פרויקטים שנקבע להם תאריך יעד. עדיין אין כאלה.</p>';
    const points = [day, ...dated.flatMap(p => [from(p), p.target, p.finished_on, ...p.milestones.map(m => m.due)])].filter(Boolean).sort();
    const start = points[0].slice(0, 8) + '01', e = new Date(points.at(-1) + 'T00:00:00Z'), end = new Date(Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
    const span = Math.max(1, M.days(start, end)), at = d => Math.max(0, Math.min(100, M.days(start, d) / span * 100)).toFixed(2);
    const months = []; for (let d = new Date(start + 'T00:00:00Z'); d.toISOString().slice(0, 10) < end; d.setUTCMonth(d.getUTCMonth() + 1)) months.push(d.toISOString().slice(0, 10));
    const step = Math.ceil(months.length / 12), ticks = months.filter((_, i) => i % step === 0);
    const line = p => { const a = from(p) < p.target ? from(p) : p.target; return `<div class="pf-g-row"><button type="button" class="pf-link" data-open="${h(p.id)}">${h(p.name)}</button><div class="pf-g-track"><i class="pf-g-bar ${p.health.key}" style="inset-inline-start:${at(a)}%;width:${Math.max(.8, at(p.target) - at(a))}%" data-tip="${h(p.name)} · ${date(a)} עד ${date(p.target)} · ${M.HEALTH[p.health.key]}"></i>${p.milestones.filter(m => m.due).map(m => `<i class="pf-g-ms ${m.state === 'done' ? 'done' : m.due < day ? 'late' : ''}" style="inset-inline-start:${at(m.due)}%" data-tip="${h(m.title)} · ${date(m.due)} · ${m.state !== 'done' && m.due < day ? 'באיחור' : M.TASK_STATES[m.state]}"></i>`).join('')}</div></div>`; };
    return `<section class="panel pf-gantt"><div class="pf-g-in"><div class="pf-g-row pf-g-head"><span></span><div class="pf-g-scale">${ticks.map(d => `<span style="inset-inline-start:${at(d)}%">${Number(d.slice(5, 7))}.${d.slice(2, 4)}</span>`).join('')}</div></div>
      <div class="pf-g-body"><div class="pf-g-now"><i style="inset-inline-start:${at(day)}%"><b>היום</b></i></div>${S.model.topics.map(t => { const l = dated.filter(p => p.topic_id === t.id).sort((a, b) => a.target < b.target ? -1 : 1); return l.length ? `<h4>${icon(t.icon)}${h(t.name)}</h4>${l.map(line).join('')}` : ''; }).join('')}</div></div>
      <ul class="pf-legend">${['red', 'amber', 'gray', 'green', 'paused', 'done'].map(k => `<li><i class="pf-dot ${k}"></i>${M.HEALTH[k]}</li>`).join('')}<li><i class="pf-g-ms key"></i>אבן דרך</li><li><i class="pf-g-ms key late"></i>אבן דרך באיחור</li></ul></section>${missing.length ? `<section class="panel"><h3>ללא תאריך יעד</h3><ul class="pf-list">${missing.map(p => `<li><button type="button" class="pf-link" data-open="${h(p.id)}">${h(p.name)}</button><small>${h(p.topic?.name)}</small></li>`).join('')}</ul></section>` : ''}`;
  }

  // ---------- Dashboard ----------
  function dashboard() {
    const d = M.dashboard(S.model, S.topic), day = S.model.day;
    if (!d.all.length) return '<p class="pf-none">הדשבורד יתמלא מעצמו כשייפתחו פרויקטים.</p>';
    const tile = (label, value, note = '', tone = '') => `<div class="pf-kpi ${tone}"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
    const partial = x => x.known < x.of ? `לפי ${x.known} מתוך ${x.of} פרויקטים` : '', late = d.late.length, red = d.live.filter(p => p.health.key === 'red').length;
    const kpis = [tile('פרויקטים פעילים', nf(d.live.length), `הושלמו: ${nf(d.health.done.length)} · מוקפאים: ${nf(d.health.paused.length)}`), tile('דורשים טיפול', nf(red), red ? 'פירוט הסיבות למטה' : 'אין', red ? 'red' : ''), tile('אבני דרך באיחור', nf(late), late ? 'הוותיקה מיום ' + date(d.late[0].due) : 'אין', late ? 'red' : ''), tile('אבני דרך ב־30 הימים הקרובים', nf(d.soon.length)), tile('חסמים פתוחים', nf(d.risks.length), `בחומרה גבוהה: ${nf(d.risks.filter(r => r.level === 'high').length)}`),
      ...(isAdmin() ? [tile('תקציב מאושר', d.budget.known ? money(d.budget.value) : 'לא הוזן', partial(d.budget)), tile('בוצע בפועל', d.spent.known ? money(d.spent.value) : 'לא הוזן', partial(d.spent))] : [])].join('');
    const keys = M.HEALTH_ORDER.filter(k => d.health[k].length), max = Math.max(1, ...d.byTopic.map(t => t.rows.length));
    const byTopic = `<section class="panel"><h3>מצב הפרויקטים לפי נושא</h3><ul class="pf-legend">${keys.map(k => `<li><i class="pf-dot ${k}"></i>${M.HEALTH[k]} <b>${d.health[k].length}</b></li>`).join('')}</ul><div class="pf-bars">${d.byTopic.map(t => `<div class="pf-bar-row"><span>${h(t.topic.name)}</span><div class="pf-bar-track"><div class="pf-bar" style="width:${t.rows.length / max * 100}%">${M.HEALTH_ORDER.map(k => [k, t.rows.filter(p => p.health.key === k).length]).filter(x => x[1]).map(([k, n]) => `<i class="${k}" style="flex:${n}" data-tip="${h(t.topic.name)} · ${M.HEALTH[k]}: ${n}"></i>`).join('')}</div></div><b>${t.rows.length}</b></div>`).join('')}</div></section>`;
    const smax = Math.max(1, ...d.stages.map(s => s.rows.length));
    const byStage = `<section class="panel"><h3>איפה הפרויקטים עומדים</h3><div class="pf-bars">${d.stages.map(s => `<div class="pf-bar-row"><span>${s.label}</span><div class="pf-bar-track">${s.rows.length ? `<div class="pf-bar" style="width:${s.rows.length / smax * 100}%"><i class="one" style="flex:1" data-tip="${s.label}: ${s.rows.length} · ${h(s.rows.slice(0, 4).map(p => p.name).join(', '))}${s.rows.length > 4 ? '…' : ''}"></i></div>` : ''}</div><b>${s.rows.length}</b></div>`).join('')}</div></section>`;
    const funded = d.byTopic.filter(t => t.budget !== null || t.spent !== null), bmax = Math.max(1, ...funded.map(t => Math.max(t.budget || 0, t.spent || 0)));
    const budget = isAdmin() ? `<section class="panel"><h3>תקציב מול ביצוע</h3>${funded.length ? `<ul class="pf-legend"><li><i class="pf-dot budget"></i>תקציב מאושר</li><li><i class="pf-dot one"></i>בוצע בפועל</li></ul><div class="pf-bars">${funded.map(t => `<div class="pf-money"><span>${h(t.topic.name)}</span><div><div class="pf-money-line"><i class="budget" style="width:${(t.budget || 0) / bmax * 70}%" data-tip="תקציב מאושר: ${money(t.budget)}"></i><small>${money(t.budget)}</small></div><div class="pf-money-line"><i class="one" style="width:${(t.spent || 0) / bmax * 70}%" data-tip="בוצע בפועל: ${money(t.spent)}"></i><small>${money(t.spent)}</small></div></div></div>`).join('')}</div>` : '<p class="muted">עדיין לא הוזנו תקציבים.</p>'}</section>` : '';
    const attention = `<section class="panel pf-wide"><h3>דורש את תשומת לבך</h3>${d.attention.length ? `<div class="tablebox"><table><thead><tr><th>פרויקט</th><th>מצב</th><th>למה</th><th>הצעד הבא</th><th>מנהל</th></tr></thead><tbody>${d.attention.map(p => `<tr><td><button type="button" class="pf-link" data-open="${h(p.id)}">${h(p.name)}</button><br><small>${h(p.topic?.name)}</small></td><td>${pill(p.health.key)}</td><td>${p.health.reasons.map(h).join('<br>')}</td><td>${h(p.next_step) || 'לא הוגדר'}</td><td>${h(p.owner) || 'לא נקבע'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">אין כרגע פרויקטים שדורשים טיפול או מעקב.</p>'}</section>`;
    const coming = [...d.late, ...d.soon], due = `<section class="panel"><h3>אבני דרך: באיחור וב־30 הימים הקרובים</h3>${coming.length ? `<ul class="pf-list">${coming.slice(0, 12).map(m => `<li><time class="${m.due < day ? 'pf-late' : ''}">${date(m.due)}${m.due < day ? ' · באיחור' : ''}</time><span>${h(m.title)}</span><button type="button" class="pf-link" data-open="${h(m.project.id)}" data-ptab="milestones">${h(m.project.name)}</button></li>`).join('')}</ul>${coming.length > 12 ? `<p class="muted">ועוד ${coming.length - 12}. הרשימה המלאה בקובץ ה־Excel.</p>` : ''}` : '<p class="muted">אין אבני דרך בטווח הזה.</p>'}</section>`;
    const ids = new Set(d.all.map(p => p.id)), recent = S.state.history.filter(x => ids.has(x.project_id)).slice(0, 8);
    const activity = isAdmin() ? `<section class="panel"><h3>עדכונים אחרונים</h3><ul class="pf-list">${recent.map(x => `<li><time>${when(x.at)}</time><span>${h(x.text)}</span><button type="button" class="pf-link" data-open="${h(x.project_id)}">${h(find(x.project_id)?.name)}</button></li>`).join('')}</ul></section>` : '';
    return `<div class="pf-dash-head"><h3>${S.topic ? h(S.model.topics.find(t => t.id === S.topic)?.name) : 'תמונת מצב כללית'} <small>נכון ל־${date(day)}</small></h3><div class="pf-actions"><button type="button" data-act="excel">${icon('file-spreadsheet')}Excel</button><button type="button" data-act="print">${icon('printer')}הדפסה או PDF</button></div></div><div class="pf-kpis">${kpis}</div>${attention}<div class="pf-grid">${byTopic}${byStage}${budget}${due}${activity}</div>`;
  }
  function tables() {
    const d = M.dashboard(S.model, S.topic), adm = isAdmin();
    return [['פרויקטים', [['פרויקט', 'נושא', 'שלב', 'מצב', 'סיבות', 'מצב נוכחי', 'הצעד הבא', 'מנהל', 'קבלן או ספק', 'התחלה', 'יעד', 'אבני דרך שבוצעו', 'סה"כ אבני דרך', ...(adm ? ['תקציב מאושר', 'בוצע בפועל'] : [])], ...d.all.map(p => [p.name, p.topic?.name || '', M.stageLabel[p.stage], M.HEALTH[p.health.key], p.health.reasons.join('; '), p.situation, p.next_step, p.owner, p.partner, date(p.start_on), date(p.target), p.progress.done, p.progress.total, ...(adm ? [p.budget ?? '', p.spent ?? ''] : [])])]],
      ['אבני דרך', [['פרויקט', 'אבן דרך', 'אחראי', 'יעד', 'מצב', 'באיחור'], ...d.all.flatMap(p => p.milestones.map(m => [p.name, m.title, m.owner, date(m.due), M.TASK_STATES[m.state], m.state !== 'done' && m.due && m.due < S.model.day ? 'כן' : '']))]],
      ['חסמים', [['פרויקט', 'חסם', 'חומרה', 'אחראי', 'פעולה נדרשת', 'מצב'], ...d.all.flatMap(p => p.risks.map(r => [p.name, r.title, M.RISK_LEVELS[r.level], r.owner, r.action, r.state === 'closed' ? 'נסגר' : 'פתוח']))]]];
  }
  function excel() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([X.writeXlsx(tables().map(([name, rows]) => ({name, rows})))], {type: X.MIME.xlsx})); a.download = `דוח פרויקטים ${S.model.day}.xlsx`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  function print(p) {
    let el = document.getElementById('pfPrint'); if (!el) { el = document.createElement('div'); el.id = 'pfPrint'; el.dir = 'rtl'; document.body.append(el); }
    const table = rows => `<table><thead><tr>${rows[0].map(c => `<th>${h(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(1).map(r => `<tr>${r.map(c => `<td>${h(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
    const head = t => `<h1>${h(t)}</h1><p>מועצה אזורית נווה מדבר · אגף ההנדסה · הופק ${when(Date.now() / 1000)}</p>`;
    if (p) el.innerHTML = head(p.name) + table([['נושא', 'שלב', 'מצב', 'מנהל', 'קבלן או ספק', 'התחלה', 'יעד', ...(isAdmin() ? ['תקציב מאושר', 'בוצע בפועל'] : [])], [p.topic?.name, M.stageLabel[p.stage], M.HEALTH[p.health.key], p.owner, p.partner, date(p.start_on), date(p.target), ...(isAdmin() ? [money(p.budget), money(p.spent)] : [])]]) + `${p.health.reasons.length ? `<p><b>סיבות:</b> ${p.health.reasons.map(h).join('; ')}</p>` : ''}<p><b>תיאור ומטרה:</b> ${h(p.description) || 'לא הוזן'}</p><p><b>מצב נוכחי:</b> ${h(p.situation) || 'לא הוזן'}</p><p><b>הצעד הבא:</b> ${h(p.next_step) || 'לא הוזן'}</p>` + (p.milestones.length ? '<h2>אבני דרך</h2>' + table([['אבן דרך', 'אחראי', 'יעד', 'מצב'], ...p.milestones.map(m => [m.title, m.owner, date(m.due), M.TASK_STATES[m.state]])]) : '') + (p.openRisks.length ? '<h2>חסמים פתוחים</h2>' + table([['חסם', 'חומרה', 'אחראי', 'פעולה נדרשת'], ...p.openRisks.map(r => [r.title, M.RISK_LEVELS[r.level], r.owner, r.action])]) : '');
    else { const [all, , risks] = tables(), keep = [0, 1, 2, 3, 4, 6, 7, 10]; el.innerHTML = head('דוח מצב פרויקטים') + table(all[1].map(r => keep.map(i => r[i]))) + (risks[1].length > 1 ? '<h2>חסמים</h2>' + table(risks[1]) : ''); }
    document.body.classList.add('pf-printing'); const done = () => { document.body.classList.remove('pf-printing'); window.removeEventListener('afterprint', done); }; window.addEventListener('afterprint', done); window.print();
  }

  // ---------- Project file ----------
  function projectPage(p) {
    const adm = isAdmin(), cur = M.stageIndex(p.stage);
    const tabsList = [['overview', 'סקירה'], ['milestones', 'אבני דרך', p.progress.total ? `${p.progress.done}/${p.progress.total}` : '0'], ...(adm ? [['documents', 'מסמכים', p.documents.length], ['notes', 'הערות', p.notes.length]] : []), ['risks', 'חסמים', p.openRisks.length], ...(adm ? [['history', 'היסטוריה']] : [])];
    if (!tabsList.some(t => t[0] === S.tab)) S.tab = 'overview';
    return `<div class="pf-toolbar"><button type="button" data-act="back">${icon('arrow-right')}חזרה לכל הפרויקטים</button><div class="pf-actions"><button type="button" data-act="print-project">${icon('printer')}הדפסה או PDF</button>${adm ? `<button type="button" data-act="archive">${icon('archive')}${p.archived ? 'שחזור מהארכיון' : 'העברה לארכיון'}</button><button type="button" class="primary" data-act="edit">${icon('pencil')}עריכת פרטים</button>` : ''}</div></div>
      <section class="panel pf-head"><div class="pf-head-title"><span class="muted">${icon(p.topic?.icon)}${h(p.topic?.name)}</span><h2>${h(p.name)}</h2></div><div class="pf-head-health">${pill(p.health.key)}${p.priority === 'high' ? '<span class="pf-tag">עדיפות גבוהה</span>' : ''}${p.archived ? '<span class="pf-tag">בארכיון</span>' : ''}</div>${p.health.reasons.length ? `<ul class="pf-reasons">${p.health.reasons.map(r => `<li>${h(r)}</li>`).join('')}</ul>` : ''}
      <ol class="pf-stepper" aria-label="שלבי הפרויקט">${M.STAGES.map(([k, l], i) => `<li class="${i < cur || p.stage === 'done' ? 'past' : i === cur ? 'now' : ''}" ${i === cur ? 'aria-current="step"' : ''}>${adm ? `<button type="button" data-stage="${k}" title="מעבר לשלב ${l}">` : '<span>'}<i>${i < cur || p.stage === 'done' ? '✓' : i + 1}</i>${l}${adm ? '</button>' : '</span>'}</li>`).join('')}</ol></section>
      <nav class="pf-tabs" aria-label="חלקי הפרויקט">${tabsList.map(([k, l, n]) => `<button type="button" data-ptab="${k}" aria-pressed="${S.tab === k}">${l}${n !== undefined ? `<span class="pf-count">${n}</span>` : ''}</button>`).join('')}</nav>${({overview, milestones, documents, notes, risks, history})[S.tab](p)}`;
  }
  function overview(p) {
    const row = (l, v) => `<div><dt>${l}</dt><dd>${v}</dd></div>`, used = p.budget && p.spent !== null ? Math.round(p.spent / p.budget * 100) : null;
    const f = 'progress-' + p.id;
    return `<div class="pf-grid"><section class="panel"><h3>איפה זה עומד</h3>${isAdmin() ? `<form data-form="${f}" data-kind="progress"><label>מצב נוכחי<textarea name="situation" maxlength="1500" rows="4" placeholder="מה קורה בפרויקט כרגע">${h(draft(f, 'situation', p.situation))}</textarea></label><label>הצעד הבא<input name="next_step" maxlength="500" value="${h(draft(f, 'next_step', p.next_step))}" placeholder="הפעולה הבאה, ומי עושה אותה"></label><button type="submit" class="primary">שמירת עדכון</button></form>` : `<p>${h(p.situation) || 'טרם נכתב מצב נוכחי.'}</p><p><b>הצעד הבא:</b> ${h(p.next_step) || 'לא הוגדר'}</p>`}
      ${p.next ? `<p class="pf-nextms">${icon('flag')}אבן הדרך הבאה: <b>${h(p.next.title)}</b>${p.next.due ? ' · ' + date(p.next.due) : ''}</p>` : ''}</section>
      <section class="panel"><h3>פרטי הפרויקט</h3>${p.description ? `<p class="pf-pre">${h(p.description)}</p>` : ''}<dl class="pf-facts">${row('מנהל הפרויקט', h(p.owner) || 'לא נקבע')}${row('קבלן או ספק', h(p.partner) || 'לא הוזן')}${row('מיקום', h(p.location) || 'לא הוזן')}${row('מצב', M.STATUSES[p.status])}${row('עדיפות', M.PRIORITIES[p.priority])}${row('התחלה', date(p.start_on) || 'לא נקבע')}${row('יעד', date(p.target) || 'לא נקבע')}${p.finished_on ? row('הושלם בפועל', date(p.finished_on)) : ''}${isAdmin() ? row('תקציב מאושר', money(p.budget)) + row('בוצע בפועל', money(p.spent)) + row('מקור מימון', h(p.funding) || 'לא הוזן') : ''}</dl>${isAdmin() && used !== null ? `<div class="pf-meter ${used > 100 ? 'red' : ''}" role="img" aria-label="נוצלו ${used}% מהתקציב"><i style="width:${Math.min(100, used)}%"></i></div><small>נוצלו ${used}% מהתקציב</small>` : ''}</section></div>`;
  }
  function milestones(p) {
    const adm = isAdmin(), day = S.model.day, f = 'milestone-' + p.id;
    return `<section class="panel"><h3>אבני דרך ומשימות</h3>${p.progress.total ? `<div class="pf-meter" role="img" aria-label="בוצעו ${p.progress.percent}%"><i style="width:${p.progress.percent}%"></i></div><p class="muted">בוצעו ${p.progress.done} מתוך ${p.progress.total}${adm ? '. כל שינוי בשורה נשמר מיד.' : '.'}</p>` : '<p class="pf-none">עדיין אין אבני דרך. אפשר להוסיף כאן את השלבים המרכזיים עם תאריך ואחראי.</p>'}
      <ul class="pf-ms">${p.milestones.map(m => { const late = m.state !== 'done' && m.due && m.due < day; return adm ? `<li class="${m.state} ${late ? 'late' : ''}" data-ms="${h(m.id)}"><input type="checkbox" data-mf="check" ${m.state === 'done' ? 'checked' : ''} aria-label="בוצע: ${h(m.title)}"><input data-mf="title" value="${h(m.title)}" maxlength="200" aria-label="שם אבן הדרך"><input data-mf="owner" value="${h(m.owner)}" maxlength="120" placeholder="אחראי" aria-label="אחראי"><input type="date" data-mf="due" value="${h(m.due)}" aria-label="תאריך יעד"><select data-mf="state" aria-label="מצב">${options(M.TASK_STATES, m.state)}</select><button type="button" class="ds-ghost" data-del="milestones" data-id="${h(m.id)}" aria-label="מחיקת ${h(m.title)}">${icon('trash-2')}</button>${late ? `<small class="pf-late">באיחור של ${M.days(m.due, day) === 1 ? 'יום אחד' : M.days(m.due, day) + ' ימים'}</small>` : ''}</li>` : `<li class="ro ${m.state}"><b>${h(m.title)}</b><span>${h(m.owner)}</span><span class="${late ? 'pf-late' : ''}">${date(m.due)}</span><span>${M.TASK_STATES[m.state]}</span></li>`; }).join('')}</ul>
      ${adm ? `<form class="pf-inline" data-form="${f}" data-kind="milestone"><label>אבן דרך חדשה<input name="title" required maxlength="200" value="${h(draft(f, 'title'))}"></label><label>אחראי<input name="owner" maxlength="120" value="${h(draft(f, 'owner'))}"></label><label>יעד<input type="date" name="due" value="${h(draft(f, 'due'))}"></label><button type="submit" class="primary">${icon('plus')}הוספה</button></form>` : ''}</section>`;
  }
  function documents(p) {
    const st = S.state.storage, f = 'link-' + p.id;
    return `<section class="panel"><h3>צירוף מסמכים</h3><div class="pf-drop" data-dropfiles="1">${icon('upload')}<p><b>גוררים קבצים לכאן, או בוחרים מהמחשב</b></p><div class="pf-inline"><label>סוג המסמך<select id="pfKind">${options(M.DOC_KINDS, S.kind || 'other')}</select></label><label class="ds-button pf-file">${S.busy ? h(S.busy) : 'בחירת קבצים'}<input type="file" multiple data-files="1" accept="${M.FILE_TYPES.map(x => '.' + x).join(',')}" ${S.busy ? 'disabled' : ''}></label></div><small>PDF, Word, Excel, תמונות, שרטוטי DWG ועוד. עד 15MB לקובץ.${st ? ` בשימוש ${size(st.used)} מתוך ${size(st.total)}.` : ''}</small></div>
      <details ${draft(f, 'url') ? 'open' : ''}><summary>הוספת קישור למסמך שנמצא במקום אחר</summary><form class="pf-inline" data-form="${f}" data-kind="link"><label>שם המסמך<input name="title" required maxlength="200" value="${h(draft(f, 'title'))}"></label><label>סוג<select name="kind">${options(M.DOC_KINDS, draft(f, 'kind', 'other'))}</select></label><label>קישור<input name="url" type="url" required maxlength="1000" dir="ltr" placeholder="https://" value="${h(draft(f, 'url'))}"></label><button type="submit">הוספת קישור</button></form></details></section>
      <section class="panel"><h3>מסמכי הפרויקט</h3>${p.documents.length ? `<ul class="pf-docs">${p.documents.map(d => { const ext = M.extension(d.file_name), view = ['pdf', 'png', 'jpg', 'jpeg', 'webp'].includes(ext), href = '/api/portfolio/file?id=' + encodeURIComponent(d.id); return `<li>${icon(d.url ? 'link' : 'paperclip')}<div><b>${h(d.title)}</b><small>${M.DOC_KINDS[d.kind]}${d.url ? ' · קישור' : ` · ${h(ext.toUpperCase())} · ${size(d.file_size)}`} · ${when(d.created_at)}</small></div><span class="pf-actions">${d.url ? `<a class="ds-button" href="${h(d.url)}" target="_blank" rel="noopener noreferrer">${icon('external-link')}פתיחה</a>` : `${view ? `<a class="ds-button" href="${href}&view=1" target="_blank" rel="noopener">${icon('external-link')}צפייה</a>` : ''}<a class="ds-button" href="${href}" download="${h(d.file_name)}">${icon('download')}הורדה</a>`}<button type="button" class="ds-ghost" data-del="documents" data-id="${h(d.id)}" aria-label="מחיקת ${h(d.title)}">${icon('trash-2')}</button></span></li>`; }).join('')}</ul>` : '<p class="pf-none">עדיין לא צורפו מסמכים.</p>'}</section>`;
  }
  function notes(p) {
    const f = 'note-' + p.id;
    return `<section class="panel"><h3>הערות</h3><form data-form="${f}" data-kind="note"><label>הערה חדשה<textarea name="body" required maxlength="4000" rows="3" placeholder="סיכום שיחה, החלטה, תזכורת">${h(draft(f, 'body'))}</textarea></label><button type="submit" class="primary">הוספת הערה</button></form>${p.notes.length ? `<ul class="pf-notes">${p.notes.map(n => `<li class="${n.pinned ? 'pinned' : ''}"><p class="pf-pre">${h(n.body)}</p><footer><small>${n.pinned ? 'נעוצה · ' : ''}${when(n.created_at)}</small><span class="pf-actions"><button type="button" data-pin-note="${h(n.id)}" data-on="${n.pinned ? 0 : 1}">${icon('pin')}${n.pinned ? 'ביטול נעיצה' : 'נעיצה למעלה'}</button><button type="button" class="ds-ghost" data-del="notes" data-id="${h(n.id)}" aria-label="מחיקת ההערה">${icon('trash-2')}</button></span></footer></li>`).join('')}</ul>` : '<p class="pf-none">עדיין אין הערות.</p>'}</section>`;
  }
  function risks(p) {
    const f = 'risk-' + p.id, adm = isAdmin(), sorted = [...p.risks].sort((a, b) => (a.state === 'closed') - (b.state === 'closed') || ['high', 'medium', 'low'].indexOf(a.level) - ['high', 'medium', 'low'].indexOf(b.level));
    return `<section class="panel"><h3>חסמים וסיכונים</h3>${adm ? `<form class="pf-inline" data-form="${f}" data-kind="risk"><label>מה חוסם את הפרויקט<input name="title" required maxlength="300" value="${h(draft(f, 'title'))}"></label><label>חומרה<select name="level">${options(M.RISK_LEVELS, draft(f, 'level', 'medium'))}</select></label><label>אחראי<input name="owner" maxlength="120" value="${h(draft(f, 'owner'))}"></label><label>פעולה נדרשת<input name="action" maxlength="1000" value="${h(draft(f, 'action'))}"></label><button type="submit" class="primary">${icon('plus')}הוספה</button></form>` : ''}${sorted.length ? `<ul class="pf-risks">${sorted.map(r => `<li class="${r.state}"><span class="pf-level ${r.level}">חומרה ${M.RISK_LEVELS[r.level]}</span><div><b>${h(r.title)}</b><small>${r.owner ? 'אחראי: ' + h(r.owner) + ' · ' : ''}${r.action ? 'פעולה: ' + h(r.action) + ' · ' : ''}נפתח ${when(r.created_at)}${r.state === 'closed' ? ' · נסגר ' + when(r.closed_at) : ''}</small></div>${adm ? `<button type="button" data-risk="${h(r.id)}" data-state="${r.state === 'closed' ? 'open' : 'closed'}">${r.state === 'closed' ? 'פתיחה מחדש' : 'סימון כנסגר'}</button>` : ''}</li>`).join('')}</ul>` : '<p class="pf-none">אין חסמים בפרויקט.</p>'}</section>`;
  }
  const history = p => `<section class="panel"><h3>היסטוריית הפרויקט</h3><ol class="pf-history">${p.history.map(x => `<li><time>${when(x.at)}</time><span>${h(x.text)}</span></li>`).join('')}</ol></section>`;

  // ---------- Dialogs ----------
  function dialog(title, html) {
    let d = document.getElementById('pfDialog');
    if (!d) { d = document.createElement('dialog'); d.id = 'pfDialog'; d.dir = 'rtl'; d.setAttribute('aria-labelledby', 'pfDialogTitle'); document.body.append(d); d.addEventListener('click', click); d.addEventListener('submit', submit); d.addEventListener('close', () => { d.innerHTML = ''; }); }
    d.innerHTML = `<div class="ds-dialog-head"><h2 id="pfDialogTitle">${h(title)}</h2><button type="button" class="ds-ghost" data-act="close" aria-label="סגירה">✕</button></div>${html}`;
    if (!d.open) d.showModal();
  }
  const closeDialog = () => document.getElementById('pfDialog')?.close();
  function projectForm(p, topicId) {
    const v = p || {topic_id: topicId || S.topic || '', status: 'active', priority: 'normal'}, topics = S.model.topics.filter(t => !t.archived || t.id === v.topic_id);
    const input = (n, l, max, extra = '') => `<label>${l}<input name="${n}" maxlength="${max}" value="${h(v[n] ?? '')}" ${extra}></label>`;
    dialog(p ? 'עריכת פרטי הפרויקט' : 'פרויקט חדש', `<form class="pf-form" data-form="project" data-kind="project" data-id="${h(p?.id || '')}" data-version="${p?.version || ''}">
      ${input('name', 'שם הפרויקט', 160, 'required autofocus')}<label>נושא<select name="topic_id" required><option value="">בחירת נושא</option>${topics.map(t => `<option value="${h(t.id)}" ${t.id === v.topic_id ? 'selected' : ''}>${h(t.name)}</option>`).join('')}</select></label>
      <label class="wide">תיאור ומטרה<textarea name="description" maxlength="3000" rows="3">${h(v.description || '')}</textarea></label>
      ${p ? '' : `<label>באיזה שלב הפרויקט<select name="stage">${options(M.stageLabel, 'idea')}</select></label>`}${input('owner', 'מנהל הפרויקט', 120)}${input('partner', 'קבלן או ספק', 200)}${input('location', 'מיקום', 200)}
      <label>תאריך התחלה<input type="date" name="start_on" value="${h(v.start_on || '')}"></label><label>תאריך יעד<input type="date" name="target" value="${h(v.target || '')}"></label>
      <label>תקציב מאושר (₪)<input type="number" min="0" step="1" name="budget" value="${h(v.budget ?? '')}"></label><label>בוצע בפועל (₪)<input type="number" min="0" step="1" name="spent" value="${h(v.spent ?? '')}"></label>
      ${input('funding', 'מקור מימון', 200)}<label>עדיפות<select name="priority">${options(M.PRIORITIES, v.priority)}</select></label><label>מצב<select name="status">${options(M.STATUSES, v.status)}</select></label>
      ${p ? '' : '<label class="pf-check wide"><input type="checkbox" name="template" value="1" checked>להוסיף אבני דרך מומלצות לפי הנושא. אפשר לשנות ולמחוק אותן אחר כך.</label>'}
      <div class="wide pf-actions"><button type="submit" class="primary">${p ? 'שמירה' : 'פתיחת הפרויקט'}</button><button type="button" data-act="close">ביטול</button></div></form>`);
  }
  function topicsDialog(edit) {
    const t = S.model.topics.find(x => x.id === edit), count = id => S.model.projects.filter(p => p.topic_id === id && !p.archived).length;
    dialog('ניהול נושאים', `<ul class="pf-topic-list">${S.model.topics.map(x => `<li class="${x.archived ? 'off' : ''}">${icon(x.icon)}<b>${h(x.name)}</b><small>${x.archived ? 'מוסתר' : plural(count(x.id), 'פרויקט אחד', 'פרויקטים')}</small><span class="pf-actions"><button type="button" data-topic-edit="${h(x.id)}">עריכה</button><button type="button" data-topic-archive="${h(x.id)}" data-on="${x.archived ? 0 : 1}">${x.archived ? 'הצגה' : 'הסתרה'}</button></span></li>`).join('')}</ul>
      <form class="pf-form" data-form="topic" data-kind="topic" data-id="${h(t?.id || '')}"><h3 class="wide">${t ? 'עריכת הנושא' : 'נושא חדש'}</h3><label class="wide">שם הנושא<input name="name" required maxlength="60" value="${h(t?.name || '')}"></label><fieldset class="wide pf-icons"><legend>סמל</legend>${M.ICONS.map((k, i) => `<label><input type="radio" name="icon" value="${k}" ${k === (t?.icon || 'folder-kanban') ? 'checked' : ''} aria-label="סמל ${i + 1}">${icon(k)}</label>`).join('')}</fieldset><div class="wide pf-actions"><button type="submit" class="primary">${t ? 'שמירה' : 'הוספת נושא'}</button>${t ? '<button type="button" data-act="topics">ביטול</button>' : ''}</div></form>`);
  }

  // ---------- Events ----------
  function openProject(id, tabName) { S.project = id; S.tab = tabName || 'overview'; mount(); document.getElementById('portfolio')?.scrollIntoView({block: 'start'}); }
  async function click(e) {
    const t = e.target.closest('button'); if (!t) return;
    const d = t.dataset, p = S.project && find(S.project);
    if (d.view) { S.view = d.view; return mount(); }
    if (d.topic !== undefined) { S.topic = d.topic; return mount(); }
    if (d.open) return openProject(d.open, d.ptab);
    if (d.ptab) { S.tab = d.ptab; return mount(); }
    if (d.stage && p) return setStage(p.id, d.stage);
    if (d.topicEdit) return topicsDialog(d.topicEdit);
    if (d.topicArchive) { if (await save('/topics/archive', {id: d.topicArchive, archived: d.on === '1'})) { if (S.topic === d.topicArchive) { S.topic = ''; mount(); } topicsDialog(); } return; }
    if (d.pinNote) return save('/notes/save', {id: d.pinNote, pinned: d.on === '1'});
    if (d.risk) return save('/risks/save', {id: d.risk, state: d.state}, d.state === 'closed' ? 'החסם נסגר' : 'החסם נפתח מחדש');
    if (d.del) { const what = {milestones: 'את אבן הדרך', documents: 'את המסמך', notes: 'את ההערה'}[d.del]; if (confirm(`למחוק ${what}? אי אפשר לשחזר אחרי המחיקה.`)) await save(`/${d.del}/delete`, {id: d.id}, 'נמחק'); return; }
    switch (d.act) {
      case 'close': return closeDialog();
      case 'reload': return load();
      case 'back': S.project = ''; return mount();
      case 'clear': Object.assign(S, {q: '', health: '', archived: false}); return mount();
      case 'new': return projectForm(null, d.topicId);
      case 'edit': return projectForm(p);
      case 'topics': return topicsDialog();
      case 'excel': return excel();
      case 'print': return print();
      case 'print-project': return print(p);
      case 'archive': if (p.archived || confirm('להעביר את הפרויקט לארכיון? אפשר לשחזר אותו בכל זמן.')) { const was = p.archived; if (await save('/projects/archive', {id: p.id, archived: !was}, was ? 'הפרויקט שוחזר' : 'הפרויקט הועבר לארכיון')) { S.project = ''; mount(); } }
    }
  }
  function change(e) {
    const t = e.target, d = t.dataset;
    if (d.f) { S[d.f] = t.type === 'checkbox' ? t.checked : t.value; const pos = t.type === 'search' ? t.selectionStart : null; mount(); if (pos !== null) { const n = document.querySelector('#portfolio [data-f="q"]'); n?.focus(); n?.setSelectionRange(pos, pos); } return; }
    if (d.stageOf) return setStage(d.stageOf, t.value);
    if (d.files) return upload([...t.files]);
    if (t.id === 'pfKind') { S.kind = t.value; return; }
    if (d.mf) {
      const row = t.closest('[data-ms]'), body = {id: row.dataset.ms};
      if (d.mf === 'check') body.state = t.checked ? 'done' : 'open'; else body[d.mf] = t.value;
      return save('/milestones/save', body, 'נשמר');
    }
  }
  function input(e) {
    if (e.target.dataset.f === 'q') return change(e);
    const form = e.target.closest('form[data-form]'); if (form && e.target.name) S.drafts[form.dataset.form + '|' + e.target.name] = e.target.value;
  }
  async function submit(e) {
    const form = e.target.closest('form[data-form]'); if (!form) return; e.preventDefault();
    const v = Object.fromEntries(new FormData(form).entries()), {form: key, kind, id, version} = form.dataset, button = form.querySelector('[type=submit]'), p = S.project && find(S.project);
    button.disabled = true;
    try {
      if (kind === 'project' || kind === 'topic') {
        const r = await api(kind === 'project' ? '/projects/save' : '/topics/save', {...v, id: id || undefined, version: version ? +version : undefined, template: !!v.template});
        await refresh(); if (kind === 'topic') { mount(); topicsDialog(); toast('הנושא נשמר'); } else { closeDialog(); if (!id) openProject(r.id, 'milestones'); else mount(); toast(id ? 'הפרטים נשמרו' : 'הפרויקט נפתח'); }
        return;
      }
      const [path, body, ok] = {progress: ['/projects/progress', {id: p.id, version: p.version, ...v}, 'העדכון נשמר'], milestone: ['/milestones/save', {project_id: p.id, ...v}, 'אבן הדרך נוספה'], note: ['/notes/save', {project_id: p.id, ...v}, 'ההערה נוספה'], risk: ['/risks/save', {project_id: p.id, ...v}, 'החסם נוסף'], link: ['/documents/link', {project_id: p.id, ...v}, 'הקישור נוסף']}[kind];
      await api(path, body); clearDrafts(key); await refresh(); mount(); toast(ok);
    } catch (err) { if (err.status === 409 && p) { await refresh().catch(() => {}); mount(); } toast(err.message, true); }
    finally { if (button.isConnected) button.disabled = false; }
  }
  async function upload(files) {
    const p = find(S.project); if (!p || !files.length || S.busy) return;
    const kind = document.getElementById('pfKind')?.value || 'other', failed = []; let done = 0;
    for (const file of files) {
      S.busy = `מעלה ${done + failed.length + 1} מתוך ${files.length}…`; if (S.project === p.id && S.tab === 'documents') mount();
      try {
        if (file.size > M.LIMITS.file) throw Error('הקובץ גדול מ־15MB. אפשר להוסיף אותו כקישור.');
        await api('/documents/upload?meta=' + encodeURIComponent(JSON.stringify({project_id: p.id, kind, file_name: file.name, title: file.name.replace(/\.[^.]+$/, '')})), new Uint8Array(await file.arrayBuffer()), true); done++;
      } catch (e) { failed.push(`${file.name}: ${e.message}`); }
    }
    S.busy = ''; await refresh().catch(e => failed.push(e.message)); mount();
    toast(failed.length ? failed.join(' · ') : done === 1 ? 'המסמך צורף' : `${done} מסמכים צורפו`, failed.length > 0);
  }
  function drag(root) {
    root.addEventListener('dragstart', e => { const c = e.target.closest?.('[data-drag]'); if (c) { e.dataTransfer.setData('text/x-project', c.dataset.drag); e.dataTransfer.effectAllowed = 'move'; } });
    const zone = e => isAdmin() && (e.dataTransfer.types.includes('Files') ? e.target.closest('[data-dropfiles]') : e.dataTransfer.types.includes('text/x-project') ? e.target.closest('[data-drop]') : null);
    root.addEventListener('dragover', e => { const z = zone(e); root.querySelectorAll('.over').forEach(x => x !== z && x.classList.remove('over')); if (z) { e.preventDefault(); z.classList.add('over'); } });
    root.addEventListener('dragleave', e => { if (!root.contains(e.relatedTarget)) root.querySelectorAll('.over').forEach(x => x.classList.remove('over')); });
    root.addEventListener('dragend', () => root.querySelectorAll('.over').forEach(x => x.classList.remove('over')));
    root.addEventListener('drop', e => { const z = zone(e); if (!z) return; e.preventDefault(); z.classList.remove('over'); if (z.dataset.drop) setStage(e.dataTransfer.getData('text/x-project'), z.dataset.drop); else upload([...e.dataTransfer.files]); });
  }
  function tips(root) {
    const tip = document.createElement('div'); tip.className = 'pf-tip'; tip.hidden = true; document.body.append(tip);
    root.addEventListener('pointermove', e => { const t = e.target.closest?.('[data-tip]'); tip.hidden = !t; if (!t) return; tip.textContent = t.dataset.tip; const r = tip.getBoundingClientRect(); tip.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, e.clientX - r.width / 2)) + 'px'; tip.style.top = Math.max(8, e.clientY - r.height - 14) + 'px'; });
    root.addEventListener('pointerleave', () => { tip.hidden = true; }); root.addEventListener('click', () => { tip.hidden = true; });
  }

  // ---------- Registration: one navigation entry ----------
  tabs[TAB] = 'מרכז הפרויקטים';
  $('nav').insertAdjacentHTML('beforeend', `<button data-tab="${TAB}">${tabs[TAB]}</button>`);
  const previousTab = tab;
  tab = function (index) {
    previousTab(index);
    document.querySelectorAll('.pf-tip').forEach(t => t.remove());
    if (index !== TAB || !active()) return;
    S.project = '';
    $('title').textContent = tabs[TAB];
    $('subtitle').textContent = 'כל פרויקטי הרשות לפי נושאים: איפה כל פרויקט עומד, מסמכים, הערות ולוחות זמנים';
    $('stats').hidden = true;
    $('other').innerHTML = '<section id="portfolio" dir="rtl" aria-label="מרכז הפרויקטים"></section>';
    const root = $('portfolio'); root.addEventListener('click', click); root.addEventListener('change', change); root.addEventListener('input', input); root.addEventListener('submit', submit); drag(root); tips(root);
    if (S.state) { mount(); refresh().then(() => { if (active() && !root.contains(document.activeElement)) mount(); }).catch(() => {}); } else load();
  };
})();

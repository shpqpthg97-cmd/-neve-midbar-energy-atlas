/* Rules of the general projects module (tab 21): stages, health, progress, dashboard figures.
   Pure functions shared by the browser and the server. Nothing here is estimated: every figure
   is computed from what was entered, and missing planning data is reported as missing. */
(() => {
  'use strict';
  const STAGES = [['idea', 'ייזום'], ['planning', 'תכנון'], ['approval', 'תקציב ואישורים'], ['tender', 'מכרז והתקשרות'], ['execution', 'ביצוע'], ['handover', 'בדיקות ומסירה'], ['done', 'הושלם']];
  const stageLabel = Object.fromEntries(STAGES), stageIndex = k => STAGES.findIndex(s => s[0] === k);
  const STATUSES = {active: 'פעיל', on_hold: 'מוקפא', cancelled: 'בוטל'};
  const PRIORITIES = {high: 'גבוהה', normal: 'רגילה', low: 'נמוכה'};
  const TASK_STATES = {open: 'טרם התחיל', doing: 'בעבודה', done: 'בוצע'};
  const RISK_LEVELS = {high: 'גבוהה', medium: 'בינונית', low: 'נמוכה'};
  const DOC_KINDS = {contract: 'חוזה והתקשרות', plan: 'תוכנית ושרטוט', quote: 'הצעת מחיר', approval: 'אישור והיתר', protocol: 'פרוטוקול וסיכום', invoice: 'חשבון וחשבונית', report: 'דוח ובדיקה', photo: 'תמונה', other: 'אחר'};
  const HEALTH = {red: 'דורש טיפול', amber: 'במעקב', gray: 'חסר תכנון', green: 'בזמן', paused: 'מוקפא', done: 'הושלם', cancelled: 'בוטל'};
  const HEALTH_ORDER = ['red', 'amber', 'gray', 'green', 'paused', 'done', 'cancelled'];
  const ICONS = ['sun', 'leaf', 'droplets', 'fuel', 'map-pinned', 'lightbulb', 'plug-zap', 'building-2', 'graduation-cap', 'trees', 'truck', 'wrench', 'shield-check', 'folder-kanban'];
  const TOPICS = [['solar', 'סולארי ואגירה', 'sun'], ['efficiency', 'התייעלות אנרגטית', 'leaf'], ['pumps', 'תחנות שאיבה', 'droplets'], ['generators', 'גנרטורים', 'fuel'], ['gis', 'שדרוג GIS רשותי', 'map-pinned']];
  const FILE_TYPES = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'msg', 'eml', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'dwg', 'dxf', 'kml', 'kmz', 'zip'];
  const LIMITS = {file: 15 * 1024 * 1024, total: 300 * 1024 * 1024, stale: 30};
  // Suggested milestones, without dates or owners. The manager edits or deletes them freely.
  const TEMPLATES = {
    solar: ['סקר היתכנות ובדיקת קונסטרוקציה', 'תכנון המערכת והספק מוצע', 'אישור חברת החשמל לחיבור', 'אישור תקציב ומקור מימון', 'מכרז ובחירת קבלן', 'התקנה בשטח', 'בדיקות וחיבור לרשת', 'מסירה והפעלת ניטור'],
    efficiency: ['סקר אנרגיה ומיפוי צריכה', 'בחירת אמצעי ההתייעלות וחישוב חיסכון', 'אישור תקציב או קול קורא', 'התקשרות עם ספק', 'ביצוע ההחלפות', 'מדידת החיסכון בפועל'],
    pumps: ['סקר מצב הנדסי של התחנה', 'תכנון מפורט: משאבות, חשמל ובקרה', 'אישורים ותיאום תשתיות', 'אישור תקציב', 'מכרז ובחירת קבלן', 'ביצוע והתקנה', 'הרצה ובדיקות קבלה', 'מסירה לתפעול ותחזוקה'],
    generators: ['מיפוי צורך והספק נדרש', 'מפרט טכני ומיקום', 'אישורים ובטיחות', 'אישור תקציב', 'רכש והתקשרות', 'התקנה וחיבור', 'בדיקת חשמלאי מוסמך והרצה', 'הסכם תחזוקה'],
    gis: ['אפיון צרכים מול המחלקות', 'מיפוי השכבות והנתונים הקיימים', 'בחירת פלטפורמה וספק', 'אישור תקציב', 'הסבת נתונים ובקרת איכות', 'הקמת המערכת והרשאות', 'הדרכת משתמשים', 'עלייה לאוויר'],
    general: ['הגדרת מטרה ותכולה', 'תכנון', 'אישור תקציב', 'התקשרות', 'ביצוע', 'בדיקה ומסירה']
  };
  const DAY = 86400000;
  const today = (now = Date.now()) => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now);
  const days = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY);
  const plural = n => n === 1 ? 'יום אחד' : n + ' ימים';
  const group = (rows, key) => { const m = new Map(); for (const r of rows || []) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); } return m; };

  function progress(milestones) {
    const total = milestones.length, done = milestones.filter(m => m.state === 'done').length;
    return {total, done, percent: total ? Math.round(done / total * 100) : null};
  }
  /** Traffic light with the reasons behind it. Always computed, so it cannot go stale. */
  function health(p, milestones, risks, day, nowSeconds) {
    if (p.stage === 'done') return {key: 'done', reasons: []};
    if (p.status === 'cancelled') return {key: 'cancelled', reasons: []};
    if (p.status === 'on_hold') return {key: 'paused', reasons: []};
    const red = [], amber = [], gray = [];
    const late = milestones.filter(m => m.state !== 'done' && m.due && m.due < day);
    const worst = late.length ? Math.max(...late.map(m => days(m.due, day))) : 0;
    if (p.target && p.target < day) red.push(`תאריך היעד עבר לפני ${plural(days(p.target, day))}`);
    if (late.length) (worst > 14 ? red : amber).push(late.length === 1 ? `אבן דרך אחת באיחור של ${plural(worst)}` : `${late.length} אבני דרך באיחור, הגדול ביותר ${plural(worst)}`);
    if (p.budget !== null && p.budget !== undefined && p.spent !== null && p.spent !== undefined) {
      if (p.spent > p.budget) red.push('חריגה מהתקציב');
      else if (p.budget > 0 && p.spent / p.budget >= .9 && stageIndex(p.stage) < stageIndex('handover')) amber.push(`נוצלו ${Math.floor(p.spent / p.budget * 100)}% מהתקציב לפני שלב המסירה`);
    }
    const open = risks.filter(r => r.state !== 'closed'), high = open.filter(r => r.level === 'high').length, medium = open.filter(r => r.level === 'medium').length;
    if (high) red.push(high === 1 ? 'חסם פתוח בחומרה גבוהה' : `${high} חסמים פתוחים בחומרה גבוהה`);
    if (medium) amber.push(medium === 1 ? 'חסם פתוח בחומרה בינונית' : `${medium} חסמים פתוחים בחומרה בינונית`);
    if (p.target && p.target >= day && days(day, p.target) <= 14 && milestones.some(m => m.state !== 'done')) amber.push(days(day, p.target) === 0 ? 'תאריך היעד היום ועדיין יש אבני דרך פתוחות' : `היעד בעוד ${plural(days(day, p.target))} ועדיין יש אבני דרך פתוחות`);
    const idle = Math.floor((nowSeconds - p.updated_at) / 86400);
    if (idle >= LIMITS.stale) amber.push(`לא עודכן ${idle} ימים`);
    if (!p.target) gray.push('לא נקבע תאריך יעד');
    if (!milestones.length) gray.push('לא הוגדרו אבני דרך');
    else if (!milestones.some(m => m.due)) gray.push('לאבני הדרך אין תאריכים');
    return {key: red.length ? 'red' : amber.length ? 'amber' : gray.length ? 'gray' : 'green', reasons: [...red, ...amber, ...gray]};
  }
  function build(state, nowMs = Date.now()) {
    const day = today(nowMs), sec = Math.floor(nowMs / 1000);
    const ms = group(state.milestones, 'project_id'), rk = group(state.risks, 'project_id'), dc = group(state.documents, 'project_id'), nt = group(state.notes, 'project_id'), hs = group(state.history, 'project_id');
    const topics = new Map(state.topics.map(t => [t.id, t]));
    const projects = state.projects.map(p => {
      const milestones = (ms.get(p.id) || []).slice().sort((a, b) => a.position - b.position || a.created_at - b.created_at), risks = rk.get(p.id) || [];
      const open = milestones.filter(m => m.state !== 'done');
      const next = open.filter(m => m.due).sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0)[0] || open[0] || null;
      return {...p, topic: topics.get(p.topic_id), milestones, risks, documents: dc.get(p.id) || [], notes: nt.get(p.id) || [], history: hs.get(p.id) || [],
        progress: progress(milestones), health: health(p, milestones, risks, day, sec), next, openRisks: risks.filter(r => r.state !== 'closed')};
    });
    return {day, topics: state.topics, projects};
  }
  const isLive = p => !p.archived && p.status === 'active' && p.stage !== 'done';
  /** Dashboard figures. Budget totals state how many projects they are based on. */
  function dashboard(model, topicId = '') {
    const all = model.projects.filter(p => !p.archived && (!topicId || p.topic_id === topicId)), live = all.filter(isLive), day = model.day;
    const counted = all.filter(p => p.status !== 'cancelled');
    const sum = k => { const known = counted.filter(p => p[k] !== null && p[k] !== undefined); return {value: known.reduce((n, p) => n + p[k], 0), known: known.length, of: counted.length}; };
    const tasks = live.flatMap(p => p.milestones.filter(m => m.state !== 'done' && m.due).map(m => ({...m, project: p}))).sort((a, b) => a.due < b.due ? -1 : a.due > b.due ? 1 : 0);
    return {all, live,
      health: Object.fromEntries(HEALTH_ORDER.map(k => [k, all.filter(p => p.health.key === k)])),
      stages: STAGES.map(([k, label]) => ({key: k, label, rows: all.filter(p => p.stage === k && p.status !== 'cancelled')})),
      byTopic: model.topics.filter(t => !topicId || t.id === topicId).map(t => { const rows = all.filter(p => p.topic_id === t.id), money = rows.filter(p => p.status !== 'cancelled'), add = k => { const x = money.filter(p => p[k] !== null && p[k] !== undefined); return x.length ? x.reduce((n, p) => n + p[k], 0) : null; }; return {topic: t, rows, budget: add('budget'), spent: add('spent')}; }).filter(x => !x.topic.archived || x.rows.length),
      budget: sum('budget'), spent: sum('spent'),
      late: tasks.filter(m => m.due < day), soon: tasks.filter(m => m.due >= day && days(day, m.due) <= 30),
      risks: live.flatMap(p => p.openRisks.map(r => ({...r, project: p}))),
      attention: live.filter(p => ['red', 'amber'].includes(p.health.key)).sort((a, b) => HEALTH_ORDER.indexOf(a.health.key) - HEALTH_ORDER.indexOf(b.health.key) || b.health.reasons.length - a.health.reasons.length)};
  }
  const extension = name => (/\.([a-z0-9]{1,5})$/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';
  /** The content must match the extension for the formats that have a signature. */
  function checkFile(name, bytes) {
    const ext = extension(name), b = bytes, at = (sig, off = 0) => sig.every((x, i) => b[off + i] === x);
    if (!FILE_TYPES.includes(ext)) return {ok: false, reason: 'סוג הקובץ אינו נתמך. אפשר לצרף: ' + FILE_TYPES.join(', ') + '.'};
    if (!b.length) return {ok: false, reason: 'הקובץ ריק.'};
    if (b.length > LIMITS.file) return {ok: false, reason: 'הקובץ גדול מ־15MB. אפשר להוסיף אותו כקישור.'};
    const zip = at([0x50, 0x4b]), ole = at([0xd0, 0xcf, 0x11, 0xe0]);
    const good = {pdf: () => at([0x25, 0x50, 0x44, 0x46]), png: () => at([0x89, 0x50, 0x4e, 0x47]), jpg: () => at([0xff, 0xd8, 0xff]), jpeg: () => at([0xff, 0xd8, 0xff]), webp: () => at([0x52, 0x49, 0x46, 0x46]) && at([0x57, 0x45, 0x42, 0x50], 8), docx: () => zip || ole, xlsx: () => zip || ole, pptx: () => zip || ole, zip: () => zip, kmz: () => zip, doc: () => ole, xls: () => ole, ppt: () => ole, msg: () => ole}[ext];
    if (good && !good()) return {ok: false, reason: 'תוכן הקובץ אינו תואם לסיומת שלו.'};
    if (at([0x4d, 0x5a])) return {ok: false, reason: 'קובצי הפעלה אינם מתקבלים.'};
    return {ok: true, ext};
  }
  globalThis.NMPortfolio = {STAGES, stageLabel, stageIndex, STATUSES, PRIORITIES, TASK_STATES, RISK_LEVELS, DOC_KINDS, HEALTH, HEALTH_ORDER, ICONS, TOPICS, TEMPLATES, FILE_TYPES, LIMITS, today, days, progress, health, build, dashboard, isLive, checkFile, extension};
})();

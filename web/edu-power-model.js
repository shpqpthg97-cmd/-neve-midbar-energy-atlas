/* Electricity connections in education institutions — shared, pure model.
   Used by the browser module, the server API and the tests. It never changes the
   atlas records: the 205 Ministry of Education rows are read only, and every
   module value comes from an observation that keeps its source, date and status. */
(function (root) {
  'use strict';

  // ---------- Field catalogue ----------
  // type: bool | enum | number | money | text | date. "basis" lets each value be marked actual/estimate/forecast.
  const YES_NO = {yes: 'כן', no: 'לא'};
  const LEVEL = {good: 'תקין', fair: 'בינוני', poor: 'ירוד', critical: 'קריטי'};
  const groups = [
    ['identity', 'פרטי זיהוי'], ['electric', 'תשתיות חשמל'], ['solar', 'מערכות סולאריות'],
    ['generator', 'נתוני גנרטורים'], ['feasibility', 'היתכנות חיבור לרשת'], ['future', 'עלויות לאחר חיבור'], ['management', 'ניהול ומעקב']
  ];
  const F = (key, label, group, type, extra = {}) => ({key, label, group, type, ...extra});
  const fields = [
    F('students', 'מספר תלמידים', 'identity', 'number', {syn: ['תלמידים', 'מספר תלמידים', 'מס תלמידים', 'כמות תלמידים', 'סה"כ תלמידים', 'students']}),
    F('address', 'כתובת', 'identity', 'text', {syn: ['כתובת', 'address']}),
    F('gush_helka', 'גוש וחלקה', 'identity', 'text', {syn: ['גוש חלקה', 'גוש וחלקה', 'גוש/חלקה']}),
    F('contact', 'איש קשר', 'identity', 'text', {syn: ['איש קשר', 'מנהל המוסד', 'טלפון', 'contact']}),
    F('ownership', 'בעלות על המבנה והקרקע', 'identity', 'text', {syn: ['בעלות', 'בעלות על הקרקע', 'בעלות על המבנה']}),

    F('grid_connected', 'חיבור לרשת החשמל', 'electric', 'bool', {options: YES_NO, syn: ['מחובר לרשת', 'חיבור לרשת', 'חיבור לחשמל', 'מחובר לחברת החשמל', 'חיבור חח"י', 'מחובר לחח"י', 'grid connected', 'grid']}),
    F('main_supply', 'מקור אספקת חשמל ראשי', 'electric', 'enum', {options: {grid: 'רשת החשמל', generator: 'גנרטור', solar_offgrid: 'סולארי מנותק רשת', other: 'אחר'}, syn: ['מקור אספקה', 'מקור חשמל', 'מקור אספקת חשמל', 'מקור הזנה', 'הזנה ראשית', 'אספקת חשמל', 'main supply']}),
    F('backup_supply', 'מקור אספקה לגיבוי', 'electric', 'enum', {options: {none: 'אין', generator: 'גנרטור', battery: 'סוללות', other: 'אחר'}, syn: ['גיבוי', 'מקור גיבוי', 'הזנת גיבוי']}),
    F('iec_contract', 'מספר חוזה חשמל', 'electric', 'text', {syn: ['מספר חוזה', 'חוזה חשמל', 'מס חוזה', 'contract']}),
    F('meter_number', 'מספר מונה', 'electric', 'text', {syn: ['מספר מונה', 'מונה', 'מס מונה', 'meter']}),
    F('connection_existing', 'גודל חיבור קיים', 'electric', 'text', {syn: ['גודל חיבור', 'גודל חיבור קיים', 'חיבור קיים', 'אמפר']}),
    F('connection_required', 'גודל חיבור נדרש', 'electric', 'text', {syn: ['גודל חיבור נדרש', 'חיבור נדרש']}),
    F('infra_condition', 'מצב תשתיות החשמל', 'electric', 'enum', {options: LEVEL, syn: ['מצב תשתיות', 'מצב תשתית', 'מצב מערכת החשמל', 'מצב לוח חשמל']}),
    F('kwh_month', 'צריכת חשמל חודשית (קוט"ש)', 'electric', 'number', {syn: ['צריכה חודשית', 'קוט"ש חודשי', 'צריכת חשמל חודשית']}),
    F('kwh_year', 'צריכת חשמל שנתית (קוט"ש)', 'electric', 'number', {syn: ['צריכה שנתית', 'קוט"ש שנתי', 'צריכת חשמל שנתית', 'צריכה']}),
    F('elec_cost_month', 'עלות חשמל חודשית (₪)', 'electric', 'money', {syn: ['עלות חשמל חודשית', 'חשבון חודשי']}),
    F('elec_cost_year', 'עלות חשמל שנתית (₪)', 'electric', 'money', {syn: ['עלות חשמל שנתית', 'עלות חשמל']}),
    F('reliability', 'רציפות ואמינות האספקה', 'electric', 'enum', {options: LEVEL, syn: ['אמינות', 'רציפות', 'אמינות אספקה', 'רציפות אספקה']}),

    F('has_solar', 'קיימת מערכת סולארית', 'solar', 'bool', {options: YES_NO, syn: ['מערכת סולארית', 'סולארי', 'יש סולארי', 'קיימת מערכת סולארית', 'פאנלים', 'pv']}),
    F('solar_status', 'מצב פעילות המערכת הסולארית', 'solar', 'enum', {options: {active: 'פעילה (אומתה)', inactive: 'אינה פעילה', faulty: 'תקולה', not_activated: 'טרם הופעלה'}, syn: ['מצב מערכת סולארית', 'מצב סולארי', 'סטטוס סולארי', 'פעילות סולארית', 'מצב המערכת']}),
    F('solar_kwp', 'הספק מותקן (kWp)', 'solar', 'number', {syn: ['הספק', 'kwp', 'הספק מותקן', 'הספק סולארי']}),
    F('solar_kwh_year', 'ייצור חשמל שנתי (קוט"ש)', 'solar', 'number', {syn: ['ייצור', 'ייצור שנתי', 'ייצור חשמל']}),
    F('solar_install_date', 'מועד התקנה והפעלה', 'solar', 'date', {syn: ['תאריך התקנה', 'מועד התקנה', 'שנת התקנה']}),
    F('solar_revenue_year', 'הכנסות שנתיות מייצור (₪)', 'solar', 'money', {syn: ['הכנסות', 'הכנסה מייצור']}),
    F('solar_contractor', 'ספק או קבלן אחראי', 'solar', 'text', {syn: ['קבלן', 'ספק', 'קבלן סולארי', 'חברת תחזוקה']}),
    F('solar_maintenance', 'מצב תחזוקה', 'solar', 'text', {syn: ['תחזוקה', 'מצב תחזוקה']}),
    F('solar_faults', 'תקלות קיימות', 'solar', 'text', {syn: ['תקלות', 'תקלה']}),
    F('solar_inactive_reason', 'סיבת אי-פעילות', 'solar', 'text', {syn: ['סיבת אי פעילות', 'סיבה', 'סיבת השבתה']}),
    F('solar_actions', 'פעולות נדרשות להשמשה', 'solar', 'text', {syn: ['פעולות נדרשות', 'נדרש']}),

    F('has_generator', 'קיים גנרטור', 'generator', 'bool', {options: YES_NO, syn: ['גנרטור', 'יש גנרטור', 'קיים גנרטור', 'generator']}),
    F('generator_role', 'תפקיד הגנרטור', 'generator', 'enum', {options: {main: 'הזנה ראשית', backup: 'גיבוי בלבד'}, syn: ['תפקיד גנרטור', 'שימוש בגנרטור', 'סוג שימוש']}),
    F('generator_count', 'מספר גנרטורים', 'generator', 'number', {syn: ['מספר גנרטורים', 'כמות גנרטורים']}),
    F('generator_kva', 'סוג והספק הגנרטור', 'generator', 'text', {syn: ['הספק גנרטור', 'kva', 'סוג גנרטור']}),
    F('gen_hours_day', 'שעות פעילות ביום', 'generator', 'number', {syn: ['שעות ביום', 'שעות פעילות ביום']}),
    F('gen_hours_year', 'שעות פעילות בשנה', 'generator', 'number', {syn: ['שעות בשנה', 'שעות פעילות שנתיות']}),
    F('diesel_l_month', 'צריכת סולר חודשית (ליטר)', 'generator', 'number', {syn: ['סולר חודשי', 'ליטר בחודש', 'צריכת סולר חודשית']}),
    F('diesel_l_year', 'צריכת סולר שנתית (ליטר)', 'generator', 'number', {syn: ['סולר שנתי', 'ליטר בשנה', 'צריכת סולר שנתית', 'צריכת סולר']}),
    F('diesel_price', 'מחיר סולר לליטר (₪)', 'generator', 'money', {syn: ['מחיר סולר', 'מחיר לליטר']}),
    F('diesel_cost_year', 'עלות סולר שנתית (₪)', 'generator', 'money', {syn: ['עלות סולר', 'עלות סולר שנתית']}),
    F('gen_maintenance_year', 'עלות תחזוקה שנתית (₪)', 'generator', 'money', {syn: ['עלות תחזוקה', 'תחזוקת גנרטור']}),
    F('gen_rent_year', 'עלות שכירות שנתית (₪)', 'generator', 'money', {syn: ['שכירות', 'עלות שכירות']}),
    F('gen_repairs_year', 'עלות תיקונים שנתית (₪)', 'generator', 'money', {syn: ['תיקונים', 'עלות תיקונים']}),
    F('diesel_transport_year', 'עלות שינוע סולר שנתית (₪)', 'generator', 'money', {syn: ['שינוע', 'הובלת סולר']}),
    F('gen_other_year', 'עלויות תפעול נוספות (₪ לשנה)', 'generator', 'money', {syn: ['עלויות נוספות', 'תפעול נוסף']}),
    F('gen_failures_year', 'תקלות והשבתות בשנה', 'generator', 'number', {syn: ['תקלות בשנה', 'השבתות', 'מספר תקלות']}),
    F('gen_condition', 'גיל ומצב הגנרטור', 'generator', 'text', {syn: ['גיל גנרטור', 'מצב גנרטור']}),
    F('safety_alert', 'התראת בטיחות', 'generator', 'bool', {options: YES_NO, syn: ['התראת בטיחות', 'מפגע בטיחות', 'בטיחות']}),

    F('grid_distance_m', 'מרחק מתשתית חשמל (מ\')', 'feasibility', 'number', {syn: ['מרחק מתשתית', 'מרחק מהרשת', 'מרחק']}),
    F('area_infra', 'סוג התשתית באזור', 'feasibility', 'text', {syn: ['תשתית באזור', 'סוג תשתית']}),
    F('feasibility', 'תוצאת בדיקת היתכנות', 'feasibility', 'enum', {options: {feasible: 'ישים', conditional: 'ישים בתנאים', in_review: 'בבדיקה', not_feasible: 'לא ישים כרגע'}, syn: ['היתכנות', 'בדיקת היתכנות', 'תוצאת בדיקה']}),
    F('new_infra_needed', 'נדרשת הקמת תשתית חדשה', 'feasibility', 'bool', {options: YES_NO, syn: ['תשתית חדשה', 'נדרשת תשתית']}),
    F('transformer_needed', 'נדרש שנאי או שדרוג', 'feasibility', 'bool', {options: YES_NO, syn: ['שנאי', 'נדרש שנאי', 'שדרוג תשתית']}),
    F('connection_cost', 'אומדן עלות חיבור לרשת (₪)', 'feasibility', 'money', {syn: ['עלות חיבור', 'אומדן חיבור', 'עלות החיבור']}),
    F('infra_cost', 'אומדן עלות הקמת תשתיות (₪)', 'feasibility', 'money', {syn: ['עלות תשתית', 'אומדן תשתית', 'עלות הקמה']}),
    F('planning_status', 'מצב תכנוני וסטטוטורי', 'feasibility', 'text', {syn: ['מצב תכנוני', 'סטטוטורי', 'תב"ע']}),
    F('expected_connection', 'מועד חיבור משוער', 'feasibility', 'date', {syn: ['מועד חיבור', 'תאריך חיבור משוער']}),

    F('future_kwh_year', 'צריכה שנתית צפויה לאחר חיבור (קוט"ש)', 'future', 'number', {syn: ['צריכה צפויה']}),
    F('grid_tariff', 'תעריף חשמל צפוי (₪ לקוט"ש)', 'future', 'money', {syn: ['תעריף', 'תעריף חשמל']}),
    F('future_fixed_year', 'תשלומים קבועים לאחר חיבור (₪ לשנה)', 'future', 'money', {syn: ['תשלום קבוע', 'תשלומים קבועים']}),
    F('future_maintenance_year', 'תחזוקה לאחר חיבור (₪ לשנה)', 'future', 'money', {syn: ['תחזוקה לאחר חיבור']}),
    F('future_backup_year', 'עלות גיבוי לאחר חיבור (₪ לשנה)', 'future', 'money', {syn: ['עלות גיבוי']}),

    F('council_owner', 'אחראי מטעם המועצה', 'management', 'text', {syn: ['אחראי', 'אחראי מועצה']}),
    F('treatment', 'סטטוס טיפול', 'management', 'enum', {options: {not_started: 'טרם החל', collecting: 'איסוף ומיפוי', feasibility: 'בדיקת היתכנות', barriers: 'הסרת חסמים', budgeting: 'תקצוב', execution: 'תכנון וביצוע', connected: 'חובר לרשת', closed: 'נסגר'}, syn: ['סטטוס טיפול', 'סטטוס']}),
    F('budget_required', 'תקציב נדרש (₪)', 'management', 'money', {syn: ['תקציב נדרש']}),
    F('budget_approved', 'תקציב מאושר (₪)', 'management', 'money', {syn: ['תקציב מאושר', 'תב"ר']}),
    F('notes', 'הערות מקצועיות', 'management', 'text', {syn: ['הערות', 'הערה']}),
    F('next_action', 'הפעולה הבאה הנדרשת', 'management', 'text', {syn: ['פעולה הבאה', 'המשך טיפול']})
  ];
  const fieldMap = Object.fromEntries(fields.map(f => [f.key, f]));
  const CORE = ['students', 'grid_connected', 'main_supply', 'has_generator', 'has_solar', 'solar_status', 'infra_condition', 'reliability', 'feasibility', 'diesel_l_year', 'connection_cost', 'treatment'];
  const CLASS_FIELDS = ['grid_connected', 'main_supply', 'has_generator', 'generator_role', 'has_solar', 'solar_status'];
  const basisLabels = {actual: 'בפועל', estimate: 'אומדן', forecast: 'תחזית', reported: 'דיווח'};

  // ---------- Categories ----------
  const categories = {
    grid: {n: 1, name: 'מחובר לרשת בלבד', color: '#2f8f46', key: 'grid'},
    grid_solar_active: {n: 2, name: 'מחובר לרשת עם מערכת סולארית פעילה', color: '#2563b8', key: 'grid_solar_active'},
    grid_solar_inactive: {n: 3, name: 'מחובר לרשת עם מערכת סולארית שאינה פעילה', color: '#c4701c', key: 'grid_solar_inactive'},
    generator: {n: 4, name: 'אינו מחובר לרשת ומוזן מגנרטור', color: '#c62f2f', key: 'generator'},
    unknown: {n: 0, name: 'מידע חסר או נדרש אימות', color: '#7b8794', key: 'unknown'}
  };

  // ---------- Text normalisation and value parsing ----------
  const norm = s => String(s ?? '').normalize('NFKC').toLowerCase()
    .replace(/[֑-ׇ]/g, '').replace(/[״"׳'`´]/g, '').replace(/[()\[\]{}.,:;\/\\_–—-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const headerNorm = s => norm(s).replace(/\s/g, '');
  const synIndex = [];
  for (const f of fields) for (const s of [f.label, ...(f.syn || [])]) synIndex.push([headerNorm(s), f.key]);
  synIndex.sort((a, b) => b[0].length - a[0].length);
  const IDENT = {
    code: ['סמל מוסד', 'סמל', 'קוד מוסד', 'מספר מוסד', 'semel', 'institution code'],
    name: ['שם מוסד', 'שם המוסד', 'מוסד', 'שם בית הספר', 'בית ספר', 'שם', 'name'],
    town: ['יישוב', 'ישוב', 'שם יישוב', 'כפר', 'town', 'locality'],
    x: ['x', 'נ.צ x', 'קואורדינטה x', 'itm x', 'אורך itm'], y: ['y', 'נ.צ y', 'קואורדינטה y', 'itm y', 'רוחב itm'],
    date: ['תאריך', 'תאריך עדכון', 'תאריך מידע', 'נכון לתאריך', 'date'], basis: ['בסיס', 'סוג נתון', 'בפועל/אומדן']
  };
  function headerField(h) {
    const n = headerNorm(h);
    if (!n) return null;
    for (const [k, list] of Object.entries(IDENT)) if (list.some(s => headerNorm(s) === n)) return {ident: k};
    const exact = synIndex.find(([s]) => s === n); if (exact) return {field: exact[1]};
    const part = synIndex.find(([s]) => s.length >= 4 && n.includes(s)); if (part) return {field: part[1], partial: true};
    return null;
  }
  const YES = ['כן', 'יש', 'קיים', 'קיימת', 'מחובר', 'v', '✓', 'true', '1', 'yes'];
  const NO = ['לא', 'אין', 'לא קיים', 'לא קיימת', 'לא מחובר', 'x', '✗', 'false', '0', 'no', 'אינו מחובר'];
  function parseNumber(v) {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v ?? '').replace(/[₪,\s]/g, '').replace(/(ש"ח|שח|nis|ils|ליטר|קוט"ש|kwh|kwp|מ'|מטר)$/i, '');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    const n = Number(s); return Number.isFinite(n) ? n : null;
  }
  function parseDate(v) {
    if (typeof v === 'number' && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
    const s = String(v ?? '').trim();
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s); if (m) return iso(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(s); if (m) return iso(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[2], +m[1]);
    m = /^(\d{4})$/.exec(s); if (m && +m[1] > 1950 && +m[1] < 2100) return m[1];
    m = /^(\d{1,2})[./](\d{4})$/.exec(s); if (m) return iso(+m[2], +m[1], 1)?.slice(0, 7) || null;
    return null;
  }
  function iso(y, mo, d) { const t = new Date(Date.UTC(y, mo - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null; }
  const ENUM_WORDS = {
    main_supply: [['generator', ['גנרטור', 'גנרטורים', 'דיזל', 'סולר', 'generator']], ['grid', ['רשת', 'חברת החשמל', 'חחי', 'חח י', 'חשמל ישראל', 'grid', 'נגה']], ['solar_offgrid', ['סולארי מנותק', 'off grid', 'אוף גריד', 'סולארי עצמאי']], ['other', ['אחר']]],
    backup_supply: [['none', ['אין', 'ללא', 'לא']], ['generator', ['גנרטור']], ['battery', ['סוללה', 'סוללות', 'אגירה', 'ups']], ['other', ['אחר']]],
    solar_status: [['not_activated', ['טרם הופעל', 'טרם הופעלה', 'לא הופעל', 'לא הופעלה', 'לא חובר', 'ממתין להפעלה']], ['faulty', ['תקול', 'תקולה', 'תקלה', 'לא תקין', 'לא תקינה', 'פגום']], ['inactive', ['לא פעיל', 'לא פעילה', 'אינה פעילה', 'אינו פעיל', 'מושבת', 'מושבתת', 'מנותק', 'מנותקת', 'כבוי']], ['active', ['פעיל', 'פעילה', 'תקין', 'תקינה', 'עובד', 'עובדת', 'מייצר', 'מייצרת']]],
    generator_role: [['backup', ['גיבוי', 'חירום', 'backup']], ['main', ['ראשי', 'ראשית', 'עיקרי', 'הזנה ראשית', 'קבוע', 'main']]],
    infra_condition: [['critical', ['קריטי', 'מסוכן', 'מפגע']], ['poor', ['ירוד', 'גרוע', 'לא תקין', 'חלש']], ['fair', ['בינוני', 'סביר']], ['good', ['תקין', 'טוב', 'תקינה']]],
    feasibility: [['not_feasible', ['לא ישים', 'לא אפשרי', 'נדחה']], ['conditional', ['בתנאים', 'מותנה', 'בכפוף']], ['in_review', ['בבדיקה', 'בתהליך', 'נבדק']], ['feasible', ['ישים', 'אפשרי', 'אושר', 'מאושר']]],
    treatment: [['connected', ['חובר', 'מחובר']], ['closed', ['נסגר', 'הושלם']], ['execution', ['ביצוע', 'תכנון']], ['budgeting', ['תקצוב', 'תקציב']], ['barriers', ['חסמים']], ['feasibility', ['היתכנות']], ['collecting', ['איסוף', 'מיפוי']], ['not_started', ['טרם', 'לא החל']]]
  };
  ENUM_WORDS.reliability = ENUM_WORDS.infra_condition;
  /** Returns {ok, value, reason}. Never guesses: unknown words fail. */
  function parseValue(key, raw) {
    const f = fieldMap[key]; if (!f) return {ok: false, reason: 'שדה לא מוכר'};
    if (raw === null || raw === undefined || String(raw).trim() === '') return {ok: false, empty: true, reason: 'ריק'};
    const s = norm(raw);
    if (['לא ידוע', 'לא ידועה', 'אין מידע', 'חסר', 'nan', 'n/a', 'na', '-', '?', 'לא נבדק'].includes(s)) return {ok: false, empty: true, reason: 'צוין במקור כלא ידוע'};
    if (f.type === 'bool') {
      if (YES.map(norm).includes(s)) return {ok: true, value: 'yes'};
      if (NO.map(norm).includes(s)) return {ok: true, value: 'no'};
      if (key === 'grid_connected' && /גנרטור/.test(s)) return {ok: false, reason: 'הערך מתאר מקור הזנה ולא חיבור לרשת'};
      return {ok: false, reason: `ערך "${String(raw).slice(0, 40)}" לא זוהה כ־כן/לא`};
    }
    if (f.type === 'enum') {
      if (Object.hasOwn(f.options, raw)) return {ok: true, value: raw};
      const byLabel = Object.entries(f.options).find(([, l]) => norm(l) === s); if (byLabel) return {ok: true, value: byLabel[0]};
      for (const [val, words] of ENUM_WORDS[key] || []) if (words.some(w => s === norm(w) || s.includes(norm(w)))) return {ok: true, value: val};
      return {ok: false, reason: `ערך "${String(raw).slice(0, 40)}" לא זוהה לשדה "${f.label}"`};
    }
    if (f.type === 'number' || f.type === 'money') {
      const n = parseNumber(raw); if (n === null || n < 0) return {ok: false, reason: `"${String(raw).slice(0, 40)}" אינו מספר תקין`};
      return {ok: true, value: String(n)};
    }
    if (f.type === 'date') { const d = parseDate(raw); return d ? {ok: true, value: d} : {ok: false, reason: `"${String(raw).slice(0, 40)}" אינו תאריך מזוהה`}; }
    const t = String(raw).trim(); return t.length > 1000 ? {ok: false, reason: 'טקסט ארוך מ־1,000 תווים'} : {ok: true, value: t};
  }
  const display = (key, v) => { const f = fieldMap[key]; if (v === undefined || v === null || v === '') return ''; if (f?.options) return f.options[v] || v; if (f?.type === 'money') return '₪' + Number(v).toLocaleString('he-IL'); if (f?.type === 'number') return Number(v).toLocaleString('he-IL'); return String(v); };

  // ---------- Base institutions (read only) ----------
  function baseInstitutions(records) {
    return (records || []).filter(r => r && r.SHEM_RASHUT === 'נווה מדבר').map(r => ({
      id: String(r.SEMEL_MOSAD), name: String(r.SHEM_MOSAD || ''), town: String(r.ISV_SHEM_ISHUV || ''), type: String(r.TEUR_TAT_SUG_MISGERET || ''),
      stage: String(r.TEUR_SHLAV_HINUH || ''), special: r.TEUR_SUG_CHINUCH === 'מיוחד', x: +r.X || null, y: +r.Y || null,
      precise: r.RAMAT_DIYUK_MIKUM === 'גבוהה מאוד', accuracy: String(r.RAMAT_DIYUK_MIKUM || '')
    }));
  }

  // ---------- Matching ----------
  const townNorm = s => norm(s).replace(/\s*(יישוב|שבט)\s*/g, ' ').replace(/^אל\s?/, '').replace(/\s/g, '');
  const nameNorm = s => norm(s).replace(/^(בית ספר|ביס|ביה ס|בי ס|ביהס|גן ילדים|גן)\s+/, '').replace(/\s/g, '');
  /** Finds the institution for an extracted row. certain=true only for code match or a unique name+town match. */
  function matchInstitution(base, row) {
    const code = String(row.code ?? '').replace(/\D/g, '');
    if (code) {
      const hit = base.find(b => b.id === code);
      if (hit) {
        const conflict = row.name && nameNorm(row.name) && !nameNorm(hit.name).includes(nameNorm(row.name)) && !nameNorm(row.name).includes(nameNorm(hit.name));
        return {id: hit.id, method: 'code', certain: !conflict, candidates: [hit.id], note: conflict ? `סמל המוסד ${code} תואם, אבל השם במקור ("${row.name}") שונה מהשם באטלס ("${hit.name}")` : ''};
      }
      return {id: '', method: 'none', certain: false, candidates: [], note: `סמל מוסד ${code} לא נמצא במאגר האטלס`};
    }
    const n = nameNorm(row.name || ''), t = townNorm(row.town || '');
    if (n) {
      let hits = base.filter(b => nameNorm(b.name) === n);
      if (t) { const inTown = hits.filter(b => townNorm(b.town).includes(t) || t.includes(townNorm(b.town))); if (inTown.length) hits = inTown; }
      if (hits.length === 1) return {id: hits[0].id, method: t ? 'name_town' : 'name', certain: Boolean(t), candidates: [hits[0].id], note: t ? '' : 'התאמה לפי שם בלבד, ללא יישוב'};
      if (hits.length > 1) return {id: '', method: 'ambiguous', certain: false, candidates: hits.slice(0, 15).map(h => h.id), note: `נמצאו ${hits.length} מוסדות בשם זה${t ? ' ביישוב' : ''}. נדרשת בחירה ידנית`};
      const loose = base.filter(b => n.length >= 3 && (nameNorm(b.name).includes(n) || n.includes(nameNorm(b.name))) && (!t || townNorm(b.town).includes(t) || t.includes(townNorm(b.town))));
      if (loose.length) return {id: loose.length === 1 ? loose[0].id : '', method: 'partial_name', certain: false, candidates: loose.slice(0, 15).map(h => h.id), note: 'התאמה חלקית לפי שם. נדרש אישור'};
    }
    const x = +row.x, y = +row.y;
    if (x > 100000 && y > 300000) {
      const near = base.filter(b => b.precise && b.x && Math.hypot(b.x - x, b.y - y) <= 150).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
      if (near.length) return {id: near.length === 1 ? near[0].id : '', method: 'location', certain: false, candidates: near.slice(0, 10).map(h => h.id), note: 'התאמה לפי מיקום (עד 150 מ\'). נדרש אישור'};
    }
    return {id: '', method: 'none', certain: false, candidates: [], note: 'לא נמצאה התאמה למוסד במאגר'};
  }

  // ---------- Facts from observations ----------
  /** obs: [{id,institution_id,field,value,status,basis,observed_on,source_id,created_at}] — only accepted values count. */
  function factsFor(observations) {
    const by = new Map();
    for (const o of observations || []) {
      if (o.status !== 'accepted' || !o.institution_id || !fieldMap[o.field]) continue;
      if (!by.has(o.institution_id)) by.set(o.institution_id, {});
      const f = by.get(o.institution_id); (f[o.field] ||= []).push(o);
    }
    const out = new Map();
    for (const [id, f] of by) {
      const facts = {};
      for (const [key, list] of Object.entries(f)) {
        list.sort((a, b) => String(b.observed_on || '').localeCompare(String(a.observed_on || '')) || (b.created_at || 0) - (a.created_at || 0));
        const values = [...new Set(list.map(o => o.value))];
        facts[key] = {value: list[0].value, basis: list[0].basis || 'reported', observed_on: list[0].observed_on || '', source_id: list[0].source_id, conflict: values.length > 1, values, count: list.length};
      }
      out.set(id, facts);
    }
    return out;
  }
  const val = (facts, key) => facts?.[key]?.value;
  const num = (facts, key) => { const v = val(facts, key); return v === undefined || v === '' ? null : Number(v); };

  /** Category from separate fields. Returns {key, reasons[]} — "unknown" whenever the data is insufficient or contradictory. */
  function classify(facts) {
    const r = [], f = facts || {};
    const conflicted = CLASS_FIELDS.filter(k => f[k]?.conflict);
    if (conflicted.length) return {key: 'unknown', reasons: ['קיימת סתירה בין מקורות בשדות: ' + conflicted.map(k => fieldMap[k].label).join(', ')], conflict: true};
    const grid = val(f, 'grid_connected'), supply = val(f, 'main_supply'), gen = val(f, 'has_generator'), role = val(f, 'generator_role'), solar = val(f, 'has_solar'), status = val(f, 'solar_status');
    if (grid === 'no') {
      if (supply === 'generator' || (gen === 'yes' && role === 'main')) return {key: 'generator', reasons: ['לא מחובר לרשת', supply === 'generator' ? 'מקור האספקה הראשי: גנרטור' : 'גנרטור משמש להזנה ראשית']};
      if (supply === 'grid') return {key: 'unknown', reasons: ['סתירה: לא מחובר לרשת, אבל מקור האספקה הראשי רשום כרשת החשמל'], conflict: true};
      return {key: 'unknown', reasons: ['לא מחובר לרשת, אבל לא אומת שמקור האספקה הוא גנרטור']};
    }
    if (grid === 'yes') {
      if (supply === 'generator') return {key: 'unknown', reasons: ['סתירה: מחובר לרשת, אבל מקור האספקה הראשי רשום כגנרטור. ייתכן שהחיבור אינו פעיל'], conflict: true};
      if (gen === 'yes' && role === 'main') return {key: 'unknown', reasons: ['סתירה: מחובר לרשת, אבל הגנרטור רשום כהזנה ראשית'], conflict: true};
      if (solar === 'no') return {key: 'grid', reasons: ['מחובר לרשת', 'אין מערכת סולארית'].concat(gen === 'yes' ? ['גנרטור קיים (גיבוי)'] : [])};
      if (solar === 'yes') {
        if (status === 'active') return {key: 'grid_solar_active', reasons: ['מחובר לרשת', 'מערכת סולארית שפעילותה אומתה']};
        if (['inactive', 'faulty', 'not_activated'].includes(status)) return {key: 'grid_solar_inactive', reasons: ['מחובר לרשת', 'מערכת סולארית: ' + fieldMap.solar_status.options[status]]};
        return {key: 'unknown', reasons: ['מחובר לרשת ויש מערכת סולארית, אבל מצב פעילותה לא אומת']};
      }
      return {key: 'unknown', reasons: ['מחובר לרשת, אבל לא ידוע אם קיימת מערכת סולארית']};
    }
    if (supply === 'generator') r.push('מקור האספקה רשום כגנרטור, אבל לא אומת שהמוסד אינו מחובר לרשת');
    else if (gen === 'yes') r.push('קיים גנרטור, אבל זה לא מעיד על היעדר חיבור לרשת (ייתכן גיבוי)');
    r.push('חסר נתון על חיבור לרשת החשמל');
    return {key: 'unknown', reasons: r};
  }
  function completeness(facts) { const have = CORE.filter(k => val(facts, k) !== undefined).length; return Math.round(have / CORE.length * 100); }

  // ---------- Economics ----------
  /** Annual comparison. Missing inputs are listed, never filled. settings: {grid_tariff, kwh_per_liter, scenarios} */
  function economics(facts, settings = {}) {
    const f = facts || {}, missing = [], assumptions = [], parts = [];
    const add = (label, key, value, basis) => { if (value !== null && value !== undefined && Number.isFinite(value)) parts.push({label, key, value, basis: basis || f[key]?.basis || 'reported'}); };
    // Current state (generator supply).
    let diesel = num(f, 'diesel_cost_year');
    if (diesel !== null) add('סולר', 'diesel_cost_year', diesel);
    else {
      const liters = num(f, 'diesel_l_year') ?? (num(f, 'diesel_l_month') !== null ? num(f, 'diesel_l_month') * 12 : null), price = num(f, 'diesel_price');
      if (liters !== null && price !== null) { diesel = liters * price; add('סולר (ליטרים × מחיר)', 'diesel_l_year', diesel, f.diesel_l_year?.basis || f.diesel_l_month?.basis); if (val(f, 'diesel_l_year') === undefined) assumptions.push('צריכת סולר שנתית = צריכה חודשית × 12'); }
      else missing.push('עלות סולר שנתית, או צריכת סולר ומחיר לליטר');
    }
    for (const [k, l] of [['gen_maintenance_year', 'תחזוקה'], ['gen_rent_year', 'שכירות'], ['gen_repairs_year', 'תיקונים'], ['diesel_transport_year', 'שינוע סולר'], ['gen_other_year', 'תפעול נוסף']]) { const v = num(f, k); if (v !== null) add(l, k, v); }
    const current = diesel !== null ? parts.reduce((s, p) => s + p.value, 0) : null;
    // Future state (grid).
    const fparts = [];
    let kwh = num(f, 'future_kwh_year') ?? num(f, 'kwh_year'), kwhBasis = f.future_kwh_year?.basis || f.kwh_year?.basis;
    if (kwh === null && settings.kwh_per_liter > 0) {
      const liters = num(f, 'diesel_l_year') ?? (num(f, 'diesel_l_month') !== null ? num(f, 'diesel_l_month') * 12 : null);
      if (liters !== null) { kwh = liters * settings.kwh_per_liter; kwhBasis = 'estimate'; assumptions.push(`צריכת חשמל עתידית הוערכה מצריכת הסולר: ${settings.kwh_per_liter} קוט"ש לליטר (הנחה מהגדרות המודול)`); }
    }
    let tariff = num(f, 'grid_tariff'), tariffBasis = f.grid_tariff?.basis;
    if (tariff === null && settings.grid_tariff > 0) { tariff = settings.grid_tariff; tariffBasis = 'estimate'; assumptions.push(`תעריף חשמל ${settings.grid_tariff} ₪ לקוט"ש (הנחה מהגדרות המודול)`); }
    let future = null;
    if (kwh !== null && tariff !== null) {
      fparts.push({label: 'צריכת חשמל', value: kwh * tariff, basis: kwhBasis === 'estimate' || tariffBasis === 'estimate' ? 'estimate' : (kwhBasis || 'reported')});
      for (const [k, l] of [['future_fixed_year', 'תשלומים קבועים'], ['future_maintenance_year', 'תחזוקה'], ['future_backup_year', 'גיבוי']]) { const v = num(f, k); if (v !== null) fparts.push({label: l, value: v, basis: f[k].basis}); }
      future = fparts.reduce((s, p) => s + p.value, 0);
    } else missing.push(kwh === null ? 'צריכת חשמל שנתית צפויה (או הנחת קוט"ש לליטר בהגדרות)' : 'תעריף חשמל (בכרטיס המוסד או בהגדרות)');
    const invParts = [['connection_cost', 'חיבור לרשת'], ['infra_cost', 'הקמת תשתיות']].map(([k, l]) => ({label: l, value: num(f, k), basis: f[k]?.basis})).filter(p => p.value !== null);
    const investment = invParts.length ? invParts.reduce((s, p) => s + p.value, 0) : null;
    if (investment === null) missing.push('אומדן עלות חיבור או הקמת תשתיות');
    const net = current !== null && future !== null ? current - future : null;
    const sc = settings.scenarios || defaults.scenarios;
    const scenario = (m) => {
      if (net === null) return null;
      const s = net * m.savings, i = investment === null ? null : investment * m.investment;
      return {net: s, investment: i, payback: i !== null && s > 0 ? i / s : null, cumulative: Object.fromEntries([5, 10, 20].map(y => [y, i === null ? null : s * y - i]))};
    };
    return {current, currentParts: parts, future, futureParts: fparts, investment, investmentParts: invParts, net, missing, assumptions,
      scenarios: {conservative: scenario(sc.conservative), base: scenario(sc.base), optimistic: scenario(sc.optimistic)}};
  }

  // ---------- Prioritisation ----------
  const defaults = {
    weights: {safety: 30, maturity: 25, students: 20, cost: 15, savings: 10},
    grid_tariff: null, kwh_per_liter: null,
    scenarios: {conservative: {savings: 0.8, investment: 1.2}, base: {savings: 1, investment: 1}, optimistic: {savings: 1.2, investment: 0.9}}
  };
  const criteria = [['safety', 'בטיחות ורציפות אספקה'], ['maturity', 'היתכנות ובשלות לחיבור'], ['students', 'מספר תלמידים מושפעים'], ['cost', 'עלויות הפעלת גנרטורים'], ['savings', 'חיסכון כלכלי צפוי']];
  const LVL = {critical: 100, poor: 75, fair: 40, good: 10};
  /** rows: [{id, facts, econ, barriers:[{severity,status}]}] for one comparison group. */
  function prioritize(rows, settings = {}) {
    const w = {...defaults.weights, ...(settings.weights || {})};
    const maxOf = fn => Math.max(0, ...rows.map(fn).filter(v => v !== null && Number.isFinite(v)));
    const maxStudents = maxOf(r => num(r.facts, 'students')), maxCost = maxOf(r => r.econ?.current ?? null), maxSave = maxOf(r => r.econ?.net ?? null);
    return rows.map(r => {
      const f = r.facts || {}, s = {};
      const safetyParts = [];
      if (val(f, 'safety_alert') === 'yes') safetyParts.push(100);
      if (val(f, 'reliability')) safetyParts.push(LVL[val(f, 'reliability')]);
      if (val(f, 'infra_condition')) safetyParts.push(LVL[val(f, 'infra_condition')]);
      if (num(f, 'gen_failures_year') !== null) safetyParts.push(Math.min(100, num(f, 'gen_failures_year') / 12 * 100));
      s.safety = safetyParts.length ? Math.max(...safetyParts) : null;
      let m = null;
      const fe = val(f, 'feasibility');
      if (fe) m = {feasible: 100, conditional: 60, in_review: 35, not_feasible: 5}[fe];
      else if (num(f, 'grid_distance_m') !== null) { const d = num(f, 'grid_distance_m'); m = d <= 100 ? 80 : d <= 500 ? 60 : d <= 1500 ? 35 : 15; }
      const open = (r.barriers || []).filter(b => b.status !== 'resolved');
      if (m !== null && open.length) m = Math.max(0, m - open.reduce((p, b) => p + ({high: 30, medium: 15, low: 5}[b.severity] || 0), 0));
      s.maturity = m;
      s.students = num(f, 'students') !== null && maxStudents > 0 ? num(f, 'students') / maxStudents * 100 : null;
      s.cost = r.econ?.current !== null && r.econ?.current !== undefined && maxCost > 0 ? r.econ.current / maxCost * 100 : null;
      s.savings = r.econ?.net !== null && r.econ?.net !== undefined && maxSave > 0 ? Math.max(0, r.econ.net) / maxSave * 100 : null;
      const avail = criteria.filter(([k]) => s[k] !== null && (w[k] || 0) > 0);
      const totalW = criteria.reduce((n, [k]) => n + (w[k] || 0), 0), availW = avail.reduce((n, [k]) => n + w[k], 0);
      const score = avail.length >= 3 && availW > 0 ? Math.round(avail.reduce((n, [k]) => n + s[k] * w[k], 0) / availW) : null;
      const urgency = val(f, 'safety_alert') === 'yes' ? 'safety' : s.safety === null ? null : s.safety >= 70 ? 'high' : s.safety >= 40 ? 'medium' : 'low';
      return {id: r.id, sub: s, score, coverage: totalW ? Math.round(availW / totalW * 100) : 0, used: avail.map(([k]) => k), urgency, safety: val(f, 'safety_alert') === 'yes',
        maturityLevel: s.maturity === null ? null : s.maturity >= 70 ? 'high' : s.maturity >= 35 ? 'medium' : 'low',
        economicLevel: r.econ?.net === null || r.econ?.net === undefined ? null : r.econ.net <= 0 ? 'none' : r.econ.scenarios?.base?.payback !== null && r.econ.scenarios?.base?.payback <= 7 ? 'high' : 'medium'};
    }).sort((a, b) => (b.safety - a.safety) || ((b.score ?? -1) - (a.score ?? -1)));
  }
  const urgencyLabels = {safety: 'התראת בטיחות', high: 'גבוהה', medium: 'בינונית', low: 'נמוכה'};
  const levelLabels = {high: 'גבוהה', medium: 'בינונית', low: 'נמוכה', none: 'ללא חיסכון'};

  // ---------- Work plan ----------
  const planStages = [
    ['collect', 'איסוף ומיפוי', ['איסוף נתוני המוסד', 'אימות מקור אספקת החשמל', 'בדיקת צריכה ועלויות', 'איסוף מסמכים קיימים']],
    ['feasibility', 'בדיקת היתכנות', ['סיור שטח', 'בדיקת תשתיות חשמל קיימות', 'בירור מצב הקרקע והמבנה', 'בדיקה מול חברת החשמל או בעל רשת החלוקה', 'בדיקת גודל חיבור נדרש']],
    ['barriers', 'הסרת חסמים', ['זיהוי חסמים תכנוניים', 'זיהוי חסמים משפטיים', 'זיהוי חסמים הנדסיים', 'קידום אישורים ותיאומים']],
    ['budget', 'תקצוב', ['הכנת אומדן עלויות', 'בחינת כדאיות כלכלית', 'איתור מקורות מימון', 'קבלת אישור תקציבי', 'מעקב אחר תב"ר, ככל שנדרש']],
    ['execution', 'תכנון וביצוע', ['הגשת בקשת חיבור', 'קבלת אישורים', 'תכנון תשתיות', 'התקשרות עם גורמי ביצוע', 'ביצוע עבודות', 'פיקוח ובקרה']],
    ['completion', 'חיבור והשלמה', ['חיבור לרשת החשמל', 'בדיקת תקינות', 'הסדרת השימוש בגנרטור בהתאם לצורכי גיבוי', 'אימות צריכת החשמל לאחר החיבור', 'מדידת חיסכון בפועל', 'סגירת הפרויקט']]
  ];
  const taskStates = {not_started: 'טרם החל', in_progress: 'בביצוע', blocked: 'חסום', done: 'בוצע', na: 'לא רלוונטי'};
  const projectStatuses = {active: 'פעיל', on_hold: 'מושהה', completed: 'הושלם', cancelled: 'בוטל'};
  function newPlan() {
    const tasks = [];
    planStages.forEach(([stage], si) => planStages[si][2].forEach((title, ti) => {
      const id = stage + '_' + (ti + 1), prev = ti > 0 ? [stage + '_' + ti] : si > 0 ? [planStages[si - 1][0] + '_' + planStages[si - 1][2].length] : [];
      tasks.push({id, stage, title, owner: '', start: '', due: '', state: 'not_started', depends_on: prev, docs: '', budget: '', note: ''});
    }));
    return tasks;
  }
  function planProgress(project, today = new Date().toISOString().slice(0, 10)) {
    const tasks = (project?.payload?.tasks || []).filter(t => t.state !== 'na');
    const done = tasks.filter(t => t.state === 'done').length;
    const late = tasks.filter(t => t.due && t.due < today && t.state !== 'done');
    const blocked = tasks.filter(t => t.state === 'blocked');
    const current = planStages.find(([s]) => tasks.some(t => t.stage === s && t.state !== 'done')) || null;
    return {total: tasks.length, done, percent: tasks.length ? Math.round(done / tasks.length * 100) : 0, late, blocked, stage: current ? current[1] : 'הושלמו כל השלבים'};
  }

  // ---------- Barriers ----------
  const barrierTypes = {planning: 'תכנוני וסטטוטורי', land: 'בעלות והסדרת קרקע', legal: 'משפטי', budget: 'תקציבי', engineering: 'הנדסי', grid: 'תשתיות חשמל', permits: 'רישוי והיתרים', coordination: 'תיאום בין גורמים', procurement: 'התקשרויות ומכרזים', data: 'חוסר במידע'};
  const severities = {high: 'גבוהה', medium: 'בינונית', low: 'נמוכה'};
  const barrierStates = {open: 'פתוח', in_progress: 'בטיפול', resolved: 'הוסר'};

  // ---------- Whole-module view ----------
  function build(records, observations, opts = {}) {
    const base = baseInstitutions(records), facts = factsFor(observations), settings = {...defaults, ...(opts.settings || {})};
    const projects = new Map((opts.projects || []).map(p => [p.institution_id, p]));
    const barriers = opts.barriers || [];
    const sourceDates = new Map((opts.sources || []).map(s => [s.id, s]));
    const rows = base.map(b => {
      const f = facts.get(b.id) || {}, c = classify(f), econ = economics(f, settings);
      const lastObs = Object.values(f).map(x => x.observed_on).filter(Boolean).sort().at(-1) || '';
      const srcIds = [...new Set(Object.values(f).map(x => x.source_id))];
      return {...b, facts: f, category: c.key, reasons: c.reasons, conflict: Boolean(c.conflict) || Object.values(f).some(x => x.conflict), completeness: completeness(f), econ,
        project: projects.get(b.id) || null, barriers: barriers.filter(x => (x.institutions || []).includes(b.id)), lastVerified: lastObs,
        sources: srcIds.map(id => sourceDates.get(id)?.name || id), students: num(f, 'students')};
    });
    const target = rows.filter(r => r.category === 'generator');
    const pr = new Map(prioritize(target, settings).map(p => [p.id, p]));
    for (const r of rows) r.priority = pr.get(r.id) || null;
    return {rows, settings};
  }

  function dashboard(model) {
    const rows = model.rows, by = k => rows.filter(r => r.category === k);
    const red = by('generator'), sum = (list, fn) => { const v = list.map(fn).filter(x => x !== null && x !== undefined && Number.isFinite(x)); return {value: v.reduce((a, b) => a + b, 0), known: v.length, of: list.length}; };
    const connected = rows.filter(r => val(r.facts, 'grid_connected') === 'yes');
    const projects = rows.map(r => r.project).filter(Boolean);
    const allTasks = projects.flatMap(p => (p.payload?.tasks || []).filter(t => t.state !== 'na'));
    return {
      total: rows.length,
      connected: connected.length,
      connectedShare: rows.length ? connected.length / rows.length : 0,
      solarActive: by('grid_solar_active').length, solarInactive: by('grid_solar_inactive').length,
      notConnected: red.length, gridOnly: by('grid').length, unknown: by('unknown').length,
      studentsRed: sum(red, r => r.students),
      activeProjects: projects.filter(p => p.status === 'active').length,
      connectedByProject: rows.filter(r => r.project && val(r.facts, 'treatment') === 'connected' || r.project?.status === 'completed').length,
      generatorCost: sum(red, r => r.econ.current), savings: sum(red, r => r.econ.net), budgetRequired: sum(red, r => num(r.facts, 'budget_required') ?? r.econ.investment),
      dataCompletion: rows.length ? Math.round(rows.reduce((n, r) => n + r.completeness, 0) / rows.length) : 0,
      planCompletion: allTasks.length ? Math.round(allTasks.filter(t => t.state === 'done').length / allTasks.length * 100) : null
    };
  }

  /** Rule-based insights; each carries its data basis and recommended action. */
  function insights(model, opts = {}) {
    const rows = model.rows, out = [], today = opts.today || new Date().toISOString().slice(0, 10);
    const red = rows.filter(r => r.category === 'generator');
    const push = (kind, title, basis, action, ids = []) => out.push({kind, title, basis, action, ids});
    const costs = red.filter(r => r.econ.current !== null && r.students > 0).map(r => ({r, per: r.econ.current / r.students}));
    if (costs.length >= 3) {
      const sorted = costs.map(c => c.per).sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)];
      const high = costs.filter(c => c.per > med * 1.5);
      if (high.length) push('cost', 'מוסדות עם עלות אנרגיה חריגה לתלמיד', `עלות הגנרטור לתלמיד גבוהה ביותר מ־50% מהחציון (₪${Math.round(med).toLocaleString('he-IL')} לתלמיד בשנה) ב־${high.length} מוסדות.`, 'לבדוק את צריכת הסולר והתחזוקה מול הספק ולתעדף את המוסדות בבדיקת היתכנות.', high.map(c => c.r.id));
    }
    const save = red.filter(r => r.econ.net > 0).sort((a, b) => b.econ.net - a.econ.net).slice(0, 5);
    if (save.length) push('savings', 'פוטנציאל החיסכון הגבוה ביותר', save.map(r => `${r.name}: ₪${Math.round(r.econ.net).toLocaleString('he-IL')} בשנה`).join(' · '), 'לפתוח פרויקט חיבור ולהשלים אומדן השקעה.', save.map(r => r.id));
    const quick = red.filter(r => r.priority?.maturityLevel === 'high' && !(r.barriers || []).some(b => b.status !== 'resolved' && b.severity === 'high'));
    if (quick.length) push('quick', 'מוסדות שניתן לקדם במהירות יחסית', `${quick.length} מוסדות עם בשלות גבוהה וללא חסם בחומרה גבוהה.`, 'לקדם בקשת חיבור מול חברת החשמל.', quick.map(r => r.id));
    const blocked = red.filter(r => (r.barriers || []).some(b => b.status !== 'resolved' && b.severity === 'high'));
    if (blocked.length) push('barriers', 'מוסדות עם חסמים משמעותיים', `${blocked.length} מוסדות עם חסם פתוח בחומרה גבוהה. הם נשארים בתוכנית העבודה.`, 'להקצות אחראי לכל חסם ולקבוע תאריך יעד להסרה.', blocked.map(r => r.id));
    const towns = {};
    for (const r of rows) { const t = towns[r.town] ||= {all: 0, known: 0, red: 0, ids: []}; t.all++; if (r.category !== 'unknown') t.known++; if (r.category === 'generator') { t.red++; t.ids.push(r.id); } }
    for (const [town, t] of Object.entries(towns)) if (t.known >= 3 && t.red / t.known >= 0.5) push('town', `שיעור גבוה של מוסדות ללא חיבור ב${town}`, `${t.red} מתוך ${t.known} מוסדות מסווגים ביישוב אינם מחוברים לרשת.`, 'לבחון פרויקט תשתית יישובי משותף מול חברת החשמל.', t.ids);
    const inactive = rows.filter(r => r.category === 'grid_solar_inactive');
    if (inactive.length) push('solar', 'מערכות סולאריות שאינן פעילות', `${inactive.length} מוסדות מחוברים לרשת עם מערכת סולארית שאינה פועלת.`, 'לברר מול קבלן התחזוקה את סיבת אי־הפעילות ולתמחר השמשה.', inactive.map(r => r.id));
    const conflicts = rows.filter(r => r.conflict);
    if (conflicts.length) push('conflict', 'פערים בין מקורות מידע', `ב־${conflicts.length} מוסדות קיימים ערכים סותרים ממקורות שונים.`, 'להכריע בכרטיס המוסד איזה ערך נכון ולתעד את הסיבה.', conflicts.map(r => r.id));
    const unknown = rows.filter(r => r.category === 'unknown');
    if (unknown.length) push('missing', 'נתונים חסרים לסיווג', `${unknown.length} מתוך ${rows.length} מוסדות עדיין לא סווגו. השדה שחסר בעיקר: חיבור לרשת החשמל.`, 'לבקש מאגף החינוך או מהתחזוקה רשימת מוסדות עם מקור אספקת חשמל ולקלוט אותה במקורות המידע.', unknown.map(r => r.id));
    const lateTasks = rows.filter(r => r.project).flatMap(r => planProgress(r.project, today).late.map(t => ({r, t})));
    if (lateTasks.length) push('late', 'משימות שמתעכבות', `${lateTasks.length} משימות עברו את תאריך היעד.`, 'לעדכן תאריכים או להסלים לאחראי.', [...new Set(lateTasks.map(x => x.r.id))]);
    const over = rows.filter(r => num(r.facts, 'budget_approved') !== null && num(r.facts, 'budget_required') !== null && num(r.facts, 'budget_required') > num(r.facts, 'budget_approved'));
    if (over.length) push('budget', 'פער תקציבי', `ב־${over.length} מוסדות התקציב הנדרש גבוה מהתקציב המאושר.`, 'לאתר מקור מימון משלים או לעדכן את האומדן.', over.map(r => r.id));
    const shared = (model.barriersAll || []).filter(b => b.status !== 'resolved' && (b.institutions || []).length >= 2);
    if (shared.length) push('shared', 'הזדמנויות לטיפול רוחבי', `${shared.length} חסמים פתוחים משותפים לכמה מוסדות.`, 'לטפל בחסם פעם אחת עבור כל המוסדות המושפעים.', [...new Set(shared.flatMap(b => b.institutions))]);
    return out;
  }

  /** Nearby groups among institutions with precise coordinates (town-level points are excluded). */
  function nearbyGroups(rows, radius = 1500) {
    const pts = rows.filter(r => r.precise && r.x && r.y), seen = new Set(), out = [];
    for (const p of pts) {
      if (seen.has(p.id)) continue;
      const g = pts.filter(q => !seen.has(q.id) && Math.hypot(q.x - p.x, q.y - p.y) <= radius);
      if (g.length >= 2) { g.forEach(q => seen.add(q.id)); out.push(g.map(q => q.id)); }
    }
    return out;
  }

  const api = {fields, fieldMap, groups, categories, CORE, CLASS_FIELDS, basisLabels, norm, headerField, parseValue, parseNumber, parseDate, display,
    baseInstitutions, matchInstitution, factsFor, classify, completeness, economics, prioritize, criteria, defaults, urgencyLabels, levelLabels,
    planStages, taskStates, projectStatuses, newPlan, planProgress, barrierTypes, severities, barrierStates, build, dashboard, insights, nearbyGroups, val, num};
  root.NMEduPower = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

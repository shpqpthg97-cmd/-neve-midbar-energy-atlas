/* Groups the Ministry of Education records by institution type. Pure and shared with tests.
   The grouping reads only the source fields (framework type, education stage, education kind);
   it never changes the records. Cases where the source fields disagree are listed as notes. */
(function (root) {
  'use strict';
  const groups = [
    {id:'kindergarten', name:'גני ילדים', hint:'גן ילדים בודד, לפי סוג המסגרת במקור'},
    {id:'cluster', name:'אשכולות גנים', hint:'מסגרת ניהולית שמרכזת כמה גנים'},
    {id:'elementary', name:'בתי ספר יסודיים', hint:'בית ספר שהשלב שלו במקור הוא "יסודי בלבד"'},
    {id:'middle', name:'חטיבות ביניים', hint:'בית ספר שהשלב שלו במקור כולל חטיבת ביניים בלבד'},
    {id:'high', name:'תיכונים (חטיבה עליונה)', hint:'בית ספר שהשלב שלו במקור הוא "עליונה בלבד"'},
    {id:'combined', name:'בתי ספר משולבים', hint:'בית ספר רגיל שמשלב כמה שלבי חינוך'},
    {id:'special', name:'בתי ספר לחינוך מיוחד', hint:'בית ספר שסוג החינוך שלו במקור הוא "מיוחד"'},
    {id:'daycare', name:'מעונות יום', hint:'מסגרת לגיל הרך, לפני גן הילדים'},
    {id:'support', name:'מרכזי שירות ותמיכה', hint:'מתי"א, מרכז פסג"ה ומסגרות דומות שאינן כיתות לימוד'},
    {id:'unclassified', name:'לא סווג', hint:'רשומה שהשדות שלה במקור אינם מספיקים לסיווג'}
  ];
  const SCHOOL_TYPES = ['בית ספר', 'מרכז חינוך'];
  const SUPPORT_TYPES = ['מתי"א', 'מרכז פסגה (מרפ"ד)'];
  function classify(r) {
    const type = String(r.TEUR_TAT_SUG_MISGERET || '').trim();
    const stage = String(r.TEUR_SHLAV_HINUH || '').trim();
    const special = String(r.TEUR_SUG_CHINUCH || '').trim() === 'מיוחד';
    const notes = [];
    let group = 'unclassified';
    if (type === 'גן ילדים') group = 'kindergarten';
    else if (type === 'אשכול גנים') {
      group = 'cluster';
      if (stage && stage !== 'גן ילדים בלבד') notes.push(`במקור שלב החינוך רשום "${stage}", אבל סוג המסגרת הוא אשכול גנים. סווג לפי סוג המסגרת.`);
    } else if (type === 'מעון יום') group = 'daycare';
    else if (SUPPORT_TYPES.includes(type)) group = 'support';
    else if (SCHOOL_TYPES.includes(type)) {
      if (special) { group = 'special'; if (!['יסודי בלבד','חט"ב בלבד','עליונה בלבד'].includes(stage)) notes.push(`בית ספר לחינוך מיוחד שמשלב כמה שלבים (${stage}).`); }
      else if (stage === 'יסודי בלבד') group = 'elementary';
      else if (stage === 'חט"ב בלבד') group = 'middle';
      else if (stage === 'עליונה בלבד') group = 'high';
      else if (/יסודי|חט"ב|עליונה/.test(stage)) group = 'combined';
      if (type !== 'בית ספר' && group !== 'unclassified') notes.push(`סוג המסגרת במקור הוא "${type}" ולא "בית ספר". סווג לפי שלב החינוך (${stage}).`);
    }
    if (group === 'unclassified') notes.push(`לא ניתן לסווג: סוג מסגרת "${type || 'חסר'}", שלב "${stage || 'חסר'}".`);
    return {group, special, notes};
  }
  function build(records) {
    const scoped = (records || []).filter(r => r && r.SHEM_RASHUT === 'נווה מדבר');
    const byGroup = Object.fromEntries(groups.map(g => [g.id, []]));
    const unclear = [];
    for (const r of scoped) {
      const c = classify(r);
      const row = {id:String(r.SEMEL_MOSAD), name:r.SHEM_MOSAD, town:r.ISV_SHEM_ISHUV, type:r.TEUR_TAT_SUG_MISGERET, stage:r.TEUR_SHLAV_HINUH, special:c.special, accuracy:r.RAMAT_DIYUK_MIKUM, group:c.group, notes:c.notes};
      byGroup[c.group].push(row);
      if (c.notes.length) unclear.push(row);
    }
    for (const list of Object.values(byGroup)) list.sort((a, b) => String(a.town).localeCompare(String(b.town), 'he') || String(a.name).localeCompare(String(b.name), 'he'));
    return {total:scoped.length, groups:groups.map(g => ({...g, rows:byGroup[g.id], specialCount:byGroup[g.id].filter(r => r.special).length})), unclear};
  }
  const sportGroups = [
    {id:'minifootball', name:'מגרשי קט-רגל (מיני כדורגל)', hint:'מגרש אספלט קטן, בדרך כלל 18X30 מ\''},
    {id:'football', name:'מגרשי כדורגל', hint:'מגרש כדורגל בגודל מלא או בינוני'},
    {id:'multi', name:'מגרשים משולבים', hint:'מגרש לכמה ענפים (כדורסל, כדוריד, כדורגל)'},
    {id:'hall', name:'אולמות ספורט', hint:'מבנה סגור'},
    {id:'fitness', name:'מתקני כושר פתוחים', hint:'מתקני כושר בחוץ'},
    {id:'other', name:'מתקן ספורט אחר', hint:'הסוג לא מפורט במקור'}
  ];
  function classifySport(r) {
    const type = String(r['סוג מתקן'] || ''), name = String(r['שם המתקן'] || '');
    if (/קטרגל|קט-רגל|מיני/.test(name) || /קטרגל|קט-רגל/.test(type)) return 'minifootball';
    if (type.startsWith('מגרש כדורגל')) return 'football';
    if (type.startsWith('מגרש ספורט משולב')) return 'multi';
    if (type.startsWith('אולם')) return 'hall';
    if (type.includes('כושר')) return 'fitness';
    return 'other';
  }
  function buildSports(records) {
    const by = Object.fromEntries(sportGroups.map(g => [g.id, []]));
    for (const r of records || []) {
      const g = classifySport(r);
      by[g].push({id:String(r['מספר זיהוי']), name:r['שם המתקן'], type:r['סוג מתקן'], school:r['משרת בית ספר'], area:r['שכונה-רובע'] || r['ישוב'], operator:r['גוף מפעיל המתקן'], condition:r['מצב המתקן'], lighting:r['תאורה קיימת'], access:r['נגישות לנכים'], year:r['שנת הקמה'], group:g});
    }
    return {total:(records || []).length, groups:sportGroups.map(g => ({...g, rows:by[g.id]}))};
  }
  const norm = v => String(v ?? '').toLowerCase().replace(/["'׳״`]/g, '').replace(/\s+/g, ' ').trim();
  // Search by name or code; ignores quote marks and extra spaces.
  function match(row, query) { const q = norm(query); return !q || norm(row.name).includes(q) || norm(row.id).includes(q); }
  function search(rows, query) { return (rows || []).filter(r => match(r, query)); }
  const api = {groups, classify, build, sportGroups, classifySport, buildSports, match, search};
  if (typeof module === 'object' && module.exports) module.exports = api; else root.NMInstitutionTypes = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

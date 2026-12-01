/* Rubric: sports facilities grouped by type. Reads sports.json; never changes it. */
(() => {
  'use strict';
  const M = NMInstitutionTypes, TAB = 19;
  const S = {q:'', model:null, open:null, loading:false, error:''};
  const active = () => !!document.querySelector(`[data-tab="${TAB}"].active`);
  const yesNo = v => v === 'כן' ? 'יש' : v === 'לא' ? 'אין' : 'לא נמסר';
  function table(rows) {
    if (!rows.length) return `<p class="muted">${S.q.trim() ? 'אין בקבוצה זו מתקנים שמתאימים לחיפוש.' : 'אין מתקנים בקבוצה זו.'}</p>`;
    return `<div class="tablebox it-table"><table><thead><tr><th>שם המתקן</th><th>מספר זיהוי</th><th>משרת בית ספר</th><th>סוג מתקן במקור</th><th>מצב</th><th>תאורה</th><th>נגישות</th><th>שנת הקמה</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.id)}</td><td>${esc(r.school || 'לא נמסר')}</td><td>${esc(r.type)}</td><td>${esc(r.condition)}</td><td>${yesNo(r.lighting)}</td><td>${yesNo(r.access)}</td><td>${esc(r.year || 'לא נמסר')}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function view() {
    if (S.error) return `<div class="notice">${esc(S.error)} <button id="spRetry">לנסות שוב</button></div>`;
    if (!S.model) return '<p class="muted">טוען את רשימת המתקנים…</p>';
    const m = S.model, q = S.q.trim(), find = rows => rows.filter(r => M.match(r, q) || M.match({name:r.school}, q));
    const shown = m.groups.filter(g => g.rows.length || g.id !== 'other').map(g => ({...g, total:g.rows.length, rows:find(g.rows)}));
    const hits = shown.flatMap(g => g.rows);
    const cards = shown.map(g => `<button class="it-card" data-sp-group="${g.id}" aria-expanded="${S.open === g.id}"><span>${esc(g.name)}</span><strong>${g.rows.length}</strong>${q ? `<small>מתוך ${g.total}</small>` : ''}<small>${esc(g.hint)}</small></button>`).join('');
    const openGroup = shown.find(g => g.id === S.open);
    const all = m.groups.flatMap(g => g.rows), repair = all.filter(r => String(r.condition).includes('שיפוץ')).length;
    const results = `<section class="panel it-detail"><h3>${hits.length === 1 ? `נמצא מתקן אחד עבור "${esc(q)}"` : hits.length ? `נמצאו ${hits.length} מתקנים עבור "${esc(q)}"` : `לא נמצאו מתקנים עבור "${esc(q)}"`}</h3>${hits.length ? table(hits) : '<p class="muted">אפשר לחפש לפי שם המתקן, מספר הזיהוי או שם בית הספר שהמתקן משרת.</p>'}</section>`;
    const detail = q && !openGroup ? results : openGroup ? `<section class="panel it-detail"><h3>${esc(openGroup.name)} · ${openGroup.rows.length}</h3>${table(openGroup.rows)}</section>` : '<p class="muted">לחיצה על קבוצה מציגה את רשימת המתקנים שבה.</p>';
    return `<section class="panel it-intro"><h3>${m.total} מתקני ספורט לפי סוג</h3><p>המקור: מאגר מתקני הספורט של משרד התרבות והספורט, קובץ מ-25.07.2021. הסיווג לפי השדות "סוג מתקן" ו"שם המתקן". הנתונים עצמם לא שונו.</p><div class="notice">הקובץ משנת 2021, ולכן ייתכן שנבנו מאז מגרשים נוספים שלא מופיעים כאן. ${repair} מתוך ${m.total} המתקנים מסומנים במקור "פעיל וזקוק לשיפוץ".</div><button id="spMap">הצגת כל המתקנים על המפה</button></section><div class="it-cards">${cards}</div>${detail}`;
  }
  function mount() {
    const root = $('spBody'); if (!root) return;
    root.innerHTML = view();
    root.querySelectorAll('[data-sp-group]').forEach(b => b.onclick = () => { S.open = S.open === b.dataset.spGroup ? null : b.dataset.spGroup; mount(); root.querySelector('.it-detail')?.scrollIntoView({behavior:'smooth', block:'start'}); });
    if ($('spMap')) $('spMap').onclick = () => document.querySelector('[data-category="sport"]')?.click();
    if ($('spRetry')) $('spRetry').onclick = load;
  }
  function load() {
    if (S.loading) return; S.loading = true; S.error = ''; mount();
    fetch('sports.json').then(r => { if (!r.ok) throw Error('לא ניתן לקרוא את קובץ מתקני הספורט.'); return r.json(); })
      .then(records => { S.model = M.buildSports(records); })
      .catch(e => { S.error = e.message || 'שגיאה בטעינה.'; })
      .finally(() => { S.loading = false; if (active()) mount(); });
  }
  tabs[TAB] = 'מגרשי ספורט לפי סוג';
  $('nav').insertAdjacentHTML('beforeend', `<button data-tab="${TAB}">${tabs[TAB]}</button>`);
  const previousTab = tab;
  tab = function (index) {
    previousTab(index);
    if (index !== TAB || !active()) return;
    $('title').textContent = tabs[TAB];
    $('subtitle').textContent = 'מגרשי קט-רגל, כדורגל, מגרשים משולבים, אולמות ומתקני כושר';
    $('stats').hidden = true;
    $('other').innerHTML = '<section id="sportsTypes" dir="rtl" aria-label="מגרשי ספורט לפי סוג"><div class="ls-bar" role="search"><label for="spSearch">חיפוש מתקן לפי שם, מספר זיהוי או בית ספר</label><div class="ls-row"><input id="spSearch" type="search" autocomplete="off" placeholder="לדוגמה: קטרגל או 861R1105807"><button type="button" id="spSearchClear">ניקוי</button></div></div><div id="spBody"></div></section>';
    $('spSearch').value = S.q; $('spSearch').oninput = e => { S.q = e.target.value; mount(); }; $('spSearchClear').onclick = () => { S.q = ''; $('spSearch').value = ''; mount(); $('spSearch').focus(); };
    if (S.model) mount(); else load();
  };
})();

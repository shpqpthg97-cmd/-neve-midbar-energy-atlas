/* Rubric: education institutions grouped by type. Reads data.json; never changes it. */
(() => {
  'use strict';
  const M = NMInstitutionTypes, TAB = 18, ALWAYS = ['kindergarten', 'cluster', 'elementary', 'middle', 'high'];
  const S = {q:'', model:null, open:null, loading:false, error:''};
  const active = () => !!document.querySelector(`[data-tab="${TAB}"].active`);
  const stageNote = 'במקור של משרד החינוך אין אף מוסד בנווה מדבר שמסומן כחטיבת ביניים נפרדת. התיכונים מסומנים "חטיבה עליונה בלבד". אם יש כיתות ז\'-ט\' בתוך בית ספר יסודי או תיכון, המקור לא מפרט זאת, ולכן כדאי לאמת מול מינהלת החינוך.';
  function table(rows, withGroup) {
    if (!rows.length) return `<p class="muted">${S.q.trim() ? 'אין בקבוצה זו מוסדות שמתאימים לחיפוש.' : 'אין רשומות בקבוצה זו.'}</p>`;
    return `<div class="tablebox it-table"><table><thead><tr><th>שם המוסד</th>${withGroup ? '<th>סוג מוסד</th>' : ''}<th>סמל מוסד</th><th>יישוב</th><th>סוג מסגרת במקור</th><th>שלב חינוך במקור</th><th>סוג חינוך</th><th>דיוק מיקום</th></tr></thead><tbody>${rows.map(r => `<tr tabindex="0" data-it-open="${esc(r.id)}"><td><b>${esc(r.name)}</b></td>${withGroup ? `<td>${esc(r.groupName)}</td>` : ''}<td>${esc(r.id)}</td><td>${esc(r.town)}</td><td>${esc(r.type)}</td><td>${esc(r.stage)}</td><td>${r.special ? 'מיוחד' : 'רגיל'}</td><td>${esc(r.accuracy)}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function view() {
    if (S.error) return `<div class="notice">${esc(S.error)} <button id="itRetry">לנסות שוב</button></div>`;
    if (!S.model) return '<p class="muted">טוען את רשימת המוסדות…</p>';
    const m = S.model, q = S.q.trim(), all = m.groups.filter(g => ALWAYS.includes(g.id) || g.rows.length);
    const shown = all.map(g => ({...g, total:g.rows.length, rows:M.search(g.rows, q)}));
    const hits = shown.flatMap(g => g.rows.map(r => ({...r, groupName:g.name})));
    const sum = all.reduce((n, g) => n + g.rows.length, 0);
    const cards = shown.map(g => `<button class="it-card" data-it-group="${g.id}" aria-expanded="${S.open === g.id}"><span>${esc(g.name)}</span><strong>${g.rows.length}</strong>${q ? `<small>מתוך ${g.total}</small>` : ''}<small>${g.specialCount && g.id !== 'special' ? `מתוכם ${g.specialCount} בחינוך מיוחד` : esc(g.hint)}</small></button>`).join('');
    const openGroup = shown.find(g => g.id === S.open);
    const results = q ? `<section class="panel it-detail"><h3>${hits.length === 1 ? `נמצא מוסד אחד עבור "${esc(q)}"` : hits.length ? `נמצאו ${hits.length} מוסדות עבור "${esc(q)}"` : `לא נמצאו מוסדות עבור "${esc(q)}"`}</h3>${hits.length ? table(hits, true) : '<p class="muted">אפשר לחפש לפי חלק מהשם או לפי סמל המוסד.</p>'}</section>` : '';
    const detail = q && !openGroup ? results : openGroup ? `<section class="panel it-detail"><h3>${esc(openGroup.name)} · ${openGroup.rows.length}</h3>${openGroup.id === 'middle' ? `<div class="notice">${stageNote}</div>` : ''}${table(openGroup.rows)}<p class="muted">לחיצה על שורה פותחת את כרטיס המוסד.</p></section>` : '<p class="muted">לחיצה על קבוצה מציגה את רשימת המוסדות שבה.</p>';
    const unclear = m.unclear.length ? `<section class="panel it-unclear"><h3>מוסדות שהסיווג שלהם לא חד-משמעי · ${m.unclear.length}</h3><p class="muted">המוסדות האלה סווגו, אבל השדות במקור לא תואמים זה לזה במלואם. כדאי לאמת אותם.</p><ul>${m.unclear.map(r => `<li><button class="it-link" data-it-open="${esc(r.id)}">${esc(r.name)} (${esc(r.id)})</button> — ${esc(r.notes.join(' '))}</li>`).join('')}</ul></section>` : '';
    return `<section class="panel it-intro"><h3>${m.total} מוסדות חינוך לפי סוג</h3><p>הסיווג מבוסס על השדות "סוג מסגרת", "שלב חינוך" ו"סוג חינוך" בקובץ מוסדות החינוך של משרד החינוך. הנתונים עצמם לא שונו.</p>${sum !== m.total ? `<div class="notice">סך הקבוצות (${sum}) שונה מסך המוסדות (${m.total}).</div>` : ''}<div class="notice">${stageNote}</div></section><div class="it-cards">${cards}</div>${detail}${unclear}`;
  }
  function mount() {
    const root = $('itBody'); if (!root) return;
    root.innerHTML = view();
    root.querySelectorAll('[data-it-group]').forEach(b => b.onclick = () => { S.open = S.open === b.dataset.itGroup ? null : b.dataset.itGroup; mount(); root.querySelector('.it-detail')?.scrollIntoView({behavior:'smooth', block:'start'}); });
    root.querySelectorAll('[data-it-open]').forEach(el => { const go = () => open(el.dataset.itOpen); el.onclick = go; el.onkeydown = e => { if (e.key === 'Enter') go(); }; });
    if ($('itRetry')) $('itRetry').onclick = load;
  }
  function load() {
    if (S.loading) return; S.loading = true; S.error = ''; mount();
    fetch('data.json').then(r => { if (!r.ok) throw Error('לא ניתן לקרוא את קובץ המוסדות.'); return r.json(); })
      .then(records => { S.model = M.build(records); })
      .catch(e => { S.error = e.message || 'שגיאה בטעינה.'; })
      .finally(() => { S.loading = false; if (active()) mount(); });
  }
  tabs[TAB] = 'מוסדות לפי סוג';
  $('nav').insertAdjacentHTML('beforeend', `<button data-tab="${TAB}">${tabs[TAB]}</button>`);
  const previousTab = tab;
  tab = function (index) {
    previousTab(index);
    if (index !== TAB || !active()) return;
    $('title').textContent = tabs[TAB];
    $('subtitle').textContent = 'גני ילדים, בתי ספר יסודיים, חטיבות ביניים, תיכונים ומסגרות נוספות';
    $('stats').hidden = true;
    $('other').innerHTML = '<section id="institutionTypes" dir="rtl" aria-label="מוסדות חינוך לפי סוג"><div class="ls-bar" role="search"><label for="itSearch">חיפוש מוסד לפי שם או סמל מוסד</label><div class="ls-row"><input id="itSearch" type="search" autocomplete="off" placeholder="לדוגמה: אלאימאן או 618819"><button type="button" id="itSearchClear">ניקוי</button></div></div><div id="itBody"></div></section>';
    $('itSearch').value = S.q; $('itSearch').oninput = e => { S.q = e.target.value; mount(); }; $('itSearchClear').onclick = () => { S.q = ''; $('itSearch').value = ''; mount(); $('itSearch').focus(); };
    if (S.model) mount(); else load();
  };
})();

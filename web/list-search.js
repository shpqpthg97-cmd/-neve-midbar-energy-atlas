/* Visible search by institution name or code above the institutions table (map and institutions tabs).
   It drives the existing filter field, so the map, table and export stay in step. */
(() => {
  'use strict';
  const box = document.querySelector('#gis .tablebox'), source = $('search');
  if (!box || !source) return;
  box.insertAdjacentHTML('beforebegin', '<div class="ls-bar" role="search"><label for="listSearch">חיפוש מוסד לפי שם או סמל מוסד</label><div class="ls-row"><input id="listSearch" type="search" autocomplete="off" placeholder="לדוגמה: אלאימאן או 618819"><button type="button" id="listSearchClear">ניקוי</button></div><span id="listSearchCount" class="muted" aria-live="polite"></span></div>');
  const input = $('listSearch'), count = $('listSearchCount');
  input.addEventListener('input', () => { source.value = input.value; source.dispatchEvent(new Event('input', {bubbles:true})); });
  $('listSearchClear').onclick = () => { input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); };
  const previous = render;
  render = function () {
    previous();
    if (document.activeElement !== input) input.value = source.value;
    const q = source.value.trim(), rows = $('rows') ? $('rows').children.length : 0;
    count.textContent = q ? (rows ? (rows === 1 ? `נמצא מוסד אחד עבור "${q}"` : `נמצאו ${rows} מוסדות עבור "${q}"`) : `לא נמצאו מוסדות עבור "${q}"`) : '';
  };
})();

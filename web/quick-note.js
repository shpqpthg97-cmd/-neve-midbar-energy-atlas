/* Quick note on the home page: type, press Enter, saved to the existing notes inbox as knowledge or a task. */
(() => {
  'use strict';
  const kinds = {knowledge:'ידע', task:'משימה'};
  let kind = 'knowledge';
  try { kind = localStorage.getItem('nm-quick-note-kind') === 'task' ? 'task' : 'knowledge'; } catch {}
  const main = document.querySelector('body>main'); if (!main) return;
  const bar = document.createElement('section');
  bar.className = 'qn-bar'; bar.setAttribute('aria-label', 'הערה מהירה');
  bar.innerHTML = `<form id="qnForm" autocomplete="off"><label for="qnInput">הערה מהירה</label><div class="qn-row"><div class="qn-kind" role="radiogroup" aria-label="לשמור בתור">${Object.entries(kinds).map(([k, v]) => `<button type="button" role="radio" data-qn-kind="${k}" aria-checked="${k === kind}">${v}</button>`).join('')}</div><input id="qnInput" maxlength="2000" placeholder="כתבו כאן ולחצו Enter כדי לשמור"><button class="primary" id="qnSave">שמירה</button></div><p id="qnStatus" class="qn-status" role="status"></p></form>`;
  main.prepend(bar);
  const form = $('qnForm'), input = $('qnInput'), status = $('qnStatus');
  const paint = () => bar.querySelectorAll('[data-qn-kind]').forEach(b => b.setAttribute('aria-checked', b.dataset.qnKind === kind));
  bar.querySelectorAll('[data-qn-kind]').forEach(b => b.onclick = () => { kind = b.dataset.qnKind; try { localStorage.setItem('nm-quick-note-kind', kind); } catch {} paint(); input.focus(); });
  let requestId = crypto.randomUUID(), busy = false;
  form.onsubmit = async e => {
    e.preventDefault();
    const body = input.value.trim(); if (!body || busy) { input.focus(); return; }
    busy = true; $('qnSave').disabled = true; status.textContent = 'שומר…'; status.className = 'qn-status';
    try {
      const r = await fetch('/api/feedback', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({body, category:kind, sender_name:'', asset_id:'', request_id:requestId})});
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Error(d.error || 'השמירה לא הצליחה. נסו שוב.');
      requestId = crypto.randomUUID(); input.value = '';
      status.innerHTML = `נשמר בתור ${kinds[kind]} בתיבת ההערות.` + (document.body.dataset.role === 'admin' ? ' <button type="button" class="qn-link" id="qnOpen">לתיבת ההערות</button>' : '');
      status.className = 'qn-status ok';
      if ($('qnOpen')) $('qnOpen').onclick = () => tab(13);
    } catch (err) { status.textContent = err.message; status.className = 'qn-status err'; }
    finally { busy = false; $('qnSave').disabled = false; input.focus(); }
  };
})();

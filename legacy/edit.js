/* EJ Life Dashboard - edit mode. Loads right after data.js on every page.
   Sections:
     1. STATE     - are we editing, which page is this
     2. TEXT      - page titles and headings you can reword
     3. SECTIONS  - move, hide and show the boxes on a page; your own boxes; hide single tiles
     4. EDITORS   - habits, pages, boxes and the list editor (areas, links, schedule, anchors)
     5. UI        - the Edit button, the edit bar, and the buttons above each box
   Only ever ADDS to your data (S.habitList, S.pageList, S.layout, S.customBoxes, S.texts, S.areas, S.rhythm).
   Nothing here deletes a day, a check-in or a log. Removing a habit only stops it from today on. */
(function () {
  const E = window.EJ; if (!E) return;
  const S = () => E.S;
  const esc = E.esc;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- 1. STATE ---------- */
  const EDIT_KEY = 'ej.editing'; // per browser tab, so edit mode never stays on by accident
  let editing = false;
  try { editing = sessionStorage.getItem(EDIT_KEY) === '1'; } catch (e) { editing = false; }
  E.editing = editing;
  function setEditing(v) {
    try { v ? sessionStorage.setItem(EDIT_KEY, '1') : sessionStorage.removeItem(EDIT_KEY); } catch (e) { /* fine */ }
    location.reload();
  }
  const PK = (function () {
    const f = location.pathname.split('/').pop() || 'index.html';
    if (f === 'page.html') return 'p:' + (new URLSearchParams(location.search).get('p') || '');
    return f;
  })();
  const layR = () => (S().layout || {})[PK] || { order: [], hidden: [], items: [] };
  const layW = () => {
    const L = S().layout, x = L[PK] || (L[PK] = {});
    if (!Array.isArray(x.order)) x.order = []; if (!Array.isArray(x.hidden)) x.hidden = []; if (!Array.isArray(x.items)) x.items = [];
    return x;
  };

  /* ---------- 2. TEXT ---------- */
  // Tag every page title, sub-title and heading that is written in the page itself (this runs before the page draws anything).
  (function tagTexts() {
    const root = document.querySelector('.wrap'); if (!root) return;
    const n = {};
    root.querySelectorAll('h1, h2, p.sub').forEach(el => {
      if (el.id || el.hasAttribute('data-notext')) return;
      const t = el.tagName.toLowerCase() + (el.classList.contains('sub') ? 'sub' : '');
      n[t] = (n[t] || 0) + 1;
      const k = PK + '|' + t + n[t];
      el.setAttribute('data-tk', k); el.setAttribute('data-orig', el.textContent);
      const v = S().texts[k]; if (v != null && v !== '') el.textContent = v;
    });
  })();
  async function renameText(el) {
    const k = el.dataset.tk, long = el.tagName === 'P';
    const cur = S().texts[k] != null && S().texts[k] !== '' ? S().texts[k] : el.dataset.orig;
    const v = await E.dialog({ title: 'Change this wording',
      html: long ? '<textarea id="tx" maxlength="300">' + esc(cur) + '</textarea>' : '<input type="text" id="tx" maxlength="80" value="' + esc(cur) + '">',
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Put it back', value: '\u0000reset', ghost: true }, { label: 'Save', value: bx => bx.querySelector('#tx').value.trim() || undefined }] });
    if (v == null) return;
    if (v === '\u0000reset') delete S().texts[k]; else S().texts[k] = v;
    E.save(); location.reload();
  }

  /* ---------- 3. SECTIONS ---------- */
  const secs = () => Array.prototype.slice.call(document.querySelectorAll('.wrap > [data-sec]'));
  const secId = el => el.dataset.sec;
  const secName = el => el.dataset.secname || (el.querySelector('h2') ? el.querySelector('h2').textContent : secId(el));

  // Your own boxes: a note, or a checklist.
  function boxInner(b) {
    let h = '<h2 data-notext>' + esc(b.title) + '</h2>';
    if (b.type === 'list') {
      const items = b.items || [];
      h += items.length ? '<div class="stack">' + items.map((it, i) => '<button class="pill' + (it.done ? ' on' : '') + '" data-ci="' + i + '"><span>' + esc(it.t) + '</span><span class="dot">' + E.CHECK + '</span></button>').join('') + '</div>'
        : '<p class="dim" style="margin:0">No items yet. Tap Edit above this box to add some.</p>';
    } else h += '<div class="cbox-text">' + (esc(b.text).replace(/\n/g, '<br>') || '<span class="dim">Empty. Tap Edit above this box to write something.</span>') + '</div>';
    return h;
  }
  function boxEl(b) {
    const d = document.createElement('div');
    d.className = 'card cbox'; d.dataset.sec = 'cb-' + b.id; d.dataset.secname = b.title || 'Box'; d.dataset.custom = '1'; d.dataset.bid = b.id;
    d.style.marginTop = '20px'; d.innerHTML = boxInner(b);
    return d;
  }
  const boxes = () => S().customBoxes[PK] || (S().customBoxes[PK] = []);
  document.addEventListener('click', e => {
    const b = e.target.closest('.cbox [data-ci]'); if (!b) return;
    const host = b.closest('.cbox'), box = boxes().find(x => x.id === host.dataset.bid); if (!box) return;
    const it = box.items[+b.dataset.ci]; if (!it) return;
    it.done = !it.done; E.save();
    b.classList.toggle('on', it.done);
  });

  function applyLayout() {
    const els = secs(), order = layR().order || [];
    if (!els.length || !order.length) return;
    const byId = new Map(els.map(e => [secId(e), e])), ordered = [];
    order.forEach(id => { if (byId.has(id)) { ordered.push(byId.get(id)); byId.delete(id); } });
    els.forEach(e => { if (byId.has(secId(e))) ordered.push(e); }); // anything not listed yet goes last, in page order
    const marks = els.map(e => { const m = document.createComment('s'); e.parentNode.insertBefore(m, e); return m; });
    ordered.forEach((e, i) => marks[i].parentNode.insertBefore(e, marks[i]));
    marks.forEach(m => m.remove());
  }
  function applyHidden() {
    const hid = layR().hidden || [];
    secs().forEach(e => {
      const h = hid.indexOf(secId(e)) > -1 && !e.hasAttribute('data-locked');
      e.classList.toggle('ed-hide', h && !editing); e.classList.toggle('ed-ghost', h && editing);
    });
    const hint = document.getElementById('emptyHint');
    if (hint) hint.hidden = secs().some(e => !e.classList.contains('ed-hide'));
  }
  // Single tiles (like the Dashboard stats) can be hidden one by one.
  const itemKey = el => { const l = el.querySelector('.lbl'); return (l ? l.textContent : el.textContent).trim().slice(0, 30); };
  function applyItems(box) {
    const hid = layR().items || [];
    Array.prototype.forEach.call(box.children, ch => {
      if (ch.classList.contains('ed-tools')) return;
      const k = itemKey(ch), h = hid.indexOf(k) > -1;
      ch.classList.toggle('ed-hide', h && !editing); ch.classList.toggle('ed-ghost', h && editing);
      if (!editing) return;
      ch.classList.add('ed-item');
      let x = ch.querySelector(':scope > .ed-itemx');
      if (!x) { x = document.createElement('button'); x.className = 'ed-itemx'; ch.appendChild(x); }
      x.dataset.k = k; x.textContent = h ? 'Show' : 'Hide'; x.setAttribute('aria-label', (h ? 'Show ' : 'Hide ') + k);
    });
  }
  function moveSection(el, dir) {
    const ids = secs().map(secId), i = ids.indexOf(secId(el)), j = i + dir;
    if (j < 0 || j >= ids.length) return;
    const t = ids[i]; ids[i] = ids[j]; ids[j] = t;
    layW().order = ids; E.save(); applyLayout();
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function toggleHide(el) {
    const w = layW(), id = secId(el), i = w.hidden.indexOf(id);
    i > -1 ? w.hidden.splice(i, 1) : w.hidden.push(id);
    E.save(); applyHidden(); decorate();
  }

  /* ---------- 4. EDITORS ---------- */
  // A list you can add to, remove from and reorder. Works on a copy: nothing changes until you tap Save.
  function listEditor(o) {
    const rows = JSON.parse(JSON.stringify(o.rows || []));
    const fieldHtml = (r, i, f) => {
      const at = ' data-i="' + i + '" data-k="' + f.k + '"';
      if (f.type === 'days') return '<label>' + esc(f.label) + '</label><div class="chips" style="margin-bottom:12px">' + E.DAYS.map((d, n) =>
        '<button class="chip small' + ((r[f.k] || []).indexOf(n) > -1 ? ' on' : '') + '" data-day="' + n + '"' + at + '>' + d + '</button>').join('') + '</div>';
      if (f.type === 'area') return '<div class="field"><label>' + esc(f.label) + '</label><textarea' + at + ' maxlength="' + (f.max || 600) + '">' + esc(r[f.k]) + '</textarea></div>';
      return '<div class="field"><label>' + esc(f.label) + '</label><input type="' + (f.type === 'time' ? 'time' : f.type === 'url' ? 'url' : 'text') + '"' + at + ' maxlength="' + (f.max || 120) + '" value="' + esc(r[f.k]) + '"></div>';
    };
    const draw = box => {
      box.querySelector('#le').innerHTML = (rows.length ? rows.map((r, i) =>
        '<div class="ed-card"><div class="ed-card-h"><b>' + esc((o.rowLabel ? o.rowLabel(r, i) : '') || ('Item ' + (i + 1))) + '</b>' +
        '<button data-le="up" data-i="' + i + '" aria-label="Move up">↑</button><button data-le="down" data-i="' + i + '" aria-label="Move down">↓</button><button data-le="del" data-i="' + i + '" aria-label="Delete this one">✕</button></div>' +
        o.fields.map(f => fieldHtml(r, i, f)).join('') +
        (o.actions || []).map((a, n) => '<button class="ed-act" data-le="act" data-n="' + n + '" data-i="' + i + '">' + esc(a.label) + '</button>').join('') + '</div>').join('')
        : '<p class="dim">Nothing here yet.</p>') + '<button class="btn ghost" data-le="add" style="width:100%;margin-top:6px">+ Add</button>';
    };
    return E.dialog({
      title: o.title, html: (o.hint ? '<p class="muted" style="margin-top:0">' + esc(o.hint) + '</p>' : '') + '<div id="le"></div>', focus: false,
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Save', value: () => rows }],
      onOpen: box => {
        draw(box);
        box.addEventListener('input', ev => { const t = ev.target; if (t.dataset && t.dataset.k && t.dataset.i != null && !t.dataset.day) rows[+t.dataset.i][t.dataset.k] = t.value; });
        box.addEventListener('click', async ev => {
          const b = ev.target.closest('button'); if (!b || !box.querySelector('#le').contains(b)) return;
          const i = +b.dataset.i;
          if (b.dataset.day != null) { const r = rows[i], k = b.dataset.k, d = +b.dataset.day; r[k] = r[k] || []; const at = r[k].indexOf(d); at > -1 ? r[k].splice(at, 1) : r[k].push(d); r[k].sort(); }
          else if (b.dataset.le === 'up' && i > 0) { const t = rows[i]; rows[i] = rows[i - 1]; rows[i - 1] = t; }
          else if (b.dataset.le === 'down' && i < rows.length - 1) { const t = rows[i]; rows[i] = rows[i + 1]; rows[i + 1] = t; }
          else if (b.dataset.le === 'del') rows.splice(i, 1);
          else if (b.dataset.le === 'add') { rows.push(o.blank()); draw(box); const cs = box.querySelectorAll('.ed-card'); if (cs.length) cs[cs.length - 1].scrollIntoView({ block: 'center' }); return; }
          else if (b.dataset.le === 'act') { await o.actions[+b.dataset.n].fn(rows[i]); }
          else return;
          draw(box);
        });
      }
    });
  }

  async function areasEditor() {
    const r = await listEditor({ title: 'Goals by area', hint: 'Change the wording, add an area, or remove one. Shown on the Dashboard and on Goals.', rows: S().areas,
      fields: [{ k: 'name', label: 'Area', max: 40 }, { k: 'timing', label: 'Timing', max: 40 }, { k: 'status', label: 'Status', max: 30 }, { k: 'goal', label: 'Goal', type: 'area' }],
      blank: () => ({ name: 'New area', timing: '', goal: '', status: 'Ongoing' }), rowLabel: x => x.name });
    if (!r) return false; S().areas = r.filter(x => (x.name || '').trim()); return true;
  }
  async function linksEditor() {
    const r = await listEditor({ title: 'Links', hint: 'Add or remove the links on this page.', rows: S().links.map(l => ({ name: l[0], desc: l[1], url: l[2] })),
      fields: [{ k: 'name', label: 'Name', max: 80 }, { k: 'desc', label: 'What it is', max: 160 }, { k: 'url', label: 'Link', type: 'url', max: 600 }],
      blank: () => ({ name: 'New link', desc: '', url: '' }), rowLabel: x => x.name });
    if (!r) return false; S().links = r.filter(x => (x.name || '').trim()).map(x => [x.name.trim(), x.desc || '', (x.url || '').trim()]); return true;
  }
  async function rhythmEditor() {
    const r = await listEditor({ title: 'Weekly rhythm', hint: 'Each block is a card. Tap "Edit rows" to change what is inside it.', rows: S().rhythm,
      fields: [{ k: 'title', label: 'Block title', max: 60 }],
      actions: [{ label: 'Edit rows', fn: async row => {
        const rr = await listEditor({ title: row.title || 'Rows', rows: row.rows || [], fields: [{ k: 'when', label: 'When', max: 80 }, { k: 'what', label: 'What', type: 'area', max: 800 }],
          blank: () => ({ when: '', what: '' }), rowLabel: x => x.when });
        if (rr) row.rows = rr.filter(x => (x.when || '').trim() || (x.what || '').trim());
      } }],
      blank: () => ({ title: 'New block', rows: [] }), rowLabel: x => x.title });
    if (!r) return false; S().rhythm = r.filter(x => (x.title || '').trim()); return true;
  }
  async function anchorsEditor() {
    const r = await listEditor({ title: 'Anchors (always busy)', hint: 'Times the Plan page never puts anything on. Add or remove them here.', rows: S().planSettings.anchors,
      fields: [{ k: 'name', label: 'Name', max: 40 }, { k: 'days', label: 'Days', type: 'days' }, { k: 'start', label: 'Start', type: 'time' }, { k: 'end', label: 'End', type: 'time' }],
      blank: () => ({ name: 'New anchor', days: [1, 2, 3, 4, 5], start: '18:00', end: '19:00' }), rowLabel: x => x.name });
    if (!r) return false;
    S().planSettings.anchors = r.filter(a => (a.name || '').trim() && a.start && a.end && (a.days || []).length); return true;
  }

  // Habits: add, rename, reorder, remove. Removing only stops it from today on; past days keep their ticks and scores.
  async function habitsEditor() {
    const L = S().habitList, tk = E.todayKey(), yk = E.key(E.addDays(E.parse(tk), -1));
    const on = h => E.habitOn(h, tk);
    let newScored = true;
    const maxBar = () => L.reduce((m, h) => Math.max(m, h.bar || 0), 0);
    await E.dialog({
      title: 'Your habits', focus: false,
      html: '<p class="muted" style="margin-top:0">Habits that count in your score are marked. Removing one stops it from today on. Past days keep their ticks and scores.</p><div id="hb"></div>',
      buttons: [{ label: 'Done', value: true }],
      onOpen: box => {
        const row = (h, active) => '<div class="ed-row"><input type="text" maxlength="40" value="' + esc(h.name) + '" data-n="' + h.id + '" aria-label="Habit name">' +
          '<div class="ed-sub"><span class="dim" style="font-size:12px">' + (h.scored ? 'Counts in score' : 'Just tracked') + (h.workoutOnly ? ' · Tue, Thu, Sat' : '') + '</span><span class="ed-btns">' +
          (active ? '<button data-a="up" data-id="' + h.id + '" aria-label="Move up">↑</button><button data-a="down" data-id="' + h.id + '" aria-label="Move down">↓</button>' +
            '<button data-a="bar" data-id="' + h.id + '">' + (h.bar ? 'On Dashboard' : 'Not on Dashboard') + '</button><button data-a="rm" data-id="' + h.id + '">Remove</button>'
            : '<button data-a="back" data-id="' + h.id + '">Bring back</button>') + '</span></div></div>';
        const draw = () => {
          const act = L.filter(on), off = L.filter(h => !on(h));
          box.querySelector('#hb').innerHTML = act.map(h => row(h, true)).join('') +
            (off.length ? '<label style="margin-top:18px">Removed</label>' + off.map(h => row(h, false)).join('') : '') +
            '<label style="margin-top:18px">Add a habit</label><div class="field"><input type="text" id="nh" maxlength="40" placeholder="Like: Read 10 pages"></div>' +
            '<div class="chips" style="margin-bottom:12px"><button class="chip small' + (newScored ? ' on' : '') + '" data-a="sc1">Counts in score</button><button class="chip small' + (newScored ? '' : ' on') + '" data-a="sc0">Just track it</button></div>' +
            '<button class="btn ghost" data-a="add" style="width:100%">+ Add habit</button>' +
            (window.EJTalk && EJTalk.editMyHabits ? '<button class="btn ghost" data-a="mine" style="width:100%;margin-top:10px">Your own habits (from Talk)…</button>' : '');
        };
        draw();
        box.addEventListener('input', ev => { const t = ev.target; if (t.dataset.n) { const h = L.find(x => x.id === t.dataset.n); if (h && t.value.trim()) h.name = t.value.trim().slice(0, 40); } });
        box.addEventListener('click', async ev => {
          const b = ev.target.closest('[data-a]'); if (!b || !box.querySelector('#hb').contains(b)) return;
          const a = b.dataset.a, h = L.find(x => x.id === b.dataset.id);
          if (a === 'sc1' || a === 'sc0') { newScored = a === 'sc1'; const nm = box.querySelector('#nh').value; draw(); box.querySelector('#nh').value = nm; return; }
          if (a === 'add') {
            const nm = box.querySelector('#nh').value.trim(); if (!nm) { box.querySelector('#nh').focus(); return; }
            L.push({ id: 'x' + uid(), name: nm.slice(0, 40), scored: newScored, workoutOnly: false, from: tk, off: [], bar: newScored ? maxBar() + 1 : 0, barLabel: '' });
          } else if (a === 'rm') {
            if (!(await E.ask('Remove "' + h.name + '"?', 'It stops showing and stops counting from today on. Your past days keep their ticks and scores. You can bring it back later.', 'Remove', 'Keep'))) return;
            h.off = h.off || []; h.off.push({ from: tk, to: '' });
          } else if (a === 'back') {
            (h.off || []).forEach(r => { if (!r.to) r.to = yk; });
            h.off = (h.off || []).filter(r => !(r.to && r.to < r.from)); // a removal that never covered a day
          } else if (a === 'bar') { h.bar = h.bar ? 0 : maxBar() + 1; }
          else if (a === 'up' || a === 'down') {
            const i = L.indexOf(h); let j = i + (a === 'up' ? -1 : 1);
            while (j >= 0 && j < L.length && !on(L[j])) j += (a === 'up' ? -1 : 1);
            if (j >= 0 && j < L.length) { const t = L[i]; L[i] = L[j]; L[j] = t; }
          } else if (a === 'mine') { await EJTalk.editMyHabits(); }
          draw();
        });
      }
    });
    E.save(); E.rebuildHabits(); location.reload();
    return false;
  }

  // Pages: rename, reorder, hide, add and remove your own.
  async function pagesEditor() {
    const P = S().pageList, locked = p => p.file === 'index.html' || p.file === 'goals.html'; // Dashboard and Goals (it holds your backup) always stay
    await E.dialog({
      title: 'Your pages', focus: false,
      html: '<p class="muted" style="margin-top:0">Rename, reorder or hide pages. Dashboard and Goals always stay. A page you add starts empty: open it, tap Edit, then + Add box.</p><div id="pg"></div>',
      buttons: [{ label: 'Done', value: true }],
      onOpen: box => {
        const draw = () => {
          box.querySelector('#pg').innerHTML = P.map((p, i) => '<div class="ed-row"><input type="text" maxlength="30" value="' + esc(p.name) + '" data-n="' + i + '" aria-label="Page name">' +
            '<div class="ed-sub"><span class="dim" style="font-size:12px">' + (p.custom ? 'Your page' : 'Built-in') + (p.hidden ? ' · hidden' : '') + '</span><span class="ed-btns">' +
            '<button data-a="up" data-i="' + i + '" aria-label="Move up">↑</button><button data-a="down" data-i="' + i + '" aria-label="Move down">↓</button>' +
            (locked(p) ? '' : '<button data-a="hide" data-i="' + i + '">' + (p.hidden ? 'Show' : 'Hide') + '</button>') +
            (p.custom ? '<button data-a="del" data-i="' + i + '">Delete</button>' : '') + '</span></div></div>').join('') +
            '<label style="margin-top:18px">Add a page</label><div class="field"><input type="text" id="np" maxlength="30" placeholder="Like: Reading list"></div><button class="btn ghost" data-a="add" style="width:100%">+ Add page</button>';
        };
        draw();
        box.addEventListener('input', ev => { const t = ev.target; if (t.dataset.n != null && t.value.trim()) P[+t.dataset.n].name = t.value.trim().slice(0, 30); });
        box.addEventListener('click', async ev => {
          const b = ev.target.closest('[data-a]'); if (!b || !box.querySelector('#pg').contains(b)) return;
          const a = b.dataset.a, i = +b.dataset.i;
          if (a === 'add') { const nm = box.querySelector('#np').value.trim(); if (!nm) { box.querySelector('#np').focus(); return; } const id = 'p' + uid(); P.push({ id, file: 'page.html?p=' + id, name: nm.slice(0, 30), hidden: false, custom: true }); }
          else if (a === 'hide') P[i].hidden = !P[i].hidden;
          else if (a === 'up' && i > 0) { const t = P[i]; P[i] = P[i - 1]; P[i - 1] = t; }
          else if (a === 'down' && i < P.length - 1) { const t = P[i]; P[i] = P[i + 1]; P[i + 1] = t; }
          else if (a === 'del') {
            if (!(await E.ask('Delete "' + P[i].name + '"?', 'The page and the boxes on it are removed for good. Your check-ins, goals and logs are not touched.', 'Delete', 'Keep'))) return;
            const k = 'p:' + P[i].id; delete S().customBoxes[k]; delete S().layout[k]; P.splice(i, 1);
          }
          draw();
        });
      }
    });
    E.save(); location.reload();
    return false;
  }

  // Add or change one of your own boxes (a note, or a checklist).
  async function boxEditor(existing) {
    const b = existing ? JSON.parse(JSON.stringify(existing)) : { id: uid(), title: '', type: 'note', text: '', items: [] };
    const html = () => '<div class="field"><label for="bt">Title</label><input id="bt" type="text" maxlength="60" value="' + esc(b.title) + '"></div>' +
      '<label>Kind</label><div class="chips" style="margin-bottom:14px"><button class="chip small' + (b.type === 'note' ? ' on' : '') + '" data-type="note">Note</button><button class="chip small' + (b.type === 'list' ? ' on' : '') + '" data-type="list">Checklist</button></div>' +
      '<div class="field"><label for="bx">' + (b.type === 'note' ? 'Text' : 'Items (one per line)') + '</label><textarea id="bx" maxlength="4000" rows="6">' + esc(b.type === 'note' ? b.text : (b.items || []).map(i => i.t).join('\n')) + '</textarea></div>';
    const read = box => {
      b.title = box.querySelector('#bt').value.trim().slice(0, 60); const v = box.querySelector('#bx').value;
      if (b.type === 'note') b.text = v; else {
        const done = {}; (b.items || []).forEach(i => { done[i.t] = i.done; });
        b.items = v.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 60).map(t => ({ t: t.slice(0, 120), done: !!done[t] }));
      }
    };
    const res = await E.dialog({
      title: existing ? 'Edit box' : 'New box', html: '<div id="bf">' + html() + '</div>', focus: !existing,
      onOpen: box => box.addEventListener('click', ev => {
        const c = ev.target.closest('[data-type]'); if (!c || !box.querySelector('#bf').contains(c)) return;
        read(box);
        if (b.type !== c.dataset.type) { // carry the text across: lines become items, items become lines
          if (c.dataset.type === 'list') { b.items = b.text.split('\n').map(x => x.trim()).filter(Boolean).map(t => ({ t, done: false })); }
          else b.text = (b.items || []).map(i => i.t).join('\n');
          b.type = c.dataset.type;
        }
        box.querySelector('#bf').innerHTML = html();
      }),
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Save', value: box => { read(box); return b.title ? b : undefined; } }]
    });
    if (!res) return false;
    const list = boxes(), at = list.findIndex(x => x.id === res.id);
    if (at > -1) list[at] = res; else list.push(res);
    return true;
  }

  const EDITORS = { habits: habitsEditor, areas: areasEditor, links: linksEditor, rhythm: rhythmEditor, anchors: anchorsEditor };
  const EDIT_LABEL = { habits: 'Edit habits', areas: 'Edit rows', links: 'Edit links', rhythm: 'Edit blocks', anchors: 'Edit anchors' };
  async function runEditor(name) {
    const changed = await EDITORS[name]();
    if (changed) { E.save(); location.reload(); }
  }

  /* ---------- 5. UI ---------- */
  function decorate() {
    secs().forEach(el => {
      el.classList.add('ed-sec');
      const old = el.querySelector(':scope > .ed-tools'); if (old) old.remove();
      const hidden = (layR().hidden || []).indexOf(secId(el)) > -1;
      const t = document.createElement('div'); t.className = 'ed-tools';
      t.innerHTML = '<span class="ed-name">' + esc(secName(el)) + (hidden ? ' (hidden)' : '') + '</span>' +
        '<button data-ed="up" aria-label="Move up">↑</button><button data-ed="down" aria-label="Move down">↓</button>' +
        (el.hasAttribute('data-locked') ? '' : '<button data-ed="hide">' + (hidden ? 'Show' : 'Hide') + '</button>') +
        (el.dataset.editor ? '<button data-ed="edit">' + esc(el.dataset.editname || EDIT_LABEL[el.dataset.editor] || 'Edit') + '</button>' : '') +
        (el.dataset.custom ? '<button data-ed="cedit">Edit</button><button data-ed="cdel">Delete</button>' : '');
      el.insertBefore(t, el.firstChild);
    });
  }
  document.addEventListener('click', async e => {
    if (!editing) return;
    const it = e.target.closest('.ed-itemx');
    if (it) { // hide or show one tile
      e.preventDefault(); e.stopPropagation();
      const w = layW(), i = w.items.indexOf(it.dataset.k); i > -1 ? w.items.splice(i, 1) : w.items.push(it.dataset.k);
      E.save(); applyItems(it.closest('[data-items]')); return;
    }
    const tb = e.target.closest('.ed-tools button');
    if (tb) {
      e.preventDefault(); e.stopPropagation();
      const el = tb.closest('[data-sec]'), a = tb.dataset.ed;
      if (a === 'up') moveSection(el, -1);
      else if (a === 'down') moveSection(el, 1);
      else if (a === 'hide') toggleHide(el);
      else if (a === 'edit') runEditor(el.dataset.editor);
      else if (a === 'cedit') { if (await boxEditor(boxes().find(x => x.id === el.dataset.bid))) { E.save(); location.reload(); } }
      else if (a === 'cdel') {
        if (!(await E.ask('Delete this box?', 'It is removed for good.', 'Delete', 'Keep'))) return;
        const l = boxes(), i = l.findIndex(x => x.id === el.dataset.bid); if (i > -1) l.splice(i, 1); E.save(); location.reload();
      }
      return;
    }
    const bb = e.target.closest('.ed-bar [data-bar]');
    if (bb) {
      const a = bb.dataset.bar;
      if (a === 'done') setEditing(false);
      else if (a === 'habits') habitsEditor();
      else if (a === 'pages') pagesEditor();
      else if (a === 'addbox') { if (await boxEditor(null)) { E.save(); location.reload(); } }
      return;
    }
    const tx = e.target.closest('[data-tk]'); // reword a title or heading
    if (tx && !e.target.closest('.dlg')) { e.preventDefault(); e.stopPropagation(); renameText(tx); }
  }, true);

  function init() {
    const wrap = document.querySelector('.wrap'); if (!wrap) return;
    boxes().forEach(b => wrap.appendChild(boxEl(b)));
    applyLayout(); applyHidden();
    document.querySelectorAll('[data-items]').forEach(box => {
      applyItems(box);
      try { new MutationObserver(() => applyItems(box)).observe(box, { childList: true }); } catch (e) { /* older browsers */ }
    });
    if (editing) {
      document.body.classList.add('ed-on');
      document.querySelectorAll('[data-tk]').forEach(el => el.classList.add('ed-text'));
      decorate();
      const bar = document.createElement('div'); bar.className = 'ed-bar';
      bar.innerHTML = '<b>Editing</b><button data-bar="habits">Habits</button><button data-bar="pages">Pages</button><button data-bar="addbox">+ Add box</button><button class="primary" data-bar="done">Done</button>' +
        '<p class="ed-hint">Tap a title to reword it. Use the buttons above each box to move, hide or change it.</p>';
      document.body.insertBefore(bar, document.body.firstChild);
    } else {
      const p = document.createElement('button'); p.className = 'ed-pill'; p.textContent = '✏️ Edit'; p.setAttribute('aria-label', 'Turn on edit mode');
      p.onclick = () => setEditing(true); document.body.appendChild(p);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.EJEdit = { listEditor, habitsEditor, pagesEditor, boxEditor, setEditing };
})();

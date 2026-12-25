/* EJ Life Dashboard - Planner: the 2027-planner look, with tabs (Today, Week, 2027, Maps, Notes, Me).
   Loads after data.js, edit.js, goals.js, plan.js and talk.js. It uses the same actions as the other pages
   (EJ.toggle, EJPlan.savePlan / setDone, EJTalk.*), so Today, Plan and the Deep Log always agree with it.
   Sections:
     1. DATA    - the day's trackers (E.S.daily), days-since streaks (E.S.quits), life wheel (E.S.wheel), adding and moving plan items
     2. SCORE   - good days, streak with grace days, per-habit streaks, points (worked out; nothing extra stored)
     3. TODAY   - every card on the Today tab
     4. WEEK    - the drag-to-move calendar and the week in numbers
     5. YEAR    - life wheel, goals, year in squares; MAPS - road map; NOTES; ME
     6. UI      - tabs, taps, drag, redraw
   Dates: E.key / E.parse / E.now only (New York time). */
(function () {
  'use strict';
  const E = window.EJ, P = window.EJPlan, T = window.EJTalk, G = E.Goals, esc = E.esc;
  const root = document.querySelector('.wrap.pl'); if (!root) return;
  const $ = id => document.getElementById(id);
  const clone = o => JSON.parse(JSON.stringify(o));
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const hhmm = m => pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
  const dk = () => E.todayKey();
  const nowMin = () => { const d = E.now(); return d.getHours() * 60 + d.getMinutes(); };
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const head = (icon, label, meta) => '<div class="pc-h"><span class="pc-ic" aria-hidden="true">' + icon + '</span><span class="pc-l">' + esc(label) + '</span>' + (meta != null && meta !== '' ? '<span class="pc-m">' + meta + '</span>' : '') + '</div>';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  /* =====================================================================
     1. DATA
     ===================================================================== */
  const TK = () => E.S.trackers;
  const day = k => E.S.daily[k] || {};
  function setDay(k, field, v) {
    const d = E.S.daily[k] || (E.S.daily[k] = {});
    if (v == null || (v === 0 && field !== 'sleep')) delete d[field]; else d[field] = v;
    if (!Object.keys(d).length) delete E.S.daily[k];
    E.save();
  }
  const lastDays = (n, from) => { const out = []; for (let i = n - 1; i >= 0; i--) out.push(E.key(E.addDays(E.parse(from || dk()), -i))); return out; };

  function savePlanDay(k, items) {
    const p = P.savePlan(k, P.modeFor(k), items);
    if (p && p.sync && p.sync.state === 'pending') P.syncDay(k); // on the calendar, like a normal Save
  }
  // "guitar 20 min at 7pm" -> a plan item. Known subjects are matched; anything else keeps your words as its name.
  function parseAdd(text) {
    const t = String(text).trim(); if (!t) return null;
    const r = T.builtIn(t, 'plan'), hit = r.planItems[0];
    let minutes = hit ? hit.minutes : 30, when = hit ? hit.when : 'any', time = hit ? hit.time : '';
    const mm = t.match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i);
    if (mm) minutes = /^h/i.test(mm[2]) ? Math.round(+mm[1] * 60) : Math.round(+mm[1]);
    const at = t.match(/\b(?:at|@)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b|\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
    if (at) {
      let h = +(at[1] || at[4]); const m = at[2] || at[5] || '00', ap = (at[3] || at[6] || '').toLowerCase();
      if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; if (!ap && h < 7) h += 12;
      if (h >= 0 && h < 24) { when = 'time'; time = pad2(h) + ':' + m; }
    }
    const name = hit ? hit.name : t.replace(/\b(?:at|@)\s*\d{1,2}(?::\d{2})?\s*(am|pm)?\b|\b\d{1,2}(?::\d{2})?\s*(am|pm)\b/ig, '')
      .replace(/\b(?:for\s+)?\d+(?:\.\d+)?\s*(hours?|hrs?|h|minutes?|mins?|m)\b/ig, '').replace(/\s{2,}/g, ' ').trim();
    return { subjectId: hit ? hit.subjectId : '', name: (name || t).slice(0, 40), minutes: clamp(Math.round(minutes / 5) * 5, 5, 240), when, time };
  }
  function addToPlan(k, h) {
    const items = E.S.plans[k] ? clone(E.S.plans[k].items) : [];
    const it = P.makeItem(P.subjectById(h.subjectId) || null, h.name, k);
    Object.assign(it, { minutes: h.minutes, when: h.when, time: h.when === 'time' ? h.time : '' });
    items.push(it); savePlanDay(k, items);
  }
  // Drag on the Week calendar: give an item a new time, or move it to another day (checked-off items stay put).
  function moveItem(fromK, id, toK, time) {
    const from = E.S.plans[fromK]; if (!from) return;
    const it = from.items.find(x => x.id === id); if (!it || it.done) return;
    if (fromK === toK) { const list = clone(from.items), t = list.find(x => x.id === id); t.when = 'time'; t.time = time; savePlanDay(fromK, list); return; }
    const moved = clone(it); moved.when = 'time'; moved.time = time; moved.start = ''; moved.end = ''; moved.applied = null;
    savePlanDay(fromK, clone(from.items).filter(x => x.id !== id));
    const to = E.S.plans[toK] ? clone(E.S.plans[toK].items) : []; to.push(moved); savePlanDay(toK, to);
  }
  function removeItem(k, id) { const p = E.S.plans[k]; if (p) savePlanDay(k, clone(p.items).filter(x => x.id !== id)); }

  /* =====================================================================
     2. SCORE
     ===================================================================== */
  const GOOD = 0.6;
  const isGood = k => { const i = E.dayInfo(k); return i.score != null && i.score >= GOOD; };
  // Good-day streak: one missed day a week uses a grace day; two in a row end it. Best streak is always kept.
  function streak() {
    const today = dk(), start = (E.S.settings && E.S.settings.startDate) || today;
    let run = 0, best = 0, prevMiss = false; const grace = {};
    for (let d = E.parse(start); E.key(d) <= today; d = E.addDays(d, 1)) {
      const k = E.key(d), good = isGood(k);
      if (k === today && !good) break;
      if (good) { run++; prevMiss = false; }
      else { const wk = E.key(E.mondayOf(d)); if (run > 0 && !prevMiss && !grace[wk]) { grace[wk] = k; prevMiss = true; } else { run = 0; prevMiss = true; } }
      best = Math.max(best, run);
    }
    return { run, best, graceUsed: grace[E.key(E.mondayOf(E.now()))] || '', todayGood: isGood(today) };
  }
  // Days in a row a habit was ticked (today counts once it's ticked).
  function habitStreak(id) {
    let d = E.parse(dk()), n = 0;
    if (!(E.S.checks[dk()] || {})[id]) d = E.addDays(d, -1);
    while ((E.S.checks[E.key(d)] || {})[id] && n < 999) { n++; d = E.addDays(d, -1); }
    return n;
  }
  function points(mon, upto) {
    let n = 0; const today = dk();
    for (let i = 0; i < (upto || 7); i++) {
      const k = E.key(E.addDays(mon, i)); if (k > today) break;
      const c = E.S.checks[k] || {}; n += Object.keys(c).filter(h => c[h]).length;
      const p = E.S.plans[k]; if (p) n += 2 * p.items.filter(x => x.done).length;
      n += E.S.todos.filter(t => t.done === k).length;
      if (E.S.journal.some(e => e.date === k)) n += 1;
    }
    return n;
  }

  /* =====================================================================
     3. TODAY
     ===================================================================== */
  const timeOf = it => it.start ? P.toMin(it.start) : it.when === 'time' && it.time ? P.toMin(it.time) : null;
  const whenText = it => { const m = timeOf(it); return m != null ? P.clock(m) : (P.WHENS.find(w => w[0] === it.when) || ['', 'Anytime'])[1]; };
  const itemsOf = k => (E.S.plans[k] || { items: [] }).items.slice().sort((a, b) => (timeOf(a) == null ? 9999 : timeOf(a)) - (timeOf(b) == null ? 9999 : timeOf(b)));

  function heroHtml() {
    const now = E.now(), h = now.getHours(), info = E.dayInfo(dk()), y = now.getFullYear();
    const hi = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const n = nowMin(), open = itemsOf(dk()).filter(it => !it.done), next = open.find(it => timeOf(it) != null && timeOf(it) >= n - 15) || open[0];
    const toNewYear = G.daysBetween(dk(), (y + 1) + '-01-01');
    const dl = G.active().filter(g => g.type === 'deadline' && g.deadline >= dk()).sort((a, b) => a.deadline.localeCompare(b.deadline))[0];
    const monthPct = (now.getDate() - 1 + (h * 60 + now.getMinutes()) / 1440) / new Date(y, now.getMonth() + 1, 0).getDate();
    return '<div class="hero-top"><div><div class="hero-date">' + MON[now.getMonth()] + ' <b>' + now.getDate() + '</b></div>' +
      '<div class="hero-hi">' + hi + ', ' + esc(TK().name || 'EJ') + '.</div>' +
      '<div class="hero-next">' + (next ? (timeOf(next) != null && timeOf(next) < n - 15 ? 'Still open: ' : 'Next up: ') + esc(next.name) + (timeOf(next) != null ? ' at ' + P.clock(timeOf(next)) : '') + '.' : 'Everything on today\'s plan is done.') + '</div>' +
      '<div class="hero-count">' + toNewYear + ' day' + (toNewYear === 1 ? '' : 's') + ' to ' + (y + 1) + (dl ? ' · ' + G.daysBetween(dk(), dl.deadline) + ' to ' + esc(dl.name) : '') + '</div></div>' +
      '<div class="hero-ring">' + E.ring(info.score, 104, 9) + '<div class="c"><b>' + (info.score == null ? '0' : Math.round(info.score * 100)) + '<small>%</small></b><span>today</span></div></div></div>' +
      '<div class="hero-month"><div class="bar"><i style="width:' + Math.round(monthPct * 100) + '%"></i></div><span>' + MONTHS[now.getMonth()] + ' ' + y + '</span></div>';
  }

  const CHIPS = ['cyber 1 hour after work', 'guitar 20 min tonight', 'need to get gas', 'skipped workout because', 'did my Bible time'];
  function nextHtml() {
    const items = itemsOf(dk()).filter(it => !it.done), todos = T.openTodos();
    const rows = items.slice(0, 3).map(it => ({ kind: 'plan', id: it.id, t: it.name, s: whenText(it) }))
      .concat(todos.slice(0, Math.max(0, 4 - Math.min(3, items.length))).map(t => ({ kind: 'todo', id: t.id, t: t.text, s: 'to-do' })));
    return head('➜', 'Up next', rows.length ? rows.length + ' to go' : '') + (rows.length ? '<div class="pl-list">' + rows.map(r =>
      '<button class="pl-row" data-' + r.kind + '="' + r.id + '"><span class="pl-chk">' + E.CHECK + '</span><span class="pl-t"><b>' + esc(r.t) + '</b><span class="dim">' + esc(r.s) + '</span></span></button>').join('') + '</div>'
      : '<p class="dim pl-empty">All clear. Nice.</p>');
  }

  // Suggest my day: the same suggestion as the Plan page (AI when set up, else built-in), shown right here.
  let sug = null, sugBusy = false;
  function sugHtml() {
    if (sugBusy) return '<div class="sg"><b>Thinking about your day…</b><div class="dim pl-small">Checking your goals, calendar and ideas.</div></div>';
    if (!sug) return '';
    return '<div class="sg"><div class="row between" style="gap:8px"><b>Suggested day</b><span class="badge' + (sug.source === 'ai' ? ' ok' : '') + '">' + (sug.source === 'ai' ? 'Claude' : 'Built-in') + '</span></div>' +
      '<p class="pl-small" style="margin:6px 0 10px">' + esc(sug.summary) + '</p>' +
      (sug.blocks.length ? '<div class="sg-list">' + sug.blocks.map(b => '<div class="sg-row" style="--c:' + P.colorOf(P.subjectById(b.subjectId)) + '"><span class="tl-time">' + P.clock(P.toMin(b.start)) + '</span><span class="tl-dot"></span><span class="pl-t"><b>' + esc(b.name) + ' · ' + P.dur(b.minutes) + '</b>' + (b.why ? '<span class="dim">' + esc(b.why) + '</span>' : '') + '</span></div>').join('') + '</div>' : '') +
      (sug.warnings.length ? '<div class="sg-warn">' + sug.warnings.map(w => '<div>' + esc(w) + '</div>').join('') + '</div>' : '') +
      (sug.source !== 'ai' && sug.why ? '<div class="dim pl-small">AI not used: ' + esc(sug.why) + '.</div>' : '') +
      '<div class="sg-btns">' + (sug.blocks.length ? '<button class="btn" data-act="sugUse">Use this</button>' : '') + '<button class="btn ghost" data-act="sugNo">Dismiss</button></div></div>';
  }
  async function runSuggest() {
    const k = dk(); sugBusy = true; sug = null; draw(['cPlan']);
    const draft = clone((E.S.plans[k] || { items: [] }).items);
    try { sug = await P.suggestDay(k, P.modeFor(k), draft); } catch (e) { sug = P.builtIn(k, draft); sug.why = e.message; }
    sugBusy = false; draw(['cPlan']);
  }
  // Use this: checked-off items stay; the rest of today becomes the suggestion (saved and sent to the calendar).
  function useSuggest() {
    const k = dk(), items = clone((E.S.plans[k] || { items: [] }).items).filter(i => i.done);
    sug.blocks.forEach(b => { const it = P.makeItem(P.subjectById(b.subjectId) || null, b.name, k); it.minutes = b.minutes; it.when = 'time'; it.time = b.start; items.push(it); });
    savePlanDay(k, items); sug = null;
  }

  function planHtml() {
    const items = itemsOf(dk()), done = items.filter(x => x.done).length;
    return head('🗓', 'Today\'s plan', items.length ? done + ' of ' + items.length : '') +
      '<button class="btn ghost sg-go" data-act="suggest"' + (sugBusy ? ' disabled' : '') + '>✨ Suggest my day</button>' + sugHtml() +
      (items.length ? '<div class="tl">' + items.map(it => '<button class="tl-row' + (it.done ? ' on' : '') + '" data-plan="' + it.id + '" style="--c:' + P.colorOf(P.subjectById(it.subjectId)) + '">' +
        '<span class="tl-time">' + (timeOf(it) != null ? P.clock(timeOf(it)) : 'Any') + '</span><span class="tl-dot"></span>' +
        '<span class="pl-t"><b>' + esc(it.name) + '</b><span class="dim">' + P.dur(it.done && it.actual != null ? it.actual : it.minutes) + '</span></span><span class="pl-chk">' + E.CHECK + '</span></button>').join('') + '</div>'
        : '<p class="dim pl-empty">Nothing planned yet.</p>') +
      '<div class="pl-add"><input type="text" id="planAdd" maxlength="80" placeholder="Add to today: guitar 20 min at 7pm" aria-label="Add to today\'s plan"><button class="btn ghost" data-act="planAdd" aria-label="Add">+</button></div>';
  }

  function waterHtml() {
    const goal = Math.max(1, +TK().water || 8), n = +day(dk()).water || 0, pct = Math.min(1, n / goal);
    return head('💧', 'Water', n >= goal ? 'goal hit ✓' : (goal - n) + ' to go') +
      '<div class="water"><div class="glass" aria-hidden="true"><i style="height:' + Math.round(pct * 100) + '%"></i></div>' +
      '<div><div class="big">' + n + '<small>/' + goal + '</small></div><div class="dots">' + Array.from({ length: goal }, (_, i) => '<i class="' + (i < n ? 'y' : '') + '"></i>').join('') + '</div>' +
      '<div class="pm"><button class="rnd" data-water="-1" aria-label="One glass less">−</button><button class="rnd hi" data-water="1" aria-label="One glass more">+</button></div></div></div>';
  }

  function sleepHtml() {
    const ks = lastDays(7), vals = ks.map(k => day(k).sleep), have = vals.filter(v => v != null);
    const avg = have.length ? have.reduce((a, b) => a + b, 0) / have.length : null, v = day(dk()).sleep, goal = +TK().sleep || 8;
    return head('☾', 'Sleep', avg != null ? '7-night avg ' + avg.toFixed(1) + 'h' : 'last night') +
      '<div class="sleep-top"><div class="big">' + (v == null ? '–' : v) + '<small>h</small></div><div class="pm"><button class="rnd" data-sleep="-0.5" aria-label="Half an hour less">−</button><button class="rnd hi" data-sleep="0.5" aria-label="Half an hour more">+</button></div></div>' +
      '<div class="bars">' + ks.map((k, i) => { const x = vals[i]; return '<span><i class="' + (k === dk() ? 'now' : '') + (x != null && x >= goal ? ' y' : '') + '" style="height:' + (x == null ? 6 : clamp(x / 10 * 100, 8, 100)) + '%"></i><em>' + E.DAYS[E.parse(k).getDay()].charAt(0) + '</em></span>'; }).join('') + '</div>';
  }

  function moveHtml() {
    const goal = Math.max(5, +TK().move || 30), n = +day(dk()).move || 0;
    return head('⚡', 'Move', 'goal ' + goal + ' min') +
      '<div class="move"><div class="move-ring">' + E.ring(Math.min(1, n / goal), 96, 9) + '<div class="c"><b>' + n + '</b><span>min</span></div></div>' +
      '<div class="move-btns"><button class="btn mv-big" data-move="10">+ 10</button><button class="btn ghost" data-move="5">+ 5</button><button class="btn ghost" data-move="-10">−10</button><button class="btn ghost" data-move="-5">−5</button></div></div>';
  }

  function habitsHtml() {
    const k = dk(), info = E.dayInfo(k), five = lastDays(5);
    const list = E.habitsOn(k).map(h => ({ id: h.id, name: h.name, off: h.workoutOnly && !info.workoutDay }))
      .concat(T.myHabits().filter(h => !h.added || h.added <= k).map(h => ({ id: h.id, name: h.name, off: false })));
    return head('↻', 'Habits', list.filter(x => info.c[x.id]).length + '/' + list.length) + '<div class="hab">' + list.map(x =>
      '<button class="hab-row' + (info.c[x.id] ? ' on' : '') + (x.off ? ' off' : '') + '" data-habit="' + x.id + '"' + (x.off ? ' disabled' : '') + '>' +
      '<span class="pl-chk">' + E.CHECK + '</span><span class="hab-n">' + esc(x.name) + (x.off ? ' <small class="dim">rest day</small>' : '') + '</span>' +
      '<span class="hab-s" aria-label="Last 5 days">' + five.map(d => '<i class="' + ((E.S.checks[d] || {})[x.id] ? 'y' : '') + (d === k ? ' now' : '') + '"></i>').join('') + '</span><span class="hab-d">' + habitStreak(x.id) + 'd</span></button>').join('') + '</div>';
  }

  function readHtml() {
    const goal = Math.max(1, +TK().pages || 20), n = +day(dk()).pages || 0, week = lastDays(7).reduce((t, k) => t + (+day(k).pages || 0), 0);
    return head('📖', 'Reading', 'today') +
      '<button class="read-book" data-act="book">' + esc(TK().book || 'Tap to add the book you\'re reading') + '</button>' +
      '<div class="big">' + n + '<small> / ' + goal + ' pages</small></div>' +
      '<div class="bar"><i style="width:' + Math.min(100, Math.round(n / goal * 100)) + '%"></i></div>' +
      '<div class="dim pl-small">' + Math.max(0, goal - n) + ' to go · ' + week + ' this week</div>' +
      '<div class="read-btns">' + [-5, -1, 1, 5].map(d => '<button class="btn' + (d > 0 ? '' : ' ghost') + '" data-pages="' + d + '">' + (d > 0 ? '+' : '−') + Math.abs(d) + '</button>').join('') + '</div>';
  }

  const MOODS = ['Rough', 'Low', 'Okay', 'Good', 'Great'], ENERGY = ['Empty', 'Low', 'Steady', 'High', 'Full'];
  function checkHtml() {
    const d = day(dk()), row = (key, labels) => '<div class="ck-row">' + labels.map((l, i) => '<button class="ck' + (d[key] === i + 1 ? ' on' : '') + '" data-ck="' + key + '" data-v="' + (i + 1) + '" aria-pressed="' + (d[key] === i + 1) + '">' +
      '<span class="ck-bars">' + [1, 2, 3, 4, 5].map(b => '<i class="' + (b <= i + 1 ? 'y' : '') + '"></i>').join('') + '</span><span>' + l + '</span></button>').join('') + '</div>';
    return head('〰', 'Check-in', d.mood || d.energy ? 'saved ✓' : 'how are you?') + '<div class="ck-l">Mood</div>' + row('mood', MOODS) + '<div class="ck-l">Energy</div>' + row('energy', ENERGY);
  }

  function listHtml() {
    const list = T.todosFor(dk()), open = list.filter(t => !t.done).length;
    return head('☰', 'The list', open + ' open · ' + (list.length - open) + ' done') +
      '<div class="pl-add"><input type="text" id="listAdd" maxlength="120" placeholder="Add anything with no time on it" aria-label="Add to the list"><button class="btn ghost" data-act="listAdd" aria-label="Add">+</button></div>' +
      (list.length ? '<div class="lst">' + list.map(t => '<div class="lst-row' + (t.done ? ' on' : '') + '"><button class="lst-c" data-todo="' + t.id + '" aria-pressed="' + !!t.done + '"><span class="pl-chk">' + E.CHECK + '</span><span class="lst-t">' + esc(t.text) + '</span></button>' +
        (!t.done && t.added < dk() ? '<span class="tag">' + E.DAYS[E.parse(t.added).getDay()] + '</span>' : '') + '<button class="lst-x" data-rmtodo="' + t.id + '" aria-label="Delete ' + esc(t.text) + '">✕</button></div>').join('') + '</div>'
        : '<p class="dim pl-empty">Nothing on the list.</p>');
  }

  const MILES = [1, 3, 7, 14, 21, 30, 60, 90, 180, 365, 730];
  function streaksHtml() {
    const s = streak(), today = dk();
    const q = E.S.quits.map(x => { const n = G.daysBetween(x.since, today), next = MILES.find(m => m > n) || n + 30, prev = MILES.filter(m => m <= n).pop() || 0; return { x, n, next, prev }; });
    return head('🔥', 'Streaks', 'days since') +
      '<div class="stk"><div class="stk-n"><b>' + s.run + '</b><span>days</span></div><div class="stk-b"><b>Good days in a row</b><div class="dim pl-small">' +
      (s.graceUsed ? 'Grace day used ' + E.DAYS[E.parse(s.graceUsed).getDay()] + '. Keep going.' : 'Grace day ready this week.') + ' Best: ' + s.best + '.' + (s.run ? '' : ' Start again today.') + '</div></div></div>' +
      q.map(r => '<div class="stk"><div class="stk-n"><b>' + r.n + '</b><span>days</span></div><div class="stk-b"><b>' + esc(r.x.name) + '</b>' +
        '<div class="dim pl-small">' + (r.next - r.n) + ' to go to ' + r.next + (r.x.best > r.n ? ' · best ' + r.x.best : '') + '</div><div class="bar"><i style="width:' + Math.round((r.n - r.prev) / Math.max(1, r.next - r.prev) * 100) + '%"></i></div></div>' +
        '<button class="chip small" data-slip="' + r.x.id + '">Slipped</button></div>').join('') +
      '<div class="pl-add"><input type="text" id="quitAdd" maxlength="40" placeholder="Start one: no sugar, no scrolling in bed…" aria-label="Start a days-since streak"><button class="btn ghost" data-act="quitAdd" aria-label="Start">+</button></div>';
  }

  // Ideas for later: things for when there's room, video ideas, workout and AI build ideas.
  const IDEA_KINDS = [['idea', '💡', 'Idea'], ['video', '🎬', 'Video'], ['workout', '🏋', 'Workout'], ['ai', '🤖', 'AI build']];
  let ideaKind = 'idea', ideaShow = 'all';
  const kindOf = k => IDEA_KINDS.find(x => x[0] === k) || IDEA_KINDS[0];
  function ideasHtml() {
    const open = E.S.ideas.filter(i => !i.used), list = open.filter(i => ideaShow === 'all' || i.kind === ideaShow).slice().reverse();
    return head('💡', 'Ideas for later', open.length + ' saved') +
      '<div class="id-kinds" role="group" aria-label="Kind of idea">' + IDEA_KINDS.map(x => '<button class="sugg' + (ideaKind === x[0] ? ' on' : '') + '" data-ikind="' + x[0] + '">' + x[1] + ' ' + x[2] + '</button>').join('') + '</div>' +
      '<div class="pl-add"><input type="text" id="ideaAdd" maxlength="140" placeholder="' + (ideaKind === 'video' ? 'A video idea…' : ideaKind === 'workout' ? 'A workout to try…' : ideaKind === 'ai' ? 'Something to build…' : 'Something for when there\'s room…') + '" aria-label="New idea"><button class="btn ghost" data-act="ideaAdd" aria-label="Save idea">+</button></div>' +
      (open.length ? '<div class="id-filter"><button class="chip small' + (ideaShow === 'all' ? ' on' : '') + '" data-ishow="all">All</button>' + IDEA_KINDS.map(x => { const n = open.filter(i => i.kind === x[0]).length;
        return n ? '<button class="chip small' + (ideaShow === x[0] ? ' on' : '') + '" data-ishow="' + x[0] + '">' + x[1] + ' ' + n + '</button>' : ''; }).join('') + '</div>' : '') +
      (list.length ? '<div class="lst">' + list.map(i => '<div class="lst-row id-row"><span class="id-ic" aria-hidden="true">' + kindOf(i.kind)[1] + '</span><span class="lst-t">' + esc(i.text) + '</span>' +
        '<button class="chip small" data-iuse="' + i.id + '">To-do</button><button class="lst-x" data-irm="' + i.id + '" aria-label="Delete ' + esc(i.text) + '">✕</button></div>').join('') + '</div>'
        : '<p class="dim pl-empty">' + (open.length ? 'Nothing in this group.' : 'Save ideas here. "Suggest my day" looks at them, and you can send one to your to-do list when there\'s room.') + '</p>');
  }

  function linesHtml() {
    return '<div class="lines">' + T.entries().filter(e => e.src !== 'dump').slice(0, 4).map(e => { const d = E.parse(e.date);
      return '<div><span class="dim">' + E.DAYS[d.getDay()] + ' ' + d.getDate() + '</span> ' + esc(e.text.length > 160 ? e.text.slice(0, 160) + '…' : e.text) + '</div>'; }).join('') + '</div>';
  }

  /* =====================================================================
     4. WEEK
     ===================================================================== */
  const H0 = 5 * 60, H1 = 23 * 60, HPX = 46; // 5 AM to 11 PM, 46px an hour
  let weekOffset = 0;
  const weekMon = () => E.addDays(E.mondayOf(E.now()), weekOffset * 7);
  function weekHtml() {
    const mon = weekMon(), today = dk(), ks = [0, 1, 2, 3, 4, 5, 6].map(i => E.key(E.addDays(mon, i)));
    const hours = []; for (let m = H0; m < H1; m += 60) hours.push(m);
    const col = k => {
      const p = E.S.plans[k], items = p ? p.items : [], timed = items.filter(it => timeOf(it) != null), any = items.filter(it => timeOf(it) == null);
      const busy = P.busyFor(k).filter(b => b.e > H0 && b.s < H1).map(b => '<div class="wk-busy' + (b.kind === 'work' ? ' work' : '') + '" style="top:' + Math.max(0, (b.s - H0) / 60 * HPX) + 'px;height:' + Math.max(10, (Math.min(b.e, H1) - Math.max(b.s, H0)) / 60 * HPX) + 'px"><span>' + esc(b.label) + '</span></div>').join('');
      const blocks = timed.map(it => { const s = timeOf(it), e = it.end ? P.toMin(it.end) : s + (+it.minutes || 30);
        return '<div class="wk-blk' + (it.done ? ' on' : '') + '" data-k="' + k + '" data-id="' + it.id + '" data-s="' + s + '" style="--c:' + P.colorOf(P.subjectById(it.subjectId)) + ';top:' + Math.max(0, (s - H0) / 60 * HPX) + 'px;height:' + Math.max(22, (e - s) / 60 * HPX - 2) + 'px" tabindex="0" role="button" aria-label="' + esc(it.name + ', ' + P.clock(s)) + '"><b>' + esc(it.name) + '</b><span>' + P.clock(s) + ' · ' + P.dur(+it.minutes || 30) + '</span></div>'; }).join('');
      const now = k === today && nowMin() > H0 && nowMin() < H1 ? '<div class="wk-now" style="top:' + (nowMin() - H0) / 60 * HPX + 'px"></div>' : '';
      return { any, html: '<div class="wk-col' + (k === today ? ' today' : '') + '" data-k="' + k + '" style="height:' + (H1 - H0) / 60 * HPX + 'px">' + hours.map((m, i) => '<i style="top:' + i * HPX + 'px"></i>').join('') + busy + blocks + now + '</div>' };
    };
    const cols = ks.map(col);
    return head('▦', weekOffset === 0 ? 'This week' : weekOffset < 0 ? 'Earlier week' : 'Coming week', E.nice(mon) + ' – ' + E.nice(E.addDays(mon, 6))) +
      '<div class="wk-nav"><button class="chip small" data-wk="-1" aria-label="Previous week">‹ Back</button><button class="chip small" data-wk="0">This week</button><button class="chip small" data-wk="1" aria-label="Next week">Next ›</button></div>' +
      '<div class="wk-scroll"><div class="wk">' +
      '<div class="wk-hd"><span></span>' + ks.map(k => { const d = E.parse(k), info = E.dayInfo(k); return '<a class="wk-day' + (k === today ? ' today' : '') + '" href="plan.html?d=' + k + '"><span>' + E.DAYS[d.getDay()] + '</span><b>' + d.getDate() + '</b>' + (info.score != null ? '<em>' + E.pct(info.score) + '</em>' : '') + '</a>'; }).join('') + '</div>' +
      '<div class="wk-any"><span class="dim">Any time</span>' + cols.map((c, i) => '<div>' + c.any.map(it => '<button class="wk-chip' + (it.done ? ' on' : '') + '" data-k="' + ks[i] + '" data-edit="' + it.id + '" style="--c:' + P.colorOf(P.subjectById(it.subjectId)) + '">' + esc(it.name) + '</button>').join('') + '</div>').join('') + '</div>' +
      '<div class="wk-body"><div class="wk-hours">' + hours.map(m => '<span style="height:' + HPX + 'px">' + P.clock(m).replace(':00', '') + '</span>').join('') + '</div>' + cols.map(c => c.html).join('') + '</div>' +
      '</div></div><div class="dim pl-small" style="margin-top:10px">Click a plan to change it. Drag it to move it. Shaded = work and anchors (they never move).</div>';
  }
  function weekNumHtml() {
    const mon = weekMon(), ks = [0, 1, 2, 3, 4, 5, 6].map(i => E.key(E.addDays(mon, i))), today = dk(), past = ks.filter(k => k <= today);
    let planned = 0, did = 0, water = 0, move = 0, pages = 0; const sl = [];
    ks.forEach(k => { const p = E.S.plans[k]; if (p) { planned += p.items.reduce((t, i) => t + (+i.minutes || 0), 0); did += p.items.filter(i => i.done).reduce((t, i) => t + (+i.actual || 0), 0); }
      const d = day(k); water += +d.water || 0; move += +d.move || 0; pages += +d.pages || 0; if (d.sleep != null) sl.push(d.sleep); });
    const infos = past.map(E.dayInfo), good = infos.filter(i => i.score != null && i.score >= GOOD).length, avg = E.avg(infos);
    const pts = points(mon, 7), last = points(E.addDays(mon, -7), past.length || 7);
    const tile = (v, l) => '<div class="num"><b>' + v + '</b><span>' + l + '</span></div>';
    return head('#', 'The week in numbers') + '<div class="nums">' +
      tile(P.dur(did) + '<small> / ' + P.dur(planned) + '</small>', 'done of planned') + tile(good + '<small>/' + (past.length || 7) + '</small>', 'good days') + tile(E.pct(avg), 'habit average') +
      tile(sl.length ? (sl.reduce((a, b) => a + b, 0) / sl.length).toFixed(1) + '<small>h</small>' : '–', 'average sleep') + tile(water, 'glasses of water') + tile(move + '<small>m</small>', 'minutes moved') +
      tile(pages, 'pages read') + tile(pts + (weekOffset === 0 && pts > last ? '<small> +' + (pts - last) + '</small>' : ''), 'points' + (weekOffset === 0 ? ' (' + last + ' by now last week)' : '')) + '</div>';
  }

  /* =====================================================================
     5. YEAR · MAPS · NOTES · ME
     ===================================================================== */
  const areaNames = () => (E.S.areas || []).map(a => a.name).filter(Boolean).slice(0, 10);
  function wheelHtml() {
    const names = areaNames(), sc = E.S.wheel.scores, n = names.length;
    if (n < 3) return head('◉', 'Life wheel') + '<p class="dim">Add at least 3 areas on the Dashboard (Edit → Goals by area).</p>';
    const R = 100, cx = 160, cy = 140, pt = (i, r) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
    const poly = r => names.map((_, i) => pt(i, r).map(v => v.toFixed(1)).join(',')).join(' ');
    const rings = [2, 4, 6, 8, 10].map(v => '<polygon points="' + poly(R * v / 10) + '" class="wh-grid"/>').join('');
    const spokes = names.map((_, i) => '<line x1="' + cx + '" y1="' + cy + '" x2="' + pt(i, R)[0].toFixed(1) + '" y2="' + pt(i, R)[1].toFixed(1) + '" class="wh-grid"/>').join('');
    const shape = names.map((nm, i) => pt(i, R * (+sc[nm] || 0) / 10).map(v => v.toFixed(1)).join(',')).join(' ');
    const labels = names.map((nm, i) => { const p = pt(i, R + 22); return '<text x="' + p[0].toFixed(1) + '" y="' + p[1].toFixed(1) + '" text-anchor="middle" dominant-baseline="middle" class="wh-lbl">' + esc(nm) + ' <tspan class="wh-v">' + (sc[nm] || '–') + '</tspan></text>'; }).join('');
    const dots = names.map((nm, i) => sc[nm] ? '<circle cx="' + pt(i, R * sc[nm] / 10)[0].toFixed(1) + '" cy="' + pt(i, R * sc[nm] / 10)[1].toFixed(1) + '" r="4" class="wh-dot"/>' : '').join('');
    const rated = names.filter(nm => sc[nm]), low = rated.slice().sort((a, b) => sc[a] - sc[b])[0];
    return head('◉', 'Life wheel', 'tap a bar to rate 1–10') +
      '<svg viewBox="0 0 320 280" class="wheel" role="img" aria-label="Life wheel">' + rings + spokes + '<polygon points="' + shape + '" class="wh-shape"/>' + dots + labels + '</svg>' +
      '<div class="wh-bars">' + names.map(nm => '<div class="wh-row"><span class="wh-n">' + esc(nm) + '</span><span class="wh-segs">' + [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(v => '<button class="' + (v <= (+sc[nm] || 0) ? 'y' : '') + '" data-wheel="' + esc(nm) + '" data-v="' + v + '" aria-label="' + esc(nm) + ' ' + v + ' out of 10"></button>').join('') + '</span><b>' + (sc[nm] || '–') + '</b></div>').join('') + '</div>' +
      '<div class="wh-low">' + (low ? 'Lowest right now: <b>' + esc(low) + '</b>. Start there.' : 'Rate each area to see where to start.') + '</div>';
  }
  function goalsHtml() {
    const gs = G.active().slice().sort((a, b) => a.priority - b.priority), col = { on: 'var(--teal)', little: 'var(--lav)', behind: 'var(--bad)' };
    return head('◎', 'Goals', gs.length + ' active') + '<div class="goals">' + gs.map(g => { const p = G.pace(g, dk());
      return '<div class="goal"><div class="row between" style="gap:8px"><b>' + esc(g.name) + '</b>' + (p.statusText ? '<span class="pill-s" style="--c:' + (col[p.status] || 'var(--dim)') + '">' + esc(p.statusText) + '</span>' : '') + '</div>' +
        '<div class="bar"><i style="width:' + Math.round((p.pct || 0) * 100) + '%;background:' + (col[p.status] || 'var(--teal)') + '"></i></div><div class="dim pl-small">' + esc(p.line || '') + (p.catchUp ? ' · ' + esc(p.catchUp) : '') + '</div></div>'; }).join('') + '</div>' +
      '<a class="pl-link" href="goals.html">Open Goals →</a>';
  }
  function yearHtml() {
    const now = E.now(), y = now.getFullYear(), today = dk(), start = new Date(y, 0, 1), left = G.daysBetween(today, (y + 1) + '-01-01');
    let cells = ''; for (let i = 0; i < start.getDay(); i++) cells += '<i class="na"></i>';
    let good = 0, logged = 0;
    for (let d = new Date(start); d.getFullYear() === y; d = E.addDays(d, 1)) {
      const k = E.key(d), s = k <= today ? E.dayInfo(k).score : null;
      if (s != null) { logged++; if (s >= GOOD) good++; }
      cells += '<i class="' + (s == null ? (k > today ? 'f' : '') : s >= 0.9 ? 'l4' : s >= GOOD ? 'l3' : s >= 0.3 ? 'l2' : 'l1') + (k === today ? ' now' : '') + '" title="' + E.nice(d) + (s != null ? ': ' + E.pct(s) : '') + '"></i>';
    }
    return head('▩', y + ' in squares', good + ' good of ' + logged + ' logged · ' + left + ' day' + (left === 1 ? '' : 's') + ' left') + '<div class="yr">' + cells + '</div>' +
      '<div class="legend dim"><span>Less</span><i class="l1"></i><i class="l2"></i><i class="l3"></i><i class="l4"></i><span>More</span></div>';
  }
  function mapsHtml() {
    const now = E.now(), y = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
    const marks = E.S.goalList.filter(g => (g.status === 'active' || g.status === 'done') && g.type === 'deadline' && g.deadline).map(g => ({ d: g.deadline, t: g.name, done: g.status === 'done' }));
    const months = MONTHS.map((m, i) => { const inM = marks.filter(x => +x.d.slice(0, 4) === y && +x.d.slice(5, 7) === i + 1);
      return '<div class="mp-m' + (now.getFullYear() === y && now.getMonth() === i ? ' now' : '') + '"><span>' + m.slice(0, 3) + '</span>' + inM.map(x => '<em' + (x.done ? ' class="on"' : '') + '>' + esc(x.t) + ' · ' + +x.d.slice(8) + '</em>').join('') + '</div>'; }).join('');
    const before = marks.filter(x => +x.d.slice(0, 4) < y && x.d >= dk());
    return head('⌖', 'Road map ' + y, 'deadlines and your life areas') +
      (before.length ? '<div class="mp-soon">' + before.map(x => '<span>Before ' + y + ': <b>' + esc(x.t) + '</b> · ' + E.nice(E.parse(x.d)) + '</span>').join('') + '</div>' : '') +
      '<div class="mp-year">' + months + '</div>' +
      '<div class="mp-areas">' + (E.S.areas || []).map(a => '<div class="mp-a"><div class="row between" style="gap:8px"><b>' + esc(a.name) + '</b><span class="pill-s" style="--c:var(--teal)">' + esc(a.status || '') + '</span></div>' +
        '<div class="dim pl-small">' + esc(a.timing || '') + (E.S.wheel.scores[a.name] ? ' · rated ' + E.S.wheel.scores[a.name] + '/10' : '') + '</div><div class="mp-g">' + esc(a.goal || '') + '</div></div>').join('') + '</div>' +
      '<div class="dim pl-small">Change these on the Dashboard (Edit → Goals by area) or on Goals.</div>';
  }
  let noteQuery = '';
  function notesHtml() {
    const q = noteQuery.toLowerCase(), all = T.entries().filter(e => !q || e.text.toLowerCase().indexOf(q) > -1).slice(0, 40);
    return '<div class="pl-add"><input type="search" id="noteQ" placeholder="Search your notes and brain dumps" value="' + esc(noteQuery) + '" aria-label="Search notes"></div>' +
      '<div class="notes">' + (all.length ? all.map(e => '<div class="note"><div class="dim pl-small">' + E.long(E.parse(e.date)) + ' · ' + e.at.slice(11) + (e.src === 'dump' ? ' · brain dump' : e.src === 'today' ? ' · Today' : '') + '</div><div class="note-t">' + esc(e.text) + '</div></div>').join('')
        : '<p class="dim">' + (q ? 'Nothing matches.' : 'No notes yet.') + '</p>') + '</div><a class="pl-link" href="log.html">Open the Deep Log →</a>';
  }
  function meHtml() {
    const t = TK(), f = (id, label, v, type, extra) => '<div class="field"><label for="' + id + '">' + label + '</label><input type="' + (type || 'number') + '" id="' + id + '" value="' + esc(v) + '" ' + (extra || '') + '></div>';
    return head('☺', 'Me') + f('meName', 'Your name (for the greeting)', t.name, 'text', 'maxlength="30"') +
      '<div class="grid g2" style="gap:10px">' + f('meWater', 'Water goal (glasses)', t.water, 'number', 'min="1" max="20"') + f('meSleep', 'Sleep goal (hours)', t.sleep, 'number', 'min="4" max="12" step="0.5"') +
      f('meMove', 'Move goal (minutes)', t.move, 'number', 'min="5" max="300"') + f('mePages', 'Pages a day', t.pages, 'number', 'min="1" max="300"') + '</div>' +
      f('meBook', 'Book you\'re reading', t.book, 'text', 'maxlength="60"') +
      '<button class="btn" data-act="meSave" style="width:100%">Save</button><div class="dim pl-small" id="meMsg"></div>' +
      '<div class="me-links"><button class="btn ghost" data-act="download">Download a copy of my data</button><a class="btn ghost" href="goals.html">Goals and settings</a><a class="btn ghost" href="index.html">Old Dashboard</a></div>';
  }
  function colorsHtml() {
    const TH = window.EJTheme, cur = TH.get();
    return head('🎨', 'Color scheme', 'saved on this device') + '<div class="th-grid">' + Object.keys(TH.THEMES).map(k => { const t = TH.THEMES[k];
      return '<button class="th-sw' + (cur.name === k ? ' on' : '') + '" data-th="' + k + '" style="--sb:' + t.bg + ';--sc:' + t.card + ';--sa:' + t.teal + ';--sl:' + t.lav + ';--st:' + t.text + '"><span class="th-prev"><i></i><i></i><i></i></span><span>' + esc(t.name) + '</span></button>'; }).join('') + '</div>' +
      '<label for="thAcc" style="margin-top:16px">Your own accent color</label><div class="row" style="gap:10px"><input type="color" id="thAcc" value="' + (cur.accent || TH.THEMES[cur.name].teal) + '" aria-label="Accent color"><button class="chip small" data-acc="clear"' + (cur.accent ? '' : ' disabled') + '>Use the scheme\'s color</button></div>' +
      '<p class="dim pl-small">Only colors change, on every page. Layouts and data stay the same.</p>';
  }

  /* =====================================================================
     6. UI
     ===================================================================== */
  const CARDS = { cHero: heroHtml, cNext: nextHtml, cPlan: planHtml, cWater: waterHtml, cSleep: sleepHtml, cMove: moveHtml, cHabits: habitsHtml, cRead: readHtml, cCheck: checkHtml,
    cList: listHtml, cStreaks: streaksHtml, cIdeas: ideasHtml, cLines: linesHtml, cWeek: weekHtml, cWeekNum: weekNumHtml, cWheel: wheelHtml, cGoals: goalsHtml, cYear: yearHtml, cMaps: mapsHtml, cNotes: notesHtml, cMe: meHtml, cColors: colorsHtml };
  const TABCARDS = { today: ['cHero', 'cNext', 'cPlan', 'cWater', 'cSleep', 'cMove', 'cHabits', 'cRead', 'cCheck', 'cList', 'cStreaks', 'cLines', 'cIdeas'], week: ['cWeek', 'cWeekNum'],
    year: ['cWheel', 'cGoals', 'cYear'], maps: ['cMaps'], notes: ['cNotes'], me: ['cMe', 'cColors'] };
  let tab = 'today';
  function draw(ids) {
    (ids || TABCARDS[tab]).forEach(id => {
      const el = $(id); if (!el || !CARDS[id]) return;
      const a = document.activeElement, keep = a && el.contains(a) && a.id ? { id: a.id, v: a.value } : null; // keep typing focus
      el.innerHTML = CARDS[id]();
      if (keep && $(keep.id)) { const n = $(keep.id); if (keep.v != null && n.value === '' && n.tagName === 'INPUT' && n.type !== 'search') n.value = keep.v; n.focus(); }
    });
  }
  function show(t) {
    if (!TABCARDS[t]) t = 'today';
    tab = t; root.dataset.show = t;
    document.querySelectorAll('.pl-tabs [data-go]').forEach(b => { b.classList.toggle('on', b.dataset.go === t); b.setAttribute('aria-selected', b.dataset.go === t); });
    try { history.replaceState(null, '', t === 'today' ? location.pathname : '#' + t); } catch (e) { /* file:// */ }
    draw();
  }
  const redraw = () => draw();

  // Clear your head = the Brain Dump, with example chips you can tap.
  const dump = T.box({ title: '', go: 'Sort it →', placeholder: 'dentist tue 4pm\ngym after work\nbuy flowers\nskipped guitar because…', onSave: (text, out) => T.dumpIt(text, out, redraw) });
  dump.classList.add('pl-talk');
  const chips = document.createElement('div'); chips.className = 'chips-row';
  chips.innerHTML = CHIPS.map(c => '<button class="sugg" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join('');
  dump.insertBefore(chips, dump.querySelector('.talk-btns'));
  $('cHead').appendChild(dump);
  chips.addEventListener('click', e => { const b = e.target.closest('[data-chip]'); if (!b) return; const ta = dump.querySelector('textarea'); ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + b.dataset.chip + ' '; ta.focus(); });
  T.bindDump(document.body, redraw);
  T.bindReview(document.body, redraw);
  // Notes tab: a journal box on top.
  const nb = T.box({ title: 'New note', go: 'Save', placeholder: 'Anything on your mind. It goes in your journal.', onSave: (text, out) => T.saveAndRead(text, out, { kind: 'journal', src: 'journal', date: E.todayKey, after: redraw }) });
  nb.classList.add('pl-talk'); $('cNotesBox').appendChild(nb);

  async function editBlock(k, id) {
    const p = E.S.plans[k], it = p && p.items.find(x => x.id === id); if (!it) return;
    const t0 = timeOf(it);
    const v = await E.dialog({ title: it.name, html: '<div class="grid g2" style="gap:10px"><div class="field"><label for="ebMin">Minutes</label><input type="number" id="ebMin" min="5" max="600" step="5" value="' + it.minutes + '"></div>' +
      '<div class="field"><label for="ebTime">Time</label><input type="time" id="ebTime" value="' + (t0 != null ? hhmm(t0) : '') + '"></div></div>' +
      '<p class="dim" style="font-size:12px;margin:0">' + E.long(E.parse(k)) + (it.done ? ' · checked off' : '') + '. Leave the time empty for "any time".</p>',
      buttons: [{ label: 'Remove', value: 'rm', ghost: true }, { label: it.done ? 'Not done' : 'Done', value: 'done', ghost: true },
        { label: 'Save', value: bx => ({ m: clamp(Math.round((+bx.querySelector('#ebMin').value || it.minutes) / 5) * 5, 5, 600), t: bx.querySelector('#ebTime').value }) }] });
    if (!v) return;
    if (v === 'rm') { if (await E.ask('Remove ' + it.name + '?', it.done ? 'It\'s checked off; removing it also takes its minutes back out.' : 'It comes off this day\'s plan and calendar.', 'Remove', 'Keep')) removeItem(k, id); }
    else if (v === 'done') P.setDone(k, id, !it.done, it.actual != null ? it.actual : it.minutes);
    else { const list = clone(p.items), x = list.find(y => y.id === id); x.minutes = v.m; if (v.t) { x.when = 'time'; x.time = v.t; } else if (x.when === 'time') { x.when = 'any'; x.time = ''; } savePlanDay(k, list); }
    redraw();
  }

  // Drag a block on the Week calendar (snaps to 15 minutes; can move to another day).
  let drag = null;
  root.addEventListener('pointerdown', e => {
    const b = e.target.closest('.wk-blk'); if (!b || e.button > 0 || root.closest('.ed-on')) return;
    drag = { b, x: e.clientX, y: e.clientY, moved: false, k: b.dataset.k, id: b.dataset.id, s: +b.dataset.s, pid: e.pointerId };
  });
  root.addEventListener('pointermove', e => {
    if (!drag || drag.b.classList.contains('on')) return; // checked-off items stay where they happened
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 6) return;
    if (!drag.moved) { try { drag.b.setPointerCapture(drag.pid); } catch (err) { /* fine */ } }
    drag.moved = true; drag.b.classList.add('dragging'); drag.b.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
  });
  root.addEventListener('pointerup', e => {
    if (!drag) return; const d = drag; drag = null;
    if (!d.moved) return editBlock(d.k, d.id);
    const cols = Array.from(document.querySelectorAll('.wk-col')), hit = cols.find(c => { const r = c.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; });
    const toK = hit ? hit.dataset.k : d.k, it = (E.S.plans[d.k] || { items: [] }).items.find(x => x.id === d.id);
    const len = it ? +it.minutes || 30 : 30, s = clamp(Math.round((d.s + (e.clientY - d.y) / HPX * 60) / 15) * 15, H0, H1 - len);
    moveItem(d.k, d.id, toK, hhmm(s)); redraw();
  });
  root.addEventListener('pointercancel', () => { if (drag) { drag.b.style.transform = ''; drag.b.classList.remove('dragging'); drag = null; } });

  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || b.closest('.dlg') || b.closest('.ed-tools') || b.closest('.talk') && !b.dataset.act) return;
    const k = dk(), ds = b.dataset;
    if (ds.go) return show(ds.go);
    if (ds.plan) { const it = (E.S.plans[k] || { items: [] }).items.find(x => x.id === ds.plan); if (it) P.setDone(k, it.id, !it.done, it.actual != null ? it.actual : it.minutes); }
    else if (ds.todo) { const t = E.S.todos.find(x => x.id === ds.todo); if (t) T.setTodo(t.id, !t.done, k); }
    else if (ds.rmtodo) T.removeTodo(ds.rmtodo);
    else if (ds.habit) E.toggle(k, ds.habit);
    else if (ds.water) setDay(k, 'water', clamp((+day(k).water || 0) + +ds.water, 0, 30));
    else if (ds.sleep) { const cur = day(k).sleep; setDay(k, 'sleep', clamp(Math.round((cur != null ? cur + +ds.sleep : +TK().sleep || 8) * 2) / 2, 0, 16)); }
    else if (ds.move) setDay(k, 'move', clamp((+day(k).move || 0) + +ds.move, 0, 600));
    else if (ds.pages) setDay(k, 'pages', clamp((+day(k).pages || 0) + +ds.pages, 0, 2000));
    else if (ds.ck) setDay(k, ds.ck, day(k)[ds.ck] === +ds.v ? null : +ds.v);
    else if (ds.slip) {
      const q = E.S.quits.find(x => x.id === ds.slip); if (!q) return;
      const n = G.daysBetween(q.since, k);
      const v = await E.dialog({ title: q.name, html: '<p class="muted">' + n + ' day' + (n === 1 ? '' : 's') + ' so far. Slipping just starts the count again from today, and your best (' + Math.max(q.best || 0, n) + ') is kept. One slip doesn\'t undo the progress.</p>',
        buttons: [{ label: 'Stop tracking', value: 'rm', ghost: true }, { label: 'Cancel', value: null, ghost: true }, { label: 'I slipped, start again', value: 'slip' }] });
      if (v === 'slip') { q.best = Math.max(q.best || 0, n); q.since = k; E.save(); }
      if (v === 'rm' && await E.ask('Stop tracking "' + q.name + '"?', 'It comes off your streaks.', 'Stop', 'Keep')) { E.S.quits = E.S.quits.filter(x => x.id !== q.id); E.save(); }
    }
    else if (ds.wheel) { E.S.wheel.scores[ds.wheel] = +ds.v; const wk = E.key(E.mondayOf(E.now())), h = E.S.wheel.history, last = h[h.length - 1];
      if (last && last.week === wk) last.scores = clone(E.S.wheel.scores); else h.push({ week: wk, scores: clone(E.S.wheel.scores) }); E.save(); }
    else if (ds.wk) weekOffset = ds.wk === '0' ? 0 : weekOffset + +ds.wk;
    else if (ds.edit) return editBlock(ds.k, ds.edit);
    else if (ds.th || ds.acc) { const cur = window.EJTheme.get(); window.EJTheme.set(ds.th || cur.name, ds.acc ? '' : cur.accent); }
    else if (ds.act === 'suggest') return runSuggest();
    else if (ds.act === 'sugUse') useSuggest();
    else if (ds.act === 'sugNo') sug = null;
    else if (ds.ikind) { ideaKind = ds.ikind; draw(['cIdeas']); const i = $('ideaAdd'); if (i) i.focus(); return; }
    else if (ds.ishow) ideaShow = ds.ishow;
    else if (ds.act === 'ideaAdd') { const i = $('ideaAdd'), v = i.value.trim(); if (!v) return i.focus(); i.value = ''; E.S.ideas.push({ id: 'i' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: v.slice(0, 140), kind: ideaKind, added: k, used: '' }); E.save(); }
    else if (ds.iuse) { const it = E.S.ideas.find(x => x.id === ds.iuse); if (!it) return; if (T.addTodo(it.text, k)) { it.used = k; E.save(); } }
    else if (ds.irm) { const it = E.S.ideas.find(x => x.id === ds.irm); if (!it || !(await E.ask('Delete this idea?', it.text, 'Delete', 'Keep'))) return; E.S.ideas = E.S.ideas.filter(x => x.id !== ds.irm); E.save(); }
    else if (ds.act === 'planAdd') { const i = $('planAdd'), h = parseAdd(i.value); if (!h) return i.focus(); i.value = ''; addToPlan(k, h); }
    else if (ds.act === 'listAdd') { const i = $('listAdd'); if (!T.addTodo(i.value, k)) return i.focus(); i.value = ''; }
    else if (ds.act === 'quitAdd') { const i = $('quitAdd'), v = i.value.trim(); if (!v) return i.focus(); i.value = ''; E.S.quits.push({ id: 'q' + Date.now().toString(36), name: v.slice(0, 40), since: k, best: 0 }); E.save(); }
    else if (ds.act === 'book') { const v = await E.dialog({ title: 'What are you reading?', html: '<input type="text" id="bk" maxlength="60" value="' + esc(TK().book) + '" aria-label="Book title">', buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Save', value: bx => bx.querySelector('#bk').value.trim() }] }); if (v == null) return; TK().book = v; E.save(); }
    else if (ds.act === 'meSave') { const n = id => $(id).value, t = TK();
      t.name = n('meName').trim().slice(0, 30) || 'EJ'; t.water = clamp(Math.round(+n('meWater') || 8), 1, 20); t.sleep = clamp(+n('meSleep') || 8, 4, 12); t.move = clamp(Math.round(+n('meMove') || 30), 5, 300);
      t.pages = clamp(Math.round(+n('mePages') || 20), 1, 300); t.book = n('meBook').trim().slice(0, 60); E.save(); draw(['cMe']); $('meMsg').textContent = 'Saved ✓'; return; }
    else if (ds.act === 'download') return E.exportJson();
    else if (b.id === 'plMenu') { const on = root.classList.toggle('menu-open'); b.setAttribute('aria-expanded', on); return; }
    else if (b.id === 'lineSave') return saveLine();
    else return;
    redraw();
  });
  root.addEventListener('input', e => {
    if (e.target.id === 'noteQ') { noteQuery = e.target.value; const pos = e.target.selectionStart; draw(['cNotes']); const q = $('noteQ'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (err) { /* fine */ } } }
    if (e.target.id === 'thAcc') window.EJTheme.set(window.EJTheme.get().name, e.target.value);
  });
  root.addEventListener('change', e => { if (e.target.id === 'thAcc') draw(['cColors']); });
  root.addEventListener('keydown', e => {
    const b = e.target.closest && e.target.closest('.wk-blk');
    if (b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); return editBlock(b.dataset.k, b.dataset.id); }
    if (e.key !== 'Enter') return;
    if (['planAdd', 'listAdd', 'quitAdd', 'ideaAdd'].indexOf(e.target.id) > -1) { e.preventDefault(); const btn = root.querySelector('[data-act="' + e.target.id + '"]'); if (btn) btn.click(); }
    if (e.target.id === 'lineIn') { e.preventDefault(); saveLine(); }
  });
  function saveLine() {
    const i = $('lineIn'), v = i.value.trim(); if (!v) return i.focus();
    i.value = '';
    T.saveAndRead(v, $('lineOut'), { kind: 'journal', src: 'journal', date: E.todayKey, after: () => draw(['cLines']) });
    draw(['cLines']);
  }

  E.nav('planner.html');
  $('plYearTab').textContent = String(E.now().getMonth() === 11 ? E.now().getFullYear() + 1 : E.now().getFullYear());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) redraw(); });
  show((location.hash || '').slice(1));
  window.EJPlanner = { streak, habitStreak, points, isGood, parseAdd, moveItem, show, draw };
})();

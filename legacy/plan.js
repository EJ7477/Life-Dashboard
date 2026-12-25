/* EJ Life Dashboard - Plan page.
   Loads after data.js (which provides window.EJ).
   Four sections, kept apart so this can move into another app later:
     1. DATA       - subjects, plan items, saving morning / after-work versions
     2. PLACEMENT  - busy time, free gaps, time windows
     3. SYNC       - Google Calendar through your Apps Script
     4. SUGGEST    - "Suggest my day": Claude through the script, with a built-in fallback
     5. UI         - everything you see and tap
   Dates: always local date methods (EJ.key / EJ.parse). Never toISOString() for a date. */
(function () {
  'use strict';
  const E = window.EJ;

  /* =====================================================================
     1. DATA
     ===================================================================== */
  const DURATIONS = [15, 20, 30, 45, 60, 90, 120];
  const WHENS = [['morning', 'Morning'], ['after', 'After work'], ['evening', 'Evening'], ['any', 'Anytime'], ['time', 'Pick a time']];

  const pad2 = n => (n < 10 ? '0' : '') + n;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = o => JSON.parse(JSON.stringify(o));
  const toMin = hhmm => { const p = String(hhmm || '0:00').split(':'); return (+p[0]) * 60 + (+p[1] || 0); };
  const nowMin = () => { const d = E.now(); return d.getHours() * 60 + d.getMinutes(); };
  // A readable local timestamp like "2026-11-30 18:42" (not toISOString, so it can't shift days).
  const stampNow = () => { const d = E.now(); return E.key(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  function clock(m) { let h = Math.floor(m / 60) % 24; const mm = m % 60, ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + (mm ? ':' + pad2(mm) : '') + ' ' + ap; }
  const dur = m => (m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''));

  const settings = () => E.S.planSettings;
  const subjectById = id => E.S.subjects.find(s => s.id === id);
  const colorOf = s => E.COLORS[(s && s.color) || 'teal'] || E.COLORS.teal;

  function ensurePlan(dk) {
    return E.S.plans[dk] || (E.S.plans[dk] = { items: [], morning: null, after: null, updatedAt: '', sync: { state: 'local', at: '' } });
  }

  // The goal's suggested minutes for today, snapped to the nearest duration chip (or null).
  function goalMinutes(subject, dk) {
    const h = subject && E.Goals && E.Goals.hint(subject.id, dk);
    if (!h || !h.pace.aim) return null;
    return DURATIONS.reduce((best, m) => (Math.abs(m - h.pace.aim) < Math.abs(best - h.pace.aim) ? m : best), DURATIONS[0]);
  }

  // One thing on the checklist. Minutes start at what the goal suggests, else the subject's default.
  function makeItem(subject, name, dk) {
    return {
      id: uid(), subjectId: subject ? subject.id : '', name: subject ? subject.name : name,
      minutes: subject ? (goalMinutes(subject, dk) || subject.minutes) : 30, when: 'any', time: '',
      done: false, actual: null, start: '', end: ''
    };
  }

  // Saves the list as "what I planned in the morning" or "what I changed after work",
  // and makes it the current checklist. Both versions are kept for planned-vs-did.
  function savePlan(dk, mode, items) {
    const p = ensurePlan(dk);
    // If a checked-off item was removed, take its minutes and tick back out first.
    p.items.forEach(old => { if (old.applied && !items.some(n => n.id === old.id)) unapply(dk, old, p.items); });
    items = clone(items);
    if (dk >= E.todayKey()) applyPlacement(dk, items); // past days keep the times they had
    p.items = items;
    p[mode] = { items: clone(items), savedAt: stampNow() };
    p.updatedAt = stampNow();
    p.sync = { state: calendarConnected() ? 'pending' : 'local', at: '' }; // "pending" until the calendar confirms
    E.save();
    return p;
  }

  /* ----- Checking things off ------------------------------------------
     When an item is checked off, it feeds what already exists:
       - ticks the subject's habit (Cyber study, Guitar, Workout, Agency) if not ticked yet
       - adds the actual minutes to the Deep Log field (m_study, m_guitar, m_ai ...)
     Each item remembers exactly what it added (item.applied), so unchecking
     takes back only that - never minutes you typed in the Deep Log yourself. */
  function apply(dk, it) {
    const sub = subjectById(it.subjectId), rec = { field: '', min: 0, habit: '' };
    const min = Math.max(0, Math.round(+it.actual || 0));
    if (sub && sub.minField && min) {
      const log = E.S.logs[dk] || (E.S.logs[dk] = {});
      log[sub.minField] = Math.min(1440, (+log[sub.minField] || 0) + min);
      rec.field = sub.minField; rec.min = min;
    }
    if (sub && sub.habit) {
      const c = E.S.checks[dk] || (E.S.checks[dk] = {});
      if (!c[sub.habit]) { c[sub.habit] = true; rec.habit = sub.habit; }
    }
    it.applied = rec;
  }
  function unapply(dk, it, list) {
    const rec = it.applied; if (!rec) return;
    if (rec.field && E.S.logs[dk]) {
      const log = E.S.logs[dk], v = Math.max(0, (+log[rec.field] || 0) - rec.min);
      if (v) log[rec.field] = v; else delete log[rec.field];
      if (!Object.keys(log).length) delete E.S.logs[dk];
    }
    if (rec.habit) {
      // Another checked-off item for the same habit keeps the tick.
      const other = (list || []).find(x => x !== it && x.done && x.id !== it.id && (subjectById(x.subjectId) || {}).habit === rec.habit);
      if (other) { other.applied = other.applied || { field: '', min: 0, habit: '' }; other.applied.habit = rec.habit; }
      else if (E.S.checks[dk]) { delete E.S.checks[dk][rec.habit]; }
    }
    it.applied = null;
  }
  // Check or uncheck an item, or change its actual minutes. Saves right away.
  function setDone(dk, itemId, done, actual) {
    const p = E.S.plans[dk]; if (!p) return null;
    const it = p.items.find(x => x.id === itemId); if (!it) return null;
    unapply(dk, it, p.items);
    if (actual != null) it.actual = Math.max(0, Math.min(1440, Math.round(+actual || 0)));
    if (it.actual == null) it.actual = it.minutes;
    const titleChange = it.done !== !!done || (it.done && actual != null);
    it.done = !!done;
    if (it.done) apply(dk, it);
    p.updatedAt = stampNow();
    if (titleChange && calendarConnected()) p.sync = { state: 'pending', at: '' };
    E.save();
    if (titleChange) queueSync(dk); // "Done: " on the calendar event
    return it;
  }
  // Planned vs did for one day: planned = the morning plan if there was one, otherwise the latest.
  function dayTotals(dk) {
    const p = E.S.plans[dk]; if (!p) return null;
    const plannedList = (p.morning || p.after || { items: p.items }).items;
    return {
      planned: plannedList.reduce((t, i) => t + (+i.minutes || 0), 0),
      did: p.items.filter(i => i.done).reduce((t, i) => t + (+i.actual || 0), 0),
      items: p.items.length, done: p.items.filter(i => i.done).length,
      dropped: plannedList.filter(m => !p.items.some(i => i.id === m.id)).length
    };
  }

  // Morning before the cutoff (noon). After lights out, you're planning tomorrow.
  function startingDay() {
    const s = settings(), n = nowMin(), today = E.todayKey();
    if (n >= toMin(s.lightsOut)) return { dk: E.key(E.addDays(E.now(), 1)), mode: 'morning' };
    return { dk: today, mode: n < toMin(s.cutoff) ? 'morning' : 'after' };
  }
  function modeFor(dk) {
    const today = E.todayKey();
    if (dk > today) return 'morning';
    if (dk < today) return 'after';
    return nowMin() < toMin(settings().cutoff) ? 'morning' : 'after';
  }

  /* =====================================================================
     2. PLACEMENT  (times are minutes after midnight, in your local time)
     ===================================================================== */
  // Calendar data for a day, filled in by SYNC once the calendar is connected (Phase 3).
  // Shape: { work: { s, e } or null, busy: [{ s, e, label, kind }], loadedAt }
  const CAL = {};

  function anchorsFor(dk) {
    const dow = E.parse(dk).getDay();
    return settings().anchors.filter(a => a.days.indexOf(dow) > -1)
      .map(a => ({ s: toMin(a.start), e: Math.min(toMin(a.end), 24 * 60), label: a.name, kind: 'anchor' }));
  }
  function mergeBlocks(list) {
    const a = list.slice().sort((x, y) => x.s - y.s), out = [];
    a.forEach(b => { const last = out[out.length - 1]; if (last && b.s <= last.e) last.e = Math.max(last.e, b.e); else out.push({ s: b.s, e: b.e }); });
    return out;
  }
  function busyFor(dk) {
    const c = CAL[dk], list = anchorsFor(dk).concat(c ? c.busy : []);
    if (c && c.work) list.push({ s: c.work.s, e: c.work.e, label: 'Work', kind: 'work' });
    return list;
  }
  // Free gaps between dayStart and lights out, not before `from`.
  function freeGaps(dk, from) {
    const s = settings(), start = Math.max(toMin(s.dayStart), from || 0), end = toMin(s.lightsOut), gaps = [];
    let cur = start;
    mergeBlocks(busyFor(dk)).forEach(b => {
      if (b.e <= cur) return;
      if (b.s > cur) gaps.push({ s: cur, e: Math.min(b.s, end) });
      cur = Math.max(cur, b.e);
    });
    if (cur < end) gaps.push({ s: cur, e: end });
    return gaps.filter(g => g.e - g.s >= 5);
  }
  // Where each "When" choice is allowed to go.
  function windowFor(dk, when) {
    const s = settings(), w = CAL[dk] && CAL[dk].work;
    if (when === 'morning') return { s: toMin(s.dayStart), e: w ? w.s : toMin(s.morningEnd) };
    if (when === 'after') return { s: w ? w.e + s.afterGap : toMin(s.morningEnd), e: toMin(s.afterEnd) };
    if (when === 'evening') return { s: toMin(s.eveningStart), e: toMin(s.eveningEnd) };
    return { s: toMin(s.dayStart), e: toMin(s.lightsOut) };
  }
  /* ----- Giving each item a real time -----
     1. Checked-off items keep the time they had.
     2. "Pick a time" items go exactly where you said (and say if they overlap something).
     3. The rest, in the order you tapped them: the earliest free gap in their window that fits the whole block.
     Nothing goes after lights out, and nothing before "now" on today.
     Anything that doesn't fit gets no time and goes on the all-day "Today's list" event. */
  const snap5 = m => Math.ceil(m / 5) * 5;
  const hhmm = m => pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
  const NEXT = { morning: 'after', after: 'evening', evening: 'any', any: null };
  const WLABEL = { morning: 'in the morning', after: 'after work', evening: 'in the evening', any: 'today' };
  function gapsIn(a, b, busy) {
    const g = []; let cur = a;
    mergeBlocks(busy).forEach(x => { if (x.e <= cur || x.s >= b) return; if (x.s > cur) g.push({ s: cur, e: x.s }); cur = Math.max(cur, x.e); });
    if (cur < b) g.push({ s: cur, e: b });
    return g;
  }
  // Returns { itemId: { s, e, rough, why, next } }. s is null when it didn't fit.
  function placeItems(dk, items) {
    const s = settings(), out = {}, taken = [], base = busyFor(dk);
    const from = dk === E.todayKey() ? snap5(nowMin()) : 0, lights = toMin(s.lightsOut), rough = !CAL[dk];
    items.forEach(it => {
      if (!it.done || !it.start) return;
      const a = toMin(it.start), b = it.end ? toMin(it.end) : a + (+it.minutes || 0);
      out[it.id] = { s: a, e: b, fixed: true }; taken.push({ s: a, e: b, label: it.name });
    });
    items.forEach(it => {
      if (out[it.id] || it.done || it.when !== 'time' || !it.time) return;
      const a = toMin(it.time), b = Math.min(a + (+it.minutes || 0), 1439);
      const clash = base.concat(taken).find(x => x.s < b && x.e > a);
      out[it.id] = { s: a, e: b, rough, why: clash ? 'Overlaps ' + (clash.label || 'something') : '' };
      taken.push({ s: a, e: b, label: it.name });
    });
    items.forEach(it => {
      if (out[it.id] || it.done) return;
      const when = WLABEL[it.when] ? it.when : 'any', w = windowFor(dk, when), need = +it.minutes || 0;
      // Picking "Evening" means you chose to use that time, so the anchor that fills it (family time) doesn't block it.
      const busy = (when === 'evening' ? base.filter(x => !(x.kind === 'anchor' && x.s >= w.s && x.e <= w.e)) : base).concat(taken);
      const a = Math.max(w.s, from), b = Math.min(w.e, lights);
      const g = a < b ? gapsIn(a, b, busy).map(x => ({ s: snap5(x.s), e: x.e })).find(x => x.e - x.s >= need) : null;
      if (g) { out[it.id] = { s: g.s, e: g.s + need, rough }; taken.push({ s: g.s, e: g.s + need, label: it.name }); }
      else out[it.id] = { s: null, why: (a >= b ? 'No time left ' : 'Does not fit ') + WLABEL[when], next: NEXT[when] };
    });
    return out;
  }
  // Writes the times onto the items (start/end as "HH:MM", or blank for the all-day list).
  function applyPlacement(dk, items) {
    const pl = placeItems(dk, items);
    items.forEach(it => {
      const r = pl[it.id]; if (!r || r.fixed) return;
      it.start = r.s == null ? '' : hhmm(r.s);
      it.end = r.s == null ? '' : hhmm(r.e);
      it.rough = !!(r.s != null && r.rough);
    });
    return pl;
  }

  // How many free minutes are still ahead on that day.
  function freeLeft(dk) {
    const today = E.todayKey();
    if (dk < today) return 0;
    return freeGaps(dk, dk === today ? nowMin() : 0).reduce((t, g) => t + g.e - g.s, 0);
  }

  /* =====================================================================
     3. SYNC  (Google Calendar through your Apps Script)
     Phase 3: read a day. Phase 4 adds writing the plan.
     Uses the same web address and secret word as the Sheet backup (Goals page).
     ===================================================================== */
  const CACHE_KEY = 'ej.dashboard.calcache'; // last calendar read per day, so it still shows offline
  const CALSTATE = {};                        // dk -> { state: 'off' | 'loading' | 'ok' | 'err', msg, t }
  const conf = () => { const st = E.S.settings || {}; return { url: String(st.syncUrl || '').trim(), token: st.syncToken || '' }; };
  function calendarConnected() { return !!conf().url; }

  // Ask the script which version it is (no secret needed). An old script would treat a calendar
  // request as a backup, so calendar requests only go to version 4 or newer.
  let scriptChecked = '', scriptVersion = 0;
  async function checkScript() {
    const url = conf().url;
    if (scriptChecked === url) return scriptVersion;
    try {
      const c = JSON.parse(sessionStorage.getItem('ej.scriptV') || 'null');
      if (c && c.url === url && c.v >= 4) { scriptChecked = url; scriptVersion = c.v; return scriptVersion; }
    } catch (e) { /* private mode */ }
    let j = null;
    try {
      const r = await fetch(url + (url.indexOf('?') > -1 ? '&' : '?') + 'action=version');
      j = JSON.parse(await r.text());
    } catch (e) { throw new Error(e instanceof TypeError ? 'No connection, or the backup link is wrong' : 'The backup link did not answer like the script'); }
    if (!j || !(j.version >= 4)) throw new Error('Your Apps Script needs the latest update (see SETUP-CALENDAR.md)');
    scriptChecked = url; scriptVersion = j.version;
    try { sessionStorage.setItem('ej.scriptV', JSON.stringify({ url, v: j.version })); } catch (e) { /* fine */ }
    return scriptVersion;
  }

  // One request to the script. A text/plain body avoids the browser's extra CORS check (same as the backup).
  async function api(action, extra, waitMs) {
    const c = conf(); if (!c.url) throw new Error('No backup link yet');
    const v = await checkScript();
    if ((action === 'suggest' && v < 5) || (action === 'listen' && (v < 7 || ((extra || {}).kind === 'dump' && v < 8)))) throw new Error('Your Apps Script needs the latest update (see SETUP-CALENDAR.md)');
    const ctl = window.AbortController ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), waitMs || 20000) : 0;
    try {
      const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ token: c.token, action }, extra || {})), signal: ctl ? ctl.signal : undefined });
      let j; try { j = JSON.parse(await r.text()); } catch (e) { throw new Error('The script sent back something unexpected'); }
      if (!j.ok) throw new Error(j.error === 'bad secret' ? 'Secret word does not match the script' : (j.error || 'Script error'));
      return j;
    } catch (e) {
      if (e.name === 'AbortError') throw new Error('The calendar took too long to answer');
      if (e instanceof TypeError) throw new Error('No connection');
      throw e;
    } finally { clearTimeout(timer); }
  }

  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; } }
  function writeCache(dk, raw) {
    const c = readCache(); c[dk] = raw;
    Object.keys(c).sort().slice(0, -21).forEach(k => { delete c[k]; }); // keep about three weeks
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(c)); } catch (e) { /* cache only */ }
  }
  // Turn the script's answer into CAL[dk]. Drive time is added here so it follows your Goals settings.
  function setCal(dk, raw) {
    const s = settings(), w = raw.work;
    CAL[dk] = {
      work: w ? { s: Math.max(0, w.s - (+s.driveBefore || 0)), e: Math.min(1440, w.e + (+s.driveAfter || 0)), jobS: w.s, jobE: w.e, jobs: w.jobs } : null,
      workAllDay: raw.workAllDay || 0,
      busy: (raw.busy || []).map(b => ({ s: b.s, e: b.e, label: b.label, kind: 'event' })),
      allDay: raw.allDay || [],
      loadedAt: raw.loadedAt || ''
    };
  }
  (function () { const c = readCache(); Object.keys(c).forEach(dk => { try { setCal(dk, c[dk]); } catch (e) { /* skip bad entry */ } }); })();

  // Load one day from the calendar. Fresh reads are reused for 10 minutes unless `force`.
  async function loadDay(dk, force) {
    if (!calendarConnected()) { CALSTATE[dk] = { state: 'off' }; return CALSTATE[dk]; }
    const st = CALSTATE[dk];
    if (!force && st && (st.state === 'loading' || (st.state === 'ok' && Date.now() - st.t < 10 * 60e3))) return st;
    CALSTATE[dk] = { state: 'loading', t: Date.now() };
    try {
      const raw = await api('getDay', { date: dk });
      setCal(dk, raw); writeCache(dk, raw);
      CALSTATE[dk] = { state: 'ok', t: Date.now() };
    } catch (e) {
      CALSTATE[dk] = { state: 'err', msg: e.message, t: Date.now() };
    }
    return CALSTATE[dk];
  }

  /* ----- Writing the plan to the calendar -----
     The phone copy is always saved first. Then the whole day's list goes to the script, which makes
     the calendar match it: it updates the app's own events, creates missing ones and deletes leftovers.
     It only ever touches events it tagged itself, so saving twice can never make duplicates.
     If it fails, the plan stays "failed" and is sent again later (opening the app, coming back online). */
  const queue = {}, timers = {};
  function syncDay(dk) {
    queue[dk] = (queue[dk] || Promise.resolve()).then(() => doSync(dk));
    return queue[dk];
  }
  async function doSync(dk) {
    const p = E.S.plans[dk];
    if (!p) return null;
    if (!calendarConnected()) { p.sync = { state: 'local', at: '' }; return p.sync; }
    const items = p.items.map(it => ({ id: it.id, name: it.name, minutes: +it.minutes || 0, actual: it.done ? (+it.actual || 0) : null,
      start: it.start || '', end: it.end || '', done: !!it.done }));
    let result;
    try {
      const r = await api('syncPlan', { date: dk, items, label: p.after ? 'After-work update' : 'Morning plan' });
      result = { state: 'synced', at: stampNow(), n: r.events };
    } catch (e) {
      result = { state: 'failed', at: stampNow(), msg: e.message };
    }
    const now = E.S.plans[dk];
    if (now) { now.sync = result; E.save(); }
    document.dispatchEvent(new CustomEvent('ej:sync', { detail: { dk, sync: result } }));
    return result;
  }
  // Wait a moment so several taps in a row become one calendar update.
  function queueSync(dk) {
    if (!calendarConnected()) return;
    clearTimeout(timers[dk]);
    timers[dk] = setTimeout(() => syncDay(dk), 1500);
  }
  // Send anything that didn't make it (recent days only).
  let retrying = false;
  async function retryPending() {
    if (retrying || !calendarConnected() || (navigator.onLine === false)) return;
    retrying = true;
    try {
      const today = E.todayKey(), oldest = E.key(E.addDays(E.parse(today), -2));
      const due = Object.keys(E.S.plans).filter(dk => {
        const st = (E.S.plans[dk].sync || {}).state;
        return dk >= oldest && (st === 'pending' || st === 'failed' || (st === 'local' && dk >= today));
      }).sort();
      for (const dk of due) await syncDay(dk);
    } finally { retrying = false; }
  }
  window.addEventListener('online', () => retryPending());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) retryPending(); });
  setTimeout(retryPending, 1500);

  /* =====================================================================
     4. SUGGEST  ("Suggest my day")
     Asks Claude through your script. The answer is checked again here against the calendar
     this phone knows about. If the AI can't help (no signal, no key, daily limit, junk answer),
     a simple built-in suggestion is used instead, so the box never just breaks.
     ===================================================================== */
  const RANK = { behind: 0, little: 1, on: 2, none: 3 };
  function suggestPayload(dk, mode, draft) {
    const s = settings(), G = E.Goals, last7 = {};
    for (let i = 1; i <= 7; i++) {
      const k = E.key(E.addDays(E.parse(dk), -i)), log = E.S.logs[k] || {}, m = {};
      Object.keys(log).forEach(f => { if (f.indexOf('m_') === 0 && +log[f]) m[f.slice(2)] = +log[f]; });
      if (Object.keys(m).length) last7[k] = m;
    }
    return {
      date: dk, mode, now: dk === E.todayKey() ? nowMin() : 0,
      settings: { dayStart: s.dayStart, lightsOut: s.lightsOut, driveBefore: s.driveBefore, driveAfter: s.driveAfter },
      anchors: anchorsFor(dk).map(a => ({ name: a.label, start: hhmm(a.s), end: hhmm(Math.min(a.e, 1439)) })),
      subjects: E.S.subjects.filter(x => !x.hidden || draft.some(i => i.subjectId === x.id)).map(x => ({ id: x.id, name: x.name, minutes: x.minutes })),
      goals: G ? G.active().map(g => {
        const p = G.pace(g, dk);
        return { name: g.name, subjectIds: g.subjects, status: p.statusText || '', aimMinutesToday: p.aim, floorMinutes: +g.floor || 0,
          catchUp: p.catchUp, reason: p.reason, priority: g.priority, payingJobFirst: !!g.payingFirst,
          scheduledToday: g.type === 'days' ? p.aim > 0 : null, why: g.why || '' };
      }) : [],
      picks: draft.filter(i => !i.done).map(i => ({ subjectId: i.subjectId, name: i.name, minutes: i.minutes, when: i.when, time: i.time })),
      ideas: openIdeas().slice(0, 20).map(i => ({ kind: i.kind, text: i.text })),
      last7
    };
  }
  // Ideas for later (Planner): workout and AI build ideas get named on matching blocks; others are offered when there's room.
  const openIdeas = () => (E.S.ideas || []).filter(i => !i.used);
  function addIdeas(dk, out) {
    const ideas = openIdeas(); if (!ideas.length) return out;
    const pick = kind => ideas.find(i => i.kind === kind);
    out.blocks.forEach(b => {
      const i = b.subjectId === 'workout' ? pick('workout') : b.subjectId === 'ai' ? pick('ai') : null;
      if (i && !/idea:/i.test(b.why || '')) b.why = 'Idea: ' + i.text;
    });
    const spare = freeLeft(dk) - out.blocks.reduce((t, b) => t + b.minutes, 0), other = pick('idea') || pick('video');
    if (spare >= 30 && other) out.warnings.push('Room for one of your ideas: "' + other.text + '"');
    return out;
  }
  // Keep only blocks that are real subjects and fit what this phone knows is busy.
  function recheck(dk, blocks) {
    const busy = busyFor(dk), lights = toMin(settings().lightsOut), from = dk === E.todayKey() ? nowMin() : 0, kept = [];
    (blocks || []).forEach(b => {
      const sub = subjectById(b.subjectId), a = toMin(b.start), e = toMin(b.end);
      if (!sub || !(e > a) || a < from - 5 || e > lights) return;
      if (busy.concat(kept).some(x => x.s < e && x.e > a)) return;
      kept.push({ s: a, e, subjectId: sub.id, name: sub.name, minutes: e - a, start: b.start, end: b.end, goal: b.goal || '', why: b.why || '' });
    });
    return kept.sort((x, y) => x.s - y.s);
  }
  // Built-in suggestion: your picks if you have any, otherwise goals (behind first, then priority),
  // shrunk toward their floors on a busy day, then placed with the normal placement rules.
  function builtIn(dk, draft) {
    const G = E.Goals, picks = draft.filter(i => !i.done);
    let list;
    if (picks.length) {
      list = picks.map(i => ({ id: i.id, subjectId: i.subjectId, name: i.name, minutes: +i.minutes || 30, when: i.when, time: i.time, floor: 15, why: 'Your pick' }));
      list.sort((a, b) => (a.subjectId === 'pw' ? -1 : 0) - (b.subjectId === 'pw' ? -1 : 0)); // a paying job goes first
    } else {
      list = (G ? G.active() : []).map(g => ({ g, p: G.pace(g, dk) })).filter(x => x.p.aim > 0)
        .sort((a, b) => (RANK[a.p.status] - RANK[b.p.status]) || (a.g.priority - b.g.priority))
        .map((x, i) => {
          const sub = subjectById(x.g.subjects[0]); if (!sub || sub.hidden) return null;
          return { id: 'sg' + i, subjectId: sub.id, name: sub.name, minutes: goalMinutes(sub, dk) || x.p.aim, when: 'any', time: '',
            floor: +x.g.floor || 15, goal: x.g.name, why: x.p.reason || x.p.statusText };
        }).filter(Boolean);
    }
    const warnings = [];
    let free = freeLeft(dk), total = list.reduce((t, i) => t + i.minutes, 0);
    for (let i = list.length - 1; i >= 0 && total > free; i--) { const cut = Math.min(list[i].minutes - list[i].floor, total - free); if (cut > 0) { list[i].minutes -= cut; total -= cut; } }
    if (total > free && list.length) warnings.push('A full day: even short versions may not all fit.');
    const pl = placeItems(dk, list.map(i => Object.assign({ done: false }, i)));
    const blocks = [];
    list.forEach(i => {
      const r = pl[i.id];
      if (r && r.s != null) blocks.push({ subjectId: i.subjectId, name: i.name, minutes: r.e - r.s, start: hhmm(r.s), end: hhmm(r.e), goal: i.goal || '', why: i.why || '' });
      else warnings.push(i.name + ' did not fit today.');
    });
    blocks.sort((a, b) => toMin(a.start) - toMin(b.start));
    const mins = blocks.reduce((t, b) => t + b.minutes, 0);
    return addIdeas(dk, { source: 'built-in', summary: blocks.length ? blocks.length + ' block' + (blocks.length > 1 ? 's' : '') + ', ' + dur(mins) + ' in the free time you have.' : 'No free time left for goal work today. Rest counts too.',
      blocks, warnings });
  }
  // Ask Claude; fall back to the built-in suggestion on any problem.
  async function suggestDay(dk, mode, draft) {
    if (calendarConnected()) {
      try {
        const r = await api('suggest', suggestPayload(dk, mode, draft), 45000);
        const blocks = recheck(dk, r.blocks), warnings = (r.warnings || []).slice();
        if (blocks.length < r.blocks.length) warnings.push('Removed ' + (r.blocks.length - blocks.length) + ' block(s) that clashed with your calendar here.');
        if (blocks.length) return addIdeas(dk, { source: 'ai', summary: r.summary, blocks, warnings, left: r.left });
        const b = builtIn(dk, draft); b.why = 'The AI answer did not fit your calendar'; return b;
      } catch (e) {
        const b = builtIn(dk, draft); b.why = e.message; return b;
      }
    }
    const b = builtIn(dk, draft); b.why = 'Add your backup link on Goals to use the AI'; return b;
  }

  // Shared with other pages (Today, Weekly Review) and with later phases.
  window.EJPlan = { suggestDay, builtIn, recheck, CAL, CALSTATE, loadDay, calendarConnected, freeGaps, busyFor, windowFor, freeLeft, savePlan, setDone, dayTotals,
    startingDay, modeFor, toMin, clock, dur, colorOf, subjectById, WHENS, placeItems, applyPlacement, syncDay, retryPending, api, makeItem,
    _setCal: setCal };

  /* =====================================================================
     5. UI  (only runs on the Plan page)
     ===================================================================== */
  if (!document.getElementById('cards')) return;
  const $ = id => document.getElementById(id);
  // plan.html?d=YYYY-MM-DD opens that day (the Planner's week links here); otherwise the usual starting day.
  const qd = new URLSearchParams(location.search).get('d') || '';
  const start = /^\d{4}-\d{2}-\d{2}$/.test(qd) && !isNaN(E.parse(qd)) ? { dk: qd, mode: modeFor(qd) } : startingDay();
  const ui = { dk: start.dk, mode: start.mode, draft: [], dirty: false };

  function loadDraft() {
    const p = E.S.plans[ui.dk];
    ui.draft = p ? clone(p.items) : [];
    ui.dirty = false;
  }
  function changed() { ui.dirty = true; setStatus('Not saved yet', ''); draw(); }
  function setStatus(t, cls) { const el = $('status'); el.textContent = t; el.className = 'status ' + (cls || ''); }
  // Status line for a saved day: phone first, then the calendar.
  function syncStatus(p) {
    const el = $('status'), st = (p && p.sync) || {};
    const saved = 'Saved on this phone ✓';
    if (st.state === 'synced') { el.innerHTML = saved + ' · Calendar updated ✓'; el.className = 'status ok'; }
    else if (st.state === 'pending') { el.innerHTML = saved + ' · Updating calendar…'; el.className = 'status'; }
    else if (st.state === 'failed') { el.innerHTML = saved + ' · Calendar not synced (' + E.esc(st.msg || 'error') + ') <button class="chip small" id="syncRetry">Retry</button>'; el.className = 'status err'; }
    else { el.innerHTML = saved; el.className = 'status ok'; }
  }

  function drawHeader() {
    const d = E.parse(ui.dk), today = E.todayKey();
    const rel = ui.dk === today ? 'Today' : ui.dk === E.key(E.addDays(E.now(), 1)) ? 'Tomorrow' : ui.dk === E.key(E.addDays(E.now(), -1)) ? 'Yesterday' : '';
    $('dateLine').textContent = (rel ? rel + ' · ' : '') + E.long(d);
    $('title').textContent = ui.mode === 'morning' ? 'Morning plan' : 'After-work update';
    document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', b.dataset.mode === ui.mode));
    $('todayLink').textContent = ui.dk === today ? '' : 'Back to today';
    const p = E.S.plans[ui.dk];
    let hint = '';
    if (ui.mode === 'after') {
      if (p && p.morning && !p.after) hint = 'Your morning picks are loaded. Adjust, add or drop things, then Save.';
      else if (!p || !p.items.length) hint = 'No morning plan today. That is fine, start here.';
    } else if (!ui.draft.length) hint = 'Tap what you will work on. Tap again to remove it.';
    $('modeHint').textContent = hint;
    $('modeHint').style.display = hint ? '' : 'none';
  }

  function drawCalendar() {
    const A = 5 * 60, B = 23 * 60, pos = m => Math.max(0, Math.min(100, (m - A) / (B - A) * 100));
    const blocks = busyFor(ui.dk).map(b => '<i class="' + (b.kind === 'work' ? 'work' : b.kind === 'event' ? 'ev' : '') + '" title="' + E.esc(b.label) + '" style="left:' + pos(b.s) + '%;width:' + (pos(b.e) - pos(b.s)) + '%"></i>');
    if (ui.dk === E.todayKey()) blocks.push('<i class="now" style="left:' + pos(nowMin()) + '%"></i>');
    $('strip').innerHTML = blocks.join('');
    const today = E.todayKey(), gaps = freeGaps(ui.dk, ui.dk === today ? nowMin() : 0);
    const list = gaps.slice(0, 4).map(g => clock(g.s) + '–' + clock(g.e)).join(', ');
    $('gaps').innerHTML = ui.dk < today ? 'This day is over.' : gaps.length ? '<span class="dim">Free:</span> ' + list + (gaps.length > 4 ? ' …' : '') : 'No free time left.';
    $('calTitle').textContent = ui.dk === today ? 'Today on your calendar' : 'On your calendar';
    const c = CAL[ui.dk], st = CALSTATE[ui.dk] || { state: calendarConnected() ? 'loading' : 'off' };
    const at = () => clock(toMin(String(c.loadedAt).slice(11)));
    let note = '';
    if (st.state === 'off') note = 'Anchors only · add your backup link on Goals to see work';
    else if (st.state === 'loading') note = c ? 'Updating…' : 'Loading your calendar…';
    else if (st.state === 'err') note = 'Could not load your calendar: ' + E.esc(st.msg) + '. ' + (c && c.loadedAt ? 'Showing what it said at ' + at() + '.' : 'Showing anchors only.') +
      ' <button class="chip small" id="calRetry">Try again</button>';
    else if (c && c.loadedAt) note = 'Updated ' + at();
    $('calNote').innerHTML = note;
    // What's on it, in words.
    const lines = [];
    if (c) {
      if (c.work) lines.push('<b>Work</b> ' + clock(c.work.s) + '–' + clock(c.work.e) + ' <span class="dim">(' + c.work.jobs + ' job' + (c.work.jobs === 1 ? '' : 's') + ' ' + clock(c.work.jobS) + '–' + clock(c.work.jobE) + ', plus drive time)</span>');
      else if (c.workAllDay) lines.push('<b>Work</b> <span class="dim">is on the calendar with no times, so it is not blocked</span>');
      else lines.push('<span class="dim">No work on the job calendar</span>');
      c.busy.forEach(b => lines.push(E.esc(b.label) + ' <span class="dim">' + clock(b.s) + '–' + clock(b.e) + '</span>'));
      if (c.allDay.length) lines.push('<span class="dim">All day:</span> ' + c.allDay.map(E.esc).join(', '));
    }
    $('calList').innerHTML = lines.map(l => '<div>' + l + '</div>').join('');
    $('calList').style.display = lines.length ? '' : 'none';
  }

  // Load the shown day's calendar, then redraw the parts that depend on it.
  function refreshCal(force) {
    const dk = ui.dk;
    const p = loadDay(dk, force);
    drawCalendar();
    p.then(st => {
      // Times saved while the calendar couldn't be checked get fixed once it can.
      const plan = E.S.plans[dk];
      if (st && st.state === 'ok' && plan && dk >= E.todayKey() && plan.items.some(i => i.rough && !i.done) && !(ui.dk === dk && ui.dirty)) {
        applyPlacement(dk, plan.items); plan.sync = { state: 'pending', at: '' }; E.save();
        if (ui.dk === dk) loadDraft();
        syncDay(dk);
      }
      if (ui.dk === dk) draw();
    });
  }

  // "On your calendar 4:10–4:55 PM", or why it didn't fit with a one-tap fix.
  function placeHtml(it, r) {
    if (!r) return '';
    if (r.s == null) {
      return '<div class="place warn">' + E.esc(r.why) + '. ' + (r.next ? '<button class="chip small" data-act="when" data-v="' + r.next + '">Try ' + (WHENS.find(w => w[0] === r.next) || ['', ''])[1].toLowerCase() + '</button>'
        : 'It goes on the all-day list.') + '</div>';
    }
    return '<div class="place' + (r.why ? ' warn' : '') + '">On your calendar <b>' + clock(r.s) + '–' + clock(r.e) + '</b>' +
      (r.rough ? ' <span class="dim">(rough, calendar not checked)</span>' : '') + (r.why ? ' · ' + E.esc(r.why) : '') + '</div>';
  }

  function pickersHtml(it) {
    const custom = DURATIONS.indexOf(it.minutes) < 0;
    let h = '<label>How long</label><div class="chips">' +
      DURATIONS.map(m => '<button class="chip' + (it.minutes === m ? ' on' : '') + '" data-act="min" data-v="' + m + '">' + m + '</button>').join('') +
      '<button class="chip' + (custom ? ' on' : '') + '" data-act="custom">' + (custom ? 'Custom ' + it.minutes : 'Custom') + '</button></div>';
    h += '<label>When</label><div class="chips">' + WHENS.map(w => {
      const on = it.when === w[0], txt = w[0] === 'time' && on && it.time ? clock(toMin(it.time)) : w[1];
      return '<button class="chip' + (on ? ' on' : '') + '" data-act="' + (w[0] === 'time' ? 'time' : 'when') + '" data-v="' + w[0] + '">' + txt + '</button>';
    }).join('') + '</div>';
    if (it.when === 'evening') h += '<p class="dim" style="font-size:12px;margin:10px 2px 0">Heads up: evening overlaps family time (8:30–10:00 PM).</p>';
    if (ui.place) h += placeHtml(it, ui.place[it.id]);
    return h;
  }

  // "Behind · aim 45m" from the goal, or just the default length.
  function paceText(sub) {
    const h = sub && E.Goals && E.Goals.hint(sub.id, ui.dk);
    if (!h) return dur(sub ? sub.minutes : 30);
    const cls = h.pace.status === 'behind' ? ' style="color:var(--bad)"' : h.pace.status === 'on' ? ' style="color:var(--teal)"' : '';
    return '<span' + cls + '>' + E.esc(h.text) + '</span>';
  }

  function cardHtml(sub, it) {
    const color = colorOf(sub), name = it ? it.name : sub.name;
    const meta = it ? (ui.mode === 'after' ? '<span class="badge' + (it.done ? ' ok' : '') + '">' + (it.done ? 'Done' : 'Not done') + '</span>'
      : '<span class="meta">' + dur(it.minutes) + '</span>') : '<span class="meta">' + paceText(sub) + '</span>';
    return '<div class="subj' + (it ? ' on' : '') + (sub ? '' : ' oneoff') + '" style="--c:' + color + '"' + (it ? ' data-item="' + it.id + '"' : '') + '>' +
      '<button class="subj-head" data-act="toggle"' + (sub ? ' data-sub="' + sub.id + '"' : '') + ' aria-pressed="' + (it ? 'true' : 'false') + '">' +
      '<span class="nm"><span class="sw"></span>' + E.esc(name) + '</span>' + meta + '</button>' +
      (it ? '<div class="pick">' + pickersHtml(it) + '</div>' : '') + '</div>';
  }

  function drawCards() {
    const shown = new Set();
    // Live preview of the times Save will use (past days just show the times they had).
    if (ui.dk >= E.todayKey()) ui.place = placeItems(ui.dk, ui.draft);
    else { ui.place = {}; ui.draft.forEach(it => { if (it.start) ui.place[it.id] = { s: toMin(it.start), e: toMin(it.end || it.start) }; }); }
    let h = '';
    E.S.subjects.forEach(sub => {
      const it = ui.draft.find(x => x.subjectId === sub.id);
      if (sub.hidden && !it) return;
      shown.add(sub.id);
      h += cardHtml(sub, it);
    });
    // One-off items ("just today") and items whose subject was deleted.
    ui.draft.filter(x => !x.subjectId || !shown.has(x.subjectId)).forEach(it => { h += cardHtml(null, it); });
    h += '<button class="addcard" id="quickAdd" aria-label="Quick add">+</button>';
    $('cards').innerHTML = h;
  }

  function drawTotals() {
    const planned = ui.draft.filter(i => !i.done).reduce((t, i) => t + (+i.minutes || 0), 0);
    const free = freeLeft(ui.dk), over = planned - free;
    let txt = '<span>Planned <b>' + dur(planned) + '</b>' + (ui.draft.length ? ' · ' + ui.draft.length + ' item' + (ui.draft.length > 1 ? 's' : '') : '') + '</span>';
    if (ui.dk < E.todayKey()) txt += '<span>Past day</span>';
    else if (over > 0 && planned) txt += '<span class="over">About ' + dur(over) + ' more than fits</span>';
    else txt += '<span>Free <b>' + dur(free) + '</b> left</span>';
    $('totals').innerHTML = txt;
    $('save').textContent = ui.mode === 'morning' ? 'Save morning plan' : 'Save update';
  }

  function draw() { drawHeader(); drawCalendar(); drawCards(); drawTotals(); }

  /* ----- dialogs ----- */
  function customMinutes(it) {
    let v = it.minutes;
    return E.dialog({
      title: 'How many minutes?',
      html: '<div class="row" style="justify-content:center;gap:14px">' +
        '<button class="iconbtn" data-d="-5" aria-label="5 less">−</button>' +
        '<input type="number" id="cm" inputmode="numeric" min="5" max="600" step="5" value="' + v + '" style="max-width:120px;text-align:center;font-size:22px">' +
        '<button class="iconbtn" data-d="5" aria-label="5 more">+</button></div>',
      focus: false,
      onOpen: box => box.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { const i = box.querySelector('#cm'); i.value = Math.max(5, Math.min(600, (+i.value || 0) + +b.dataset.d)); }),
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Set', value: box => Math.max(5, Math.min(600, Math.round(+box.querySelector('#cm').value || 0))) || undefined }]
    });
  }
  function pickTime(it) {
    const guess = it.time || (ui.mode === 'morning' ? '06:30' : '18:00');
    return E.dialog({
      title: 'Start time for ' + it.name,
      html: '<input type="time" id="pt" value="' + guess + '" step="300">',
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Set', value: box => box.querySelector('#pt').value || undefined }]
    });
  }
  function quickAdd() {
    let keep = 'today';
    return E.dialog({
      title: 'Add something',
      html: '<div class="field"><label for="qa">What is it?</label><input type="text" id="qa" maxlength="60" placeholder="Call Mr. Bubbles" autocomplete="off"></div>' +
        '<div class="seg" id="qaKeep"><button data-k="today" class="on">Just today</button><button data-k="subject">Save as a subject</button></div>',
      onOpen: (box, close) => {
        box.querySelectorAll('#qaKeep button').forEach(b => b.onclick = () => { keep = b.dataset.k; box.querySelectorAll('#qaKeep button').forEach(x => x.classList.toggle('on', x === b)); });
        box.querySelector('#qa').addEventListener('keydown', e => { if (e.key === 'Enter') { const n = e.target.value.trim(); if (n) close({ name: n, keep }); } });
      },
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Add', value: box => { const n = box.querySelector('#qa').value.trim(); return n ? { name: n, keep } : undefined; } }]
    });
  }

  function editSubjects() {
    const work = clone(E.S.subjects);
    const render = box => {
      const c = box.querySelector('#subRows');
      c.innerHTML = work.map((s, i) =>
        '<div class="row-edit" data-i="' + i + '">' +
        '<div><input type="text" data-f="name" maxlength="40" value="' + E.esc(s.name) + '" aria-label="Name">' +
        '<div class="row" style="margin-top:10px;flex-wrap:wrap;gap:10px">' +
        '<select data-f="minutes" style="width:auto;padding:10px 14px" aria-label="Default minutes">' +
        DURATIONS.concat(DURATIONS.indexOf(s.minutes) < 0 ? [s.minutes] : []).sort((a, b) => a - b).map(m => '<option value="' + m + '"' + (m === s.minutes ? ' selected' : '') + '>' + m + ' min</option>').join('') + '</select>' +
        '<div class="colors">' + Object.keys(E.COLORS).map(k => '<button data-color="' + k + '" class="' + (s.color === k ? 'on' : '') + '" style="background:' + E.COLORS[k] + '" aria-label="' + k + '"></button>').join('') + '</div>' +
        '<button class="chip small' + (s.hidden ? '' : ' on') + '" data-hide>' + (s.hidden ? 'Hidden' : 'Shown') + '</button></div></div>' +
        '<div class="stack" style="gap:6px"><button class="iconbtn" data-move="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="Move up">↑</button>' +
        '<button class="iconbtn" data-move="1"' + (i === work.length - 1 ? ' disabled' : '') + ' aria-label="Move down">↓</button></div></div>').join('');
      c.querySelectorAll('.row-edit').forEach(row => {
        const s = work[+row.dataset.i];
        row.querySelector('[data-f=name]').oninput = e => { s.name = e.target.value; };
        row.querySelector('[data-f=minutes]').onchange = e => { s.minutes = +e.target.value; };
        row.querySelectorAll('[data-color]').forEach(b => b.onclick = () => { s.color = b.dataset.color; render(box); });
        row.querySelector('[data-hide]').onclick = () => { s.hidden = !s.hidden; render(box); };
        row.querySelectorAll('[data-move]').forEach(b => b.onclick = () => {
          const i = +row.dataset.i, j = i + +b.dataset.move; if (j < 0 || j >= work.length) return;
          const t = work[i]; work[i] = work[j]; work[j] = t; render(box);
        });
      });
    };
    return E.dialog({
      title: 'Edit subjects',
      html: '<p class="dim" style="margin-top:-6px;font-size:13px">Rename, set default minutes and color, hide, or reorder. Hidden subjects keep their history.</p>' +
        '<div id="subRows"></div><button class="btn ghost" id="addSub" style="width:100%;margin-top:14px;min-height:48px">+ Add subject</button>',
      focus: false,
      onOpen: box => {
        render(box);
        box.querySelector('#addSub').onclick = () => { work.push({ id: 's' + uid(), name: 'New subject', minutes: 30, color: 'teal', hidden: false, habit: '', minField: '' }); render(box); };
      },
      buttons: [{ label: 'Cancel', value: null, ghost: true }, { label: 'Save', value: () => work }]
    }).then(res => {
      if (!res) return;
      res.forEach(s => { s.name = s.name.trim() || 'Untitled'; });
      E.S.subjects = res;
      // Keep names on today's unsaved picks in step with renamed subjects.
      ui.draft.forEach(it => { const s = res.find(x => x.id === it.subjectId); if (s) it.name = s.name; });
      E.save();
      draw();
    });
  }

  /* ----- Suggest my day ----- */
  let suggestion = null;
  function drawSuggest(state) {
    const box = $('suggestBox');
    if (state === 'loading') { box.innerHTML = '<div class="card sug"><b>Thinking about your day…</b><div class="dim" style="font-size:13px;margin-top:4px">Checking your goals, pace and calendar.</div></div>'; return; }
    if (!suggestion) { box.innerHTML = ''; return; }
    const g = suggestion;
    box.innerHTML = '<div class="card sug"><div class="row between" style="gap:8px;flex-wrap:wrap"><b>Suggested day</b><span class="badge' + (g.source === 'ai' ? ' ok' : '') + '">' + (g.source === 'ai' ? 'Claude' : 'Built-in') + '</span></div>' +
      '<p style="margin:8px 0 12px">' + E.esc(g.summary) + '</p>' +
      (g.blocks.length ? '<div class="sug-list">' + g.blocks.map(b => '<div class="sug-row" style="--c:' + colorOf(subjectById(b.subjectId)) + '"><span class="t">' + clock(toMin(b.start)) + '</span>' +
        '<span><b><span class="sw"></span>' + E.esc(b.name) + '</b> ' + dur(b.minutes) + (b.why ? '<br><span class="dim">' + E.esc(b.why) + '</span>' : '') + '</span></div>').join('') + '</div>' : '') +
      (g.warnings.length ? '<div class="sug-warn">' + g.warnings.map(w => '<div>' + E.esc(w) + '</div>').join('') + '</div>' : '') +
      '<div class="dim" style="font-size:12px;margin:10px 0 14px">' + (g.source === 'ai' ? (g.left != null ? g.left + ' AI suggestion' + (g.left === 1 ? '' : 's') + ' left today.' : '') : 'AI not used: ' + E.esc(g.why || '') + '.') + '</div>' +
      '<div class="dlg-btns">' + (g.blocks.length ? '<button class="btn" data-sug="use">Use this</button><button class="btn ghost" data-sug="adjust">Adjust</button>' : '') +
      '<button class="btn ghost" data-sug="dismiss">Dismiss</button></div></div>';
  }
  // Turn the suggestion into checklist items (checked-off items stay as they are).
  function takeSuggestion() {
    const keep = ui.draft.filter(i => i.done);
    suggestion.blocks.forEach(b => {
      const it = makeItem(subjectById(b.subjectId), b.name, ui.dk);
      it.minutes = b.minutes; it.when = 'time'; it.time = b.start;
      keep.push(it);
    });
    ui.draft = keep;
    suggestion = null; drawSuggest();
  }
  $('suggest').onclick = async () => {
    const dk = ui.dk, btn = $('suggest');
    btn.disabled = true; drawSuggest('loading');
    try { suggestion = await suggestDay(dk, ui.mode, ui.draft); }
    finally { btn.disabled = false; }
    if (ui.dk !== dk) { suggestion = null; return drawSuggest(); }
    drawSuggest();
  };
  $('suggestBox').addEventListener('click', e => {
    const b = e.target.closest('[data-sug]'); if (!b) return;
    if (b.dataset.sug === 'dismiss') { suggestion = null; return drawSuggest(); }
    takeSuggestion();
    if (b.dataset.sug === 'use') { changed(); $('save').click(); }
    else { changed(); setStatus('Loaded the suggestion. Change anything, then Save.', ''); $('cards').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });

  /* ----- Talk my plan (talk.js reads it; nothing changes until "Put on my plan", then you Save) ----- */
  let heard = null;
  const whenText = it => it.when === 'time' && it.time ? clock(toMin(it.time)) : (WHENS.find(w => w[0] === it.when) || ['', 'Anytime'])[1];
  function drawHeard() {
    const out = $('talkPlan') && $('talkPlan').querySelector('.talk-out'); if (!out) return;
    if (!heard) { out.innerHTML = ''; return; }
    const dk = heard.dk, items = heard.items;
    out.innerHTML = '<div class="rev"><div class="rev-box"><b>' + (items.length ? 'Plan for ' + (dk === E.todayKey() ? 'today' : E.long(E.parse(dk))) + '?' : 'I didn\'t catch any plans in that.') + '</b>' +
      (items.length ? '<div class="dim" style="font-size:12px;margin:2px 0 10px">Untick anything that\'s wrong. You can change minutes and times on the cards after.</div>' +
        items.map((it, i) => '<label class="rev-row"><input type="checkbox" checked data-pi="' + i + '"><span class="rev-main"><b><span class="sw" style="background:' + colorOf(subjectById(it.subjectId)) + '"></span>' + E.esc(it.name) + '</b>' +
          '<span class="dim">' + dur(it.minutes) + ' · ' + whenText(it) + '</span></span></label>').join('') : '<div class="dim" style="font-size:13px;margin-top:6px">Try something like "cyber for an hour after work, guitar 20 minutes".</div>') +
      (heard.source !== 'ai' ? '<div class="dim rev-note">Read without the AI (' + E.esc(heard.why || '') + ').</div>' : '') +
      '<div class="dlg-btns"><button class="btn ghost" data-heard="no">Dismiss</button>' + (items.length ? '<button class="btn" data-heard="yes">Put on my plan</button>' : '') + '</div></div></div>';
  }
  function takeHeard(keep) {
    keep.forEach(h => {
      const same = h.subjectId && ui.draft.find(x => !x.done && x.subjectId === h.subjectId);
      const it = same || makeItem(subjectById(h.subjectId) || null, h.name, ui.dk);
      it.minutes = h.minutes; it.when = h.when; it.time = h.when === 'time' ? h.time : '';
      if (!same) ui.draft.push(it);
    });
  }
  // talk.js loads after this file, so the talk box is built once the page has finished loading.
  document.addEventListener('DOMContentLoaded', () => { if (!$('talkPlanHost') || !window.EJTalk) return;
    const tb = window.EJTalk.box({ title: 'Talk my plan', go: 'Read it', placeholder: 'Like: "Tomorrow, cyber for an hour after work, guitar 20 minutes, and a pressure washing job at 3."',
      onSave: async (text) => {
        const out = $('talkPlan').querySelector('.talk-out');
        out.innerHTML = '<div class="rev"><p class="rev-reply">Reading it…</p></div>';
        const r = await window.EJTalk.understand(text, 'plan', ui.dk);
        const dk = r.planDay === 'tomorrow' ? E.key(E.addDays(E.now(), 1)) : r.planDay === 'today' ? E.todayKey() : ui.dk;
        heard = { dk, items: r.planItems, source: r.source, why: r.why };
        drawHeard();
      } });
    tb.id = 'talkPlan'; tb.hidden = true;
    $('talkPlanHost').appendChild(tb);
    $('talkPlanBtn').onclick = () => { tb.hidden = !tb.hidden; if (!tb.hidden) tb.querySelector('textarea').focus(); };
    tb.addEventListener('click', async e => {
      const b = e.target.closest('[data-heard]'); if (!b || !heard) return;
      if (b.dataset.heard === 'yes') {
        const keep = heard.items.filter((x, i) => { const c = tb.querySelector('input[data-pi="' + i + '"]'); return c && c.checked; });
        const dk = heard.dk;
        if (dk !== ui.dk) { await goTo(dk); if (ui.dk !== dk) return; } // you chose to stay on an unsaved day
        takeHeard(keep);
        heard = null; drawHeard(); tb.hidden = true;
        changed(); setStatus('Loaded what you said. Check it, then Save.', '');
        $('cards').scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      heard = null; drawHeard();
    });
  });

  /* ----- taps ----- */
  $('cards').addEventListener('click', async e => {
    const btn = e.target.closest('button'); if (!btn) return;
    if (btn.id === 'quickAdd') {
      const r = await quickAdd(); if (!r) return;
      let sub = null;
      if (r.keep === 'subject') {
        sub = { id: 's' + uid(), name: r.name, minutes: 30, color: 'teal', hidden: false, habit: '', minField: '' };
        E.S.subjects.push(sub); E.save();
      }
      ui.draft.push(makeItem(sub, r.name, ui.dk));
      return changed();
    }
    const card = btn.closest('.subj'), it = card && card.dataset.item ? ui.draft.find(x => x.id === card.dataset.item) : null;
    const act = btn.dataset.act;
    if (act === 'toggle') {
      if (it) {
        if (it.done && !(await E.ask('Remove ' + it.name + '?', 'This one is already checked off. Removing it also removes it from today\'s list.', 'Remove', 'Keep'))) return;
        ui.draft = ui.draft.filter(x => x !== it);
      } else {
        ui.draft.push(makeItem(subjectById(btn.dataset.sub), null, ui.dk));
      }
      return changed();
    }
    if (!it) return;
    if (act === 'min') { it.minutes = +btn.dataset.v; return changed(); }
    if (act === 'custom') { const v = await customMinutes(it); if (v) { it.minutes = v; changed(); } return; }
    if (act === 'when') { it.when = btn.dataset.v; it.time = ''; return changed(); }
    if (act === 'time') { const t = await pickTime(it); if (t) { it.when = 'time'; it.time = t; changed(); } return; }
  });

  document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => { ui.mode = b.dataset.mode; draw(); });

  async function goTo(dk) {
    if (ui.dirty && !(await E.ask('Leave without saving?', 'You have changes on this day that are not saved yet.', 'Leave', 'Stay'))) return;
    ui.dk = dk; ui.mode = modeFor(dk); loadDraft(); setStatus('', ''); suggestion = null; drawSuggest(); draw(); refreshCal(false);
  }
  $('prev').onclick = () => goTo(E.key(E.addDays(E.parse(ui.dk), -1)));
  $('next').onclick = () => goTo(E.key(E.addDays(E.parse(ui.dk), 1)));
  $('todayLink').onclick = e => { e.preventDefault(); goTo(E.todayKey()); };
  $('editSubjects').onclick = () => editSubjects();

  $('save').onclick = () => {
    setStatus('Saving…', '');
    let p;
    try {
      p = savePlan(ui.dk, ui.mode, ui.draft);
      ui.dirty = false;
      loadDraft(); // picks up the times that were just given
    } catch (err) {
      setStatus('Could not save: ' + err.message, 'err');
      return;
    }
    syncStatus(p);
    draw();
    if (p.sync.state === 'pending') syncDay(ui.dk);
  };
  $('status').addEventListener('click', e => { if (e.target.id === 'syncRetry') { const p = E.S.plans[ui.dk]; if (p) { p.sync = { state: 'pending', at: '' }; syncStatus(p); syncDay(ui.dk); } } });
  document.addEventListener('ej:sync', e => { if (e.detail.dk === ui.dk && !ui.dirty) syncStatus(E.S.plans[ui.dk]); });

  window.addEventListener('beforeunload', e => { if (ui.dirty) { e.preventDefault(); e.returnValue = ''; } });

  $('calNote').addEventListener('click', e => { if (e.target.id === 'calRetry') refreshCal(true); });
  // Coming back to the app (phone unlocked, tab switched): redraw for the current time, refresh if the last read is old.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { draw(); refreshCal(false); } });

  E.nav('plan.html');
  loadDraft();
  draw();
  refreshCal(false);
  const p0 = E.S.plans[ui.dk];
  if (p0 && p0.updatedAt) {
    const st = (p0.sync || {}).state;
    if (st === 'failed' || st === 'pending') syncStatus(p0);
    else setStatus('Last saved ' + clock(toMin(p0.updatedAt.slice(11))) + (p0.updatedAt.slice(0, 10) !== E.todayKey() ? ' on ' + E.nice(E.parse(p0.updatedAt.slice(0, 10))) : '') + (st === 'synced' ? ' · on your calendar ✓' : ''), '');
  }

  window.EJPlan.ui = ui; // handy for testing
})();

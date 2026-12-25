/* EJ Life Dashboard - Talk and Journal.
   Loads after data.js, goals.js and plan.js. Used by Deep Log (journal), Today ("Talk about my day") and Plan ("Talk my plan").
   Sections:
     1. DATA     - journal entries and your own habits (E.S.journal, E.S.myHabits, E.S.talk)
     2. ASK      - Claude through the Apps Script ("listen"), checked again here
     3. BUILT-IN - a simple reader for when the AI is not available
     4. APPLY    - filling in the day, adding habits and goals, changing goals (only when you tap)
     5. UI       - the talk box and the "here's what I got" card
   Rules: your words are saved on the phone first, before anything is sent. Nothing else changes until you tap a button.
   Dates: E.key / E.parse / E.now only (New York time). */
(function () {
  'use strict';
  const E = window.EJ, P = window.EJPlan, G = E.Goals;

  /* =====================================================================
     1. DATA
     ===================================================================== */
  const pad2 = n => (n < 10 ? '0' : '') + n;
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = o => JSON.parse(JSON.stringify(o));
  const stampNow = () => { const d = E.now(); return E.key(d) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const daysAgo = k => G.daysBetween(k, E.todayKey());
  const NOTE_LABEL = { win: 'Win', bible: 'Bible takeaway', blocker: 'What got in the way', tomorrow: "Tomorrow's priority" };

  function addEntry(text, src, date) {
    const e = { id: 'j' + uid(), at: stampNow(), date: date || E.todayKey(), text: String(text).slice(0, 20000), src: src || 'journal', read: 'waiting' };
    E.S.journal.push(e);
    E.save(); // your words are safe on this phone before anything else happens
    return e;
  }
  const entryById = id => E.S.journal.find(e => e.id === id);
  function editEntry(id, text) { const e = entryById(id); if (!e) return; e.text = String(text).slice(0, 20000); e.edited = stampNow(); E.save(); }
  function removeEntry(id) { E.S.journal = E.S.journal.filter(e => e.id !== id); E.save(); }
  // Newest first.
  const entries = () => E.S.journal.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));

  const myHabits = () => E.S.myHabits.filter(h => !h.hidden);

  /* To-dos: errands with no times. Not done = carried to the next day until you finish or delete it. */
  const openTodos = () => E.S.todos.filter(t => !t.done);
  const todosFor = dk => E.S.todos.filter(t => (!t.done && t.added <= dk) || t.done === dk)
    .sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || String(a.added).localeCompare(String(b.added)));
  function addTodo(text, dk) { const t = { id: 't' + uid(), text: String(text).trim().slice(0, 120), added: dk || E.todayKey(), done: '' }; if (!t.text) return null; E.S.todos.push(t); E.save(); return t; }
  function setTodo(id, done, dk) { const t = E.S.todos.find(x => x.id === id); if (!t) return; t.done = done ? (dk || E.todayKey()) : ''; E.save(); }
  function removeTodo(id) { E.S.todos = E.S.todos.filter(x => x.id !== id); E.save(); }
  function removeReason(id) { E.S.reasons = E.S.reasons.filter(x => x.id !== id); E.save(); }
  const allHabits = () => E.HABITS.concat(E.EXTRA).map(h => ({ id: h.id, name: h.name })).concat(myHabits().map(h => ({ id: h.id, name: h.name })));
  function minuteFields() {
    const out = [], seen = {};
    E.S.subjects.forEach(s => { if (s.minField && !seen[s.minField]) { seen[s.minField] = 1; out.push({ field: s.minField, name: s.name, subject: s }); } });
    return out;
  }
  // "No thanks" keeps an idea quiet for 14 days.
  function declinedTopics() {
    const d = E.S.talk.declined;
    Object.keys(d).forEach(k => { if (daysAgo(d[k]) >= 14) delete d[k]; });
    return Object.keys(d);
  }
  const ideaKey = i => i.kind + ':' + (i.goalId || i.topic);

  /* =====================================================================
     2. ASK
     ===================================================================== */
  function context(skipId) {
    return {
      habits: allHabits(),
      minuteFields: minuteFields().map(f => ({ field: f.field, name: f.name })),
      subjects: E.S.subjects.filter(s => !s.hidden).map(s => ({ id: s.id, name: s.name, minutes: s.minutes })),
      goals: E.S.goalList.filter(g => g.status === 'active' || g.status === 'paused').map(g => ({
        id: g.id, name: g.name, type: g.type, status: g.status, dailyTarget: g.dailyTarget, floor: g.floor,
        weeklyMinutes: g.weeklyMinutes || 0, days: g.days || [], pace: G.pace(g).statusText || '' })),
      recentEntries: entries().filter(e => e.id !== skipId && daysAgo(e.date) < 14).slice(0, 40).map(e => ({ at: e.at, text: e.text })),
      declinedTopics: declinedTopics(),
      openTodos: openTodos().slice(0, 40).map(t => ({ id: t.id, text: t.text }))
    };
  }

  // Ask Claude; on any problem use the built-in reader. Returns { source, reply, habits, minutes, notes, planDay, planItems, ideas, why }.
  async function understand(text, kind, date, skipId) {
    if (P.calendarConnected()) {
      try {
        const r = await P.api('listen', { kind, text, date, context: context(skipId) }, 45000);
        const c = recheck(r, kind);
        c.source = 'ai'; c.left = r.left;
        return c;
      } catch (e) {
        const b = builtIn(text, kind); b.why = e.message; b.offline = /connection|too long/i.test(e.message); return b;
      }
    }
    const b = builtIn(text, kind); b.why = 'Add your backup link on Goals to use the AI'; return b;
  }

  // Second check, here on the phone, against your data as it is right now.
  function recheck(a, kind) {
    const habits = allHabits(), fields = minuteFields(), declined = declinedTopics();
    const out = { reply: String(a.reply || '').slice(0, 200), habits: [], minutes: [], notes: {}, planDay: '', planItems: [], ideas: [], todos: [], todoDone: [], reasons: [] };
    if (kind === 'dump') {
      const open = openTodos(), seen = {};
      (a.todos || []).slice(0, 15).forEach(t => { const v = String(t || '').trim().slice(0, 120), k = v.toLowerCase(); if (v && !seen[k] && !open.some(o => o.text.toLowerCase() === k)) { seen[k] = 1; out.todos.push(v); } });
      (a.todoDone || []).forEach(id => { if (open.some(o => o.id === id) && out.todoDone.indexOf(id) < 0) out.todoDone.push(id); });
      (a.reasons || []).slice(0, 8).forEach(r => { const t = r && typeof r.text === 'string' ? r.text.trim().slice(0, 300) : ''; if (t) out.reasons.push({ about: String(r.about || '').slice(0, 40), did: r.did === true, text: t }); });
    }
    if (kind !== 'plan') {
      (a.habits || []).forEach(id => { if (habits.some(h => h.id === id) && out.habits.indexOf(id) < 0) out.habits.push(id); });
      (a.minutes || []).forEach(m => { const n = Math.round(+m.minutes); if (fields.some(f => f.field === m.field) && n >= 1 && n <= 600) out.minutes.push({ field: m.field, minutes: n }); });
      Object.keys(NOTE_LABEL).forEach(k => { const v = a.notes && typeof a.notes[k] === 'string' ? a.notes[k].trim().slice(0, 300) : ''; if (v) out.notes[k] = v; });
      (a.ideas || []).slice(0, 2).forEach(i => {
        if (!i || declined.indexOf(ideaKey(i)) > -1 || declined.indexOf(i.topic) > -1) return;
        if (i.kind === 'newHabit' && (!i.name || habits.some(h => h.name.toLowerCase() === String(i.name).toLowerCase()))) return;
        if (i.kind === 'newGoal' && (!i.name || E.S.goalList.some(g => g.name.toLowerCase() === String(i.name).toLowerCase()))) return;
        if (i.kind === 'changeGoal' && !E.S.goalList.some(g => g.id === i.goalId)) return;
        if (['newHabit', 'newGoal', 'changeGoal'].indexOf(i.kind) < 0) return;
        out.ideas.push(Object.assign({}, i, { name: String(i.name || '').slice(0, 40), question: String(i.question || '').slice(0, 200) }));
      });
    }
    if (kind === 'plan' || kind === 'dump') {
      out.planDay = a.planDay === 'today' || a.planDay === 'tomorrow' ? a.planDay : '';
      (a.planItems || []).slice(0, 12).forEach(it => {
        const sub = P.subjectById(it.subjectId), name = sub ? sub.name : String(it.name || '').slice(0, 40);
        if (!name) return;
        const when = P.WHENS.some(w => w[0] === it.when) ? it.when : 'any', time = /^([01]\d|2[0-3]):[0-5]\d$/.test(it.time || '') ? it.time : '';
        out.planItems.push({ subjectId: sub ? sub.id : '', name, minutes: Math.max(5, Math.min(240, Math.round((+it.minutes || 30) / 5) * 5)),
          when: when === 'time' && !time ? 'any' : when, time: when === 'time' ? time : '' });
      });
    }
    return out;
  }

  /* =====================================================================
     3. BUILT-IN reader (no AI): catches the easy things.
     ===================================================================== */
  const EXTRA_WORDS = {
    cyber: ['cybersecurity', 'cyber', 'security', 'studied', 'study', 'course', 'module'],
    guitar: ['guitar'], ai: ['ai build', 'ai project', 'coding', 'coded'], pw: ['pressure washing', 'pressure wash', 'washing job'],
    bible: ['bible study'], workout: ['workout', 'work out', 'worked out', 'lifted', 'lifting', 'gym'], agency: ['agency']
  };
  const NUMS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90 };
  function normalize(t) {
    t = ' ' + String(t).toLowerCase().replace(/[’']/g, "'") + ' ';
    t = t.replace(/\b(an|one) hour and a half\b/g, '90 minutes').replace(/\bhour and a half\b/g, '90 minutes')
      .replace(/\bhalf an? hour\b|\bhalf hour\b/g, '30 minutes').replace(/\ba couple( of)? hours\b/g, '120 minutes')
      .replace(/\b(an|one) hour\b/g, '60 minutes');
    Object.keys(NUMS).sort((a, b) => b.length - a.length).forEach(w => { t = t.replace(new RegExp('\\b' + w + '\\b', 'g'), String(NUMS[w])); });
    return t;
  }
  function minutesIn(clause) {
    const m = clause.match(/(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/);
    if (!m) return null;
    const n = /^h/.test(m[2]) ? Math.round(+m[1] * 60) : Math.round(+m[1]);
    return n >= 1 && n <= 600 ? n : null;
  }
  function subjectIn(clause) {
    let best = null;
    E.S.subjects.forEach(s => {
      (EXTRA_WORDS[s.id] || []).concat([s.name.toLowerCase()]).forEach(w => {
        const i = clause.indexOf(w);
        if (i > -1 && (!best || w.length > best.len)) best = { sub: s, len: w.length };
      });
    });
    return best && best.sub;
  }
  const NEGATIVE = /\b(didn't|did not|didnt|no time|skipped|missed|never|couldn't|could not|wasn't able)\b/;
  // Brain dump without the AI: sentences about later go to the plan or to-dos, the rest is what you already did.
  const FUTURE = /\b(will|i'll|ill|going to|gonna|plan to|planning to|want to|need to|have to|gotta|got to|remember to|don't forget|later|tonight|tomorrow|this afternoon|this evening)\b/i;
  function builtInDump(text) {
    const sents = String(text).replace(/[’]/g, "'").split(/[.!?\n]+/).map(x => x.trim()).filter(Boolean);
    const later = sents.filter(x => FUTURE.test(x)), done = sents.filter(x => !FUTURE.test(x) && !/\b(because|since|'cause|cause)\b/i.test(x));
    const day = builtIn(done.join('. '), 'day'), plan = builtIn(later.join('. '), 'plan');
    const out = Object.assign({}, day, { planDay: plan.planDay, planItems: plan.planItems, todos: [], todoDone: [], reasons: [] });
    later.forEach(x => x.split(/,|\band\b|\bthen\b/i).forEach(c => {
      const m = c.match(/\b(?:need to|have to|gotta|got to|remember to|don't forget to|must)\s+(.+)/i);
      if (!m || subjectIn(normalize(c))) return;
      const v = m[1].trim().replace(/\s+(today|tonight|tomorrow|later)$/i, '');
      if (v.length > 1) out.todos.push((v.charAt(0).toUpperCase() + v.slice(1)).slice(0, 120));
    }));
    sents.forEach(x => {
      const m = x.match(/^(.*?)\b(?:because|since|'cause|cause)\b\s*(.+)$/i); if (!m) return;
      const sub = subjectIn(normalize(m[1])), hab = allHabits().find(h => normalize(m[1]).indexOf(h.name.toLowerCase()) > -1);
      out.reasons.push({ about: sub ? sub.name : hab ? hab.name : '', did: !NEGATIVE.test(normalize(m[1])), text: m[2].trim().slice(0, 300) });
    });
    const open = openTodos(), t = normalize(text);
    open.forEach(o => { const w = o.text.toLowerCase().replace(/^(pick up|get|call|buy|go to)\s+/, ''); if (w.length > 3 && t.indexOf(w) > -1 && /\b(got|picked|called|bought|did|finished|done)\b/.test(t)) out.todoDone.push(o.id); });
    out.todos = out.todos.filter(v => !open.some(o => o.text.toLowerCase() === v.toLowerCase()));
    return out;
  }
  function builtIn(text, kind) {
    if (kind === 'dump') return builtInDump(text);
    const t = normalize(text), clauses = t.split(/[.;!?\n]|,|\band then\b|\bthen\b|\band\b/).map(c => c.trim()).filter(Boolean);
    const out = { source: 'built-in', reply: '', habits: [], minutes: [], notes: {}, planDay: '', planItems: [], ideas: [], todos: [], todoDone: [], reasons: [] };
    if (kind === 'plan') {
      out.planDay = /\btomorrow\b/.test(t) ? 'tomorrow' : /\b(today|tonight)\b/.test(t) ? 'today' : '';
      clauses.forEach(c => {
        const sub = subjectIn(c); if (!sub) return;
        const it = { subjectId: sub.id, name: sub.name, minutes: minutesIn(c) || sub.minutes || 30, when: 'any', time: '' };
        const at = c.match(/\bat (\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?/);
        if (at && +at[1] >= 1 && +at[1] <= 12) {
          let h = +at[1]; const pm = at[3] ? /p/.test(at[3]) : h < 7 || h === 12; // "at 3" during the day = 3 PM
          if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0;
          it.when = 'time'; it.time = pad2(h) + ':' + (at[2] || '00');
        } else if (/\bmorning\b/.test(c)) it.when = 'morning';
        else if (/\bafter work\b/.test(c)) it.when = 'after';
        else if (/\b(evening|tonight)\b/.test(c)) it.when = 'evening';
        it.minutes = Math.max(5, Math.min(240, Math.round(it.minutes / 5) * 5));
        if (!out.planItems.some(x => x.subjectId === it.subjectId)) out.planItems.push(it);
      });
      return out;
    }
    const tick = id => { if (allHabits().some(h => h.id === id) && out.habits.indexOf(id) < 0) out.habits.push(id); };
    clauses.forEach(c => {
      if (NEGATIVE.test(c)) return;
      const sub = subjectIn(c), n = minutesIn(c);
      if (sub && n && sub.minField && !out.minutes.some(m => m.field === sub.minField)) out.minutes.push({ field: sub.minField, minutes: n });
      if (sub && sub.habit && (n || sub.id === 'workout')) tick(sub.habit);
      if (/\b(bible time|soap|read my bible|devotion)/.test(c)) tick('bible');
      if (/\bprayed\b|\bprayer\b/.test(c)) tick('prayer');
      if (/\bfamily time\b|\btime with (my )?(wife|kids|family)\b/.test(c)) tick('family');
      if (/\blights out\b|\bin bed by\b/.test(c)) tick('lights');
      myHabits().forEach(h => { if (c.indexOf(h.name.toLowerCase()) > -1) tick(h.id); });
    });
    const raw = ' ' + String(text).replace(/[’]/g, "'") + ' ', grab = re => { const m = raw.match(re); return m ? m[1].trim().slice(0, 300) : ''; };
    const notes = {
      win: grab(/\bwin (?:today )?(?:was|is)\s*:?\s*([^.!?\n]+)/i),
      bible: grab(/\bbible takeaway (?:was|is)\s*:?\s*([^.!?\n]+)/i),
      blocker: grab(/\b(?:got in the way|in the way was|blocker was)\s*:?\s*([^.!?\n]+)/i),
      tomorrow: grab(/\btomorrow'?s? priority (?:is|will be)\s*:?\s*([^.!?\n]+)/i)
    };
    Object.keys(notes).forEach(k => { if (notes[k]) out.notes[k] = notes[k]; });
    return out;
  }

  /* =====================================================================
     4. APPLY (only from a tap)
     ===================================================================== */
  const habitName = id => (allHabits().find(h => h.id === id) || { name: id }).name;
  const fieldName = f => (minuteFields().find(x => x.field === f) || { name: f }).name;

  // What would change on that day, compared with what is saved right now.
  function fillRows(fill) {
    if (!fill) return [];
    const d = fill.date, c = E.S.checks[d] || {}, log = E.S.logs[d] || {}, rows = [];
    (fill.habits || []).forEach(id => { if (!c[id]) rows.push({ type: 'habit', key: id, label: habitName(id), was: '', now: true }); });
    (fill.minutes || []).forEach(m => { const cur = +log[m.field] || 0; if (cur !== m.minutes) rows.push({ type: 'min', key: m.field, label: fieldName(m.field), was: cur, now: m.minutes }); });
    Object.keys(fill.notes || {}).forEach(k => { const cur = log[k] || ''; if (cur.trim() !== fill.notes[k].trim()) rows.push({ type: 'note', key: k, label: NOTE_LABEL[k], was: cur, now: fill.notes[k] }); });
    return rows;
  }

  // Minutes go through the Plan checklist when that subject is on the day's plan, so unchecking later stays exact.
  function setMinutes(d, field, want) {
    const log = () => E.S.logs[d] || (E.S.logs[d] = {});
    const cur = +log()[field] || 0, diff = want - cur;
    const p = E.S.plans[d], subs = E.S.subjects.filter(s => s.minField === field);
    const items = p ? p.items.filter(i => subs.some(s => s.id === i.subjectId)) : [];
    const doneIt = items.find(i => i.done), openIt = items.find(i => !i.done);
    if (doneIt && doneIt.actual + diff >= 0) P.setDone(d, doneIt.id, true, doneIt.actual + diff);
    else if (openIt && diff > 0) P.setDone(d, openIt.id, true, diff);
    else {
      if (want > 0) log()[field] = want; else delete log()[field];
      subs.forEach(s => { if (s.habit && want > 0) (E.S.checks[d] || (E.S.checks[d] = {}))[s.habit] = true; });
    }
    if (E.S.logs[d] && !Object.keys(E.S.logs[d]).length) delete E.S.logs[d];
  }
  // rows: the ones you kept ticked, with any numbers or words you changed.
  function applyFill(entry, rows) {
    const d = entry.fill.date;
    rows.forEach(r => {
      if (r.type === 'habit') (E.S.checks[d] || (E.S.checks[d] = {}))[r.key] = true;
      if (r.type === 'min') setMinutes(d, r.key, Math.max(0, Math.min(1440, Math.round(+r.now || 0))));
      if (r.type === 'note') { const log = E.S.logs[d] || (E.S.logs[d] = {}); const v = String(r.now || '').trim(); if (v) log[r.key] = v.slice(0, 1000); else delete log[r.key]; }
    });
    entry.fill.status = 'done';
    E.save();
  }

  const DAYN = E.DAYS;
  const daysText = list => (list || []).slice().sort().map(i => DAYN[i]).join(', ') || 'no days';
  // Plain words for what an idea would change, worked out from your goal as it is now (not from the AI's wording).
  function ideaChanges(i) {
    if (i.kind === 'newHabit') return ['New habit: ' + i.name + ' (on Today, not scored)'];
    if (i.kind === 'newGoal') {
      const sub = P.subjectById(i.subjectId);
      return ['New goal: ' + i.name + (i.goalType === 'days' ? ', on ' + daysText(i.days) : ', ' + G.dur(i.weeklyMinutes) + ' a week'),
        (i.dailyTarget > 0 ? G.dur(i.dailyTarget) + ' on a normal day' : '') + (sub ? ' · counts ' + sub.name : ' · gets its own card on the Plan page')];
    }
    const g = E.S.goalList.find(x => x.id === i.goalId); if (!g) return [];
    const out = [];
    if (i.pause) out.push('Pause ' + g.name + ' (past scores stay the same)');
    if (i.dailyTarget >= 0 && i.dailyTarget !== +g.dailyTarget) out.push(g.name + ', normal day: ' + G.dur(+g.dailyTarget || 0) + ' → ' + G.dur(i.dailyTarget));
    if (i.floor >= 0 && i.floor !== +g.floor) out.push(g.name + ', busy-day floor: ' + G.dur(+g.floor || 0) + ' → ' + G.dur(i.floor));
    if (i.weeklyMinutes >= 0 && i.weeklyMinutes !== +(g.weeklyMinutes || 0) && g.type === 'weekly') out.push(g.name + ', per week: ' + G.dur(+g.weeklyMinutes || 0) + ' → ' + G.dur(i.weeklyMinutes));
    if (i.days && i.days.length && daysText(i.days) !== daysText(g.days) && g.type === 'days') out.push(g.name + ', days: ' + daysText(g.days) + ' → ' + daysText(i.days));
    return out;
  }
  function applyIdea(i) {
    if (i.kind === 'newHabit') {
      E.S.myHabits.push({ id: 'h' + uid(), name: i.name, added: E.todayKey(), hidden: false });
    } else if (i.kind === 'newGoal') {
      let sub = P.subjectById(i.subjectId);
      if (!sub) {
        const id = 's' + uid();
        sub = { id, name: i.name.slice(0, 40), minutes: Math.max(15, Math.round((i.dailyTarget || 30) / 5) * 5), color: 'teal', hidden: false, habit: '', minField: 'm_' + id };
        E.S.subjects.push(sub);
      }
      E.S.goalList.push({ id: 'g' + uid(), name: i.name, subjects: [sub.id], type: i.goalType === 'days' ? 'days' : 'weekly',
        weeklyMinutes: i.goalType === 'days' ? 0 : i.weeklyMinutes, days: i.goalType === 'days' ? i.days.slice() : [],
        dailyTarget: i.dailyTarget > 0 ? i.dailyTarget : 30, floor: 0, why: 'From your journal', status: 'active', priority: 5 });
    } else if (i.kind === 'changeGoal') {
      const g = E.S.goalList.find(x => x.id === i.goalId); if (!g) return false;
      if (i.dailyTarget >= 0) g.dailyTarget = i.dailyTarget;
      if (i.floor >= 0) g.floor = Math.min(i.floor, g.dailyTarget || i.floor);
      if (i.weeklyMinutes >= 0 && g.type === 'weekly') g.weeklyMinutes = i.weeklyMinutes;
      if (i.days && i.days.length && g.type === 'days') g.days = i.days.slice().sort();
      if (i.pause && g.status === 'active') G.setStatus(g, 'paused'); // keeps past scores as they were
    }
    E.save();
    return true;
  }

  // Store what was understood on the entry, so open questions survive closing the app.
  function attach(entry, r) {
    entry.read = r.source; entry.reply = r.reply || ''; entry.why = r.source === 'ai' ? '' : (r.why || '');
    entry.retry = r.source !== 'ai' && !!r.offline;
    const fill = { date: entry.date, habits: r.habits, minutes: r.minutes, notes: r.notes, status: 'open' };
    entry.fill = fillRows(fill).length ? fill : null;
    entry.ideas = (r.ideas || []).map(i => Object.assign({ id: 'i' + uid(), status: 'open' }, i)).filter(i => ideaChanges(i).length);
    E.save();
  }
  async function readEntry(entry, kind) {
    const r = await understand(entry.text, kind || 'journal', entry.date, entry.id);
    const e = entryById(entry.id); if (!e) return null; // deleted while reading
    attach(e, r);
    return e;
  }
  // Entries written with no signal get one more read (for ideas) the next time the journal opens.
  async function retryReads() {
    if (!P.calendarConnected() || !navigator.onLine) return [];
    const list = E.S.journal.filter(e => e.retry && daysAgo(e.date) <= 2).slice(0, 3), done = [];
    for (const e of list) {
      const r = await understand(e.text, 'journal', e.date, e.id);
      if (r.source !== 'ai') { if (!r.offline) e.retry = false; continue; }
      const keepFill = e.fill && e.fill.status !== 'open' ? e.fill : null;
      attach(e, r); if (keepFill) e.fill = keepFill;
      done.push(e.id);
    }
    if (list.length) E.save();
    return done;
  }

  /* =====================================================================
     5. UI
     ===================================================================== */
  const esc = E.esc;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  // The talk box: a text area (your keyboard's mic works here), an in-app mic when the phone allows it, and a Save button.
  function box(o) {
    const el = document.createElement('div');
    el.className = 'card talk';
    el.innerHTML = (o.title ? '<b class="talk-title">' + esc(o.title) + '</b>' : '') +
      (o.hint ? '<div class="dim talk-hint">' + esc(o.hint) + '</div>' : '') +
      '<textarea class="talk-text" rows="4" maxlength="20000" placeholder="' + esc(o.placeholder || 'Talk or type…') + '" aria-label="' + esc(o.title || 'What you want to say') + '"></textarea>' +
      '<div class="talk-btns"><button class="btn ghost talk-mic" type="button"' + (SR ? '' : ' hidden') + '>🎤 Talk</button><button class="btn talk-go" type="button">' + esc(o.go || 'Save') + '</button></div>' +
      '<div class="dim talk-tip">' + (SR ? 'Tap 🎤 Talk, or the 🎤 on your keyboard.' : 'Tip: tap the 🎤 on your keyboard and just talk.') + '</div>' +
      '<div class="talk-out"></div>';
    const ta = el.querySelector('.talk-text'), mic = el.querySelector('.talk-mic'), tip = el.querySelector('.talk-tip');
    let rec = null;
    const stop = () => { if (rec) { try { rec.stop(); } catch (e) { /* already stopped */ } } };
    mic.onclick = () => {
      if (rec) return stop();
      try { rec = new SR(); } catch (e) { mic.hidden = true; tip.textContent = 'Tip: tap the 🎤 on your keyboard and just talk.'; return; }
      rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
      const base = ta.value.trim() ? ta.value.trim() + ' ' : '';
      let heard = '';
      rec.onresult = e => {
        let now = '';
        for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) heard += t.trim() + ' '; else now += t; }
        ta.value = base + heard + now;
      };
      rec.onerror = e => { tip.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'The mic is blocked here. Use the 🎤 on your keyboard instead.' : e.error === 'no-speech' ? 'Didn\'t hear anything. Tap 🎤 Talk and try again.' : 'The mic stopped. You can use the 🎤 on your keyboard.'; };
      rec.onend = () => { rec = null; mic.textContent = '🎤 Talk'; mic.classList.remove('on'); ta.value = ta.value.trim() ? ta.value.trim() + ' ' : ''; };
      try { rec.start(); mic.textContent = '■ Stop'; mic.classList.add('on'); tip.textContent = 'Listening… tap Stop when you\'re done.'; }
      catch (e) { rec = null; tip.textContent = 'The mic did not start. Use the 🎤 on your keyboard.'; }
    };
    el.querySelector('.talk-go').onclick = async () => {
      stop();
      const text = ta.value.trim();
      if (!text) { tip.textContent = 'Say or type something first.'; ta.focus(); return; }
      const go = el.querySelector('.talk-go'); go.disabled = true;
      try { if (await o.onSave(text, el.querySelector('.talk-out')) !== false) ta.value = ''; }
      finally { go.disabled = false; }
    };
    return el;
  }

  const fmtMin = m => (m ? G.dur(m) : '0m');
  // "Here's what I got": filling in the day + ideas. Only rows that would change something are shown.
  function reviewHtml(e) {
    if (!e) return '';
    const rows = e.fill && e.fill.status === 'open' ? fillRows(e.fill) : [];
    const ideas = (e.ideas || []).filter(i => i.status === 'open' && ideaChanges(i).length);
    const filled = e.fill && e.fill.status === 'done' ? 'Filled in ✓' : '';
    if (!rows.length && !ideas.length && !e.reply && !filled && !e.retry) return '';
    let h = '<div class="rev" data-e="' + e.id + '">';
    if (e.reply || filled) h += '<p class="rev-reply">' + esc([e.reply, filled].filter(Boolean).join(' ')) + '</p>';
    if (rows.length) {
      h += '<div class="rev-box"><b>Fill in ' + (e.fill.date === E.todayKey() ? 'today' : esc(E.long(E.parse(e.fill.date)))) + '?</b>' +
        '<div class="dim" style="font-size:12px;margin:2px 0 10px">Untick anything that\'s wrong, or fix the numbers.</div>' +
        rows.map((r, i) => '<label class="rev-row"><input type="checkbox" checked data-row="' + i + '"><span class="rev-main"><b>' + esc(r.label) + '</b>' +
          (r.type === 'habit' ? '<span class="dim">Done ✓</span>' : '') +
          (r.type === 'min' ? '<span class="rev-min"><span class="dim">' + fmtMin(r.was) + ' →</span><input type="number" inputmode="numeric" min="0" max="1440" value="' + r.now + '" data-val="' + i + '" aria-label="Minutes for ' + esc(r.label) + '"><span class="dim">min</span></span>' : '') +
          (r.type === 'note' ? (r.was ? '<span class="dim rev-was">Was: ' + esc(r.was) + '</span>' : '') + '<textarea rows="2" data-val="' + i + '" aria-label="' + esc(r.label) + '">' + esc(r.now) + '</textarea>' : '') +
          '</span></label>').join('') +
        '<div class="dlg-btns"><button class="btn ghost" data-act="fill-no">Not now</button><button class="btn" data-act="fill-yes">Save these</button></div></div>';
    }
    ideas.forEach(i => {
      const ch = ideaChanges(i), goal = i.kind === 'changeGoal';
      h += '<div class="rev-box idea" data-i="' + i.id + '"><b>' + esc(i.question) + '</b>' +
        '<div class="idea-ch">' + ch.filter(Boolean).map(x => '<div>' + esc(x) + '</div>').join('') + '</div>' +
        '<div class="dlg-btns"><button class="btn ghost" data-act="idea-no">No thanks</button>' +
        (goal ? '<button class="btn ghost" data-act="idea-edit">Edit first</button>' : '') +
        '<button class="btn" data-act="idea-yes">' + (goal ? 'Change it' : 'Add') + '</button></div></div>';
    });
    if (e.retry) h += '<div class="dim rev-note">No signal right now. Ideas will be checked next time you open your journal.</div>';
    else if (e.why && e.read === 'built-in' && (rows.length || ideas.length)) h += '<div class="dim rev-note">Read without the AI (' + esc(e.why) + ').</div>';
    return h + '</div>';
  }

  // One click handler for every review card inside `root`. after(what) lets the page redraw.
  function bindReview(root, after) {
    root.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-act]'); if (!b) return;
      const card = b.closest('.rev'), e = card && entryById(card.dataset.e); if (!e) return;
      const act = b.dataset.act;
      if (act === 'fill-yes' || act === 'fill-no') {
        if (act === 'fill-yes') {
          const rows = fillRows(e.fill), keep = [];
          rows.forEach((r, i) => {
            const on = card.querySelector('input[data-row="' + i + '"]'), v = card.querySelector('[data-val="' + i + '"]');
            if (on && on.checked) keep.push(Object.assign({}, r, v ? { now: v.value } : {}));
          });
          applyFill(e, keep);
        } else { e.fill.status = 'no'; E.save(); }
        return after && after('fill', e);
      }
      const box = b.closest('[data-i]'), idea = box && (e.ideas || []).find(i => i.id === box.dataset.i); if (!idea) return;
      if (act === 'idea-yes') { applyIdea(idea); idea.status = 'yes'; }
      if (act === 'idea-no') { idea.status = 'no'; E.S.talk.declined[ideaKey(idea)] = E.todayKey(); }
      if (act === 'idea-edit') { idea.status = 'edit'; E.save(); location.href = 'goals.html#edit=' + encodeURIComponent(idea.goalId); return; }
      E.save();
      return after && after('idea', e, idea);
    });
    root.addEventListener('change', ev => { // ticking a row off greys it out
      const c = ev.target.closest('input[data-row]'); if (c) c.closest('.rev-row').classList.toggle('off', !c.checked);
    });
  }

  // The flow used by Deep Log and Today: save your words, then read them, then show the card.
  async function saveAndRead(text, out, o) {
    const e = addEntry(text, o.src, o.date());
    out.innerHTML = '<div class="rev"><p class="rev-reply">Saved ✓ Reading it…</p></div>';
    let r;
    try { r = await readEntry(e, o.kind); }
    catch (err) { out.innerHTML = '<div class="rev"><p class="rev-reply">Saved ✓</p></div>'; return; }
    out.innerHTML = reviewHtml(r) || '<div class="rev"><p class="rev-reply">Saved ✓</p></div>';
    if (o.after) o.after('saved', r);
  }

  // Your own habits (from ideas or added by hand): add, rename or remove. Removing only hides them, so past ticks stay.
  function editMyHabits() {
    const list = () => myHabits().map(h => '<div class="row between myh"><input type="text" maxlength="40" value="' + esc(h.name) + '" data-h="' + h.id + '" aria-label="Habit name">' +
      '<button class="chip small" data-rm="' + h.id + '">Remove</button></div>').join('') || '<p class="dim">No habits of your own yet.</p>';
    return E.dialog({
      title: 'Your own habits', focus: false,
      html: '<p class="dim" style="font-size:13px">They show on Today to tick off. They never change your score.</p><div id="myhList" class="stack">' + list() + '</div>' +
        '<div class="row" style="margin-top:12px"><input type="text" id="myhNew" maxlength="40" placeholder="New habit, like Stretch"><button class="chip" id="myhAdd">Add</button></div>',
      onOpen: (bx) => {
        bx.addEventListener('click', ev => {
          const rm = ev.target.closest('[data-rm]');
          if (rm) { const h = E.S.myHabits.find(x => x.id === rm.dataset.rm); if (h) h.hidden = true; E.save(); bx.querySelector('#myhList').innerHTML = list(); }
          if (ev.target.id === 'myhAdd') {
            const v = bx.querySelector('#myhNew').value.trim(); if (!v) return;
            E.S.myHabits.push({ id: 'h' + uid(), name: v.slice(0, 40), added: E.todayKey(), hidden: false }); E.save();
            bx.querySelector('#myhNew').value = ''; bx.querySelector('#myhList').innerHTML = list();
          }
        });
        bx.addEventListener('change', ev => { const i = ev.target.closest('input[data-h]'); if (!i) return; const h = E.S.myHabits.find(x => x.id === i.dataset.h); if (h && i.value.trim()) { h.name = i.value.trim().slice(0, 40); E.save(); } });
      },
      buttons: [{ label: 'Done', value: true }]
    });
  }


  /* =====================================================================
     BRAIN DUMP: talk about anything; it fills everything in right away, and every change can be undone.
     Each change is written down on the entry (entry.dump.ops) with what was there before, so Undo is exact.
     ===================================================================== */
  // The day plans go to: what you said, else today (or tomorrow once it's past lights out, like the Plan page).
  const planDayFor = r => r.planDay === 'tomorrow' ? E.key(E.addDays(E.now(), 1)) : r.planDay === 'today' ? E.todayKey() : P.startingDay().dk;
  // What a minutes change touches: the log field and any plan items for that subject (so it can be put back exactly).
  function minState(dk, field) {
    const p = E.S.plans[dk], subs = E.S.subjects.filter(x => x.minField === field);
    return { log: (E.S.logs[dk] || {})[field], checks: Object.assign({}, E.S.checks[dk] || {}),
      items: p ? p.items.filter(i => subs.some(x => x.id === i.subjectId)).map(i => ({ id: i.id, done: i.done, actual: i.actual })) : [] };
  }
  function savePlanDay(dk, items) {
    const p = P.savePlan(dk, P.modeFor(dk), items);
    if (p && p.sync && p.sync.state === 'pending') P.syncDay(dk); // on your calendar, like a normal Save
  }
  function applyDump(entry, r) {
    // The list of changes is on the entry from the start, so even if something fails halfway, what was done can be undone.
    entry.dump = { ops: [], at: stampNow() }; entry.fill = null;
    try { fillFromDump(entry, r); } finally { E.save(); }
    return entry.dump.ops;
  }
  function fillFromDump(entry, r) {
    const ops = entry.dump.ops, dk = entry.date, today = E.todayKey();
    const fill = { date: dk, habits: r.habits, minutes: r.minutes, notes: r.notes };
    fillRows(fill).forEach(row => {
      if (row.type === 'habit') { (E.S.checks[dk] || (E.S.checks[dk] = {}))[row.key] = true; ops.push({ t: 'habit', dk, id: row.key, label: row.label }); }
      if (row.type === 'min') { const before = minState(dk, row.key); setMinutes(dk, row.key, row.now); ops.push({ t: 'min', dk, field: row.key, label: row.label, was: row.was, now: row.now, before }); }
      if (row.type === 'note') {
        const log = E.S.logs[dk] || (E.S.logs[dk] = {}), cur = log[row.key] || '';
        log[row.key] = (cur ? cur + ' / ' + row.now : row.now).slice(0, 1000); // adds to what you wrote, never replaces it
        ops.push({ t: 'note', dk, key: row.key, label: row.label, before: cur, now: row.now });
      }
    });
    (r.todoDone || []).forEach(id => { const t = E.S.todos.find(x => x.id === id); if (t && !t.done) { t.done = today; ops.push({ t: 'todoDone', id, label: t.text }); } });
    (r.todos || []).forEach(text => { const t = { id: 't' + uid(), text: text.slice(0, 120), added: today, done: '' }; E.S.todos.push(t); ops.push({ t: 'todo', id: t.id, label: t.text }); });
    (r.reasons || []).forEach(x => { const rr = { id: 'r' + uid(), date: today, about: x.about, did: x.did, text: x.text, entry: entry.id }; E.S.reasons.push(rr); ops.push({ t: 'reason', id: rr.id, label: (x.about ? x.about + ': ' : '') + x.text, did: x.did }); });
    if ((r.planItems || []).length) {
      const pd = planDayFor(r), items = E.S.plans[pd] ? clone(E.S.plans[pd].items) : [];
      r.planItems.forEach(h => {
        const same = h.subjectId && items.find(x => !x.done && x.subjectId === h.subjectId);
        const label = h.name + ' · ' + P.dur(h.minutes) + ' · ' + (h.when === 'time' && h.time ? P.clock(P.toMin(h.time)) : (P.WHENS.find(w => w[0] === h.when) || ['', 'Anytime'])[1]);
        if (same) { ops.push({ t: 'planEdit', dk: pd, id: same.id, before: { minutes: same.minutes, when: same.when, time: same.time }, label }); Object.assign(same, { minutes: h.minutes, when: h.when, time: h.when === 'time' ? h.time : '' }); }
        else { const it = P.makeItem(P.subjectById(h.subjectId) || null, h.name, pd); Object.assign(it, { minutes: h.minutes, when: h.when, time: h.when === 'time' ? h.time : '' }); items.push(it); ops.push({ t: 'plan', dk: pd, id: it.id, label }); }
      });
      savePlanDay(pd, items);
    }
  }
  function undoOp(entry, i) {
    const op = entry.dump && entry.dump.ops[i]; if (!op || op.undone) return;
    if (op.t === 'habit' && E.S.checks[op.dk]) delete E.S.checks[op.dk][op.id];
    if (op.t === 'min') {
      const b = op.before;
      b.items.forEach(x => {
        const it = E.S.plans[op.dk] && E.S.plans[op.dk].items.find(i2 => i2.id === x.id); if (!it) return;
        P.setDone(op.dk, x.id, x.done, x.actual);
        if (x.actual == null && !x.done) it.actual = null; // back to "not filled in"
      });
      const log = E.S.logs[op.dk] || (E.S.logs[op.dk] = {});
      if (b.log == null) delete log[op.field]; else log[op.field] = b.log;
      const c = E.S.checks[op.dk] || {}; Object.keys(c).forEach(h => { if (!b.checks[h] && E.S.subjects.some(x => x.minField === op.field && x.habit === h)) delete c[h]; });
      if (!Object.keys(log).length) delete E.S.logs[op.dk];
    }
    if (op.t === 'note') { const log = E.S.logs[op.dk] || {}; if (op.before) log[op.key] = op.before; else delete log[op.key]; }
    if (op.t === 'todoDone') { const t = E.S.todos.find(x => x.id === op.id); if (t) t.done = ''; }
    if (op.t === 'todo') E.S.todos = E.S.todos.filter(x => x.id !== op.id);
    if (op.t === 'reason') E.S.reasons = E.S.reasons.filter(x => x.id !== op.id);
    if (op.t === 'plan' || op.t === 'planEdit') {
      const p = E.S.plans[op.dk];
      if (p) {
        let items = clone(p.items);
        if (op.t === 'plan') items = items.filter(x => x.id !== op.id);
        else { const it = items.find(x => x.id === op.id); if (it) Object.assign(it, op.before); }
        savePlanDay(op.dk, items);
      }
    }
    if (op.dk && E.S.logs[op.dk] && !Object.keys(E.S.logs[op.dk]).length) delete E.S.logs[op.dk];
    op.undone = true;
    E.save();
  }
  function undoAll(entry) { if (entry.dump) entry.dump.ops.forEach((op, i) => { if (!op.undone) undoOp(entry, i); }); }

  // Save your words, read them (AI or built-in), fill everything in, and show what was done.
  async function dumpIt(text, out, after) {
    const e = addEntry(text, 'dump', E.todayKey());
    out.innerHTML = '<div class="rev"><p class="rev-reply">Saved ✓ Sorting it…</p></div>';
    let r;
    try { r = await understand(text, 'dump', e.date, e.id); } catch (err) { r = builtIn(text, 'dump'); r.why = err.message; }
    const cur = entryById(e.id); if (!cur) return;
    cur.read = r.source; cur.reply = r.reply || ''; cur.why = r.source === 'ai' ? '' : (r.why || ''); cur.retry = false;
    cur.ideas = (r.ideas || []).map(i => Object.assign({ id: 'i' + uid(), status: 'open' }, i)).filter(i => ideaChanges(i).length);
    try { applyDump(cur, r); }
    finally { out.innerHTML = dumpHtml(cur); }
    if (after) after(cur);
  }

  const OP_ICON = { habit: '✓', min: '⏱', note: '📝', todo: '☐', todoDone: '☑', reason: '💭', plan: '🗓', planEdit: '🗓' };
  function opText(op) {
    if (op.t === 'habit') return 'Checked off ' + op.label;
    if (op.t === 'min') return op.label + ': ' + fmtMin(op.was) + ' → ' + fmtMin(op.now);
    if (op.t === 'note') return op.label + ': ' + op.now;
    if (op.t === 'todo') return 'To-do: ' + op.label;
    if (op.t === 'todoDone') return 'Done: ' + op.label;
    if (op.t === 'reason') return 'Reason (' + (op.did ? 'did it' : 'didn\'t') + ') ' + op.label;
    const day = op.dk === E.todayKey() ? 'today' : E.long(E.parse(op.dk));
    return (op.t === 'plan' ? 'Plan for ' : 'Changed on plan for ') + day + ': ' + op.label;
  }
  // "Here's what I filled in", with Undo on each line and Undo all.
  function dumpHtml(e) {
    if (!e || !e.dump) return reviewHtml(e);
    const ops = e.dump.ops, live = ops.filter(o => !o.undone).length;
    let h = '<div class="rev dump" data-e="' + e.id + '">' + (e.reply ? '<p class="rev-reply">' + esc(e.reply) + '</p>' : '');
    h += '<div class="rev-box"><b>' + (ops.length ? 'Filled in' : 'Saved to your journal') + '</b>' +
      (ops.length ? '' : '<div class="dim" style="font-size:13px;margin-top:4px">Nothing to fill in this time. Your words are kept.</div>') +
      ops.map((op, i) => '<div class="dump-row' + (op.undone ? ' undone' : '') + '"><span class="dump-ic" aria-hidden="true">' + OP_ICON[op.t] + '</span><span class="dump-tx">' + esc(opText(op)) + '</span>' +
        (op.undone ? '<span class="dim dump-st">Undone</span>' : '<button class="chip small" data-undo="' + i + '">Undo</button>') + '</div>').join('') +
      (live > 1 ? '<div class="dlg-btns"><button class="btn ghost" data-undo="all">Undo all</button></div>' : '') +
      (e.read === 'built-in' && e.why ? '<div class="dim rev-note">Sorted without the AI (' + esc(e.why) + ').</div>' : '') + '</div>';
    const rest = reviewHtml(Object.assign({}, e, { reply: '', why: '', fill: null })); // idea questions, if any
    return h + rest.replace(/^<div class="rev" data-e="[^"]+">/, '').replace(/<\/div>$/, '') + '</div>';
  }
  function bindDump(root, after) {
    root.addEventListener('click', ev => {
      const b = ev.target.closest('[data-undo]'); if (!b) return;
      const card = b.closest('.rev[data-e]'), e = card && entryById(card.dataset.e); if (!e) return;
      if (b.dataset.undo === 'all') undoAll(e); else undoOp(e, +b.dataset.undo);
      card.outerHTML = dumpHtml(e);
      if (after) after(e);
    });
  }

  window.EJTalk = { openTodos, todosFor, addTodo, setTodo, removeTodo, removeReason, applyDump, undoOp, undoAll, dumpIt, dumpHtml, bindDump, addEntry, editEntry, removeEntry, entries, entryById, myHabits, understand, recheck, builtIn, normalize,
    fillRows, applyFill, ideaChanges, applyIdea, readEntry, retryReads, box, reviewHtml, bindReview, saveAndRead, editMyHabits, context };
})();

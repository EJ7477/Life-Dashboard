/* EJ Life Dashboard - goals and pace.
   Loads after data.js. Used by the Goals page, Plan page, Weekly Review and (Phase 5) the AI suggestion.
   Time comes in automatically from logged minutes (the Deep Log fields the Plan checklist fills).
   Pace answers: "am I on track, and what would it take to catch up?" */
(function () {
  'use strict';
  const E = window.EJ;

  const round5 = m => Math.max(0, Math.round(m / 5) * 5);
  const dur = m => (m < 60 ? m + 'm' : Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + (m % 60) + 'm' : ''));
  // Whole days from a to b (local dates; rounding absorbs clock-change days that are 23 or 25 hours).
  const daysBetween = (a, b) => Math.round((E.parse(b) - E.parse(a)) / 864e5);
  const weekKeys = mon => [0, 1, 2, 3, 4, 5, 6].map(i => E.key(E.addDays(mon, i)));

  const active = () => E.S.goalList.filter(g => g.status === 'active');
  const forSubject = sid => active().filter(g => g.subjects.indexOf(sid) > -1).sort((a, b) => a.priority - b.priority)[0] || null;
  const subj = sid => E.S.subjects.find(s => s.id === sid);

  // Minutes logged on day dk for the goal's subjects.
  function minutesOn(g, dk) {
    const log = E.S.logs[dk] || {};
    return g.subjects.reduce((t, sid) => { const s = subj(sid); return t + (s && s.minField ? (+log[s.minField] || 0) : 0); }, 0);
  }
  // Did the goal happen on day dk? (habit tick or any minutes)
  function didOn(g, dk) {
    const c = E.S.checks[dk] || {};
    return minutesOn(g, dk) > 0 || g.subjects.some(sid => { const s = subj(sid); return s && s.habit && c[s.habit]; });
  }

  // This week's numbers for any goal (Mon-Sun week containing day `dk`).
  function weekSummary(g, dk) {
    const mon = E.mondayOf(E.parse(dk)), keys = weekKeys(mon);
    const min = keys.reduce((t, k) => t + minutesOn(g, k), 0);
    const r = { min, mon: E.key(mon), target: 0, days: 0, daysTarget: 0, counter: null };
    if (g.type === 'weekly') r.target = +g.weeklyMinutes || 0;
    if (g.type === 'deadline') r.target = (+g.dailyTarget || 0) * 7;
    if (g.type === 'days') { r.daysTarget = (g.days || []).length; r.days = keys.filter(k => (g.days || []).indexOf(E.parse(k).getDay()) > -1 && didOn(g, k)).length; }
    if (g.counter) r.counter = { n: +(g.counter.weeks || {})[r.mon] || 0, target: +g.counter.target || 0, label: g.counter.label };
    return r;
  }

  const STATUS = { on: 'On track', little: 'A little behind', behind: 'Behind', done: 'Finished', paused: 'Paused', none: '' };
  const grade = ratio => (ratio >= 0.9 ? 'on' : ratio >= 0.6 ? 'little' : 'behind');

  // pace(goal, todayKey) -> { status, statusText, aim (minutes to aim for today, 0 = none), pct (0-1), line, catchUp, reason }
  function pace(g, today) {
    today = today || E.todayKey();
    const out = { status: 'none', statusText: '', aim: 0, pct: 0, line: '', catchUp: '', reason: '' };
    if (g.status === 'paused' || g.status === 'done') { out.status = g.status; out.statusText = STATUS[g.status]; return out; }
    const floor = +g.floor || 0, wk = weekSummary(g, today);

    if (g.type === 'deadline') {
      const p = g.progress || { done: 0, total: 0, unit: 'steps' };
      const left = Math.max(0, (+p.total || 0) - (+p.done || 0)), daysLeft = daysBetween(today, g.deadline);
      out.pct = p.total ? Math.min(1, p.done / p.total) : 0;
      out.line = p.done + ' of ' + p.total + ' ' + p.unit + ' · ' + (daysLeft >= 0 ? daysLeft + ' days to ' + E.nice(E.parse(g.deadline)) : 'deadline passed');
      if (!left) { out.status = 'on'; out.statusText = 'All ' + p.unit + ' done'; return out; }
      if (daysLeft <= 0) { out.status = 'behind'; out.statusText = STATUS.behind; out.aim = Math.max(floor, +g.dailyTarget || 0); out.catchUp = 'Deadline passed: pick a new date on this goal.'; return out; }
      const need = left * (+g.hoursPerUnit || 0) * 60 / daysLeft; // minutes per day from now on
      const last7 = [1, 2, 3, 4, 5, 6, 7].map(i => minutesOn(g, E.key(E.addDays(E.parse(today), -i))));
      const avg = last7.reduce((a, b) => a + b, 0) / 7;
      out.status = need ? grade(avg / need) : 'on';
      out.statusText = STATUS[out.status];
      out.aim = Math.min(120, Math.max(floor, round5(need))); // 2h = the biggest button; Goals page shows the full need
      out.catchUp = dur(round5(need)) + '/day gets you to ' + E.nice(E.parse(g.deadline)) + ' (last 7 days: ' + dur(round5(avg)) + '/day)';
      out.reason = left + ' ' + p.unit + ' left, ' + daysLeft + ' days to ' + E.nice(E.parse(g.deadline));
      return out;
    }

    if (g.type === 'weekly') {
      const target = +g.weeklyMinutes || 0;
      if (!target) { out.line = 'This week: ' + dur(wk.min); out.reason = g.payingFirst ? 'Paying jobs come first' : ''; out.aim = 0; return out; }
      const dayIdx = daysBetween(wk.mon, today);           // Mon = 0 ... Sun = 6
      const doneBefore = wk.min - minutesOn(g, today);    // what's logged before today
      const expected = target * dayIdx / 7;
      out.pct = Math.min(1, wk.min / target);
      out.line = 'This week ' + dur(wk.min) + ' of ' + dur(target);
      out.status = expected ? grade(doneBefore / expected) : 'on';
      out.statusText = STATUS[out.status];
      const left = Math.max(0, target - doneBefore), perDay = left / (7 - dayIdx);
      out.aim = left ? Math.min(120, Math.max(floor, round5(perDay))) : floor;
      out.catchUp = left ? dur(round5(perDay)) + '/day for the rest of the week hits ' + dur(target) : 'Weekly target met';
      out.reason = left ? dur(left) + ' left this week' : 'weekly target met';
      return out;
    }

    if (g.type === 'days') {
      const keys = weekKeys(E.parse(wk.mon)), sched = keys.filter(k => (g.days || []).indexOf(E.parse(k).getDay()) > -1);
      const past = sched.filter(k => k < today), missed = past.filter(k => !didOn(g, k)).length;
      out.pct = sched.length ? wk.days / sched.length : 0;
      out.line = wk.days + ' of ' + sched.length + ' days this week';
      out.status = missed === 0 ? 'on' : missed === 1 ? 'little' : 'behind';
      out.statusText = STATUS[out.status];
      const isDay = (g.days || []).indexOf(E.parse(today).getDay()) > -1;
      out.aim = isDay ? (+g.dailyTarget || 0) : 0;
      out.catchUp = isDay ? 'Today is a ' + g.name.toLowerCase() + ' day' : 'Rest day';
      out.reason = isDay ? 'scheduled today' : '';
      return out;
    }
    return out;
  }

  // Short hint for a Plan page card, like "Behind · aim 45m".
  function hint(sid, today) {
    const g = forSubject(sid); if (!g) return null;
    const p = pace(g, today); if (!p.aim && !p.statusText) return null;
    return { goal: g, pace: p, text: (p.statusText || '') + (p.aim ? (p.statusText ? ' · ' : '') + 'aim ' + dur(p.aim) : '') };
  }

  // Pause / resume / finish. Pausing also stops the linked habit from counting in your daily score.
  function setStatus(g, status) {
    const today = E.todayKey(), yesterday = E.key(E.addDays(E.now(), -1));
    const habits = g.subjects.map(subj).filter(s => s && s.habit).map(s => s.habit);
    habits.forEach(h => {
      const list = E.S.scoreRules[h] || (E.S.scoreRules[h] = []);
      const open = list.find(r => !r.to);
      if (status === 'paused' && !open) list.push({ from: today, to: '' });
      if (status !== 'paused' && open) { if (open.from > yesterday) list.splice(list.indexOf(open), 1); else open.to = yesterday; }
    });
    g.status = status;
    E.save();
  }

  E.Goals = { pace, hint, weekSummary, minutesOn, didOn, active, forSubject, setStatus, STATUS, dur, round5, daysBetween };
})();

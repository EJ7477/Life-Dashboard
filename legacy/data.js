/* EJ Life Dashboard - shared data layer. Every page loads this file first. */
(function () {
  const KEY = 'ej.dashboard.v1';
  const VERSION = 8; // 2 = Plan page and goals, 3 = journal and your own habits, 4 = edit mode (habit list, pages, layout, boxes), 5 = brain dump (to-dos, reasons), 6 = Planner page in the menu, 7 = Planner trackers (water, sleep, move, reading, check-in, days-since streaks, life wheel), 8 = ideas for later

  const BASE_HABITS = [
    { id: 'bible',   name: 'Bible',       scored: true },
    { id: 'guitar',  name: 'Guitar',      scored: true },
    { id: 'study',   name: 'Cyber study', scored: true },
    { id: 'agency',  name: 'Agency',      scored: true },
    { id: 'workout', name: 'Workout',     scored: true, workoutOnly: true },
    { id: 'prayer',  name: 'Prayer',      scored: true },
    { id: 'family',  name: 'Family time', scored: true },
    { id: 'lights',  name: 'Lights out',  scored: true },
    { id: 'clean',   name: 'Clean',       scored: true }
  ];
  const BASE_EXTRA = [ // tracked, not scored
    { id: 'home', name: 'Home' },
    { id: 'song', name: 'Song' }
  ];
  // Live lists, rebuilt from S.habitList by rebuildHabits(): HABITS = scored habits shown today, EXTRA = not scored, ALL_IDS = every habit ever (even removed ones).
  const HABITS = [], EXTRA = [], ALL_IDS = [];
  const WORKOUT_DOW = [2, 4, 6]; // Tue, Thu, Sat (Sun=0)
  const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const PAGES = [
    ['planner.html', 'Planner'], ['index.html', 'Dashboard'], ['today.html', 'Today'], ['dump.html', 'Brain Dump'], ['plan.html', 'Plan'], ['week.html', 'Week Rings'],
    ['grid.html', 'Habit Grid'], ['log.html', 'Deep Log'], ['review.html', 'Weekly Review'],
    ['goals.html', 'Goals'], ['money.html', 'Money'], ['schedule.html', 'Schedule'], ['links.html', 'Links']
  ];

  function t(d, b) { const o = {}; ['bible', 'guitar', 'study', 'agency', 'workout', 'prayer', 'family', 'lights', 'clean', 'home', 'song'].forEach((k, i) => { if (d.indexOf(k) > -1) o[k] = true; }); return o; }

  function seed() {
    return {
      v: 1,
      settings: { startDate: '2026-11-09', syncUrl: '', syncToken: '', lastSync: '' },
      goals: {
        guitarFloor: 10, studyFloor: 60, agencyFloor: 15,
        guitarDays: 7, studyDays: 7, agencyDays: 7, workoutsPerWeek: 3,
        cleanCarry: 0
      },
      checks: {
        '2026-11-09': t(['home', 'bible', 'guitar', 'study', 'prayer', 'family', 'lights']),
        '2026-11-10': t(['home', 'bible', 'guitar', 'study', 'workout', 'prayer', 'family', 'lights']),
        '2026-11-11': t(['home', 'bible', 'guitar', 'study'])
      },
      logs: {},
      reviews: {},
      money: { target: 1000, saved: 0, incomeFloor: 2000, roth: 100, log: [] },
      links: [
        ['Nightly Check-In', 'Clean streak and nightly habit check-offs', ''],
        ["EJ's Day Log", 'Tap-to-fill nightly log for cyber, agency, learning, events and journal', ''],
        ['Weekly Check-In', 'Sunday scoreboard, win and miss, calendar and workout days', ''],
        ['Life Planning Session, Part 2', 'Write-up of the seven-step planning session', ''],
        ["EJ's Game Plan, Fall 2026", 'Fall 2026 planning doc', ''],
        ['AscentLever 30-Day Log', 'Agency log', ''],
        ['EJ Money Plan (Nov 2026)', 'Budget and Roth IRA projections', ''],
        ['Quiet Progress habit tracker', 'Design inspiration for this dashboard', '']
      ]
    };
  }

  /* ---------- version 2 additions (Plan page, real goals) ---------- */
  // Colors come from style.css so every subject matches the app's look.
  const COLORS = { teal: '#37D3BD', lav: '#B7A8FF', pink: '#FF9AA8', sky: '#8E95CC', white: '#FFFFFF' };

  function defaultSubjects() {
    // habit = which existing check-in tick it fills; minField = which minutes field it adds to.
    return [
      { id: 'cyber',   name: 'Cybersecurity',    minutes: 60, color: 'teal',  hidden: false, habit: 'study',   minField: 'm_study' },
      { id: 'ai',      name: 'AI builds',        minutes: 30, color: 'lav',   hidden: false, habit: '',        minField: 'm_ai' },
      { id: 'pw',      name: 'Pressure washing', minutes: 60, color: 'sky',   hidden: false, habit: '',        minField: 'm_pw' },
      { id: 'guitar',  name: 'Guitar',           minutes: 30, color: 'pink',  hidden: false, habit: 'guitar',  minField: 'm_guitar' },
      { id: 'workout', name: 'Workout',          minutes: 45, color: 'white', hidden: false, habit: 'workout', minField: '' },
      { id: 'bible',   name: 'Bible study',      minutes: 20, color: 'lav',   hidden: false, habit: '',        minField: 'm_bible' },
      { id: 'agency',  name: 'Agency',           minutes: 20, color: 'sky',   hidden: true,  habit: 'agency',  minField: 'm_agency' }
    ];
  }

  function defaultPlanSettings() {
    return {
      cutoff: '12:00',        // before this = Morning plan, after = After-work update
      dayStart: '06:20',      // earliest time anything is placed
      lightsOut: '22:30',     // nothing is placed after this
      driveBefore: 40,        // minutes added before the first job
      driveAfter: 40,         // minutes added after the last job
      afterGap: 30,           // "After work" starts this long after work ends
      morningEnd: '12:00',    // used for "Morning" when there is no work that day
      afterEnd: '20:30',
      eveningStart: '20:30', eveningEnd: '22:00',
      workCalendarId: 'jlhtreeservice.com_ovb52vlbb8m7buklf2tom4i77g@group.calendar.google.com',
      timeZone: 'America/New_York',
      // Anchors are always busy, even if they are missing from the calendar. days: 0 = Sun ... 6 = Sat
      anchors: [
        { name: 'Bible time',              days: [0, 1, 2, 3, 4, 5, 6], start: '05:55', end: '06:20' },
        { name: 'Bible study (Rick Warren)', days: [6],               start: '08:30', end: '09:30' },
        { name: 'Weekly review',           days: [0],                 start: '19:00', end: '20:00' },
        { name: 'Family time',             days: [0, 1, 2, 3, 4, 5, 6], start: '20:30', end: '22:00' },
        { name: 'Prayer and memory verse', days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', end: '22:15' },
        { name: 'Lights out',              days: [0, 1, 2, 3, 4, 5, 6], start: '22:30', end: '23:59' }
      ]
    };
  }

  function defaultGoals() {
    return [
      { id: 'cyber', name: 'Google Cybersecurity Certificate', subjects: ['cyber'], type: 'deadline', deadline: '2026-12-29',
        progress: { done: 4, total: 9, unit: 'courses' }, hoursPerUnit: 20, dailyTarget: 60, floor: 20,
        next: 'Then Security+', why: '', status: 'active', priority: 1 },
      { id: 'ai', name: 'AI builds', subjects: ['ai'], type: 'weekly', weeklyMinutes: 210, dailyTarget: 30, floor: 0,
        counter: { label: 'projects finished this week', target: 1, weeks: {} }, why: '', status: 'active', priority: 3 },
      { id: 'pw', name: 'Pressure washing', subjects: ['pw'], type: 'weekly', weeklyMinutes: 0, dailyTarget: 0, floor: 0,
        payingFirst: true, why: 'A paying job always comes first.', status: 'active', priority: 0 },
      { id: 'guitar', name: 'Worship guitar', subjects: ['guitar'], type: 'weekly', weeklyMinutes: 210, dailyTarget: 30, floor: 10,
        why: '', status: 'active', priority: 4 },
      { id: 'workout', name: 'Lift', subjects: ['workout'], type: 'days', days: [2, 4, 6], dailyTarget: 45, floor: 0,
        why: '', status: 'active', priority: 2 },
      { id: 'agency', name: 'AscentLever agency', subjects: ['agency'], type: 'weekly', weeklyMinutes: 240, dailyTarget: 20, floor: 15,
        why: '', status: 'paused', priority: 9 }
    ];
  }

  // Adds anything version 2 needs. Only ADDS - never removes or renames old data.
  function ensureV2(s) {
    if (!Array.isArray(s.subjects)) s.subjects = defaultSubjects();
    if (!s.plans || typeof s.plans !== 'object') s.plans = {};
    if (!Array.isArray(s.goalList)) s.goalList = defaultGoals();
    const ps = defaultPlanSettings();
    s.planSettings = Object.assign(ps, s.planSettings || {});
    // scoreRules[habitId] = list of date ranges when that habit is NOT scored (for paused goals).
    if (!s.scoreRules || typeof s.scoreRules !== 'object') s.scoreRules = { agency: [{ from: '2026-11-30', to: '' }] };
    Object.keys(s.scoreRules).forEach(id => {
      const r = s.scoreRules[id];
      if (r && !Array.isArray(r)) s.scoreRules[id] = r.notScoredFrom ? [{ from: r.notScoredFrom, to: '' }] : [];
    });
    if (!s.checks) s.checks = {};
    if (!s.logs) s.logs = {};
    if (!s.reviews) s.reviews = {};
    // Version 3 (talk + journal): only new, empty places are added.
    if (!Array.isArray(s.journal)) s.journal = [];     // [{ id, at, date, text, src, read, reply, fill, ideas }]
    if (!Array.isArray(s.myHabits)) s.myHabits = [];   // your own habits: tracked on Today, never scored
    if (!s.talk || typeof s.talk !== 'object') s.talk = {};
    if (!s.talk.declined || typeof s.talk.declined !== 'object') s.talk.declined = {}; // idea topic -> day you said "No thanks"
    return ensureV4(s);
  }

  /* ---------- version 4 additions (edit mode) ---------- */
  // Everything here only ADDS new places to your data. Nothing old is changed, renamed or removed.
  function defaultAreas() {
    return AREAS0.map(a => ({ name: a[0], timing: a[1], goal: a[2], status: a[3] }));
  }
  function defaultRhythm() {
    return RHYTHM0.map(b => ({ title: b[0], rows: b[1].map(r => ({ when: r[0], what: r[1] })) }));
  }
  const AREAS0 = [
  ['Faith', 'Daily', 'Bible time every weekday (SOAP on a verse from the New Testament chapter), prayer every night, church on Sunday. Anchor verse: Romans 8:5.', 'Ongoing'],
  ['Music', 'Daily', 'Guitar 30 minutes a day (10-minute floor), sing one song a day, post one Instagram guitar cover each week.', 'Ongoing'],
  ['Marriage', 'Fall 2029', 'Wedding in fall 2029, propose about 6 months before. Readiness: $60k or more a year held for 6 months, and $15k to $20k saved.', 'Planning'],
  ['Money', 'From Nov 2026', '$1,000 starter emergency fund first, then a Roth IRA at $100 a month. Business and gear paid for from pressure washing profit.', 'In progress'],
  ['Career', 'Dec 29, 2026', 'Finish the Google Cybersecurity Certificate, then study for Security+.', 'In progress'],
  ['Health', 'Ongoing', 'Reach about 165 to 170 lb at 5 ft 8 in. Lift Tuesday, Thursday and Saturday, meal prep on Sundays, basketball with Curtis. Exact meals wait on the Instagram ideas.', 'In progress'],
  ['Agency', 'Weekly', 'AscentLever 3 to 4 hours a week (4 target, 3 floor): about 20 minutes on weeknights plus one 1 to 2 hour build block on the weekend.', 'Ongoing'],
  ['Weekly review', 'Sundays', 'Sunday around 7:00 PM, with Claude: review the week first, then plan the next one.', 'Ongoing']
];
  const RHYTHM0 = [
  ['Weekdays', [
    ['Before 6:36 AM', 'Wake at 5:45. Bible time: SOAP on a verse from the New Testament chapter. Daily question: Mon what it says about God, Tue about people and himself, Wed a command to obey, Thu a promise to trust, Fri a warning to heed.'],
    ['6:36 AM', 'Out the door'], ['6:36 to 7:15 AM', 'Drive to work: sermon, worship and prayer the whole way'], ['7:15 AM', 'Arrive at work'],
    ['Drive home', 'Tuesday and Thursday: cybersecurity review (NotebookLM podcasts or Gemini voice quizzes). Other weekdays: call Dri.'],
    ['About 6:00 to 8:30 PM', 'Solo block: workout on Tue, Thu and Sat, cybersecurity study 1 to 1.5 hours, agency about 20 minutes, guitar'],
    ['8:30 to 10:00 PM', 'Family time with parents'], ['10:00 PM', 'Prayer, phone away'], ['10:30 PM', 'Lights out']]],
  ['Weekends', [
    ['Saturday 8:00 to 8:30 AM', 'Wake up'], ['Saturday 8:30 to 9:30 AM', 'Bible study with a Rick Warren method'], ['Saturday', 'Lift. Basketball with Curtis on weekends.'],
    ['Sunday morning', 'Church. Leave by 7:00 AM on worship team days, otherwise as late as 9:15 AM.'], ['Sunday early afternoon', 'Meal prep'], ['Sunday about 7:00 PM', 'Weekly Review and Planning with Claude']]],
  ['Early day or late day', [
    ['By 5:00 PM or earlier', 'Everything on the every-day list plus the bonuses: full 30-minute guitar, study up to 90 minutes, a longer agency block, the sung song, piano and dribbling.'],
    ['After 5:00 PM', 'Every-day list only: Bible time and drive, 10-minute guitar floor, at least 1 hour of cybersecurity study, 15 to 20 minutes of agency, family time 8:30 to 10:00, prayer at 10:00, lights out 10:30, and a workout on Tue, Thu and Sat.']]]
];

  function ensureV4(s) {
    if (!Array.isArray(s.habitList)) {
      // Same habits, same order, same scoring as before. "bar" = place on the Dashboard's weekly bars (0 = not shown).
      const bars = { guitar: [1, 'Guitar'], study: [2, 'Cyber study'], agency: [3, 'Agency'], workout: [4, 'Workouts'], bible: [5, 'Bible'], clean: [6, 'Clean'] };
      s.habitList = BASE_HABITS.map(h => ({ id: h.id, name: h.name, scored: true, workoutOnly: !!h.workoutOnly }))
        .concat(BASE_EXTRA.map(h => ({ id: h.id, name: h.name, scored: false, workoutOnly: false })))
        .map(h => Object.assign(h, { from: '', off: [], bar: bars[h.id] ? bars[h.id][0] : 0, barLabel: bars[h.id] ? bars[h.id][1] : '' }));
    }
    if (!Array.isArray(s.pageList)) s.pageList = PAGES.map(p => ({ id: p[0], file: p[0], name: p[1], hidden: false, custom: false }));
    if (!s.layout || typeof s.layout !== 'object') s.layout = {};      // layout[pageKey] = { order: [sectionIds], hidden: [sectionIds], items: [hiddenItemKeys] }
    if (!s.customBoxes || typeof s.customBoxes !== 'object') s.customBoxes = {}; // customBoxes[pageKey] = [{ id, title, type: 'note'|'list', text, items: [{ t, done }] }]
    if (!s.texts || typeof s.texts !== 'object') s.texts = {};         // texts[key] = your own wording for a page title or heading
    if (!Array.isArray(s.areas)) s.areas = defaultAreas();
    if (!Array.isArray(s.rhythm)) s.rhythm = defaultRhythm();
    return ensureV5(s);
  }

  /* ---------- version 5 additions (brain dump) ---------- */
  // Only new, empty places are added. The Brain Dump page is added to your menu once, right after Today.
  function ensureV5(s) {
    if (!Array.isArray(s.todos)) s.todos = [];     // [{ id, text, added: day, done: day or '' }]  errands, no times
    if (!Array.isArray(s.reasons)) s.reasons = []; // [{ id, date, about, did: true/false, text, entry }]  why you did or didn't do something
    if (!s.talk.dumpPage && Array.isArray(s.pageList)) {
      if (!s.pageList.some(p => p.file === 'dump.html')) {
        const at = s.pageList.findIndex(p => p.file === 'today.html');
        s.pageList.splice(at > -1 ? at + 1 : s.pageList.length, 0, { id: 'dump.html', file: 'dump.html', name: 'Brain Dump', hidden: false, custom: false });
      }
      s.talk.dumpPage = true; // added once; if you hide or move it later, it stays how you left it
    }
    // Version 6: the Planner page goes first in your menu, once.
    if (!s.talk.plannerPage && Array.isArray(s.pageList)) {
      if (!s.pageList.some(p => p.file === 'planner.html')) s.pageList.unshift({ id: 'planner.html', file: 'planner.html', name: 'Planner', hidden: false, custom: false });
      s.talk.plannerPage = true;
    }
    return ensureV7(s);
  }

  /* ---------- version 7 additions (Planner trackers) ---------- */
  // Only new, empty places. daily[day] = { water, sleep, move, pages, mood, energy }.
  function ensureV7(s) {
    if (!s.daily || typeof s.daily !== 'object') s.daily = {};
    s.trackers = Object.assign({ name: 'EJ', water: 8, sleep: 8, move: 30, pages: 20, book: '' }, s.trackers || {});
    if (!Array.isArray(s.quits)) s.quits = [];       // days-since streaks: [{ id, name, since: day, best }]
    if (!s.wheel || typeof s.wheel !== 'object') s.wheel = {};
    if (!s.wheel.scores || typeof s.wheel.scores !== 'object') s.wheel.scores = {};   // life area name -> 1..10
    if (!Array.isArray(s.wheel.history)) s.wheel.history = [];                         // [{ week: monday, scores }]
    // Version 8: ideas for later (things to do when there's room, videos, workout and AI build ideas).
    if (!Array.isArray(s.ideas)) s.ideas = [];         // [{ id, text, kind: 'idea'|'video'|'workout'|'ai', added: day, used: day or '' }]
    return s;
  }

  let S, LOAD_PROBLEM = '';
  function load() {
    let raw = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    if (raw == null) {
      // Brand-new device: start from the starter data.
      S = ensureV2(seed()); S.v = VERSION;
      localStorage.setItem(KEY, JSON.stringify(S));
      return S;
    }
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (e) { parsed = null; }
    if (!parsed || typeof parsed !== 'object' || !parsed.v) {
      // Saved data looks damaged. Keep a copy and DO NOT overwrite it automatically.
      try { localStorage.setItem(KEY + '.damaged-' + Date.now(), raw); } catch (e) { /* storage full */ }
      LOAD_PROBLEM = 'Your saved data could not be read. A copy was kept. Try "Restore from Sheet" on the Goals page.';
      S = ensureV2(seed()); S.v = VERSION;
      return S;
    }
    S = parsed;
    if (S.v < VERSION) {
      // One-time upgrade. First keep an untouched copy of the old data (".before-v2", ".before-v3").
      try { if (localStorage.getItem(KEY + '.before-v' + VERSION) == null) localStorage.setItem(KEY + '.before-v' + VERSION, raw); } catch (e) { /* ignore */ }
      ensureV2(S);
      S.v = VERSION;
      localStorage.setItem(KEY, JSON.stringify(S));
    } else {
      ensureV2(S);
    }
    return S;
  }
  load();
  // Ask the browser to keep this data even when the phone is low on space (granted for home-screen apps).
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* older browsers */ }

  let timer = null;
  function save() {
    localStorage.setItem(KEY, JSON.stringify(S));
    clearTimeout(timer);
    timer = setTimeout(push, 1500);
  }

  /* ---------- dates ---------- */
  const pad = n => (n < 10 ? '0' : '') + n;
  const key = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = k => { const p = k.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  // "Now" in New York time, as a Date whose day/hour/minute read as New York wall-clock time.
  // EJ lives in New York; a device set to another zone (this PC is on Central) must not shift the day.
  const TZ = 'America/New_York';
  let nyFmt = null;
  try { nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' }); } catch (e) { nyFmt = null; }
  function now() {
    if (!nyFmt) return new Date();
    const p = {}; nyFmt.formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
    return new Date(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
  }
  const todayKey = () => key(now());
  // Is this habit tracked on day k? (A habit added later, or removed for a while, doesn't change days outside its dates.)
  const habitOn = (h, k) => (!h.from || k >= h.from) && !(h.off || []).some(r => r.from && k >= r.from && (!r.to || k <= r.to));
  // Habits tracked on day k, scored ones first (the order the pages show them).
  const habitsOn = k => { const l = (S.habitList || []).filter(h => habitOn(h, k)); return l.filter(h => h.scored).concat(l.filter(h => !h.scored)); };
  function rebuildHabits() {
    const tk = todayKey();
    HABITS.length = 0; EXTRA.length = 0; ALL_IDS.length = 0;
    (S.habitList || []).forEach(h => {
      ALL_IDS.push(h.id);
      if (!habitOn(h, tk)) return;
      (h.scored ? HABITS : EXTRA).push(h);
    });
  }
  const mondayOf = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const nice = d => MONTHS[d.getMonth()] + ' ' + d.getDate();
  const long = d => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getDay()] + ', ' + nice(d);

  /* ---------- scoring ---------- */
  const isWorkoutDay = d => WORKOUT_DOW.indexOf(d.getDay()) > -1;
  // True when a habit doesn't count toward the score on day k (for example Agency while it's paused).
  function scoreOff(id, k) {
    const list = (S.scoreRules || {})[id];
    return Array.isArray(list) && list.some(r => r.from && k >= r.from && (!r.to || k <= r.to));
  }
  function dayInfo(k) {
    const c = S.checks[k] || {};
    const d = parse(k);
    const logged = ALL_IDS.some(id => c[id]);
    const wd = isWorkoutDay(d);
    let needed = 0, done = 0;
    (S.habitList || []).forEach(h => { if (!h.scored || !habitOn(h, k)) return; if (h.workoutOnly && !wd) return; if (scoreOff(h.id, k)) return; needed++; if (c[h.id]) done++; });
    return { key: k, date: d, logged, workoutDay: wd, needed, done, score: logged && needed ? done / needed : null, c };
  }
  function toggle(k, id) {
    const c = S.checks[k] || (S.checks[k] = {});
    c[id] = !c[id];
    if (!c[id]) delete c[id];
    save();
  }
  function week(mon) { const a = []; for (let i = 0; i < 7; i++) a.push(dayInfo(key(addDays(mon, i)))); return a; }
  function avg(list) { const v = list.filter(x => x.score != null); return v.length ? v.reduce((s, x) => s + x.score, 0) / v.length : null; }

  function streaks() {
    const start = parse(S.settings.startDate);
    const carry = +S.goals.cleanCarry || 0;
    const today = now(); today.setHours(0, 0, 0, 0);
    // current: walk back from today (or yesterday if today not ticked yet)
    let d = today;
    if (!(S.checks[key(d)] || {}).clean) d = addDays(d, -1);
    let cur = 0;
    while (d >= start && (S.checks[key(d)] || {}).clean) { cur++; d = addDays(d, -1); }
    if (d < start && cur > 0) cur += carry;
    // best
    let best = 0, run = 0;
    for (let x = new Date(start); x <= today; x = addDays(x, 1)) {
      if ((S.checks[key(x)] || {}).clean) run = (x.getTime() === start.getTime() ? carry : run) + 1;
      else run = 0;
      best = Math.max(best, run);
    }
    return { cur, best };
  }

  /* ---------- ui helpers ---------- */
  const CHECK = '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>';
  function ring(p, size, stroke, color) {
    const r = (size - stroke) / 2, C = 2 * Math.PI * r, v = p == null ? 0 : Math.max(0, Math.min(1, p));
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '">' +
      '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" style="stroke:var(--card2)" stroke-width="' + stroke + '"/>' +
      (v > 0 ? '<circle cx="' + size / 2 + '" cy="' + size / 2 + '" r="' + r + '" fill="none" style="stroke:' + (color || 'var(--teal)') + '" stroke-width="' + stroke +
      '" stroke-linecap="round" stroke-dasharray="' + (v * C).toFixed(1) + ' ' + C.toFixed(1) + '" transform="rotate(-90 ' + size / 2 + ' ' + size / 2 + ')"/>' : '') + '</svg>';
  }
  const pct = p => (p == null ? '-' : Math.round(p * 100) + '%');

  function nav(active) {
    const el = document.getElementById('nav');
    if (!el) return;
    el.className = 'top';
    el.innerHTML = (S.pageList || []).filter(p => !p.hidden).map(p => '<a href="' + esc(p.file) + '" class="' + (p.file === active ? 'on' : '') + '">' + esc(p.name) + '</a>').join('');
    // On a phone the menu is one row you swipe. Start it scrolled so the current page is visible.
    const on = el.querySelector('a.on');
    if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = Math.max(0, on.offsetLeft - 24);
    const s = document.createElement('div'); s.className = 'sync'; s.id = 'syncState';
    s.textContent = S.settings.syncUrl ? 'Backup on' : 'Backup off (set it up in Goals)';
    document.body.appendChild(s);
    if (LOAD_PROBLEM) {
      const b = document.createElement('div'); b.className = 'card warn'; b.textContent = LOAD_PROBLEM;
      el.parentNode.insertBefore(b, el.nextSibling);
    }
  }

  /* ---------- in-app dialogs (instead of alert / confirm / prompt) ---------- */
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // dialog({ title, html, buttons: [{ label, value, ghost }] }) -> Promise of the button value (null if closed).
  // onOpen(box, close) lets a page wire up its own controls inside the dialog.
  function dialog(o) {
    return new Promise(resolve => {
      const back = document.createElement('div'); back.className = 'dlg-back';
      const box = document.createElement('div'); box.className = 'dlg'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      box.innerHTML = (o.title ? '<h2>' + esc(o.title) + '</h2>' : '') + (o.html || '') +
        '<div class="dlg-btns">' + (o.buttons || [{ label: 'OK', value: true }]).map((b, i) =>
          '<button class="btn' + (b.ghost ? ' ghost' : '') + '" data-i="' + i + '">' + esc(b.label) + '</button>').join('') + '</div>';
      back.appendChild(box); document.body.appendChild(back);
      let done = false;
      const close = v => { if (done) return; done = true; back.remove(); document.removeEventListener('keydown', key); resolve(v); };
      const key = e => { if (e.key === 'Escape') close(null); };
      document.addEventListener('keydown', key);
      back.addEventListener('click', e => { if (e.target === back) close(null); });
      box.querySelectorAll('.dlg-btns button').forEach(btn => btn.onclick = () => {
        const b = o.buttons ? o.buttons[+btn.dataset.i] : { value: true };
        const v = typeof b.value === 'function' ? b.value(box) : b.value;
        if (v !== undefined) close(v); // a function can return undefined to keep the dialog open
      });
      if (o.onOpen) o.onOpen(box, close);
      const first = box.querySelector('input,select,textarea'); if (first && o.focus !== false) setTimeout(() => first.focus(), 50);
    });
  }
  const ask = (title, text, yes, no) => dialog({ title, html: '<p class="muted">' + esc(text) + '</p>', buttons: [{ label: no || 'Cancel', value: false, ghost: true }, { label: yes || 'OK', value: true }] });
  function syncMsg(txt, cls) { const s = document.getElementById('syncState'); if (s) { s.textContent = txt; s.className = 'sync ' + (cls || ''); } }

  /* ---------- Google Sheet backup ---------- */
  function payload() { const o = JSON.parse(JSON.stringify(S)); o.settings.syncUrl = ''; o.settings.syncToken = ''; return o; }
  /* Two-device guard. Each device has its own id and remembers which version of the Sheet copy it last
     saved or restored ("baseRev"). The script refuses to overwrite a newer copy saved by another device,
     and the app asks what to do. Kept in its own key, outside your data, so it never travels to another device. */
  const DEVICE_KEY = KEY + '.device';
  function device() {
    let d = null; try { d = JSON.parse(localStorage.getItem(DEVICE_KEY)); } catch (e) { d = null; }
    if (!d || !d.id) { d = { id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8), baseRev: 0 }; localStorage.setItem(DEVICE_KEY, JSON.stringify(d)); }
    return d;
  }
  function setBaseRev(rev) { const d = device(); d.baseRev = +rev || 0; localStorage.setItem(DEVICE_KEY, JSON.stringify(d)); }
  function deviceName() {
    const u = navigator.userAgent || '';
    return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) ? 'iPad' : /Android/.test(u) ? 'Android phone' : /Windows/.test(u) ? 'Windows computer' : /Mac/.test(u) ? 'Mac' : 'another device';
  }
  // "2026-12-07 21:40" (New York) -> "Dec 7 at 9:40 PM"
  function niceStamp(st) {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(st || '')) return '';
    const h = +st.slice(11, 13), m = st.slice(14, 16);
    return nice(parse(st.slice(0, 10))) + ' at ' + ((h % 12) || 12) + (m === '00' ? '' : ':' + m) + ' ' + (h < 12 ? 'AM' : 'PM');
  }

  // Sends the whole copy to the Sheet and reads the script's answer, so "Backed up" is only shown when it really worked.
  // Returns { ok, error, conflict }. On failure it tries again in 2 minutes, and when the phone gets signal back.
  // force = true only when you chose "Keep this device's copy".
  let retryTimer = null;
  async function push(force) {
    if (!S.settings.syncUrl) return { ok: false, error: 'No backup link yet' };
    clearTimeout(retryTimer); retryTimer = null;
    syncMsg('Backing up...');
    const dev = device();
    let res;
    try {
      const r = await fetch(S.settings.syncUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ token: S.settings.syncToken, data: payload(), habits: HABITS.concat(EXTRA).map(h => h.id).concat((S.myHabits || []).map(h => h.id)),
          device: dev.id, deviceName: deviceName(), baseRev: dev.baseRev, force: force === true }) });
      let j = null; try { j = JSON.parse(await r.text()); } catch (e) { j = null; }
      if (j && j.ok) res = { ok: true, rev: j.rev };
      else if (j && j.conflict) res = { ok: false, conflict: true, by: j.by, at: niceStamp(j.at), error: 'Your Sheet has newer data from ' + (j.by || 'another device') };
      else res = { ok: false, error: j && j.error === 'bad secret' ? 'Secret word does not match the script' : (j && j.error) || 'The script did not answer' };
    } catch (e) { res = { ok: false, error: 'No connection' }; }
    if (res.ok) {
      if (res.rev) setBaseRev(res.rev);
      S.settings.lastSync = new Date().toISOString(); // a moment in time (not a date), so toISOString is fine here
      localStorage.setItem(KEY, JSON.stringify(S));
      syncMsg('Backed up ' + now().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), 'ok');
    } else if (res.conflict) {
      syncMsg('Backup paused: newer data in your Sheet', 'err'); // no automatic retry: you decide
      conflictDialog(res, false);
    } else {
      syncMsg('Backup failed (' + res.error + '), will retry', 'err');
      retryTimer = setTimeout(push, 120000);
    }
    return res;
  }
  // Asks what to do when the Sheet has newer data from another device. Shown once per visit unless asked for.
  let conflictOpen = false;
  async function conflictDialog(res, always) {
    try { if (!always && sessionStorage.getItem('ej.conflictAsked')) return; sessionStorage.setItem('ej.conflictAsked', '1'); } catch (e) { /* fine */ }
    if (conflictOpen) return; conflictOpen = true;
    const choice = await dialog({
      title: 'Your Sheet has newer data',
      html: '<p class="muted">Your ' + esc(res.by || 'other device') + ' saved to your Google Sheet' + (res.at ? ' on ' + esc(res.at) : '') +
        '. So this device did <b>not</b> overwrite it. Everything on this device is still safe.</p>' +
        '<p class="muted"><b>Get the newer copy</b> replaces what is on this device with the Sheet (this device\'s data is kept as a safety copy first).<br>' +
        '<b>Keep this device\'s copy</b> replaces the Sheet with this device.</p>',
      buttons: [{ label: 'Decide later', value: 'later', ghost: true }, { label: "Keep this device's copy", value: 'keep', ghost: true }, { label: 'Get the newer copy', value: 'get' }]
    });
    conflictOpen = false;
    if (choice === 'get') {
      try { await restore(); location.reload(); } catch (e) { syncMsg('Could not get the newer copy: ' + e.message, 'err'); }
    } else if (choice === 'keep') {
      await push(true);
    }
  }
  window.addEventListener('online', () => { if (retryTimer) push(); });

  // Replace everything on this device with a copy (from the Sheet or a downloaded file).
  // The data that was here is kept first under "<key>.before-<why>", so it can be recovered.
  function replaceAll(obj, why) {
    if (!obj || typeof obj !== 'object' || !obj.v || !obj.checks || !obj.logs || !obj.settings) throw new Error('That is not a copy of this dashboard.');
    const cur = localStorage.getItem(KEY);
    if (cur != null) localStorage.setItem(KEY + '.before-' + why, cur);
    const keep = S.settings;
    obj.settings = Object.assign({}, obj.settings, { syncUrl: keep.syncUrl, syncToken: keep.syncToken });
    localStorage.setItem(KEY, JSON.stringify(obj)); // the page reloads next; load() then upgrades it if it's older
  }
  async function restore() {
    if (!S.settings.syncUrl) throw new Error('Add your backup URL first.');
    let j = null;
    try { const r = await fetch(S.settings.syncUrl + '?token=' + encodeURIComponent(S.settings.syncToken || '')); j = JSON.parse(await r.text()); }
    catch (e) { throw new Error('Could not reach your Sheet.'); }
    if (j && j.error === 'bad secret') throw new Error('Secret word does not match the script.');
    if (!j || !j.v) throw new Error('No backup found in the Sheet.');
    const rev = j._backup ? j._backup.rev : 0;
    delete j._backup;
    replaceAll(j, 'restore');
    setBaseRev(rev); // this device is now up to date with the Sheet
  }
  function importText(text) {
    let o; try { o = JSON.parse(text); } catch (e) { throw new Error('That file could not be read.'); }
    if (o && typeof o === 'object') delete o._backup;
    replaceAll(o, 'import');
  }
  function exportJson() {
    const b = new Blob([JSON.stringify(payload(), null, 2)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = 'ej-dashboard-backup-' + key(now()) + '.json'; a.click();
  }

  rebuildHabits();
  window.EJ = {
    get S() { return S; }, HABITS, EXTRA, ALL_IDS, DAYS, MONTHS,
    save, key, parse, addDays, todayKey, mondayOf, nice, long, isWorkoutDay,
    dayInfo, toggle, week, avg, streaks, ring, pct, nav, CHECK, push, restore, exportJson, importText, conflictDialog,
    reload: () => { const r = load(); rebuildHabits(); return r; }, esc, dialog, ask, COLORS, KEY, scoreOff, now, TZ, habitOn, habitsOn, rebuildHabits
  };
})();

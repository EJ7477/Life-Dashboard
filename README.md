# EJ Life Dashboard

EJ's personal habit/goal tracker. Single-page app (`index.html`, no build step),
deployed on Netlify. Data lives in the browser (localStorage `life-dash-final`)
and, once signed in, syncs to Supabase (see `sync-final.js`).

## Layout
- `index.html` — the current dashboard (Dec 24, 2026 redesign, Version E;
  Dec 29, 2026 flight build): one-screen widget wall, progress
  bars/percentages/rings everywhere, tap-anything progress sheets, full edit
  mode with drag-reorder, custom colors, widgets, real daily rollover with a
  kept day log (`S.dayLog`), an editable calendar (`S.calendarEvents`, Google
  Calendar add-links + .ics export), one brain dump (Talk card), a
  Someday/Maybe list (`S.someday` — Chester appends
  `{id,text,done,source,url,note,addedBy,createdAt}` items there for
  Instagram videos / AI-email tasks), and an on-device Chester sorter chat
  (no LLM key in the frontend; a real model chat needs a backend EJ approves).
- `login.html` + `config.js` + `sync-final.js` — Supabase login and sync.
  `config.js` holds only the publishable key (public by design; row-level
  security protects the data). Never commit passwords or secret keys.
- `legacy/` — the previous 13-page dashboard (Today/Plan/Goals/Deep Log/…),
  kept for reference and rollback. Its talk features ("Talk about my day",
  "Talk my plan", Brain dump, Journal) live in `legacy/talk.js`.
- Icons (`icon-*.png`) are binary and deploy with the Netlify zip; they are
  not in this repo because the GitHub connector pushes UTF-8 text only.

## Workflow (EJ's standard, Dec 24, 2026)
Work on a branch, open a pull request with a clear description, write commit
messages that say what changed and why, deploy to the Netlify preview first,
and promote to production only with EJ's approval. Previous versions stay in
history so nothing breaks irrecoverably.

## Sites
- Production: https://iridescent-crisp-285d1c.netlify.app
- Preview: https://lucky-kulfi-0f816f.netlify.app

/* EJ Life Dashboard - Supabase login + sync for the single-page redesign.
   Added Dec 24, 2026: the redesign shipped without the login EJ asked for.
   - Auth guard: no Supabase session -> bounce to login.html before render.
   - State blob (localStorage 'life-dash-final') syncs to
     settings.prefs.final_blob with a revision counter (final_rev), kept
     separate from the legacy dashboard_blob so neither clobbers the other.
   - Server newer on load -> adopt (old local kept as .before-supabase-pull)
     and reload once. Save -> debounced push; conflict -> pull, never clobber.
   - Assistant (Chester) saves preserve the server money section; RLS also
     blocks assistant money writes server-side.
   localStorage stays the instant/offline cache. */
(function () {
  var CFG = window.SUPABASE_CONFIG || {};
  var URL_ = CFG.SUPABASE_URL, KEY = CFG.SUPABASE_ANON_KEY;
  var REF = (URL_ || '').replace('https://', '').split('.')[0];
  var TOKEN_KEY = 'sb-' + REF + '-auth-token';
  var BLOB_KEY = 'life-dash-final';
  var META_KEY = 'life-dash-final.sync'; // { rev, ownerId, role }

  function session() {
    try {
      var s = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
      if (s && s.access_token) return s;
      if (s && s.currentSession && s.currentSession.access_token) return s.currentSession;
      return null;
    } catch (e) { return null; }
  }
  if (!session()) {
    location.replace('login.html?next=index.html');
    return;
  }
  // Supabase access tokens expire (~1h). Refresh before giving up, or sync
  // silently goes "offline" while the guard still sees a stale token.
  function sessionExpired(sess) {
    if (!sess) return true;
    if (sess.expires_at) return Date.now() / 1000 > sess.expires_at - 60;
    return false;
  }
  function refreshSession() {
    var sess = session();
    if (!sess || !sess.refresh_token) return Promise.reject(new Error('no refresh token'));
    return fetch(URL_ + '/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { 'apikey': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: sess.refresh_token })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.access_token) throw new Error('refresh failed');
        try { localStorage.setItem(TOKEN_KEY, JSON.stringify(j)); } catch (e) {}
        return j;
      });
    });
  }
  function ensureSession() {
    var sess = session();
    if (sess && !sessionExpired(sess)) return Promise.resolve(sess);
    return refreshSession().catch(function () {
      try { localStorage.removeItem(TOKEN_KEY); } catch (e) {}
      location.replace('login.html?next=index.html');
      throw new Error('session expired');
    });
  }
  function meta() { try { return JSON.parse(localStorage.getItem(META_KEY)) || {}; } catch (e) { return {}; } }
  function setMeta(m) { try { localStorage.setItem(META_KEY, JSON.stringify(Object.assign(meta(), m))); } catch (e) {} }
  function msg(t) { var s = document.getElementById('syncState'); if (s) s.textContent = t; }
  function api(path, opts) {
    opts = opts || {};
    var s = session();
    opts.headers = Object.assign({
      'apikey': KEY,
      'Authorization': 'Bearer ' + (s ? s.access_token : KEY),
      'Content-Type': 'application/json'
    }, opts.headers || {});
    return fetch(URL_ + path, opts).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {}
        if (!r.ok) { var e = new Error((j && (j.message || j.hint)) || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }

  var profile = null, ownerId = null, serverMoney = null, pushTimer = null, pushing = false, pendingPush = false, readyDone = false;

  function loadProfile() {
    var s = session(), uid = s && s.user && s.user.id;
    if (!uid) return Promise.reject(new Error('no user in session'));
    return api('/rest/v1/profiles?id=eq.' + uid + '&select=id,role,acts_for,display_name')
      .then(function (rows) {
        if (!rows || !rows.length) throw new Error('no profile row for this login');
        profile = rows[0]; ownerId = profile.acts_for || profile.id;
        setMeta({ ownerId: ownerId, role: profile.role });
        return profile;
      });
  }
  function fetchSettings() {
    return api('/rest/v1/settings?owner_id=eq.' + ownerId + '&select=owner_id,prefs,updated_at')
      .then(function (rows) { return rows && rows.length ? rows[0] : null; });
  }
  var ready = ensureSession().then(loadProfile).then(fetchSettings).then(function (row) {
    var prefs = (row && row.prefs) || {};
    var serverBlob = prefs.final_blob || null, serverRev = +prefs.final_rev || 0;
    var localRev = +meta().rev || 0;
    if (serverBlob && serverBlob.money) serverMoney = serverBlob.money;
    if (serverBlob && serverRev > localRev) {
      var cur = localStorage.getItem(BLOB_KEY);
      if (cur != null) { try { localStorage.setItem(BLOB_KEY + '.before-supabase-pull', cur); } catch (e) {} }
      localStorage.setItem(BLOB_KEY, JSON.stringify(serverBlob));
      setMeta({ rev: serverRev });
      if (!sessionStorage.getItem('ej.finalSyncReloaded')) {
        sessionStorage.setItem('ej.finalSyncReloaded', '1');
        location.reload();
        return;
      }
    }
    readyDone = true;
    msg('Synced with Supabase');
    if (!serverBlob || pendingPush) schedulePush(); // seed server copy / flush saves made while loading
  }).catch(function (e) {
    // Missing profile (e.g. auth user deleted+recreated, which cascades the
    // profile row away) must not hard-fail the dashboard: stay usable on
    // local data and say sync needs the profile relinked.
    msg(/no profile/.test(e && e.message || '')
      ? 'Signed in — sync needs profile relink (see Chester)'
      : 'Sync offline — saved on this device');
  });

  function schedulePush() {
    pendingPush = true;
    msg('Saving…');
    clearTimeout(pushTimer);
    pushTimer = setTimeout(push, 900);
  }
  function push() {
    if (pushing) { pendingPush = true; return; }
    if (!ownerId) { // profile still loading (or missing): keep the save queued, flush when ready
      if (!readyDone) { pendingPush = true; return; }
      msg('Signed in — sync needs profile relink (see Chester)');
      return;
    }
    pendingPush = false;
    var blob;
    try { blob = JSON.parse(localStorage.getItem(BLOB_KEY) || 'null'); } catch (e) { return; }
    if (!blob) return;
    if (profile && profile.role === 'assistant' && serverMoney) blob.money = serverMoney;
    pushing = true;
    fetchSettings().then(function (row) {
      var prefs = (row && row.prefs) || {};
      var serverRev = +prefs.final_rev || 0, localRev = +meta().rev || 0;
      if (serverRev > localRev && prefs.final_blob) { // someone else saved newer: pull, never clobber
        localStorage.setItem(BLOB_KEY + '.before-supabase-pull', localStorage.getItem(BLOB_KEY) || '');
        localStorage.setItem(BLOB_KEY, JSON.stringify(prefs.final_blob));
        setMeta({ rev: serverRev });
        location.reload();
        return;
      }
      var nextRev = serverRev + 1;
      var nextPrefs = Object.assign({}, prefs, { final_blob: blob, final_rev: nextRev });
      var body = { owner_id: ownerId, prefs: nextPrefs };
      return api('/rest/v1/settings?on_conflict=owner_id', {
        method: 'POST',
        headers: { 'Prefer': 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(body)
      }).then(function () {
        setMeta({ rev: nextRev });
        if (blob.money) serverMoney = blob.money;
        msg('Saved · synced with Supabase');
        if (pendingPush) schedulePush();
      });
    }).catch(function (e) {
        if (e && e.status === 401) { // token died mid-session: refresh once, then retry the save
          refreshSession().then(function () { pendingPush = true; schedulePush(); },
            function () { msg('Session expired — log in again to sync'); });
        } else {
          pendingPush = true; // retry on next save / when back online
          msg('Sync offline — saved on this device');
        }
      })
      .then(function () { pushing = false; });
  }
  function logout() {
    var s = session();
    var done = function () {
      localStorage.removeItem(TOKEN_KEY);
      location.replace('login.html?next=index.html');
    };
    if (!s) return done();
    fetch(URL_ + '/auth/v1/logout', {
      method: 'POST',
      headers: { 'apikey': KEY, 'Authorization': 'Bearer ' + s.access_token }
    }).then(done, done);
  }
  window.addEventListener('online', function () { if (pendingPush) schedulePush(); });
  window.EJ_SYNC = { schedulePush: schedulePush, logout: logout, ready: ready };
})();

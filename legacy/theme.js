/* EJ Life Dashboard - color schemes. Loads in the <head> of every page, before anything is drawn, so there's no flash.
   Your choice is kept on this device only (localStorage 'ej.theme'), outside your data, so it never travels in a backup.
   Only colors change. Layouts and content stay exactly the same. */
(function () {
  'use strict';
  const KEY = 'ej.theme';
  // bg = page, card / card2 = boxes, teal = rings and checks, lav = buttons, on = a ticked row, line = dividers.
  const THEMES = {
    midnight: { name: 'Midnight', bg: '#12163C', card: '#1D2255', card2: '#2A3172', teal: '#37D3BD', lav: '#B7A8FF', text: '#FFFFFF', muted: '#C9CEEE', dim: '#8E95CC', on: '#232B78', line: '#353D86', dark: true },
    aurora:   { name: 'Aurora',   bg: '#070A1C', card: '#10162F', card2: '#1A2246', teal: '#F3D27A', lav: '#8EAEFF', text: '#F4F6FF', muted: '#C4CAEB', dim: '#7E87B5', on: '#1E2A5C', line: '#263056', dark: true },
    ember:    { name: 'Ember',    bg: '#0C0A0A', card: '#171212', card2: '#261C19', teal: '#FF6A2B', lav: '#FF8F4D', text: '#FFF7F2', muted: '#E5D3C8', dim: '#A28A7F', on: '#3A1F14', line: '#3A2A24', dark: true },
    forest:   { name: 'Forest',   bg: '#0B1712', card: '#13241C', card2: '#1E3528', teal: '#E3B95B', lav: '#9ED8AF', text: '#F3FAF5', muted: '#CBE0D2', dim: '#84A291', on: '#21402F', line: '#2A4636', dark: true },
    ocean:    { name: 'Ocean',    bg: '#051A1F', card: '#0B262D', card2: '#13363F', teal: '#3FE0D0', lav: '#7CC8FF', text: '#EFFBFC', muted: '#BFE3E6', dim: '#7FA9AE', on: '#0F3B44', line: '#1D4650', dark: true },
    rose:     { name: 'Rose',     bg: '#190C15', card: '#25131F', card2: '#351C2D', teal: '#FF8FB8', lav: '#E5B3FF', text: '#FFF4F8', muted: '#EBCFDB', dim: '#A9849A', on: '#46213A', line: '#45263A', dark: true },
    sunset:   { name: 'Sunset',   bg: '#150B23', card: '#211336', card2: '#301C4B', teal: '#FFB547', lav: '#FF7A90', text: '#FFF6EE', muted: '#E6D2E8', dim: '#A48BB3', on: '#3B2357', line: '#3A2754', dark: true },
    mono:     { name: 'Mono',     bg: '#0D0D0F', card: '#18181B', card2: '#26262B', teal: '#FFFFFF', lav: '#D4D4D8', text: '#FAFAFA', muted: '#C8C8CE', dim: '#8A8A93', on: '#2E2E35', line: '#2F2F36', dark: true },
    sky:      { name: 'Sky',      bg: '#EDF3FA', card: '#FFFFFF', card2: '#E1EBF6', teal: '#0E86A8', lav: '#1D4ED8', text: '#0F1B2D', muted: '#3B4A60', dim: '#6B7A90', on: '#D4E5F7', line: '#D3DFEC', dark: false },
    paper:    { name: 'Paper',    bg: '#F3F0E8', card: '#FFFFFF', card2: '#ECE7DB', teal: '#1F8A73', lav: '#4F46C8', text: '#1B1B26', muted: '#45455A', dim: '#77778A', on: '#DCE9E3', line: '#E2DCCF', dark: false }
  };
  function get() {
    let t = null; try { t = JSON.parse(localStorage.getItem(KEY)); } catch (e) { t = null; }
    // A page can ask for its own look when you haven't picked one (the Planner opens in Aurora, like the reel).
    if (!t || !THEMES[t.name]) t = { name: THEMES[window.EJ_THEME_DEFAULT] ? window.EJ_THEME_DEFAULT : 'midnight', accent: '' };
    return t;
  }
  const okColor = c => /^#[0-9a-fA-F]{6}$/.test(c || '');
  function apply(t) {
    t = t || get();
    const th = THEMES[t.name] || THEMES.midnight, r = document.documentElement.style;
    ['bg', 'card', 'card2', 'teal', 'lav', 'text', 'muted', 'dim', 'on', 'line'].forEach(k => r.setProperty('--' + k, th[k]));
    if (okColor(t.accent)) { r.setProperty('--teal', t.accent); r.setProperty('--lav', t.accent); }
    r.setProperty('--shade', th.dark ? 'rgba(4,6,20,.72)' : 'rgba(30,30,40,.38)');
    r.setProperty('--warn', th.dark ? '#3a2250' : '#FBE3E8'); r.setProperty('--warntext', th.dark ? '#ffd6dd' : '#7A1F33');
    r.setProperty('--bad', th.dark ? '#ff9aa8' : '#C2334D');
    r.colorScheme = th.dark ? 'dark' : 'light';
    document.documentElement.dataset.theme = t.name;
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', th.bg);
  }
  function set(name, accent) {
    const t = { name: THEMES[name] ? name : 'midnight', accent: okColor(accent) ? accent : '' };
    try { localStorage.setItem(KEY, JSON.stringify(t)); } catch (e) { /* private mode: still applies for now */ }
    apply(t);
    return t;
  }
  apply();
  document.addEventListener('DOMContentLoaded', () => apply()); // the theme-color tag comes after this script in <head>
  window.EJTheme = { THEMES, get, set, apply };
})();

(function () {
  'use strict';

  var storageKey = 'tlapo-theme';
  var colors = { light: '#f2eee5', dark: '#17140f' };
  var theme = null;

  try {
    var saved = window.localStorage.getItem(storageKey);
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch (error) { /* almacenamiento no disponible */ }

  if (!theme) {
    try {
      theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    } catch (error) {
      theme = 'light';
    }
  }

  document.documentElement.setAttribute('data-theme', theme);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', colors[theme] || colors.light);
  window.__TLAPO_THEME__ = { storageKey: storageKey, colors: colors, initial: theme };
})();

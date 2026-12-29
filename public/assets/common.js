(function () {
  'use strict';

  var CSRF = 'reloj-checador';
  var themeBoot = window.__TLAPO_THEME__ || {};
  var themeKey = themeBoot.storageKey || 'tlapo-theme';
  var themeColors = themeBoot.colors || { light: '#f2eee5', dark: '#17140f' };
  var BRAND_STYLE_PROPERTIES = [
    '--accent', '--accent-strong', '--accent-soft', '--accent-line', '--selection', '--ticket-margin'
  ];
  var currentBrandColor = null;
  var darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  var THEME_ICONS =
    '<svg class="theme-icon theme-icon--moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 15.2A8.5 8.5 0 0 1 8.8 4a6.8 6.8 0 1 0 11.2 11.2Z"></path></svg>' +
    '<svg class="theme-icon theme-icon--sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.6"></circle><path d="M12 2.6v2.2M12 19.2v2.2M4.7 4.7l1.6 1.6M17.7 17.7l1.6 1.6M2.6 12h2.2M19.2 12h2.2M4.7 19.3l1.6-1.6M17.7 6.3l1.6-1.6"></path></svg>';

  async function request(path, options) {
    var opts = options || {};
    var fetchOpts = {
      method: opts.method || 'GET',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': CSRF }
    };
    if (opts.body !== undefined) {
      fetchOpts.headers['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify(opts.body);
    }
    var response;
    try {
      response = await fetch(path, fetchOpts);
    } catch (error) {
      var networkError = new Error('Sin conexión con el servidor');
      networkError.network = true;
      throw networkError;
    }
    var text = await response.text();
    var data = null;
    if (text) {
      try { data = JSON.parse(text); } catch (error) { data = text; }
    }
    if (!response.ok) {
      var apiError = new Error((data && typeof data === 'object' && data.error) || 'No se pudo completar la solicitud');
      apiError.status = response.status;
      apiError.code = data && data.code;
      apiError.data = data;
      throw apiError;
    }
    return data;
  }

  var api = {
    get: function (path) { return request(path); },
    post: function (path, body) { return request(path, { method: 'POST', body: body }); },
    patch: function (path, body) { return request(path, { method: 'PATCH', body: body }); },
    del: function (path) { return request(path, { method: 'DELETE' }); }
  };

  var DAYS_SHORT = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var DAYS_LONG = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  var MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  var MONTHS_LONG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function parseKey(key) {
    var pieces = String(key).split('-').map(Number);
    return { year: pieces[0], month: pieces[1], day: pieces[2] };
  }

  function keyUtcDate(key) {
    var p = parseKey(key);
    return new Date(Date.UTC(p.year, p.month - 1, p.day));
  }

  function weekdayOfKey(key) {
    return keyUtcDate(key).getUTCDay();
  }

  function addDaysKey(key, days) {
    var p = parseKey(key);
    var dt = new Date(Date.UTC(p.year, p.month - 1, p.day + days));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  function weekStartOfKey(key) {
    var dow = weekdayOfKey(key);
    return addDaysKey(key, -((dow + 6) % 7));
  }

  function dateKeyOf(ms, tz) {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date(ms));
    var out = {};
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type !== 'literal') out[parts[i].type] = parts[i].value;
    }
    return out.year + '-' + out.month + '-' + out.day;
  }

  function clockParts(ms, tz) {
    var parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date(ms));
    var out = {};
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type !== 'literal') out[parts[i].type] = parts[i].value;
    }
    return { hh: out.hour, mm: out.minute, ss: out.second };
  }

  function clockText(ms, tz) {
    var p = clockParts(ms, tz);
    return p.hh + ':' + p.mm;
  }

  function secondsText(ms, tz) {
    return ':' + clockParts(ms, tz).ss;
  }

  function timeText(ms, tz) {
    return clockText(ms, tz);
  }

  function longDateOf(ms, tz) {
    var key = dateKeyOf(ms, tz);
    var p = parseKey(key);
    return DAYS_LONG[weekdayOfKey(key)] + ' ' + p.day + ' de ' + MONTHS_LONG[p.month - 1];
  }

  function shortDateOf(ms, tz) {
    var key = dateKeyOf(ms, tz);
    return keyLabel(key);
  }

  function keyLabel(key) {
    var p = parseKey(key);
    return DAYS_SHORT[weekdayOfKey(key)] + ' ' + p.day + ' ' + MONTHS_SHORT[p.month - 1];
  }

  function keyDateLabel(key) {
    var p = parseKey(key);
    return p.day + ' ' + MONTHS_SHORT[p.month - 1] + ' ' + p.year;
  }

  function dateTimeLabel(ms, tz) {
    var key = dateKeyOf(ms, tz);
    var p = parseKey(key);
    return p.day + ' ' + MONTHS_SHORT[p.month - 1] + ' ' + p.year + ', ' + clockText(ms, tz);
  }

  function weekRangeLabel(startKey) {
    var endKey = addDaysKey(startKey, 6);
    var s = parseKey(startKey);
    var e = parseKey(endKey);
    if (s.year !== e.year) {
      return s.day + ' ' + MONTHS_SHORT[s.month - 1] + ' ' + s.year + ' – ' + e.day + ' ' + MONTHS_SHORT[e.month - 1] + ' ' + e.year;
    }
    if (s.month === e.month) {
      return s.day + ' – ' + e.day + ' ' + MONTHS_SHORT[s.month - 1] + ' ' + s.year;
    }
    return s.day + ' ' + MONTHS_SHORT[s.month - 1] + ' – ' + e.day + ' ' + MONTHS_SHORT[e.month - 1] + ' ' + s.year;
  }

  function formatHours(ms) {
    var hours = (Number(ms) || 0) / 3600000;
    if (!(hours > 0)) return '0 h';
    var text = hours.toFixed(1);
    if (text.endsWith('.0')) text = text.slice(0, -2);
    return text + ' h';
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }

  function companyMonogram(value) {
    var text = String(value || '').trim();
    if (!text) return '\u2014';
    var words = text.split(/\s+/);
    if (words.length > 1) return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
    return text.charAt(0).toUpperCase();
  }

  function applyCompanyBrand(companyOrColor) {
    var raw = companyOrColor && typeof companyOrColor === 'object'
      ? companyOrColor.brandColor
      : companyOrColor;
    var palette = raw && window.TlapoBrandColor ? window.TlapoBrandColor.palette(raw, currentTheme()) : null;
    currentBrandColor = palette && window.TlapoBrandColor.normalize(raw) ? window.TlapoBrandColor.normalize(raw) : null;
    var root = document.documentElement;
    for (var i = 0; i < BRAND_STYLE_PROPERTIES.length; i += 1) {
      root.style.removeProperty(BRAND_STYLE_PROPERTIES[i]);
    }
    if (!palette || !currentBrandColor) {
      root.removeAttribute('data-company-brand-color');
      return;
    }
    for (var key in palette) {
      if (Object.prototype.hasOwnProperty.call(palette, key)) root.style.setProperty(key, palette[key]);
    }
    root.setAttribute('data-company-brand-color', currentBrandColor);
  }

  function renderCompanyBrand(container, company) {
    applyCompanyBrand(company);
    if (!container) return;
    var image = container.querySelector('[data-company-logo]');
    var monogram = container.querySelector('[data-company-monogram]');
    var nameEl = container.querySelector('[data-company-name]');
    var name = String((company && company.name) || '').trim();
    var shortName = String((company && company.shortName) || name).trim();
    var logoUrl = company && company.logoUrl;
    if (!name && !logoUrl) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    if (nameEl) nameEl.textContent = name || shortName;
    function showMonogram() {
      if (image) {
        image.hidden = true;
        image.removeAttribute('src');
        image.onerror = null;
      }
      if (monogram) {
        monogram.hidden = false;
        monogram.textContent = companyMonogram(shortName);
      }
    }
    if (logoUrl && image) {
      image.alt = '';
      image.onerror = showMonogram;
      image.src = logoUrl;
      image.hidden = false;
      if (monogram) monogram.hidden = true;
    } else {
      showMonogram();
    }
  }

  function ensureToastStack() {
    var stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      stack.setAttribute('role', 'status');
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    return stack;
  }

  function toast(message, type) {
    var stack = ensureToastStack();
    var el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : '');
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(function () { el.remove(); }, type === 'error' ? 6000 : 4200);
  }

  async function logout() {
    try {
      await api.post('/api/auth/logout');
    } catch (error) {
      /* se sale igual */
    }
    window.location.href = '/';
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.location.protocol !== 'https:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
      return;
    }
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').catch(function (error) {
        console.warn('No se pudo registrar el service worker:', error && error.message);
      });
    });
  }

  var installPrompt = null;
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    installPrompt = event;
    document.dispatchEvent(new Event('rc:installable'));
  });
  window.addEventListener('appinstalled', function () {
    installPrompt = null;
    document.dispatchEvent(new Event('rc:installed'));
  });

  function canInstall() {
    return !!installPrompt;
  }

  async function promptInstall() {
    if (!installPrompt) return false;
    var prompt = installPrompt;
    installPrompt = null;
    prompt.prompt();
    try {
      var choice = await prompt.userChoice;
      return !!(choice && choice.outcome === 'accepted');
    } catch (error) {
      return false;
    }
  }

  async function syncTime() {
    var data = await api.get('/api/time');
    var offset = data.now - Date.now();
    return { tz: data.tz, offset: offset, now: function () { return Date.now() + offset; } };
  }

  function storedTheme() {
    try {
      var value = window.localStorage.getItem(themeKey);
      return value === 'light' || value === 'dark' ? value : null;
    } catch (error) {
      return null;
    }
  }

  function preferredTheme() {
    return darkQuery && darkQuery.matches ? 'dark' : 'light';
  }

  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  }

  function syncThemeControls() {
    var theme = currentTheme();
    var label = theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    var buttons = document.querySelectorAll('[data-theme-toggle]');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].setAttribute('aria-label', label);
      buttons[i].setAttribute('title', label);
    }
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeColors[theme] || themeColors.light);
  }

  function applyTheme(theme, persist) {
    theme = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
    if (currentBrandColor) applyCompanyBrand(currentBrandColor);
    if (persist) {
      try { window.localStorage.setItem(themeKey, theme); } catch (error) { /* almacenamiento no disponible */ }
    }
    syncThemeControls();
    document.dispatchEvent(new CustomEvent('rc:themechange', { detail: { theme: theme } }));
  }

  function toggleTheme() {
    var next = currentTheme() === 'dark' ? 'light' : 'dark';
    applyTheme(next, true);
    return next;
  }

  function createThemeToggle() {
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'theme-toggle';
    button.setAttribute('data-theme-toggle', '');
    button.innerHTML = THEME_ICONS;
    return button;
  }

  function ensureThemeToggles() {
    var hosts = document.querySelectorAll('[data-theme-toggle-host]');
    for (var h = 0; h < hosts.length; h++) {
      if (hosts[h].querySelector('[data-theme-toggle]')) continue;
      hosts[h].appendChild(createThemeToggle());
    }
    var brands = document.querySelectorAll('.brand');
    for (var i = 0; i < brands.length; i++) {
      if (brands[i].hasAttribute('data-theme-no-toggle')) continue;
      if (brands[i].querySelector('[data-theme-toggle]')) continue;
      brands[i].appendChild(createThemeToggle());
    }
  }

  function initTheme() {
    if (!document.documentElement.getAttribute('data-theme')) applyTheme(preferredTheme(), false);
    ensureThemeToggles();
    syncThemeControls();
    document.addEventListener('click', function (event) {
      var button = event.target && event.target.closest ? event.target.closest('[data-theme-toggle]') : null;
      if (!button) return;
      event.preventDefault();
      toggleTheme();
    });
    if (darkQuery) {
      var onSystemThemeChange = function () {
        if (storedTheme()) return;
        applyTheme(preferredTheme(), false);
      };
      if (darkQuery.addEventListener) darkQuery.addEventListener('change', onSystemThemeChange);
      else if (darkQuery.addListener) darkQuery.addListener(onSystemThemeChange);
    }
    window.addEventListener('storage', function (event) {
      if (event.key !== null && event.key !== themeKey) return;
      applyTheme(storedTheme() || preferredTheme(), false);
    });
  }

  function initLiveClocks() {
    var clocks = document.querySelectorAll('[data-live-clock]');
    if (!clocks.length) return;
    var offset = 0;
    var tz = null;

    function localZone() {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (error) { return 'UTC'; }
    }

    function render() {
      var now = Date.now() + offset;
      var zone = tz || localZone();
      var parts = clockParts(now, zone);
      var hours = Number(parts.hh) % 12;
      var minutes = Number(parts.mm) + Number(parts.ss) / 60;
      var hourAngle = (hours + minutes / 60) * 30;
      var minuteAngle = minutes * 6;
      for (var i = 0; i < clocks.length; i++) {
        clocks[i].style.setProperty('--hour-angle', hourAngle.toFixed(2) + 'deg');
        clocks[i].style.setProperty('--minute-angle', minuteAngle.toFixed(2) + 'deg');
      }
      var key = dateKeyOf(now, zone);
      var date = parseKey(key);
      var label = DAYS_SHORT[weekdayOfKey(key)] + ' ' + date.day + ' ' + MONTHS_SHORT[date.month - 1] + ' ' + date.year;
      var dates = document.querySelectorAll('[data-live-date]');
      for (var j = 0; j < dates.length; j++) dates[j].textContent = label;
    }

    syncTime().then(function (sync) {
      if (sync && sync.tz) tz = sync.tz;
      if (sync && typeof sync.offset === 'number') offset = sync.offset;
    }).catch(function () {
      /* si el servidor no responde, el reloj usa la hora local */
    }).then(function () {
      render();
      window.setInterval(render, 30000);
    });
  }

  window.RC = {
    api: api,
    request: request,
    time: {
      DAYS_SHORT: DAYS_SHORT,
      DAYS_LONG: DAYS_LONG,
      MONTHS_SHORT: MONTHS_SHORT,
      MONTHS_LONG: MONTHS_LONG,
      addDaysKey: addDaysKey,
      weekStartOfKey: weekStartOfKey,
      weekdayOfKey: weekdayOfKey,
      dateKeyOf: dateKeyOf,
      clockParts: clockParts,
      clockText: clockText,
      secondsText: secondsText,
      timeText: timeText,
      longDateOf: longDateOf,
      shortDateOf: shortDateOf,
      keyLabel: keyLabel,
      keyDateLabel: keyDateLabel,
      dateTimeLabel: dateTimeLabel,
      weekRangeLabel: weekRangeLabel,
      formatHours: formatHours,
      parseKey: parseKey
    },
    escapeHtml: escapeHtml,
    renderCompanyBrand: renderCompanyBrand,
    applyCompanyBrand: applyCompanyBrand,
    toast: toast,
    logout: logout,
    registerServiceWorker: registerServiceWorker,
    canInstall: canInstall,
    promptInstall: promptInstall,
    syncTime: syncTime,
    theme: {
      current: currentTheme,
      set: function (theme) { applyTheme(theme, true); },
      toggle: toggleTheme,
      init: initTheme
    }
  };

  initTheme();
  initLiveClocks();
})();

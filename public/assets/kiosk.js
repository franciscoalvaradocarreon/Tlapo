(function () {
  'use strict';
  var RC = window.RC;

  var state = {
    tz: 'America/Mexico_City',
    offset: 0,
    step: 'code',
    code: '',
    pin: '',
    busy: false,
    failures: 0,
    resetTimer: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function nowMs() {
    return Date.now() + state.offset;
  }

  function showError(message) {
    var box = $('kiosk-error');
    box.textContent = message || '';
    box.hidden = !message;
  }

  function renderStep() {
    var isCode = state.step === 'code';
    $('kiosk-step').textContent = isCode ? 'Paso 1 de 2' : 'Paso 2 de 2';
    $('kiosk-title').textContent = isCode ? 'Ingresa tu código' : 'Ingresa tu PIN';
    $('kiosk-sub').textContent = isCode
      ? 'Toca los números o usa el teclado.'
      : 'Tu PIN tiene de 4 a 8 dígitos.';
    $('kiosk-back').hidden = isCode;
    $('kiosk-ok').textContent = isCode ? 'Continuar' : 'Marcar';
    var display = $('kiosk-display');
    var text = isCode ? state.code : state.pin.replace(/./g, '•');
    display.textContent = text || '—';
    display.classList.toggle('is-empty', !text);
  }

  function isResultVisible() {
    return !$('kiosk-result').hidden;
  }

  function press(key) {
    if (state.busy || isResultVisible()) return;
    showError('');

    if (key === 'backspace') {
      if (state.step === 'code') state.code = state.code.slice(0, -1);
      else state.pin = state.pin.slice(0, -1);
      renderStep();
      return;
    }

    if (key === 'ok') {
      if (state.step === 'code') {
        if (!state.code) {
          showError('Escribe tu código de empleado');
          return;
        }
        state.step = 'pin';
        state.pin = '';
        renderStep();
        return;
      }
      if (state.pin.length < 4) {
        showError('El PIN debe tener de 4 a 8 dígitos');
        return;
      }
      submitPunch();
      return;
    }

    if (!/^\d$/.test(key)) return;
    if (state.step === 'code') {
      if (state.code.length >= 8) return;
      state.code += key;
    } else {
      if (state.pin.length >= 8) return;
      state.pin += key;
    }
    renderStep();
  }

  function resetFlow(keepError) {
    if (state.resetTimer) {
      clearTimeout(state.resetTimer);
      state.resetTimer = null;
    }
    state.step = 'code';
    state.code = '';
    state.pin = '';
    state.busy = false;
    state.failures = 0;
    $('kiosk-form').hidden = false;
    $('kiosk-result').hidden = true;
    $('kiosk-ok').disabled = false;
    $('kiosk-ok').textContent = 'Continuar';
    if (!keepError) showError('');
    renderStep();
  }

  async function submitPunch() {
    if (state.busy) return;
    state.busy = true;
    $('kiosk-ok').disabled = true;
    showError('');
    try {
      var result = await RC.api.post('/api/kiosk/punch', { code: state.code, pin: state.pin });
      state.failures = 0;
      state.busy = false;
      showResult(result);
    } catch (error) {
      state.busy = false;
      $('kiosk-ok').disabled = false;
      if (error.status === 401) {
        state.failures += 1;
        state.pin = '';
        if (state.failures >= 3) {
          var message = 'Código o PIN incorrectos. Revisa tu código e intenta de nuevo.';
          resetFlow(true);
          showError(message);
        } else {
          renderStep();
          showError('Código o PIN incorrectos. Intenta de nuevo.');
        }
      } else if (error.status === 429) {
        resetFlow(true);
        showError('Demasiados intentos. Espera unos minutos antes de intentar de nuevo.');
      } else {
        showError(error.message || 'No se pudo registrar la marca. Intenta de nuevo.');
      }
    }
  }

  function showResult(result) {
    var punch = result.punch;
    var label = punch.kind === 'in' ? 'Entrada' : 'Salida';
    var stamp = $('kiosk-stamp');
    $('kiosk-form').hidden = true;
    $('kiosk-result').hidden = false;
    $('kiosk-result-name').textContent = result.employee.name;
    $('kiosk-result-kind').textContent = label + ' registrada';
    $('kiosk-result-time').textContent =
      RC.time.keyLabel(punch.dateKey) + ' · ' + punch.time;
    $('kiosk-stamp-type').textContent = label;
    $('kiosk-stamp-time').textContent = punch.time;
    $('kiosk-stamp-day').textContent = RC.time.keyLabel(punch.dateKey);
    stamp.setAttribute('aria-label', label + ' a las ' + punch.time);
    stamp.classList.remove('is-new');
    void stamp.offsetWidth;
    stamp.classList.add('is-new');
    if (state.resetTimer) clearTimeout(state.resetTimer);
    state.resetTimer = setTimeout(function () { resetFlow(); }, 6000);
  }

  function tick() {
    var now = nowMs();
    var key = RC.time.dateKeyOf(now, state.tz);
    $('kiosk-time').textContent = RC.time.clockText(now, state.tz);
    $('kiosk-sec').textContent = RC.time.secondsText(now, state.tz);
    $('kiosk-date').textContent =
      RC.time.longDateOf(now, state.tz) + ' de ' + RC.time.parseKey(key).year;
  }

  async function syncServerTime() {
    try {
      var data = await RC.api.get('/api/time');
      state.tz = data.tz;
      state.offset = data.now - Date.now();
      $('kiosk-connection').textContent = 'Hora del servidor · conexión activa';
      tick();
    } catch (error) {
      $('kiosk-connection').textContent = 'Sin conexión con el servidor. Revisa la red.';
    }
  }

  async function syncBranding() {
    var company = $('kiosk-company');
    if (!company) return;
    var brand = $('kiosk-company-brand');
    var logo = $('kiosk-company-logo');
    try {
      var data = await RC.api.get('/api/kiosk/branding');
      RC.applyCompanyBrand(data);
      var name = String(data.shortName || data.name || '').trim();
      company.textContent = name;
      company.hidden = !name;
      if (logo) {
        if (data.logoUrl) {
          logo.alt = '';
          logo.onerror = function () {
            logo.hidden = true;
            logo.removeAttribute('src');
            logo.onerror = null;
            if (brand && !company.textContent) brand.hidden = true;
          };
          logo.src = data.logoUrl;
          logo.hidden = false;
        } else {
          logo.hidden = true;
          logo.removeAttribute('src');
          logo.onerror = null;
        }
      }
      if (brand) brand.hidden = !name && !(logo && !logo.hidden);
    } catch (error) {
      company.hidden = true;
      if (brand) brand.hidden = true;
    }
  }

  function setupKeypad() {
    $('keypad').addEventListener('click', function (event) {
      var button = event.target.closest('[data-key]');
      if (!button) return;
      press(button.dataset.key);
    });
    $('kiosk-back').addEventListener('click', function () {
      state.step = 'code';
      state.pin = '';
      showError('');
      renderStep();
    });
    $('kiosk-done').addEventListener('click', function () { resetFlow(); });
    window.addEventListener('keydown', function (event) {
      if (isResultVisible()) {
        if (event.key === 'Enter' || event.key === 'Escape') resetFlow();
        return;
      }
      if (/^\d$/.test(event.key)) {
        event.preventDefault();
        press(event.key);
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        press('backspace');
      } else if (event.key === 'Enter') {
        event.preventDefault();
        press('ok');
      } else if (event.key === 'Escape') {
        state.step = 'code';
        state.pin = '';
        state.code = '';
        showError('');
        renderStep();
      }
    });
  }

  function init() {
    renderStep();
    setupKeypad();
    syncBranding();
    syncServerTime();
    tick();
    setInterval(tick, 1000);
    setInterval(syncServerTime, 60000);
    RC.registerServiceWorker();
  }

  init();
})();

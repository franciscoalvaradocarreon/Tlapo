(function () {
  'use strict';
  var RC = window.RC;

  var role = 'employee';
  var form = document.getElementById('login-form');
  var employeeFields = document.getElementById('employee-fields');
  var adminFields = document.getElementById('admin-fields');
  var errorBox = document.getElementById('login-error');
  var submit = document.getElementById('login-submit');
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.segmented [data-role]'));

  function showError(message) {
    if (!message) {
      errorBox.hidden = true;
      errorBox.textContent = '';
      return;
    }
    errorBox.textContent = message;
    errorBox.hidden = false;
  }

  function setRole(next) {
    role = next;
    tabs.forEach(function (tab) {
      var active = tab.dataset.role === next;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    employeeFields.hidden = next !== 'employee';
    adminFields.hidden = next !== 'admin';
    showError('');
    var first = next === 'employee' ? document.getElementById('code') : document.getElementById('username');
    if (first) first.focus();
  }

  tabs.forEach(function (tab) {
    tab.addEventListener('click', function () { setRole(tab.dataset.role); });
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    showError('');
    var payload;
    if (role === 'employee') {
      var code = document.getElementById('code').value.trim();
      var pin = document.getElementById('pin').value.trim();
      if (!code || !pin) { showError('Escribe tu código y tu PIN'); return; }
      payload = { role: 'employee', code: code, pin: pin };
    } else {
      var username = document.getElementById('username').value.trim();
      var password = document.getElementById('password').value;
      if (!username || !password) { showError('Escribe el usuario y la contraseña'); return; }
      payload = { role: 'admin', username: username, password: password };
    }
    submit.disabled = true;
    submit.textContent = 'Entrando…';
    try {
      await RC.api.post('/api/auth/login', payload);
      window.location.href = role === 'admin' ? '/admin.html' : '/app.html';
    } catch (error) {
      showError(error.message || 'No se pudo iniciar sesión');
      submit.disabled = false;
      submit.textContent = 'Entrar';
    }
  });

  (async function initSession() {
    try {
      var session = await RC.api.get('/api/auth/me');
      var brand = document.querySelector('[data-company-brand]');
      if (brand) RC.renderCompanyBrand(brand, session.company);
      if (session.employee) { window.location.href = '/app.html'; return; }
      if (session.admin) { window.location.href = '/admin.html'; return; }
    } catch (error) {
      /* sin red: se queda en el formulario */
    }
  })();

  RC.registerServiceWorker();
})();

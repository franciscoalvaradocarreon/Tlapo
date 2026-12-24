(function () {
  'use strict';

  var RC = window.RC;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var params = new URLSearchParams(window.location.search);
  var token = params.get('token') || '';

  var heading = document.getElementById('reset-heading');
  var intro = document.getElementById('reset-intro');
  var forgotForm = document.getElementById('forgot-form');
  var resetForm = document.getElementById('reset-form');
  var forgotError = document.getElementById('forgot-error');
  var resetError = document.getElementById('reset-error');
  var result = document.getElementById('reset-result');
  var forgotSubmit = document.getElementById('forgot-submit');
  var resetSubmit = document.getElementById('reset-submit');
  var passwordInput = document.getElementById('reset-password');
  var confirmInput = document.getElementById('reset-password-confirm');

  function showError(el, message) {
    el.textContent = message;
    el.hidden = false;
  }

  function clearError(el) {
    el.textContent = '';
    el.hidden = true;
  }

  function showResult(message) {
    result.textContent = message;
    result.hidden = false;
  }

  function hideForms() {
    forgotForm.hidden = true;
    resetForm.hidden = true;
  }

  if (token) {
    heading.textContent = 'Elige una nueva contraseña';
    intro.textContent = 'Tu enlace es de un solo uso. Al guardar la nueva contraseña se cerrarán las demás sesiones abiertas.';
    forgotForm.hidden = true;
    resetForm.hidden = false;
    passwordInput.focus();
  } else {
    resetForm.hidden = true;
    forgotForm.hidden = false;
  }

  forgotForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    clearError(forgotError);
    result.hidden = true;
    var email = document.getElementById('forgot-email').value.trim();
    if (!email || !EMAIL_RE.test(email)) {
      showError(forgotError, 'Escribe un correo electrónico válido.');
      return;
    }
    forgotSubmit.disabled = true;
    forgotSubmit.textContent = 'Enviando…';
    try {
      var data = await RC.api.post('/api/auth/password/forgot', { email: email });
      forgotForm.hidden = true;
      showResult((data && data.message) || 'Si el correo corresponde a un administrador activo, recibirás un enlace para restablecer la contraseña.');
    } catch (error) {
      showError(forgotError, error.message || 'No se pudo enviar la solicitud');
    } finally {
      forgotSubmit.disabled = false;
      forgotSubmit.textContent = 'Enviar enlace';
    }
  });

  resetForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    clearError(resetError);
    result.hidden = true;
    var password = passwordInput.value;
    var confirmation = confirmInput.value;
    if (password.length < 10) {
      showError(resetError, 'La nueva contraseña debe tener al menos 10 caracteres.');
      return;
    }
    if (password !== confirmation) {
      showError(resetError, 'Las contraseñas no coinciden.');
      return;
    }
    resetSubmit.disabled = true;
    resetSubmit.textContent = 'Guardando…';
    try {
      await RC.api.post('/api/auth/password/reset', { token: token, password: password });
      passwordInput.value = '';
      confirmInput.value = '';
      heading.textContent = 'Contraseña actualizada';
      intro.textContent = 'Ya puedes iniciar sesión con tu nueva contraseña.';
      hideForms();
      showResult('La contraseña quedó actualizada. El enlace ya no se puede volver a usar.');
    } catch (error) {
      showError(resetError, error.message || 'No se pudo actualizar la contraseña');
    } finally {
      resetSubmit.disabled = false;
      resetSubmit.textContent = 'Guardar contraseña';
    }
  });

  (async function loadCompanyBrand() {
    try {
      var session = await RC.api.get('/api/auth/me');
      var brand = document.querySelector('[data-company-brand]');
      if (brand) RC.renderCompanyBrand(brand, session.company);
    } catch (error) {
      /* si no hay conexión, el formulario sigue disponible */
    }
  })();
})();

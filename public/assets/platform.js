(function () {
  'use strict';

  var MAX_LOGO_BYTES = 512 * 1024;
  var PRIVACY_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  function isValidPlatformPassword(value) {
    return typeof value === 'string' &&
      value.length >= 12 &&
      value.length <= 200 &&
      /[a-z]/.test(value) &&
      /[A-Z]/.test(value) &&
      /\d/.test(value) &&
      /[^A-Za-z0-9]/.test(value);
  }

  function isValidCompanyAdminPassword(value) {
    return typeof value === 'string' && value.length >= 10 && value.length <= 200;
  }

  var state = {
    me: null,
    baseDomain: '',
    defaultTimezone: 'America/Mexico_City',
    defaultCountry: 'MX',
    companies: [],
    channelsCompany: null,
    channels: null,
    credential: null,
    admins: [],
    adminCredential: null,
    editingAdmin: null,
    passwordAdmin: null,
    deactivateAdmin: null,
    companyAdminsCompany: null,
    companyAdmins: [],
    companyAdminPassword: null,
    companyAdminEmail: null,
    companyAdminDeactivate: null,
    twoFactorChallenge: null,
    sessions: [],
    audit: [],
    manualLoaded: false,
    manualLoading: false,
    platformChannels: null,
    editCompanyLogo: null,
    editCompanyLogoDirty: false,
    editCompanyLogoReading: false
  };

  function $(id) {
    return document.getElementById(id);
  }

  function esc(value) {
    return RC.escapeHtml(value);
  }

  function text(id) {
    var el = $(id);
    if (!el) return '';
    return String(el.value || '').trim();
  }

  function setText(id, value) {
    var el = $(id);
    if (el) el.textContent = value;
  }

  function setError(el, message) {
    if (!el) return;
    el.textContent = message;
    el.hidden = false;
  }

  function clearError(el) {
    if (!el) return;
    el.textContent = '';
    el.hidden = true;
  }

  function safeCount(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function errorMessage(error) {
    return (error && error.message) ? error.message : 'No se pudo completar la operación';
  }

  function isUnauthorized(error) {
    return !!(error && error.status === 401);
  }

  function authError(error) {
    if (!isUnauthorized(error)) return false;
    showAuth();
    RC.toast('Tu sesión de plataforma expiró. Vuelve a entrar.', 'error');
    return true;
  }

  function closeOpenDialogs() {
    var dialogs = document.querySelectorAll('dialog[open]');
    for (var i = 0; i < dialogs.length; i++) {
      try { dialogs[i].close(); } catch (error) { /* ignore */ }
    }
  }

  function openDialog(dialog) {
    if (!dialog) return;
    if (dialog.open) dialog.close();
    dialog.showModal();
  }

  function showAuth() {
    closeOpenDialogs();
    state.companies = [];
    state.channelsCompany = null;
    state.channels = null;
    state.credential = null;
    state.admins = [];
    state.adminCredential = null;
    state.editingAdmin = null;
    state.passwordAdmin = null;
    state.deactivateAdmin = null;
    state.companyAdminsCompany = null;
    state.companyAdmins = [];
    state.companyAdminPassword = null;
    state.companyAdminDeactivate = null;
    state.twoFactorChallenge = null;
    state.sessions = [];
    state.audit = [];
    state.manualLoaded = false;
    state.manualLoading = false;
    state.editCompanyLogo = null;
    state.editCompanyLogoDirty = false;
    state.editCompanyLogoReading = false;
    state.platformChannels = null;
    $('companies-body').innerHTML = '';
    $('companies-table-wrap').hidden = true;
    $('companies-empty').hidden = false;
    $('companies-empty-text').textContent = 'Cargando empresas…';
    $('companies-retry').hidden = true;
    $('admins-body').innerHTML = '';
    $('admins-table-wrap').hidden = true;
    $('admins-empty').hidden = false;
    setText('admins-summary', 'Cargando…');
    setText('admins-empty-text', 'Cargando cuentas…');
    $('admins-retry').hidden = true;
    $('app-view').hidden = true;
    $('platform-loading').hidden = true;
    $('auth-view').hidden = false;
    $('platform-login-form').hidden = false;
    $('platform-2fa-form').hidden = true;
    $('platform-2fa-code').value = '';
    clearError($('platform-2fa-error'));
    $('login-password').value = '';
    clearError($('platform-login-error'));
    setTimeout(function () {
      var input = $('login-username');
      if (input) input.focus();
    }, 0);
  }

  function showApp() {
    $('auth-view').hidden = true;
    $('platform-loading').hidden = true;
    $('app-view').hidden = false;
  }

  function applyMe(me) {
    state.me = me;
    state.baseDomain = me.baseDomain || '';
    state.defaultTimezone = me.defaultTimezone || 'America/Mexico_City';
    state.defaultCountry = me.defaultCountry || 'MX';
    setText('platform-admin-name', me.admin.username);
    setText('company-create-domain', state.baseDomain);
  }

  function companyUrl(slug) {
    var port = window.location.port ? ':' + window.location.port : '';
    return window.location.protocol + '//' + slug + '.' + state.baseDomain + port;
  }

  function platformUrl(pathname) {
    var port = window.location.port ? ':' + window.location.port : '';
    return window.location.protocol + '//' + state.baseDomain + port + pathname;
  }

  function channelSummary(status) {
    if (!status || !status.configured) return { label: 'Falta configurar', cls: 'pending' };
    if (status.enabled) return { label: 'Activo', cls: 'ok' };
    return { label: 'Inactivo', cls: 'pending' };
  }

  function missingLabel(key) {
    return {
      WHATSAPP_VERIFY_TOKEN: 'Verify token',
      WHATSAPP_APP_SECRET: 'App Secret',
      WHATSAPP_ACCESS_TOKEN: 'Access token',
      WHATSAPP_PHONE_NUMBER_ID: 'Phone number ID',
      TELEGRAM_BOT_TOKEN: 'Bot token',
      TELEGRAM_WEBHOOK_SECRET: 'Secreto del webhook'
    }[key] || key;
  }

  function describeChannel(status, channel) {
    status = status || {};
    var mode = channel === 'telegram'
      ? (status.mode === 'webhook' ? 'Webhook' : 'Long polling')
      : 'Webhook';
    var parts = [mode];
    if (status.enabled === false) parts.push('Canal inactivo');
    if (status.configError) {
      parts.push('No se pudo leer la configuración guardada');
    } else {
      var missing = Array.isArray(status.missing) ? status.missing : [];
      if (missing.length) parts.push('Faltan: ' + missing.map(missingLabel).join(', '));
      else parts.push('Credenciales completas');
    }
    return parts.join(' · ');
  }

  function channelLine(label, status) {
    var summary = channelSummary(status);
    var source = status && status.source === 'platform' ? '<span class="channel-source">Tlapo</span>' : '';
    return '<span class="channel-line"><span class="channel-key">' + label + '</span>' +
      source +
      '<span class="status ' + summary.cls + '">' + summary.label + '</span></span>';
  }

  function renderCompanyRow(company) {
    var url = companyUrl(company.slug);
    var counts = company.counts || {};
    var activeEmployees = safeCount(counts.activeEmployees);
    var employees = safeCount(counts.employees);
    var punches = safeCount(counts.punches);
    var host = company.slug + '.' + state.baseDomain;
    var channels = company.channels || {};
    return '<tr>' +
      '<td><a class="company-name" href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(company.name) + '</a>' +
        '<span class="cell-sub mono">' + esc(host) + '</span></td>' +
      '<td><span class="status ' + (company.active ? 'ok' : 'pending') + '">' + (company.active ? 'Activa' : 'Inactiva') + '</span></td>' +
      '<td class="num mono">' + activeEmployees + ' / ' + employees + '<span class="cell-sub">activos</span></td>' +
      '<td class="num mono">' + punches + '</td>' +
      '<td><div class="channel-cell">' + channelLine('WhatsApp', channels.whatsapp) + channelLine('Telegram', channels.telegram) + '</div></td>' +
      '<td><div class="row-actions">' +
        '<button class="row-action" type="button" data-action="edit" data-id="' + company.id + '">Editar</button>' +
        '<button class="row-action" type="button" data-action="admins" data-id="' + company.id + '">Administradores</button>' +
        '<button class="row-action" type="button" data-action="channels" data-id="' + company.id + '">Canales</button>' +
        '<a class="row-action" href="' + esc(url) + '" target="_blank" rel="noopener">Abrir</a>' +
      '</div></td>' +
    '</tr>';
  }

  function renderCompanies() {
    var companies = state.companies;
    var activeCount = companies.filter(function (company) { return company.active; }).length;
    var total = companies.length;
    setText('companies-summary', total === 0
      ? 'Sin empresas'
      : total + ' empresa' + (total === 1 ? '' : 's') + ' · ' + activeCount + ' activa' + (activeCount === 1 ? '' : 's'));

    if (total === 0) {
      $('companies-table-wrap').hidden = true;
      $('companies-empty').hidden = false;
      $('companies-retry').hidden = true;
      setText('companies-empty-text', 'Aún no hay empresas. Crea la primera para empezar.');
      $('companies-body').innerHTML = '';
      return;
    }
    $('companies-empty').hidden = true;
    $('companies-table-wrap').hidden = false;
    $('companies-body').innerHTML = companies.map(renderCompanyRow).join('');
  }

  function renderCompaniesError(error) {
    $('companies-table-wrap').hidden = true;
    $('companies-empty').hidden = false;
    $('companies-retry').hidden = false;
    setText('companies-summary', 'Sin datos');
    setText('companies-empty-text', 'No se pudieron cargar las empresas. ' + errorMessage(error));
    $('companies-body').innerHTML = '';
  }

  async function loadCompanies() {
    var refresh = $('refresh-companies');
    if (refresh) refresh.disabled = true;
    if (!state.companies.length) {
      setText('companies-summary', 'Cargando…');
      $('companies-table-wrap').hidden = true;
      $('companies-empty').hidden = false;
      $('companies-retry').hidden = true;
      setText('companies-empty-text', 'Cargando empresas…');
    }
    try {
      var data = await RC.api.get('/api/platform/companies');
      state.companies = Array.isArray(data.companies) ? data.companies : [];
      renderCompanies();
    } catch (error) {
      if (isUnauthorized(error)) {
        showAuth();
        return;
      }
      if (state.companies.length) {
        RC.toast(errorMessage(error), 'error');
      } else {
        renderCompaniesError(error);
      }
    } finally {
      if (refresh) refresh.disabled = false;
    }
  }

  function formatAdminDate(value) {
    var date = new Date(Number(value));
    if (!Number.isFinite(date.getTime())) return '—';
    return date.toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
  }

  function findAdmin(id) {
    var wanted = Number(id);
    for (var i = 0; i < state.admins.length; i++) {
      if (Number(state.admins[i].id) === wanted) return state.admins[i];
    }
    return null;
  }

  function renderAdminRow(admin) {
    var isSelf = state.me && state.me.admin && Number(state.me.admin.id) === Number(admin.id);
    var active = !!admin.active;
    var twoFactor = !!admin.twoFactorEnabled;
    var activeCount = state.admins.filter(function (item) { return item.active; }).length;
    var actions =
      '<button class="row-action" type="button" data-action="edit" data-id="' + admin.id + '" aria-label="Editar a ' + esc(admin.username) + '">Editar</button>' +
      '<button class="row-action" type="button" data-action="password" data-id="' + admin.id + '" aria-label="Cambiar contraseña de ' + esc(admin.username) + '">Cambiar contraseña</button>';
    if (!active) {
      actions += '<button class="row-action" type="button" data-action="reactivate" data-id="' + admin.id + '" aria-label="Reactivar a ' + esc(admin.username) + '">Reactivar</button>';
    } else if (!isSelf && activeCount > 1) {
      actions += '<button class="row-action" type="button" data-action="deactivate" data-id="' + admin.id + '" aria-label="Desactivar a ' + esc(admin.username) + '">Desactivar</button>';
    }
    return '<tr' + (active ? '' : ' class="is-inactive"') + '>' +
      '<td><span class="platform-account-name">' + esc(admin.username) + '</span>' +
        (isSelf ? '<span class="cell-sub mono">Tú</span>' : '') + '</td>' +
      '<td><span class="status ' + (active ? 'ok' : 'pending') + '">' + (active ? 'Activo' : 'Inactivo') + '</span></td>' +
      '<td><span class="status ' + (twoFactor ? 'ok' : 'pending') + '">' + (twoFactor ? 'Activa' : 'Sin 2FA') + '</span></td>' +
      '<td class="mono">' + esc(formatAdminDate(admin.createdAt)) + '</td>' +
      '<td><div class="row-actions">' + actions + '</div></td>' +
    '</tr>';
  }

  function renderAdmins() {
    var admins = state.admins;
    var total = admins.length;
    var activeCount = admins.filter(function (admin) { return admin.active; }).length;
    setText('admins-summary', total === 0
      ? 'Sin cuentas'
      : total + ' cuenta' + (total === 1 ? '' : 's') + ' · ' + activeCount + ' activa' + (activeCount === 1 ? '' : 's'));
    if (total === 0) {
      $('admins-table-wrap').hidden = true;
      $('admins-empty').hidden = false;
      $('admins-retry').hidden = true;
      setText('admins-empty-text', 'No hay cuentas de plataforma.');
      $('admins-body').innerHTML = '';
      return;
    }
    $('admins-empty').hidden = true;
    $('admins-table-wrap').hidden = false;
    $('admins-body').innerHTML = admins.map(renderAdminRow).join('');
  }

  function renderAdminsError(error) {
    $('admins-table-wrap').hidden = true;
    $('admins-empty').hidden = false;
    $('admins-retry').hidden = false;
    setText('admins-summary', 'Sin datos');
    setText('admins-empty-text', 'No se pudieron cargar las cuentas. ' + errorMessage(error));
    $('admins-body').innerHTML = '';
  }

  async function loadAdmins() {
    var refresh = $('refresh-admins');
    if (refresh) refresh.disabled = true;
    if (!state.admins.length) {
      setText('admins-summary', 'Cargando…');
      $('admins-table-wrap').hidden = true;
      $('admins-empty').hidden = false;
      $('admins-retry').hidden = true;
      setText('admins-empty-text', 'Cargando cuentas…');
    }
    try {
      var data = await RC.api.get('/api/platform/admins');
      state.admins = Array.isArray(data.admins) ? data.admins : [];
      renderAdmins();
    } catch (error) {
      if (isUnauthorized(error)) {
        showAuth();
        return;
      }
      if (state.admins.length) {
        RC.toast(errorMessage(error), 'error');
      } else {
        renderAdminsError(error);
      }
    } finally {
      if (refresh) refresh.disabled = false;
    }
  }

  function formatSecurityDate(value) {
    var date = new Date(Number(value));
    if (!Number.isFinite(date.getTime())) return '—';
    return date.toLocaleString('es-MX', {
      day: 'numeric', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    }).replace(/\./g, '');
  }

  function renderSessionRow(session) {
    var agent = String(session.userAgent || '');
    if (agent.length > 90) agent = agent.slice(0, 88) + '…';
    return '<tr>' +
      '<td><span class="status ' + (session.current ? 'ok' : 'pending') + '">' + (session.current ? 'Actual' : 'Otra') + '</span></td>' +
      '<td class="mono">' + esc(session.ip || 'Sin IP') +
        (agent ? '<span class="cell-sub">' + esc(agent) + '</span>' : '') + '</td>' +
      '<td class="mono">' + esc(formatSecurityDate(session.createdAt)) + '</td>' +
      '<td class="mono">' + esc(formatSecurityDate(session.expiresAt)) + '</td>' +
    '</tr>';
  }

  function renderSecurity() {
    var enabled = !!(state.me && state.me.twoFactorEnabled);
    var sessions = state.sessions || [];
    var count = sessions.length;
    var sessionText = count
      ? ' · ' + count + (count === 1 ? ' sesión activa' : ' sesiones activas')
      : '';
    setText('security-summary', (enabled ? '2FA activa' : '2FA inactiva') + sessionText);
    setText('two-factor-action', enabled ? 'Desactivar 2FA' : 'Activar 2FA');
    $('security-sessions-wrap').hidden = count === 0;
    $('security-sessions-empty').hidden = count > 0;
    $('security-sessions-body').innerHTML = sessions.map(renderSessionRow).join('');
  }

  async function loadSecurity() {
    try {
      var data = await RC.api.get('/api/platform/auth/sessions');
      state.sessions = Array.isArray(data.sessions) ? data.sessions : [];
      renderSecurity();
    } catch (error) {
      if (isUnauthorized(error)) {
        showAuth();
        return;
      }
      state.sessions = [];
      renderSecurity();
      RC.toast(errorMessage(error), 'error');
    }
  }

  var AUDIT_LABELS = {
    'platform.login': 'Inicio de sesión',
    'platform.login.failed': 'Inicio de sesión fallido',
    'platform.login.2fa_challenge': 'Desafío 2FA',
    'platform.login.2fa_failed': 'Código 2FA rechazado',
    'platform.logout': 'Cierre de sesión',
    'platform.logout_all': 'Cierre global de sesiones',
    'platform_admin.created': 'Superadministrador creado',
    'platform_admin.updated': 'Superadministrador actualizado',
    'platform_admin.password_changed': 'Contraseña actualizada',
    'platform_admin.deactivated': 'Superadministrador desactivado',
    'platform_admin.reactivated': 'Superadministrador reactivado',
    'platform_admin.2fa_setup_started': 'Configuración de 2FA iniciada',
    'platform_admin.2fa_enabled': '2FA activada',
    'platform_admin.2fa_disabled': '2FA desactivada',
    'company.created': 'Empresa creada',
    'company.updated': 'Empresa actualizada',
    'company_admin.created': 'Administrador de empresa creado',
    'company_admin.email_changed': 'Correo de administrador actualizado',
    'company_admin.password_changed': 'Contraseña de administrador actualizada',
    'company_admin.deactivated': 'Administrador de empresa desactivado',
    'company_admin.reactivated': 'Administrador de empresa reactivado',
    'company.channel.updated': 'Canal de empresa actualizado',
    'platform.channel.updated': 'Canal de plataforma actualizado'
  };

  function formatAuditDetails(value) {
    var text = String(value || '');
    if (!text) return '—';
    try {
      var parsed = JSON.parse(text);
      text = Object.keys(parsed).map(function (key) {
        var item = parsed[key];
        if (item && typeof item === 'object') item = JSON.stringify(item);
        return key + ': ' + item;
      }).join(' · ');
    } catch (_) { /* mantener texto */ }
    if (text.length > 140) text = text.slice(0, 137) + '…';
    return text;
  }

  function renderAuditRow(event) {
    var action = AUDIT_LABELS[event.action] || event.action || '';
    return '<tr>' +
      '<td class="mono">' + esc(formatSecurityDate(event.at)) + '</td>' +
      '<td><span class="platform-account-name">' + esc(event.actor || 'Sistema') + '</span>' +
        (event.company ? '<span class="cell-sub">' + esc(event.company) + '</span>' : '') + '</td>' +
      '<td>' + esc(action) + '</td>' +
      '<td class="cell-sub">' + esc(formatAuditDetails(event.details)) + '</td>' +
      '<td class="mono">' + esc(event.ip || '—') + '</td>' +
    '</tr>';
  }

  function renderAudit() {
    var events = state.audit || [];
    setText('platform-audit-summary', events.length
      ? events.length + ' evento' + (events.length === 1 ? '' : 's') + ' reciente' + (events.length === 1 ? '' : 's')
      : 'Sin actividad reciente');
    $('platform-audit-wrap').hidden = events.length === 0;
    $('platform-audit-empty').hidden = events.length > 0;
    $('platform-audit-body').innerHTML = events.map(renderAuditRow).join('');
  }

  async function loadAudit() {
    try {
      var data = await RC.api.get('/api/platform/audit?limit=100');
      state.audit = Array.isArray(data.events) ? data.events : [];
      renderAudit();
    } catch (error) {
      if (isUnauthorized(error)) {
        showAuth();
        return;
      }
      state.audit = [];
      renderAudit();
      RC.toast(errorMessage(error), 'error');
    }
  }

  async function openTwoFactorSetup() {
    try {
      var data = await RC.api.post('/api/platform/auth/2fa/setup');
      setText('two-factor-secret', data.secret || '');
      $('two-factor-code').value = '';
      clearError($('two-factor-setup-error'));
      openDialog($('two-factor-setup-dialog'));
      setTimeout(function () { $('two-factor-code').focus(); }, 0);
    } catch (error) {
      if (authError(error)) return;
      RC.toast(errorMessage(error), 'error');
    }
  }

  function openTwoFactorDisable() {
    $('two-factor-disable-form').reset();
    clearError($('two-factor-disable-error'));
    openDialog($('two-factor-disable-dialog'));
    setTimeout(function () { $('two-factor-disable-password').focus(); }, 0);
  }

  function openRecoveryCodes(codes) {
    $('two-factor-recovery-codes').innerHTML = (codes || []).map(function (code) {
      return '<div>' + esc(code) + '</div>';
    }).join('');
    clearError($('two-factor-recovery-error'));
    openDialog($('two-factor-recovery-dialog'));
  }

  async function openManual() {
    var dialog = $('manual-dialog');
    var content = $('manual-content');
    var errorEl = $('manual-error');
    openDialog(dialog);
    dialog.scrollTop = 0;
    if (state.manualLoaded || state.manualLoading) return;
    state.manualLoading = true;
    clearError(errorEl);
    content.innerHTML = '<p class="field-hint">Cargando manual…</p>';
    try {
      var data = await RC.api.get('/api/platform/manual');
      content.innerHTML = data && data.html
        ? data.html
        : '<p class="field-hint">El manual está vacío.</p>';
      state.manualLoaded = true;
    } catch (error) {
      if (authError(error)) return;
      content.innerHTML = '';
      setError(errorEl, errorMessage(error));
    } finally {
      state.manualLoading = false;
    }
  }

  function viewFromHash() {
    return window.location.hash === '#superadministradores' ? 'admins' : 'empresas';
  }

  function applyView() {
    var view = viewFromHash();
    $('view-empresas').hidden = view !== 'empresas';
    $('view-admins').hidden = view !== 'admins';
    var items = document.querySelectorAll('.nav-item[data-view]');
    for (var i = 0; i < items.length; i++) {
      var active = items[i].getAttribute('data-view') === view;
      items[i].classList.toggle('is-active', active);
      if (active) items[i].setAttribute('aria-current', 'page');
      else items[i].removeAttribute('aria-current');
    }
    return view;
  }

  async function loadView(view) {
    if (view === 'admins') {
      await loadAdmins();
      await loadSecurity();
      await loadAudit();
    }
    else await loadCompanies();
  }

  async function enterPlatform() {
    var me = await RC.api.get('/api/platform/auth/me');
    applyMe(me);
    var view = applyView();
    showApp();
    await loadView(view);
  }

  async function bootstrap() {
    $('platform-loading').hidden = false;
    try {
      var me = await RC.api.get('/api/platform/auth/me');
      applyMe(me);
      var view = applyView();
      showApp();
      await loadView(view);
    } catch (error) {
      if (isUnauthorized(error)) {
        showAuth();
      } else {
        showAuth();
        RC.toast(errorMessage(error), 'error');
      }
    } finally {
      $('platform-loading').hidden = true;
    }
  }

  function findCompany(id) {
    var numeric = Number(id);
    for (var i = 0; i < state.companies.length; i++) {
      if (Number(state.companies[i].id) === numeric) return state.companies[i];
    }
    return null;
  }

  function openCreateCompany() {
    $('create-company-form').reset();
    $('company-timezone').value = state.defaultTimezone;
    $('company-country').value = state.defaultCountry;
    $('company-admin-username').value = 'admin';
    clearError($('create-company-error'));
    setText('company-create-domain', state.baseDomain);
    $('create-company-submit').disabled = false;
    openDialog($('create-company-dialog'));
    setTimeout(function () { $('company-name').focus(); }, 0);
  }

  async function submitCreateCompany(event) {
    event.preventDefault();
    var errorEl = $('create-company-error');
    clearError(errorEl);
    var name = text('company-name');
    var slug = text('company-slug').toLowerCase();
    var timezone = text('company-timezone');
    var country = text('company-country').toUpperCase();
    var adminUsername = text('company-admin-username');
    var adminPassword = text('company-admin-password');
    var adminEmail = text('company-admin-email');
    var legalName = text('company-legal-name');
    var rfc = text('company-rfc').toUpperCase();
    var legalRepresentative = text('company-legal-representative');
    var legalAddress = text('company-legal-address');
    var privacyContactName = text('company-privacy-contact-name');
    var privacyEmail = text('company-privacy-email');
    var arcoContact = text('company-arco-contact');
    if (!name || !slug || !timezone || !country || !adminUsername || !adminEmail) {
      setError(errorEl, 'Completa nombre, identificador, zona horaria, país, usuario y correo del administrador.');
      return;
    }
    if (!PRIVACY_EMAIL_RE.test(adminEmail)) {
      setError(errorEl, 'El correo del administrador no es válido.');
      return;
    }
    if (adminPassword && adminPassword.length < 10) {
      setError(errorEl, 'La contraseña del administrador debe tener al menos 10 caracteres.');
      return;
    }
    if (!legalName || !rfc || !legalRepresentative || !legalAddress || !privacyContactName || !privacyEmail) {
      setError(errorEl, 'Completa razón social, RFC, representante legal, domicilio, responsable o área de privacidad y correo de contacto.');
      return;
    }
    if (!PRIVACY_EMAIL_RE.test(privacyEmail)) {
      setError(errorEl, 'El correo de contacto de privacidad no es válido.');
      return;
    }
    var body = {
      name: name,
      slug: slug,
      timezone: timezone,
      country: country,
      adminUsername: adminUsername,
      adminEmail: adminEmail,
      legalName: legalName,
      rfc: rfc,
      legalRepresentative: legalRepresentative,
      legalAddress: legalAddress,
      privacyContactName: privacyContactName,
      privacyEmail: privacyEmail,
      arcoContact: arcoContact
    };
    if (adminPassword) body.adminPassword = adminPassword;
    var submit = $('create-company-submit');
    submit.disabled = true;
    try {
      var result = await RC.api.post('/api/platform/companies', body);
      var company = result.company;
      var adminUsernameResult = result.admin && result.admin.username ? result.admin.username : adminUsername;
      var generatedPassword = result.generatedPassword || null;
      $('create-company-dialog').close();
      RC.toast('Empresa creada');
      await loadCompanies();
      openCredentialsDialog(company, adminUsernameResult, generatedPassword);
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function openCreateAdmin() {
    $('create-admin-form').reset();
    clearError($('create-admin-error'));
    $('create-admin-submit').disabled = false;
    openDialog($('create-admin-dialog'));
    setTimeout(function () { $('admin-username').focus(); }, 0);
  }

  async function submitCreateAdmin(event) {
    event.preventDefault();
    var errorEl = $('create-admin-error');
    clearError(errorEl);
    var username = text('admin-username');
    var password = $('admin-password').value;
    if (!username) {
      setError(errorEl, 'Escribe el usuario.');
      return;
    }
    if (password && !isValidPlatformPassword(password)) {
      setError(errorEl, 'La contraseña debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo.');
      return;
    }
    var submit = $('create-admin-submit');
    submit.disabled = true;
    try {
      var body = { username: username };
      if (password) body.password = password;
      var result = await RC.api.post('/api/platform/admins', body);
      var admin = result.admin || { username: username };
      var generatedPassword = result.generatedPassword || null;
      $('create-admin-dialog').close();
      RC.toast('Superadministrador creado');
      await loadAdmins();
      openAdminCredentialsDialog(admin, generatedPassword);
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function isSelfAdmin(id) {
    return !!(state.me && state.me.admin && Number(state.me.admin.id) === Number(id));
  }

  function openEditAdmin(admin) {
    state.editingAdmin = admin;
    $('edit-admin-id').value = admin.id;
    $('edit-admin-username').value = admin.username;
    clearError($('edit-admin-error'));
    $('edit-admin-submit').disabled = false;
    openDialog($('edit-admin-dialog'));
    setTimeout(function () {
      var input = $('edit-admin-username');
      if (!input) return;
      input.focus();
      input.select();
    }, 0);
  }

  async function submitEditAdmin(event) {
    event.preventDefault();
    var errorEl = $('edit-admin-error');
    clearError(errorEl);
    var id = Number($('edit-admin-id').value);
    var username = text('edit-admin-username');
    if (!username) {
      setError(errorEl, 'Escribe el usuario.');
      return;
    }
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
      setError(errorEl, 'El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo).');
      return;
    }
    if (state.editingAdmin && state.editingAdmin.username === username) {
      $('edit-admin-dialog').close();
      return;
    }
    var submit = $('edit-admin-submit');
    submit.disabled = true;
    try {
      var result = await RC.api.patch('/api/platform/admins/' + id, { username: username });
      var updated = (result && result.admin) || { id: id, username: username };
      if (isSelfAdmin(id)) {
        state.me.admin.username = updated.username;
        setText('platform-admin-name', updated.username);
      }
      $('edit-admin-dialog').close();
      RC.toast('Superadministrador actualizado');
      await loadAdmins();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function openResetAdminPassword(admin) {
    state.passwordAdmin = admin;
    $('reset-admin-password-form').reset();
    clearError($('reset-admin-password-error'));
    $('reset-admin-password-submit').disabled = false;
    setText('reset-admin-password-sub', 'Cuenta: ' + admin.username);
    openDialog($('reset-admin-password-dialog'));
    setTimeout(function () { $('reset-admin-password').focus(); }, 0);
  }

  async function submitResetAdminPassword(event) {
    event.preventDefault();
    var errorEl = $('reset-admin-password-error');
    clearError(errorEl);
    var admin = state.passwordAdmin;
    if (!admin) return;
    var password = $('reset-admin-password').value;
    if (password && !isValidPlatformPassword(password)) {
      setError(errorEl, 'La contraseña debe tener al menos 12 caracteres e incluir mayúscula, minúscula, número y símbolo.');
      return;
    }
    var submit = $('reset-admin-password-submit');
    submit.disabled = true;
    try {
      var result = await RC.api.patch('/api/platform/admins/' + admin.id, { password: password });
      var generatedPassword = (result && result.generatedPassword) || null;
      var updatedAdmin = (result && result.admin) || admin;
      $('reset-admin-password-dialog').close();
      RC.toast(generatedPassword ? 'Contraseña generada' : 'Contraseña actualizada');
      await loadAdmins();
      if (generatedPassword) openAdminCredentialsDialog(updatedAdmin, generatedPassword, 'password');
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function openDeactivateAdmin(admin) {
    state.deactivateAdmin = admin;
    clearError($('deactivate-admin-error'));
    $('deactivate-admin-submit').disabled = false;
    setText('deactivate-admin-sub', 'Confirma la baja de ' + admin.username + '.');
    openDialog($('deactivate-admin-dialog'));
    setTimeout(function () { $('deactivate-admin-submit').focus(); }, 0);
  }

  async function submitDeactivateAdmin(event) {
    event.preventDefault();
    var errorEl = $('deactivate-admin-error');
    clearError(errorEl);
    var admin = state.deactivateAdmin;
    if (!admin) return;
    var submit = $('deactivate-admin-submit');
    submit.disabled = true;
    try {
      await RC.api.patch('/api/platform/admins/' + admin.id, { active: false });
      $('deactivate-admin-dialog').close();
      RC.toast('Superadministrador desactivado');
      await loadAdmins();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  async function reactivateAdmin(admin, button) {
    if (button) button.disabled = true;
    try {
      await RC.api.patch('/api/platform/admins/' + admin.id, { active: true });
      RC.toast('Superadministrador reactivado');
      await loadAdmins();
    } catch (error) {
      if (authError(error)) return;
      RC.toast(errorMessage(error), 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openAdminCredentialsDialog(admin, generatedPassword, kind) {
    var username = admin.username || '';
    var isPassword = kind === 'password';
    state.adminCredential = {
      username: username,
      password: generatedPassword || null
    };
    setText('admin-credentials-title', isPassword ? 'Contraseña actualizada' : 'Superadministrador creado');
    setText('admin-credentials-sub', generatedPassword
      ? (isPassword
        ? 'Guarda la contraseña nueva; no se vuelve a mostrar.'
        : 'Guarda la contraseña generada; no se vuelve a mostrar.')
      : (isPassword
        ? 'La contraseña quedó actualizada.'
        : 'La cuenta quedó creada con la contraseña que definiste.'));
    setText('admin-credentials-username', username);
    setText('admin-credentials-password', generatedPassword || (isPassword ? 'La contraseña que definiste' : 'La definida al crear la cuenta'));
    setText('admin-credentials-note', generatedPassword
      ? (isPassword
        ? 'La cuenta puede entrar con este usuario y la contraseña nueva. La contraseña no se puede consultar después.'
        : 'La cuenta puede entrar a la plataforma con este usuario y contraseña. La contraseña no se puede consultar después.')
      : (isPassword
        ? 'La cuenta puede entrar con este usuario y la contraseña que definiste.'
        : 'La cuenta puede entrar a la plataforma con este usuario y la contraseña que definiste.'));
    $('admin-credentials-copy').disabled = false;
    openDialog($('admin-credentials-dialog'));
    setTimeout(function () { $('admin-credentials-close').focus(); }, 0);
  }

  async function copyAdminCredentials() {
    if (!state.adminCredential) return;
    var lines = [
      'Tlapo · Plataforma',
      'Usuario: ' + state.adminCredential.username
    ];
    if (state.adminCredential.password) lines.push('Contraseña: ' + state.adminCredential.password);
    var button = $('admin-credentials-copy');
    button.disabled = true;
    try {
      await copyText(lines.join('\n'));
      RC.toast('Datos copiados');
    } catch (error) {
      RC.toast('No se pudieron copiar los datos', 'error');
    } finally {
      button.disabled = false;
    }
  }

  function readFileAsDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('No se pudo leer el archivo')); };
      reader.readAsDataURL(file);
    });
  }

  function renderEditCompanyLogo(source) {
    var image = $('edit-company-logo-image');
    var empty = $('edit-company-logo-empty');
    var remove = $('edit-company-logo-remove');
    if (!image || !empty || !remove) return;
    if (source) {
      image.src = source;
      image.hidden = false;
      empty.hidden = true;
      remove.hidden = false;
    } else {
      image.removeAttribute('src');
      image.hidden = true;
      empty.hidden = false;
      remove.hidden = true;
    }
  }

  function openEditCompany(company) {
    $('edit-company-id').value = company.id;
    $('edit-company-name').value = company.name;
    $('edit-company-short-name').value = company.shortName || '';
    $('edit-company-brand-color').value = company.brandColor || '';
    $('edit-company-brand-color-picker').value = company.brandColor || '#a2381f';
    $('edit-company-timezone').value = company.timezone || state.defaultTimezone;
    $('edit-company-country').value = company.country || state.defaultCountry;
    $('edit-company-legal-name').value = company.legalName || '';
    $('edit-company-rfc').value = company.rfc || '';
    $('edit-company-legal-representative').value = company.legalRepresentative || '';
    $('edit-company-legal-address').value = company.legalAddress || '';
    $('edit-company-privacy-contact-name').value = company.privacyContactName || '';
    $('edit-company-privacy-email').value = company.privacyEmail || '';
    $('edit-company-arco-contact').value = company.arcoContact || '';
    $('edit-company-active').checked = !!company.active;
    state.editCompanyLogo = null;
    state.editCompanyLogoDirty = false;
    state.editCompanyLogoReading = false;
    $('edit-company-logo-file').value = '';
    $('edit-company-logo-image').alt = company.name ? 'Logo de ' + company.name : '';
    renderEditCompanyLogo(company.hasLogo
      ? '/api/platform/companies/' + company.id + '/logo?v=' + encodeURIComponent(String(company.updatedAt || 0))
      : '');
    clearError($('edit-company-error'));
    setText('edit-company-sub', companyUrl(company.slug) + (company.adminUsername ? ' · administrador: ' + company.adminUsername : ''));
    $('edit-company-submit').disabled = false;
    openDialog($('edit-company-dialog'));
    setTimeout(function () { $('edit-company-name').focus(); }, 0);
  }

  async function submitEditCompany(event) {
    event.preventDefault();
    var errorEl = $('edit-company-error');
    clearError(errorEl);
    var id = Number($('edit-company-id').value);
    var name = text('edit-company-name');
    var brandColor = text('edit-company-brand-color').toLowerCase();
    var timezone = text('edit-company-timezone');
    var country = text('edit-company-country').toUpperCase();
    var legalName = text('edit-company-legal-name');
    var rfc = text('edit-company-rfc').toUpperCase();
    var legalRepresentative = text('edit-company-legal-representative');
    var legalAddress = text('edit-company-legal-address');
    var privacyContactName = text('edit-company-privacy-contact-name');
    var privacyEmail = text('edit-company-privacy-email');
    var arcoContact = text('edit-company-arco-contact');
    if (!id || !name || !timezone || !country) {
      setError(errorEl, 'Completa nombre, zona horaria y país.');
      return;
    }
    if (brandColor && !/^#[0-9a-f]{6}$/.test(brandColor)) {
      setError(errorEl, 'El color de marca debe tener el formato #RRGGBB.');
      return;
    }
    if (state.editCompanyLogoReading) {
      setError(errorEl, 'Espera a que termine de cargarse el logo.');
      return;
    }
    if (privacyEmail && !PRIVACY_EMAIL_RE.test(privacyEmail)) {
      setError(errorEl, 'El correo de contacto de privacidad no es válido.');
      return;
    }
    var submit = $('edit-company-submit');
    submit.disabled = true;
    try {
      var body = {
        name: name,
        shortName: text('edit-company-short-name'),
        brandColor: brandColor || null,
        timezone: timezone,
        country: country,
        legalName: legalName,
        rfc: rfc,
        legalRepresentative: legalRepresentative,
        legalAddress: legalAddress,
        privacyContactName: privacyContactName,
        privacyEmail: privacyEmail,
        arcoContact: arcoContact,
        active: $('edit-company-active').checked
      };
      if (state.editCompanyLogoDirty) body.logo = state.editCompanyLogo;
      await RC.api.patch('/api/platform/companies/' + id, body);
      $('edit-company-dialog').close();
      RC.toast('Empresa actualizada');
      await loadCompanies();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function findCompanyAdmin(id) {
    var wanted = Number(id);
    for (var i = 0; i < state.companyAdmins.length; i++) {
      if (Number(state.companyAdmins[i].id) === wanted) return state.companyAdmins[i];
    }
    return null;
  }

  function renderCompanyAdminRow(admin, activeCount) {
    var active = !!admin.active;
    var emailLabel = admin.email ? 'Cambiar correo' : 'Registrar correo';
    var actions = '<button class="row-action" type="button" data-action="email" data-id="' + admin.id + '" aria-label="' + emailLabel + ' de ' + esc(admin.username) + '">' + emailLabel + '</button>';
    actions += '<button class="row-action" type="button" data-action="password" data-id="' + admin.id + '" aria-label="Cambiar contraseña de ' + esc(admin.username) + '">Cambiar contraseña</button>';
    if (!active) {
      actions += '<button class="row-action" type="button" data-action="reactivate" data-id="' + admin.id + '" aria-label="Reactivar a ' + esc(admin.username) + '">Reactivar</button>';
    } else if (activeCount > 1) {
      actions += '<button class="row-action" type="button" data-action="deactivate" data-id="' + admin.id + '" aria-label="Desactivar a ' + esc(admin.username) + '">Desactivar</button>';
    }
    return '<tr' + (active ? '' : ' class="is-inactive"') + '>' +
      '<td><span class="platform-account-name">' + esc(admin.username) + '</span></td>' +
      '<td>' + (admin.email ? esc(admin.email) : '<span class="cell-sub">Sin correo</span>') + '</td>' +
      '<td><span class="status ' + (active ? 'ok' : 'pending') + '">' + (active ? 'Activo' : 'Inactivo') + '</span></td>' +
      '<td class="mono">' + esc(formatAdminDate(admin.createdAt)) + '</td>' +
      '<td><div class="row-actions">' + actions + '</div></td>' +
    '</tr>';
  }

  function renderCompanyAdmins() {
    var company = state.companyAdminsCompany;
    var admins = state.companyAdmins || [];
    if (!company) return;
    var activeCount = admins.filter(function (admin) { return admin.active; }).length;
    setText('company-admins-sub', company.name + ' · ' + companyUrl(company.slug) + ' · ' +
      activeCount + ' activo' + (activeCount === 1 ? '' : 's') + ' de ' + admins.length);
    if (!admins.length) {
      $('company-admins-wrap').hidden = true;
      $('company-admins-empty').hidden = false;
      setText('company-admins-empty-text', 'Esta empresa no tiene administradores.');
      $('company-admins-body').innerHTML = '';
      return;
    }
    $('company-admins-empty').hidden = true;
    $('company-admins-wrap').hidden = false;
    $('company-admins-body').innerHTML = admins.map(function (admin) {
      return renderCompanyAdminRow(admin, activeCount);
    }).join('');
  }

  async function loadCompanyAdmins() {
    var company = state.companyAdminsCompany;
    if (!company) return;
    clearError($('company-admins-error'));
    try {
      var data = await RC.api.get('/api/platform/companies/' + company.id + '/admins');
      state.companyAdmins = Array.isArray(data.admins) ? data.admins : [];
      renderCompanyAdmins();
    } catch (error) {
      if (isUnauthorized(error)) {
        showAuth();
        return;
      }
      state.companyAdmins = [];
      $('company-admins-wrap').hidden = true;
      $('company-admins-empty').hidden = false;
      setText('company-admins-empty-text', 'No se pudieron cargar los administradores.');
      setError($('company-admins-error'), errorMessage(error));
    }
  }

  function openCompanyAdmins(company) {
    state.companyAdminsCompany = company;
    state.companyAdmins = [];
    clearError($('company-admins-error'));
    setText('company-admins-sub', 'Cargando…');
    $('company-admins-wrap').hidden = true;
    $('company-admins-empty').hidden = false;
    setText('company-admins-empty-text', 'Cargando administradores…');
    openDialog($('company-admins-dialog'));
    loadCompanyAdmins();
  }

  function openCompanyAdminCreate() {
    var company = state.companyAdminsCompany;
    if (!company) return;
    $('company-admin-create-form').reset();
    clearError($('company-admin-create-error'));
    setText('company-admin-create-sub', 'Empresa: ' + company.name + ' · ' + companyUrl(company.slug));
    $('company-admin-create-submit').disabled = false;
    openDialog($('company-admin-create-dialog'));
    setTimeout(function () { $('company-admin-new-username').focus(); }, 0);
  }

  async function submitCompanyAdminCreate(event) {
    event.preventDefault();
    var errorEl = $('company-admin-create-error');
    clearError(errorEl);
    var company = state.companyAdminsCompany;
    if (!company) return;
    var username = text('company-admin-new-username');
    var email = text('company-admin-new-email');
    var password = $('company-admin-new-password').value;
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
      setError(errorEl, 'El usuario debe tener de 3 a 32 caracteres (letras, números, punto, guion o guion bajo).');
      return;
    }
    if (!email || !PRIVACY_EMAIL_RE.test(email)) {
      setError(errorEl, 'Escribe un correo electrónico válido para el administrador.');
      return;
    }
    if (password && !isValidCompanyAdminPassword(password)) {
      setError(errorEl, 'La contraseña debe tener al menos 10 caracteres.');
      return;
    }
    var submit = $('company-admin-create-submit');
    submit.disabled = true;
    try {
      var body = { username: username };
      body.email = email;
      if (password) body.password = password;
      var result = await RC.api.post('/api/platform/companies/' + company.id + '/admins', body);
      $('company-admin-create-dialog').close();
      await loadCompanyAdmins();
      openCredentialsDialog(company, result.admin.username, result.generatedPassword || null, 'company-admin-created');
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function openCompanyAdminEmail(admin) {
    state.companyAdminEmail = admin;
    $('company-admin-email-form').reset();
    clearError($('company-admin-email-error'));
    $('company-admin-email-submit').disabled = false;
    setText('company-admin-email-sub', 'Cuenta: ' + admin.username);
    $('company-admin-edit-email').value = admin.email || '';
    openDialog($('company-admin-email-dialog'));
    setTimeout(function () { $('company-admin-edit-email').focus(); }, 0);
  }

  async function submitCompanyAdminEmail(event) {
    event.preventDefault();
    var errorEl = $('company-admin-email-error');
    clearError(errorEl);
    var admin = state.companyAdminEmail;
    var company = state.companyAdminsCompany;
    if (!admin || !company) return;
    var email = text('company-admin-edit-email');
    if (!email || !PRIVACY_EMAIL_RE.test(email)) {
      setError(errorEl, 'Escribe un correo electrónico válido.');
      return;
    }
    var submit = $('company-admin-email-submit');
    submit.disabled = true;
    try {
      await RC.api.patch(
        '/api/platform/companies/' + company.id + '/admins/' + admin.id,
        { email: email }
      );
      $('company-admin-email-dialog').close();
      RC.toast('Correo actualizado');
      await loadCompanyAdmins();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function openCompanyAdminPassword(admin) {
    state.companyAdminPassword = admin;
    $('company-admin-password-form').reset();
    clearError($('company-admin-password-error'));
    $('company-admin-password-submit').disabled = false;
    setText('company-admin-password-sub', 'Cuenta: ' + admin.username);
    openDialog($('company-admin-password-dialog'));
    setTimeout(function () { $('company-admin-reset-password').focus(); }, 0);
  }

  async function submitCompanyAdminPassword(event) {
    event.preventDefault();
    var errorEl = $('company-admin-password-error');
    clearError(errorEl);
    var admin = state.companyAdminPassword;
    var company = state.companyAdminsCompany;
    if (!admin || !company) return;
    var password = $('company-admin-reset-password').value;
    if (password && !isValidCompanyAdminPassword(password)) {
      setError(errorEl, 'La contraseña debe tener al menos 10 caracteres.');
      return;
    }
    var submit = $('company-admin-password-submit');
    submit.disabled = true;
    try {
      var result = await RC.api.patch(
        '/api/platform/companies/' + company.id + '/admins/' + admin.id,
        { password: password }
      );
      var generatedPassword = (result && result.generatedPassword) || null;
      $('company-admin-password-dialog').close();
      RC.toast(generatedPassword ? 'Contraseña generada' : 'Contraseña actualizada');
      await loadCompanyAdmins();
      if (generatedPassword) {
        openCredentialsDialog(company, admin.username, generatedPassword, 'company-admin-password');
      }
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  function openCompanyAdminDeactivate(admin) {
    state.companyAdminDeactivate = admin;
    clearError($('company-admin-deactivate-error'));
    $('company-admin-deactivate-submit').disabled = false;
    setText('company-admin-deactivate-sub', 'Confirma la baja de ' + admin.username + '.');
    openDialog($('company-admin-deactivate-dialog'));
    setTimeout(function () { $('company-admin-deactivate-submit').focus(); }, 0);
  }

  async function submitCompanyAdminDeactivate(event) {
    event.preventDefault();
    var errorEl = $('company-admin-deactivate-error');
    clearError(errorEl);
    var admin = state.companyAdminDeactivate;
    var company = state.companyAdminsCompany;
    if (!admin || !company) return;
    var submit = $('company-admin-deactivate-submit');
    submit.disabled = true;
    try {
      await RC.api.patch(
        '/api/platform/companies/' + company.id + '/admins/' + admin.id,
        { active: false }
      );
      $('company-admin-deactivate-dialog').close();
      RC.toast('Administrador desactivado');
      await loadCompanyAdmins();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  }

  async function reactivateCompanyAdmin(admin, button) {
    var company = state.companyAdminsCompany;
    if (!company) return;
    if (button) button.disabled = true;
    try {
      await RC.api.patch(
        '/api/platform/companies/' + company.id + '/admins/' + admin.id,
        { active: true }
      );
      RC.toast('Administrador reactivado');
      await loadCompanyAdmins();
    } catch (error) {
      if (authError(error)) return;
      RC.toast(errorMessage(error), 'error');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function onEditCompanyLogoFile(event) {
    var input = event.currentTarget;
    var file = input.files && input.files[0];
    var errorEl = $('edit-company-error');
    clearError(errorEl);
    if (!file) return;
    if (['image/png', 'image/jpeg', 'image/webp'].indexOf(file.type) < 0) {
      setError(errorEl, 'El logo debe ser PNG, JPG o WebP.');
      input.value = '';
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      setError(errorEl, 'El logo no puede pesar más de 512 KB.');
      input.value = '';
      return;
    }
    state.editCompanyLogoReading = true;
    $('edit-company-submit').disabled = true;
    try {
      var dataUrl = await readFileAsDataUrl(file);
      state.editCompanyLogo = dataUrl;
      state.editCompanyLogoDirty = true;
      renderEditCompanyLogo(dataUrl);
    } catch (error) {
      setError(errorEl, 'No se pudo leer el logo.');
    } finally {
      state.editCompanyLogoReading = false;
      $('edit-company-submit').disabled = false;
      input.value = '';
    }
  }

  function removeEditCompanyLogo() {
    state.editCompanyLogo = null;
    state.editCompanyLogoDirty = true;
    clearError($('edit-company-error'));
    renderEditCompanyLogo('');
  }

  function openCredentialsDialog(company, adminUsername, generatedPassword, kind) {
    var mode = kind || 'company';
    var isCompany = mode === 'company';
    var isPassword = mode === 'company-admin-password';
    var url = companyUrl(company.slug);
    state.credential = {
      url: url,
      username: adminUsername,
      password: generatedPassword || null,
      companyName: company.name
    };
    setText('credentials-title', isCompany ? 'Empresa creada' : isPassword ? 'Contraseña actualizada' : 'Administrador creado');
    setText('credentials-sub', generatedPassword
      ? (isPassword ? 'Guarda la contraseña nueva; no se vuelve a mostrar.' : 'Guarda la contraseña generada; no se vuelve a mostrar.')
      : (isPassword ? 'La contraseña quedó actualizada.' : 'El acceso de administración quedó creado con la contraseña que definiste.'));
    var urlEl = $('credentials-url');
    urlEl.textContent = url;
    urlEl.href = url;
    $('credentials-open').href = url;
    setText('credentials-admin', adminUsername);
    setText('credentials-password', generatedPassword || (isCompany
      ? 'La definida al crear la empresa'
      : isPassword ? 'La contraseña que definiste' : 'La definida al crear la cuenta'));
    setText('credentials-note', generatedPassword
      ? (isCompany
        ? 'La empresa puede entrar con este usuario y contraseña. La contraseña no se puede consultar después.'
        : 'La cuenta puede entrar con este usuario y la contraseña nueva. La contraseña no se puede consultar después.')
      : (isCompany
        ? 'La empresa puede entrar con este usuario y la contraseña que definiste.'
        : 'La cuenta puede entrar con este usuario y la contraseña que definiste.'));
    $('credentials-copy').disabled = false;
    openDialog($('credentials-dialog'));
    setTimeout(function () { $('credentials-close').focus(); }, 0);
  }

  async function copyText(value) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value);
      return;
    }
    var area = document.createElement('textarea');
    area.value = value;
    area.setAttribute('readonly', '');
    area.className = 'sr-only';
    document.body.appendChild(area);
    area.select();
    var ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('No se pudo copiar');
  }

  async function copyCredentials() {
    if (!state.credential) return;
    var lines = [
      'Tlapo · ' + state.credential.companyName,
      'Dirección: ' + state.credential.url,
      'Usuario: ' + state.credential.username
    ];
    if (state.credential.password) lines.push('Contraseña: ' + state.credential.password);
    var button = $('credentials-copy');
    button.disabled = true;
    try {
      await copyText(lines.join('\n'));
      RC.toast('Datos copiados');
    } catch (error) {
      RC.toast('No se pudieron copiar los datos', 'error');
    } finally {
      button.disabled = false;
    }
  }

  function channelSource(status) {
    return status && status.source === 'platform' ? 'platform' : 'company';
  }

  function applyChannelSourceFields(channel, source) {
    var form = $(channel === 'whatsapp' ? 'wa-form' : 'tg-form');
    if (!form) return;
    var hide = source === 'platform';
    var ownFields = form.querySelectorAll('[data-own-only]');
    for (var i = 0; i < ownFields.length; i++) ownFields[i].hidden = hide;
    var note = $(channel === 'whatsapp' ? 'wa-source-note' : 'tg-source-note');
    if (note) note.hidden = !hide;
    if (channel === 'telegram') {
      var hint = $('tg-webhook-hint');
      if (hint) hint.hidden = hide || $('tg-mode').value !== 'webhook';
    }
  }

  function setChannelSourceFields(channel) {
    var select = $(channel === 'whatsapp' ? 'wa-source' : 'tg-source');
    applyChannelSourceFields(channel, select ? select.value : 'company');
  }

  function resetOwnPlaceholders(channel) {
    var ids = channel === 'whatsapp'
      ? ['wa-verify-token', 'wa-app-secret', 'wa-access-token', 'wa-phone-number-id']
      : ['tg-token', 'tg-webhook-secret'];
    ids.forEach(function (id) {
      var input = $(id);
      if (input) input.placeholder = 'Pega el valor';
    });
  }

  function clearChannelInputs() {
    [
      'wa-verify-token', 'wa-app-secret', 'wa-access-token', 'wa-phone-number-id', 'wa-api-version',
      'tg-token', 'tg-webhook-secret'
    ].forEach(function (id) {
      var input = $(id);
      if (input) input.value = '';
    });
  }

  function setPlaceholder(id, isPresent) {
    var input = $(id);
    if (input) input.placeholder = isPresent ? 'Configurado · deja vacío para conservar' : 'Pega el valor';
  }

  function fillChannels(channels) {
    state.channels = channels || {};
    var wa = state.channels.whatsapp || {};
    var tg = state.channels.telegram || {};
    $('wa-source').value = channelSource(wa);
    $('tg-source').value = channelSource(tg);
    var waSummary = channelSummary(wa);
    var tgSummary = channelSummary(tg);

    var waSummaryEl = $('wa-summary');
    waSummaryEl.textContent = waSummary.label;
    waSummaryEl.className = 'status ' + waSummary.cls;
    var tgSummaryEl = $('tg-summary');
    tgSummaryEl.textContent = tgSummary.label;
    tgSummaryEl.className = 'status ' + tgSummary.cls;

    $('wa-status').textContent = describeChannel(wa, 'whatsapp');
    $('tg-status').textContent = describeChannel(tg, 'telegram');
    $('wa-enabled').checked = !!wa.enabled;
    $('wa-dryrun').checked = !!wa.dryRun;
    $('tg-enabled').checked = !!tg.enabled;
    $('tg-dryrun').checked = !!tg.dryRun;

    var tgMode = tg.mode === 'webhook' ? 'webhook' : 'polling';
    $('tg-mode').value = tgMode;
    $('tg-webhook-hint').hidden = tgMode !== 'webhook';
    setChannelSourceFields('whatsapp');
    setChannelSourceFields('telegram');

    var waPresent = wa.present || {};
    setPlaceholder('wa-verify-token', !!waPresent.verifyToken);
    setPlaceholder('wa-app-secret', !!waPresent.appSecret);
    setPlaceholder('wa-access-token', !!waPresent.accessToken);
    setPlaceholder('wa-phone-number-id', !!waPresent.phoneNumberId);
    var tgPresent = tg.present || {};
    setPlaceholder('tg-token', !!tgPresent.token);
    setPlaceholder('tg-webhook-secret', !!tgPresent.webhookSecret);
    $('wa-api-version').placeholder = 'v21.0 (vacío = conservar)';
    if (channelSource(wa) === 'platform') resetOwnPlaceholders('whatsapp');
    if (channelSource(tg) === 'platform') resetOwnPlaceholders('telegram');

    $('wa-save').disabled = false;
    $('tg-save').disabled = false;
  }

  async function openChannels(company) {
        state.channelsCompany = company;
        state.channels = null;
        setText('channels-title', 'Canales · ' + company.name);
        setText('channels-sub', 'Elige el origen y la configuración de los canales de ' + company.name + '. La empresa solo activa o desactiva cada canal desde su panel.');
        clearChannelInputs();
        $('wa-source').value = 'company';
        $('tg-source').value = 'company';
        setChannelSourceFields('whatsapp');
        setChannelSourceFields('telegram');
        clearError($('wa-error'));
    clearError($('tg-error'));
    $('wa-status').textContent = 'Cargando configuración…';
    $('tg-status').textContent = 'Cargando configuración…';
    $('wa-summary').textContent = 'Cargando…';
    $('wa-summary').className = 'status pending';
    $('tg-summary').textContent = 'Cargando…';
    $('tg-summary').className = 'status pending';
    $('wa-save').disabled = true;
    $('tg-save').disabled = true;
    var base = companyUrl(company.slug);
    setText('wa-webhook-url', base + '/webhooks/whatsapp');
    setText('tg-webhook-url', base + '/webhooks/telegram');
    $('tg-webhook-hint').hidden = false;
    openDialog($('channels-dialog'));
    try {
      var data = await RC.api.get('/api/platform/companies/' + company.id + '/channels');
      if (state.channelsCompany !== company) return;
      fillChannels(data.channels || {});
    } catch (error) {
      if (authError(error)) return;
      $('channels-dialog').close();
      RC.toast(errorMessage(error), 'error');
    }
  }

  async function submitWhatsapp(event) {
    event.preventDefault();
    var errorEl = $('wa-error');
    clearError(errorEl);
    var source = $('wa-source').value;
    var body = { enabled: $('wa-enabled').checked, source: source };
    if (source === 'company') {
      var config = { dryRun: $('wa-dryrun').checked };
      var pairs = [
        ['wa-verify-token', 'verifyToken'],
        ['wa-app-secret', 'appSecret'],
        ['wa-access-token', 'accessToken'],
        ['wa-phone-number-id', 'phoneNumberId'],
        ['wa-api-version', 'apiVersion']
      ];
      for (var i = 0; i < pairs.length; i++) {
        var value = text(pairs[i][0]);
        if (value) config[pairs[i][1]] = value;
      }
      body.config = config;
    }
    var button = $('wa-save');
    button.disabled = true;
    try {
      var result = await RC.api.patch('/api/platform/companies/' + state.channelsCompany.id + '/channels/whatsapp', body);
      clearChannelInputs();
      fillChannels(result.channels || {});
      clearError(errorEl);
      RC.toast('WhatsApp actualizado');
      loadCompanies();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      button.disabled = false;
    }
  }

  async function submitTelegram(event) {
    event.preventDefault();
    var errorEl = $('tg-error');
    clearError(errorEl);
    var source = $('tg-source').value;
    var body = { enabled: $('tg-enabled').checked, source: source };
    if (source === 'company') {
      var config = { dryRun: $('tg-dryrun').checked };
      var token = text('tg-token');
      if (token) config.token = token;
      var webhookSecret = text('tg-webhook-secret');
      if (webhookSecret) config.webhookSecret = webhookSecret;
      body.mode = $('tg-mode').value;
      body.config = config;
    }
    var button = $('tg-save');
    button.disabled = true;
    try {
      var result = await RC.api.patch('/api/platform/companies/' + state.channelsCompany.id + '/channels/telegram', body);
      clearChannelInputs();
      fillChannels(result.channels || {});
      clearError(errorEl);
      RC.toast('Telegram actualizado');
      loadCompanies();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      button.disabled = false;
    }
  }

  function setSharedChannelStatus(prefix, status, channel) {
    var summary = status && status.configured
      ? { label: 'Configurado', cls: 'ok' }
      : { label: 'Falta configurar', cls: 'pending' };
    var summaryEl = $(prefix + '-summary');
    summaryEl.textContent = summary.label;
    summaryEl.className = 'status ' + summary.cls;
    setText(prefix + '-status', describeChannel(status || {}, channel));
  }

  function clearSharedInputs() {
    [
      'shared-wa-verify-token', 'shared-wa-app-secret', 'shared-wa-access-token',
      'shared-wa-phone-number-id', 'shared-wa-public-phone',
      'shared-tg-token', 'shared-tg-webhook-secret', 'shared-tg-bot-username'
    ].forEach(function (id) {
      var input = $(id);
      if (input) input.value = '';
    });
  }

  function fillPlatformChannels(channels) {
    state.platformChannels = channels || {};
    var wa = state.platformChannels.whatsapp || {};
    var tg = state.platformChannels.telegram || {};
    setSharedChannelStatus('shared-wa', wa, 'whatsapp');
    setSharedChannelStatus('shared-tg', tg, 'telegram');
    $('shared-wa-dryrun').checked = !!wa.dryRun;
    $('shared-tg-dryrun').checked = !!tg.dryRun;
    $('shared-tg-mode').value = tg.mode === 'webhook' ? 'webhook' : 'polling';
    var waPresent = wa.present || {};
    setPlaceholder('shared-wa-verify-token', !!waPresent.verifyToken);
    setPlaceholder('shared-wa-app-secret', !!waPresent.appSecret);
    setPlaceholder('shared-wa-access-token', !!waPresent.accessToken);
    setPlaceholder('shared-wa-phone-number-id', !!waPresent.phoneNumberId);
    $('shared-wa-public-phone').value = wa.publicPhone || '';
    $('shared-wa-api-version').placeholder = 'v21.0 (vacío = conservar)';
    var tgPresent = tg.present || {};
    setPlaceholder('shared-tg-token', !!tgPresent.token);
    setPlaceholder('shared-tg-webhook-secret', !!tgPresent.webhookSecret);
    $('shared-tg-bot-username').value = tg.botUsername || '';
    var tgMode = tg.mode === 'webhook' ? 'webhook' : 'polling';
    $('shared-tg-mode').value = tgMode;
    $('shared-tg-webhook-hint').hidden = tgMode !== 'webhook';
    $('shared-wa-save').disabled = false;
    $('shared-tg-save').disabled = false;
  }

  async function openPlatformChannels() {
    clearSharedInputs();
    clearError($('shared-wa-error'));
    clearError($('shared-tg-error'));
    state.platformChannels = null;
    $('shared-wa-summary').textContent = 'Cargando…';
    $('shared-wa-summary').className = 'status pending';
    $('shared-tg-summary').textContent = 'Cargando…';
    $('shared-tg-summary').className = 'status pending';
    setText('shared-wa-status', 'Cargando configuración…');
    setText('shared-tg-status', 'Cargando configuración…');
    setText('shared-wa-webhook-url', platformUrl('/webhooks/whatsapp'));
    setText('shared-tg-webhook-url', platformUrl('/webhooks/telegram'));
    $('shared-wa-save').disabled = true;
    $('shared-tg-save').disabled = true;
    openDialog($('platform-channels-dialog'));
    try {
      var data = await RC.api.get('/api/platform/channels');
      fillPlatformChannels(data.channels || {});
    } catch (error) {
      if (authError(error)) return;
      $('platform-channels-dialog').close();
      RC.toast(errorMessage(error), 'error');
    }
  }

  async function submitSharedWhatsapp(event) {
    event.preventDefault();
    var errorEl = $('shared-wa-error');
    clearError(errorEl);
    var config = {
      dryRun: $('shared-wa-dryrun').checked,
      publicPhone: text('shared-wa-public-phone')
    };
    var pairs = [
      ['shared-wa-verify-token', 'verifyToken'],
      ['shared-wa-app-secret', 'appSecret'],
      ['shared-wa-access-token', 'accessToken'],
      ['shared-wa-phone-number-id', 'phoneNumberId'],
      ['shared-wa-api-version', 'apiVersion']
    ];
    for (var i = 0; i < pairs.length; i++) {
      var value = text(pairs[i][0]);
      if (value) config[pairs[i][1]] = value;
    }
    var button = $('shared-wa-save');
    button.disabled = true;
    try {
      var result = await RC.api.patch('/api/platform/channels/whatsapp', { config: config });
      clearSharedInputs();
      fillPlatformChannels(result.channels || {});
      clearError(errorEl);
      RC.toast('WhatsApp de Tlapo actualizado');
      loadCompanies();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      button.disabled = false;
    }
  }

  async function submitSharedTelegram(event) {
    event.preventDefault();
    var errorEl = $('shared-tg-error');
    clearError(errorEl);
    var config = {
      dryRun: $('shared-tg-dryrun').checked,
      botUsername: text('shared-tg-bot-username')
    };
    var token = text('shared-tg-token');
    if (token) config.token = token;
    var webhookSecret = text('shared-tg-webhook-secret');
    if (webhookSecret) config.webhookSecret = webhookSecret;
    var button = $('shared-tg-save');
    button.disabled = true;
    try {
      var result = await RC.api.patch('/api/platform/channels/telegram', {
        mode: $('shared-tg-mode').value,
        config: config
      });
      clearSharedInputs();
      fillPlatformChannels(result.channels || {});
      clearError(errorEl);
      RC.toast('Telegram de Tlapo actualizado');
      loadCompanies();
    } catch (error) {
      if (authError(error)) return;
      setError(errorEl, errorMessage(error));
    } finally {
      button.disabled = false;
    }
  }

  function bind() {
    window.addEventListener('hashchange', function () {
      if ($('app-view').hidden) return;
      var view = applyView();
      loadView(view);
    });

    $('platform-login-form').addEventListener('submit', async function (event) {
      event.preventDefault();
      var errorEl = $('platform-login-error');
      clearError(errorEl);
      var username = text('login-username');
      var password = $('login-password').value;
      if (!username || !password) {
        setError(errorEl, 'Escribe tu usuario y contraseña.');
        return;
      }
        var button = $('platform-login-submit');
        button.disabled = true;
        try {
          var result = await RC.api.post('/api/platform/auth/login', { username: username, password: password });
          $('login-password').value = '';
          if (result && result.twoFactorRequired) {
            state.twoFactorChallenge = result.challenge;
            $('platform-login-form').hidden = true;
            $('platform-2fa-form').hidden = false;
            $('platform-2fa-code').value = '';
            clearError($('platform-2fa-error'));
            setTimeout(function () { $('platform-2fa-code').focus(); }, 0);
            return;
          }
          await enterPlatform();
        } catch (error) {
          setError(errorEl, isUnauthorized(error) ? 'Usuario o contraseña incorrectos' : errorMessage(error));
        } finally {
          button.disabled = false;
        }
      });

      $('platform-2fa-form').addEventListener('submit', async function (event) {
        event.preventDefault();
        var errorEl = $('platform-2fa-error');
        clearError(errorEl);
        var code = text('platform-2fa-code');
        if (!code) {
          setError(errorEl, 'Escribe el código de verificación.');
          return;
        }
        var button = $('platform-2fa-submit');
        button.disabled = true;
        try {
          await RC.api.post('/api/platform/auth/login/2fa', {
            challenge: state.twoFactorChallenge,
            code: code
          });
          state.twoFactorChallenge = null;
          $('platform-2fa-code').value = '';
          await enterPlatform();
        } catch (error) {
          setError(errorEl, isUnauthorized(error) ? 'El código de verificación no es válido.' : errorMessage(error));
        } finally {
          button.disabled = false;
        }
      });

      $('platform-2fa-back').addEventListener('click', function () {
        state.twoFactorChallenge = null;
        $('platform-2fa-form').hidden = true;
        $('platform-login-form').hidden = false;
        $('platform-2fa-code').value = '';
        clearError($('platform-2fa-error'));
        $('login-password').focus();
      });

    $('platform-logout-btn').addEventListener('click', async function () {
      try {
        await RC.api.post('/api/platform/auth/logout');
      } catch (error) {
        /* se sale de todos modos */
      }
      showAuth();
    });

    $('new-company-btn').addEventListener('click', openCreateCompany);
    $('manual-btn').addEventListener('click', openManual);
    $('platform-channels-btn').addEventListener('click', openPlatformChannels);
    $('refresh-companies').addEventListener('click', loadCompanies);
    $('companies-retry').addEventListener('click', loadCompanies);
    $('new-admin-btn').addEventListener('click', openCreateAdmin);
      $('refresh-admins').addEventListener('click', async function () {
        await loadAdmins();
        await loadSecurity();
        await loadAudit();
      });
      $('refresh-platform-audit').addEventListener('click', loadAudit);
      $('admins-retry').addEventListener('click', loadAdmins);
      $('two-factor-action').addEventListener('click', function () {
        if (state.me && state.me.twoFactorEnabled) openTwoFactorDisable();
        else openTwoFactorSetup();
      });
      $('logout-all-btn').addEventListener('click', function () {
        openDialog($('logout-all-dialog'));
      });
      $('logout-all-confirm').addEventListener('click', async function () {
        try {
          await RC.api.post('/api/platform/auth/logout-all');
        } catch (error) {
          if (!isUnauthorized(error)) {
            RC.toast(errorMessage(error), 'error');
            return;
          }
        }
        showAuth();
      });
      $('two-factor-setup-form').addEventListener('submit', async function (event) {
        event.preventDefault();
        var errorEl = $('two-factor-setup-error');
        clearError(errorEl);
        var code = text('two-factor-code');
        if (!/^\d{6}$/.test(code)) {
          setError(errorEl, 'Escribe el código de 6 dígitos de tu aplicación.');
          return;
        }
        var submit = $('two-factor-enable-submit');
        submit.disabled = true;
        try {
          var data = await RC.api.post('/api/platform/auth/2fa/enable', { code: code });
          $('two-factor-setup-dialog').close();
          if (state.me) state.me.twoFactorEnabled = true;
          openRecoveryCodes(data.recoveryCodes || []);
          await loadAdmins();
          await loadSecurity();
          await loadAudit();
        } catch (error) {
          if (authError(error)) return;
          setError(errorEl, errorMessage(error));
        } finally {
          submit.disabled = false;
        }
      });
      $('two-factor-disable-form').addEventListener('submit', async function (event) {
        event.preventDefault();
        var errorEl = $('two-factor-disable-error');
        clearError(errorEl);
        var password = $('two-factor-disable-password').value;
        var code = text('two-factor-disable-code');
        if (!password || !code) {
          setError(errorEl, 'Indica tu contraseña y un código actual.');
          return;
        }
        var submit = $('two-factor-disable-submit');
        submit.disabled = true;
        try {
          await RC.api.post('/api/platform/auth/2fa/disable', { password: password, code: code });
          $('two-factor-disable-dialog').close();
          if (state.me) state.me.twoFactorEnabled = false;
          RC.toast('Autenticación de dos factores desactivada');
          await loadAdmins();
          await loadSecurity();
          await loadAudit();
        } catch (error) {
          if (authError(error)) return;
          setError(errorEl, errorMessage(error));
        } finally {
          submit.disabled = false;
        }
      });
    $('admins-body').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      var admin = findAdmin(button.getAttribute('data-id'));
      if (!admin) return;
      var action = button.getAttribute('data-action');
      if (action === 'edit') openEditAdmin(admin);
      else if (action === 'password') openResetAdminPassword(admin);
      else if (action === 'deactivate') openDeactivateAdmin(admin);
      else if (action === 'reactivate') reactivateAdmin(admin, button);
    });

    $('companies-body').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      var company = findCompany(button.getAttribute('data-id'));
      if (!company) return;
      if (button.getAttribute('data-action') === 'edit') openEditCompany(company);
      else if (button.getAttribute('data-action') === 'admins') openCompanyAdmins(company);
      else if (button.getAttribute('data-action') === 'channels') openChannels(company);
    });

    $('company-admins-body').addEventListener('click', function (event) {
      var button = event.target.closest('button[data-action]');
      if (!button) return;
      var admin = findCompanyAdmin(button.getAttribute('data-id'));
      if (!admin) return;
      var action = button.getAttribute('data-action');
      if (action === 'email') openCompanyAdminEmail(admin);
      else if (action === 'password') openCompanyAdminPassword(admin);
      else if (action === 'deactivate') openCompanyAdminDeactivate(admin);
      else if (action === 'reactivate') reactivateCompanyAdmin(admin, button);
    });

    $('create-company-form').addEventListener('submit', submitCreateCompany);
    $('create-admin-form').addEventListener('submit', submitCreateAdmin);
    $('edit-admin-form').addEventListener('submit', submitEditAdmin);
    $('reset-admin-password-form').addEventListener('submit', submitResetAdminPassword);
    $('deactivate-admin-form').addEventListener('submit', submitDeactivateAdmin);
    $('edit-company-form').addEventListener('submit', submitEditCompany);
    $('new-company-admin-btn').addEventListener('click', openCompanyAdminCreate);
    $('company-admin-create-form').addEventListener('submit', submitCompanyAdminCreate);
    $('company-admin-email-form').addEventListener('submit', submitCompanyAdminEmail);
    $('company-admin-password-form').addEventListener('submit', submitCompanyAdminPassword);
    $('company-admin-deactivate-form').addEventListener('submit', submitCompanyAdminDeactivate);
    $('edit-company-logo-pick').addEventListener('click', function () {
      $('edit-company-logo-file').click();
    });
    $('edit-company-logo-file').addEventListener('change', onEditCompanyLogoFile);
    $('edit-company-logo-remove').addEventListener('click', removeEditCompanyLogo);
    $('edit-company-brand-color').addEventListener('input', function () {
      var value = $('edit-company-brand-color').value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(value)) $('edit-company-brand-color-picker').value = value.toLowerCase();
    });
    $('edit-company-brand-color-picker').addEventListener('input', function () {
      $('edit-company-brand-color').value = $('edit-company-brand-color-picker').value;
    });
    $('edit-company-brand-color-clear').addEventListener('click', function () {
      $('edit-company-brand-color').value = '';
      $('edit-company-brand-color-picker').value = '#a2381f';
    });
    $('wa-form').addEventListener('submit', submitWhatsapp);
    $('tg-form').addEventListener('submit', submitTelegram);
    $('shared-wa-form').addEventListener('submit', submitSharedWhatsapp);
    $('shared-tg-form').addEventListener('submit', submitSharedTelegram);
    $('wa-source').addEventListener('change', function () {
      setChannelSourceFields('whatsapp');
    });
    $('tg-source').addEventListener('change', function () {
      setChannelSourceFields('telegram');
    });
    $('tg-mode').addEventListener('change', function () {
      setChannelSourceFields('telegram');
    });

    $('credentials-copy').addEventListener('click', copyCredentials);
    $('credentials-close').addEventListener('click', function () {
      $('credentials-dialog').close();
    });
    $('credentials-dialog').addEventListener('close', function () {
      state.credential = null;
      setText('credentials-password', '');
      $('credentials-copy').disabled = true;
    });
    $('admin-credentials-copy').addEventListener('click', copyAdminCredentials);
    $('admin-credentials-close').addEventListener('click', function () {
      $('admin-credentials-dialog').close();
    });
    $('admin-credentials-dialog').addEventListener('close', function () {
      state.adminCredential = null;
      setText('admin-credentials-password', '');
      $('admin-credentials-copy').disabled = true;
    });
    $('edit-admin-dialog').addEventListener('close', function () {
      state.editingAdmin = null;
    });
    $('reset-admin-password-dialog').addEventListener('close', function () {
      state.passwordAdmin = null;
      $('reset-admin-password').value = '';
    });
    $('deactivate-admin-dialog').addEventListener('close', function () {
      state.deactivateAdmin = null;
    });
    $('two-factor-setup-dialog').addEventListener('close', function () {
      $('two-factor-setup-form').reset();
      setText('two-factor-secret', '');
      clearError($('two-factor-setup-error'));
    });
    $('two-factor-recovery-dialog').addEventListener('close', function () {
      $('two-factor-recovery-codes').innerHTML = '';
      clearError($('two-factor-recovery-error'));
    });
    $('two-factor-disable-dialog').addEventListener('close', function () {
      $('two-factor-disable-form').reset();
      clearError($('two-factor-disable-error'));
    });
    $('edit-company-dialog').addEventListener('close', function () {
      state.editCompanyLogo = null;
      state.editCompanyLogoDirty = false;
      state.editCompanyLogoReading = false;
      $('edit-company-logo-file').value = '';
    });
    $('company-admins-dialog').addEventListener('close', function () {
      state.companyAdminsCompany = null;
      state.companyAdmins = [];
    });
    $('company-admin-create-dialog').addEventListener('close', function () {
      $('company-admin-create-form').reset();
      clearError($('company-admin-create-error'));
    });
    $('company-admin-password-dialog').addEventListener('close', function () {
      state.companyAdminPassword = null;
      $('company-admin-password-form').reset();
      clearError($('company-admin-password-error'));
    });
    $('company-admin-deactivate-dialog').addEventListener('close', function () {
      state.companyAdminDeactivate = null;
      clearError($('company-admin-deactivate-error'));
    });
    $('channels-close').addEventListener('click', function () {
      $('channels-dialog').close();
    });
    $('channels-dialog').addEventListener('close', function () {
      state.channelsCompany = null;
      state.channels = null;
    });
    $('platform-channels-close').addEventListener('click', function () {
      $('platform-channels-dialog').close();
    });
    $('platform-channels-dialog').addEventListener('close', function () {
      state.platformChannels = null;
    });

    var closeButtons = document.querySelectorAll('[data-close]');
    for (var i = 0; i < closeButtons.length; i++) {
      closeButtons[i].addEventListener('click', function (event) {
        var dialog = event.currentTarget.closest('dialog');
        if (dialog) dialog.close();
      });
    }

    var dialogs = document.querySelectorAll('dialog');
    for (var j = 0; j < dialogs.length; j++) {
      dialogs[j].addEventListener('click', function (event) {
        if (event.target === event.currentTarget) event.currentTarget.close();
      });
    }
  }

  function init() {
    bind();
    bootstrap();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

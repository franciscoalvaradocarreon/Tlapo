(function () {
  'use strict';
  var RC = window.RC;

  var state = {
    tz: 'America/Mexico_City',
    offset: 0,
    overview: null,
    weekStart: null,
    weekReport: null,
    guidelines: null,
    manualLoaded: false,
    manualLoading: false,
    view: 'checar',
    lastDayKey: null,
    busy: false,
    newPunchId: null,
    requireLocation: false,
    weekRequestSeq: 0,
    channels: null,
    channelsLoading: false,
    channelLinkPrompt: null
  };

  function nowMs() {
    return Date.now() + state.offset;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function currentWeekStart() {
    return RC.time.weekStartOfKey(RC.time.dateKeyOf(nowMs(), state.tz));
  }

  function locationLabel(kind, label) {
    if (kind === 'site') return 'Empresa' + (label ? ' · ' + label : '');
    if (kind === 'external') return 'Visita exterior';
    if (kind === 'kiosk') return 'Kiosco';
    return 'Sin ubicación';
  }

  function accuracySuffix(accuracyM) {
    return typeof accuracyM === 'number' && isFinite(accuracyM)
      ? ' (±' + Math.round(accuracyM) + ' m)'
      : '';
  }

  function getCurrentLocation() {
    return new Promise(function (resolve) {
      if (!navigator.geolocation || !window.isSecureContext) {
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        function (position) {
          resolve({
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            accuracy: position.coords.accuracy
          });
        },
        function () { resolve(null); },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
      );
    });
  }

  function renderGuidelineBanner() {
    var info = state.guidelines;
    var banner = $('guideline-accept-banner');
    if (!info || !info.current || !info.needsAcceptance) {
      banner.hidden = true;
      return;
    }
    banner.hidden = false;
    $('guideline-banner-sub').textContent = 'Tu empresa publicó la versión ' +
      info.current.versionLabel + ' de los lineamientos internos.';
  }

  function renderGuidelines() {
    var box = $('employee-guideline-content');
    var info = state.guidelines;
    if (!info) {
      box.innerHTML = '<p class="empty">Cargando…</p>';
      return;
    }
    var current = info.current;
    var privacy = '<p class="field-hint"><a href="/privacidad.html" target="_blank" rel="noopener">Ver aviso de privacidad</a></p>';
    if (!current) {
      box.innerHTML = '<section class="card"><p class="empty">Tu empresa aún no ha publicado lineamientos internos de registro electrónico de jornada.</p>' +
        privacy + '</section>';
      return;
    }
    var accepted = info.accepted;
    var html = '<section class="card">' +
      '<header class="card-head"><div><h2>' + RC.escapeHtml(current.title) + '</h2>' +
      '<p class="card-sub">Versión ' + RC.escapeHtml(current.versionLabel) +
      (current.publishedAt ? ' · vigente desde ' + RC.escapeHtml(RC.time.dateTimeLabel(current.publishedAt, state.tz)) : '') +
      '</p></div></header>' +
      (current.approvedBy ? '<p class="field-hint">Aprobó: ' + RC.escapeHtml(current.approvedBy) +
        (current.approvalReference ? ' · Referencia: ' + RC.escapeHtml(current.approvalReference) : '') + '</p>' : '') +
      '<div class="guideline-body" id="employee-guideline-body"></div>' +
      '<div class="guideline-ack">' +
      (accepted
        ? '<div class="accept-copy"><strong>Acuse registrado</strong><span>Aceptaste esta versión el ' +
          RC.escapeHtml(RC.time.dateTimeLabel(accepted.acceptedAt, state.tz)) + '.</span></div>'
        : '<div class="accept-copy"><strong>Acuse pendiente</strong><span>Lee los lineamientos y confirma que los conoces.</span></div>' +
          '<div class="accept-actions"><button class="btn btn-primary" id="employee-guideline-accept" type="button">He leído y acepto</button></div>') +
      '</div>' + privacy + '</section>';
    var history = info.history || [];
    if (history.length) {
      html += '<section class="card"><header class="card-head"><div><h2>Historial de acuses</h2>' +
        '<p class="card-sub">Versiones que has aceptado</p></div></header>' +
        '<div class="table-wrap compact"><table class="data-table"><thead><tr><th scope="col">Versión</th>' +
        '<th scope="col">Fecha</th><th scope="col">Estado</th></tr></thead><tbody>' +
        history.map(function (item) {
          return '<tr><td>' + RC.escapeHtml(item.versionLabel) + '</td><td>' +
            RC.escapeHtml(RC.time.dateTimeLabel(item.acceptedAt, state.tz)) + '</td><td>' +
            (current && item.versionId === current.id ? 'Vigente' : 'Histórica') + '</td></tr>';
        }).join('') +
        '</tbody></table></div></section>';
    }
    box.innerHTML = html;
    var body = $('employee-guideline-body');
    if (body) body.textContent = current.body;
  }

  async function loadGuidelines() {
    try {
      state.guidelines = await RC.api.get('/api/me/guidelines');
      renderGuidelineBanner();
      if (state.view === 'lineamientos') renderGuidelines();
      return state.guidelines;
    } catch (error) {
      if (handleAuth(error)) return null;
      renderGuidelineBanner();
      if (state.view === 'lineamientos') {
        $('employee-guideline-content').innerHTML = '<p class="notice">No se pudieron cargar los lineamientos. Intenta de nuevo más tarde.</p>';
      }
      RC.toast(error.message || 'No se pudieron cargar los lineamientos', 'error');
      return null;
    }
  }

  async function acceptGuidelines(button) {
    var info = state.guidelines;
    if (!info || !info.current || !info.needsAcceptance) return;
    if (button) button.disabled = true;
    try {
      var result = await RC.api.post('/api/me/guidelines/accept', {
        versionId: info.current.id,
        hash: info.current.contentHash
      });
      RC.toast(result.already ? 'Ya habías aceptado esta versión' : 'Lineamientos aceptados');
      await loadGuidelines();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron aceptar los lineamientos', 'error');
      await loadGuidelines();
    } finally {
      if (button) button.disabled = false;
    }
  }

  function updateEmployeeExportLinks() {
    var period = $('employee-export-period').value;
    var date = $('employee-export-date').value;
    ['pdf', 'json', 'csv'].forEach(function (format) {
      $('employee-export-' + format).href = '/api/me/export/formal?format=' + format +
        '&period=' + encodeURIComponent(period) + '&date=' + encodeURIComponent(date);
    });
  }

  async function openEmployeeManual() {
    var dialog = $('manual-dialog');
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    if (state.manualLoaded || state.manualLoading) return;
    state.manualLoading = true;
    $('user-manual-error').hidden = true;
    $('user-manual-error').textContent = '';
    $('manual-content').innerHTML = '<p class="field-hint">Cargando manual…</p>';
    try {
      var data = await RC.api.get('/api/me/manual');
      $('manual-content').innerHTML = data && data.html
        ? data.html
        : '<p class="field-hint">El manual está vacío.</p>';
      state.manualLoaded = true;
    } catch (error) {
      if (handleAuth(error)) return;
      $('manual-content').innerHTML = '';
      $('user-manual-error').textContent = error.message || 'No se pudo cargar el manual';
      $('user-manual-error').hidden = false;
    } finally {
      state.manualLoading = false;
    }
  }

  function showView(view) {
    var target = view === 'semana' ? 'semana' : view === 'canales' ? 'canales' : view === 'lineamientos' ? 'lineamientos' : 'checar';
    state.view = target;
    if (target !== 'canales') clearChannelLinkPrompt();
    document.querySelectorAll('.view').forEach(function (el) {
      el.hidden = el.dataset.view !== target;
    });
    document.querySelectorAll('.nav-item').forEach(function (link) {
      var active = link.dataset.view === target;
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (target === 'semana') {
      if (!state.weekStart) state.weekStart = currentWeekStart();
      loadWeek(state.weekStart);
    } else if (target === 'canales') {
      if (!state.channels) renderChannelsLoading();
      loadChannels();
    } else if (target === 'lineamientos') {
      if (!state.guidelines) renderGuidelines();
      loadGuidelines();
    } else {
      renderChecar();
    }
  }

  function channelDescription(channel, source) {
    if (source === 'platform') {
      return channel === 'whatsapp'
        ? 'Marcas por el WhatsApp compartido de Tlapo.'
        : 'Marcas por el bot compartido de Tlapo.';
    }
    return channel === 'whatsapp'
      ? 'Marcas por WhatsApp con el teléfono que registró la empresa.'
      : 'Marcas por el bot de tu empresa; comparte tu número con el bot.';
  }

  function channelStatusLine(channel, info) {
    var source = info.source === 'platform' ? 'platform' : 'company';
    if (!info.enabled) return '';
    if (source === 'platform') {
      if (!info.configured) {
        return '<div class="channel-config"><span class="channel-status is-missing">La plataforma aún debe completar la configuración.</span></div>';
      }
      var text = info.active ? 'Vinculado a esta empresa' : (info.linked ? 'Vinculado en otra empresa' : 'Sin vincular');
      return '<div class="channel-config"><span class="channel-status' + (info.active ? ' is-ok' : '') + '">' + text + '</span></div>';
    }
    if (channel === 'telegram') {
      return '<div class="channel-config"><span class="channel-status' + (info.linked ? ' is-ok' : '') + '">' +
        (info.linked ? 'Chat vinculado' : 'Comparte tu número con el bot') + '</span></div>';
    }
    return '<div class="channel-config"><span class="channel-status' + (info.linked ? ' is-ok' : '') + '">' +
      (info.linked ? 'Teléfono registrado' : 'Sin teléfono registrado') + '</span></div>';
  }

  function renderChannels() {
    var wrap = $('employee-channel-options');
    if (!wrap) return;
    var data = state.channels || {};
    wrap.innerHTML = ['whatsapp', 'telegram'].map(function (id) {
      var info = data[id] || {};
      var name = id === 'whatsapp' ? 'WhatsApp' : 'Telegram';
      var source = info.source === 'platform' ? 'platform' : 'company';
      var active = !!info.enabled;
      var configured = !!info.configured;
      var summary = !active
        ? { label: 'Inactivo', cls: 'pending' }
        : (!configured ? { label: 'Falta configurar', cls: 'pending' } : { label: 'Activo', cls: 'ok' });
      var origin = source === 'platform' ? 'Canal de Tlapo' : 'Canal propio';
      var action = '';
      if (source === 'platform' && active && configured) {
        var label = info.active ? 'Vincular de nuevo' : (info.linked ? 'Usar en esta empresa' : 'Vincular');
        action = '<div class="channel-actions"><button class="btn btn-sm" type="button" data-channel-action="link" data-channel="' + id + '">' + label + '</button></div>';
      }
      return '<article class="channel-card' + (active ? ' is-active' : '') + '">' +
        '<div class="channel-card-head">' +
          '<div>' +
            '<h3 class="channel-name">' + name + '</h3>' +
            '<p class="channel-desc">' + channelDescription(id, source) + '</p>' +
            '<p class="channel-origin">' + origin + '</p>' +
          '</div>' +
          '<span class="status ' + summary.cls + '">' + summary.label + '</span>' +
        '</div>' +
        channelStatusLine(id, info) +
        action +
      '</article>';
    }).join('');
  }

  function renderChannelsLoading() {
    var wrap = $('employee-channel-options');
    if (wrap) wrap.innerHTML = '<p class="empty">Cargando canales…</p>';
  }

  function renderChannelsError() {
    var wrap = $('employee-channel-options');
    if (wrap) wrap.innerHTML = '<p class="empty">No se pudieron cargar los canales.</p>';
  }

  async function loadChannels() {
    if (state.channelsLoading) return state.channels;
    state.channelsLoading = true;
    try {
      var data = await RC.api.get('/api/me/channels');
      state.channels = data.channels || {};
      renderChannels();
      return state.channels;
    } catch (error) {
      if (handleAuth(error)) return null;
      RC.toast(error.message || 'No se pudieron cargar los canales', 'error');
      if (!state.channels) renderChannelsError();
      return null;
    } finally {
      state.channelsLoading = false;
    }
  }

  function clearChannelLinkPrompt() {
    state.channelLinkPrompt = null;
    var box = $('employee-channel-link');
    if (!box) return;
    box.hidden = true;
    box.innerHTML = '';
  }

  function renderChannelLinkPrompt() {
    var box = $('employee-channel-link');
    if (!box) return;
    var prompt = state.channelLinkPrompt;
    if (!prompt) {
      clearChannelLinkPrompt();
      return;
    }
    var channelName = prompt.channel === 'telegram' ? 'Telegram' : 'WhatsApp';
    var command = prompt.channel === 'telegram'
      ? '/start ' + prompt.token
      : 'VINCULAR ' + prompt.token;
    var where = prompt.channel === 'telegram'
      ? (prompt.handle ? ' al bot @' + prompt.handle : ' al bot de Tlapo')
      : (prompt.handle ? ' al número ' + prompt.handle : ' al número de Tlapo');
    var openLabel = prompt.channel === 'telegram' ? 'Abrir Telegram' : 'Abrir WhatsApp';
    var openButton = prompt.deepLink
      ? '<a class="btn btn-primary" href="' + RC.escapeHtml(prompt.deepLink) + '" target="_blank" rel="noopener">' + openLabel + '</a>'
      : '';
    box.innerHTML =
      '<header class="card-head"><div><h2>Vincular ' + channelName + '</h2>' +
        '<p class="card-sub">El código es de un solo uso y vence en unos minutos.</p></div></header>' +
      '<p>Envía <span class="mono">' + RC.escapeHtml(command) + '</span>' + RC.escapeHtml(where) + '.</p>' +
      '<p class="field-hint">Después de enviar el mensaje, toca Actualizar estado.</p>' +
      '<div class="channel-link-actions">' +
        openButton +
        '<button class="btn" type="button" data-link-action="refresh">Actualizar estado</button>' +
        '<button class="btn" type="button" data-link-action="dismiss">Cerrar</button>' +
      '</div>';
    box.hidden = false;
  }

  async function requestChannelLink(channel) {
    var data = await RC.api.post('/api/me/channels/' + channel + '/link');
    state.channelLinkPrompt = {
      channel: channel,
      token: data.token,
      deepLink: data.deepLink || null,
      handle: data.handle || ''
    };
    renderChannelLinkPrompt();
    var box = $('employee-channel-link');
    if (box && typeof box.scrollIntoView === 'function') box.scrollIntoView({ block: 'nearest' });
  }

  async function refreshChannelLinkStatus() {
    var prompt = state.channelLinkPrompt;
    await loadChannels();
    if (!prompt) return;
    var info = state.channels && state.channels[prompt.channel];
    if (info && info.active) clearChannelLinkPrompt();
    else renderChannelLinkPrompt();
  }

  function handleAuth(error) {
    if (error && error.status === 401) {
      window.location.href = '/';
      return true;
    }
    return false;
  }

  function renderChecar() {
    var data = state.overview;
    if (!data) return;
    var todayKey = RC.time.dateKeyOf(nowMs(), state.tz);
    var today = nowMs();
    var emp = data.employee;

    $('employee-name').textContent = emp.name;
    $('employee-role').textContent = emp.role || '';
    $('panel-date').textContent = 'Hoy · ' + RC.time.longDateOf(today, state.tz);
    $('ticket-name').textContent = emp.name;
    $('ticket-role').textContent = emp.role || '';
    $('ticket-date').textContent =
      RC.time.DAYS_SHORT[RC.time.weekdayOfKey(todayKey)] + ' ' + RC.time.keyDateLabel(todayKey);
    $('ticket-total').textContent = RC.time.formatHours(data.report ? data.report.totalMs : 0);

    var nextKind = data.nextKind;
    $('punch-btn').textContent = nextKind === 'in' ? 'Marcar entrada' : 'Marcar salida';
    $('punch-btn').disabled = state.busy;

    var statusEl = $('punch-status');
    var last = data.recent && data.recent.length ? data.recent[0] : null;
    if (data.open) {
      var openKey = RC.time.dateKeyOf(data.open.at, state.tz);
      var when = openKey === todayKey
        ? ' desde las ' + RC.time.timeText(data.open.at, state.tz)
        : ' desde el ' + RC.time.keyLabel(openKey) + ' a las ' + RC.time.timeText(data.open.at, state.tz);
      statusEl.innerHTML = '<span class="status open">Jornada en curso' + when + '</span>';
    } else if (last) {
      var lastKey = RC.time.dateKeyOf(last.at, state.tz);
      var lastWhen = lastKey === todayKey
        ? ' a las ' + RC.time.timeText(last.at, state.tz)
        : ' el ' + RC.time.keyLabel(lastKey) + ' a las ' + RC.time.timeText(last.at, state.tz);
      statusEl.innerHTML = '<span class="status pending">Última salida' + lastWhen + '</span>';
    } else {
      statusEl.innerHTML = '<span class="status pending">Sin checados registrados</span>';
    }

    var locationEl = $('punch-location');
    if (!window.isSecureContext) {
      locationEl.textContent = 'La ubicación requiere conexión HTTPS';
    } else if (last && last.locationKind) {
      locationEl.textContent = 'Última marca: ' + locationLabel(last.locationKind, last.locationLabel) +
        accuracySuffix(last.accuracyM);
    } else if (state.requireLocation) {
      locationEl.textContent = 'La ubicación es obligatoria para marcar';
    } else {
      locationEl.textContent = 'Tu ubicación se registrará al marcar';
    }

    var main = $('ticket-main');
    if (!last) {
      main.innerHTML = '<p class="ticket-empty">Sin checados todavía<br><span>Marca tu entrada para sellar la tarjeta</span></p>';
      return;
    }

    var rows = data.recent.slice(0, 4).map(function (p) {
      var key = RC.time.dateKeyOf(p.at, state.tz);
      return '<div class="ticket-row">' +
        '<span class="ticket-row-type">' + (p.kind === 'in' ? 'Entrada' : 'Salida') +
          '<span class="ticket-row-date">' + RC.time.keyLabel(key) + '</span></span>' +
        '<span class="ticket-row-time">' + RC.time.timeText(p.at, state.tz) + '</span>' +
        '</div>';
    }).join('');

    var stampKey = RC.time.dateKeyOf(last.at, state.tz);
    var isNew = state.newPunchId && state.newPunchId === last.id;
    var stampLabel = (last.kind === 'in' ? 'Entrada' : 'Salida') + ' a las ' + RC.time.timeText(last.at, state.tz);
    main.innerHTML =
      '<div class="ticket-rows">' + rows + '</div>' +
      '<div class="stamp-slot">' +
        '<div class="stamp' + (isNew ? ' is-new' : '') + '" role="img" aria-label="' + stampLabel + '">' +
          '<div class="stamp-inner">' +
            '<span class="stamp-type">' + (last.kind === 'in' ? 'Entrada' : 'Salida') + '</span>' +
            '<span class="stamp-time">' + RC.time.timeText(last.at, state.tz) + '</span>' +
            '<span class="stamp-day">' + RC.time.keyLabel(stampKey) + '</span>' +
          '</div>' +
        '</div>' +
      '</div>';
    state.newPunchId = null;
  }

  async function loadOverview() {
    try {
      var data = await RC.api.get('/api/me/overview');
      state.overview = data;
      state.tz = data.tz;
      state.offset = data.now - Date.now();
      state.requireLocation = !!data.requireLocation;
      if (!state.weekStart) state.weekStart = data.report ? data.report.weekStart : currentWeekStart();
      renderChecar();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo cargar tu checado', 'error');
    }
  }

  async function punch() {
    if (state.busy) return;
    state.busy = true;
    var button = $('punch-btn');
    var original = button.textContent;
    button.disabled = true;
    button.textContent = 'Ubicando…';
    try {
      var location = await getCurrentLocation();
      button.textContent = 'Registrando…';
      var payload = { note: $('punch-note-input').value.trim() };
      if (location) {
        payload.lat = location.lat;
        payload.lon = location.lon;
        payload.accuracy = location.accuracy;
      }
      var result = await RC.api.post('/api/me/punch', payload);
      state.newPunchId = result.punch.id;
      state.busy = false;
      await loadOverview();
      $('punch-note-input').value = '';
      var kindLabel = result.punch.kind === 'in' ? 'Entrada' : 'Salida';
      var locationText = result.punch.locationKind
        ? locationLabel(result.punch.locationKind, result.punch.locationLabel)
        : '';
      RC.toast(kindLabel + ' registrada' + (locationText ? ' · ' + locationText : ''));
    } catch (error) {
      state.busy = false;
      button.disabled = false;
      button.textContent = original;
      if (handleAuth(error)) return;
      var message = error.message || 'No se pudo registrar la marca';
      if (error.code === 'location_required') {
        message = 'Activa tu ubicación para marcar. Si estás en una visita exterior, comparte tu ubicación.';
      }
      RC.toast(message, 'error');
      await loadOverview();
    }
  }

  async function loadWeek(weekStart) {
    var seq = ++state.weekRequestSeq;
    state.weekStart = weekStart;
    var rangeEl = $('week-range');
    if (rangeEl) rangeEl.textContent = RC.time.weekRangeLabel(weekStart);
    try {
      var report = await RC.api.get('/api/me/report?week=' + encodeURIComponent(weekStart));
      if (seq !== state.weekRequestSeq) return;
      state.weekStart = report.weekStart;
      state.weekReport = report;
      renderWeek();
    } catch (error) {
      if (seq !== state.weekRequestSeq) return;
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo cargar la semana', 'error');
    }
  }

  function renderWeek() {
    var report = state.weekReport;
    if (!report) return;
    var tz = state.tz;
    var todayKey = RC.time.dateKeyOf(nowMs(), tz);
    var currentStart = currentWeekStart();

    $('week-range').textContent = RC.time.weekRangeLabel(report.weekStart);
    $('next-week').disabled = report.weekStart >= currentStart;
    $('week-chart-sub').textContent = RC.time.weekRangeLabel(report.weekStart);
    var detailParts = [report.pairs.length === 1 ? '1 jornada' : report.pairs.length + ' jornadas'];
    if ((report.breaks || []).length) detailParts.push(report.breaks.length === 1 ? '1 descanso' : report.breaks.length + ' descansos');
    if ((report.incidents || []).length) detailParts.push(report.incidents.length === 1 ? '1 incidencia' : report.incidents.length + ' incidencias');
    $('detail-sub').textContent = detailParts.join(' · ');

    var acceptance = report.acceptance;
    var acceptTitle = $('accept-title');
    var acceptSub = $('accept-sub');
    var acceptBtn = $('accept-btn');
    if (!report.pairs.length && !report.open && !(report.incidents || []).length) {
      acceptTitle.textContent = 'Sin registros en esta semana';
      acceptSub.textContent = 'Cuando tengas checados aparecerán aquí.';
      acceptBtn.hidden = true;
    } else if (acceptance && acceptance.matches) {
      acceptTitle.textContent = 'Reporte aceptado';
      acceptSub.textContent = 'Aceptado el ' + RC.time.dateTimeLabel(acceptance.acceptedAt, tz) +
        ' · Folio ' + report.hash.slice(0, 12) + '…';
      acceptBtn.hidden = true;
    } else if (acceptance && !acceptance.matches) {
      acceptTitle.textContent = 'El reporte cambió después de tu aceptación';
      acceptSub.textContent = 'Revisa los cambios y acepta de nuevo si estás de acuerdo.';
      acceptBtn.hidden = false;
      acceptBtn.textContent = 'Aceptar de nuevo';
      acceptBtn.disabled = false;
    } else {
      acceptTitle.textContent = 'Reporte pendiente de aceptar';
      acceptSub.textContent = 'Al aceptar confirmas que los horarios, descansos e incidencias de esta semana son correctos.';
      acceptBtn.hidden = false;
      acceptBtn.textContent = 'Aceptar reporte';
      acceptBtn.disabled = false;
    }

    var openNotice = $('open-notice');
    if (report.open) {
      var openKey = RC.time.dateKeyOf(report.open.at, tz);
      var openWhen = openKey === todayKey
        ? 'desde las ' + RC.time.timeText(report.open.at, tz)
        : 'desde el ' + RC.time.keyLabel(openKey) + ' a las ' + RC.time.timeText(report.open.at, tz);
      openNotice.textContent = 'Tienes una jornada abierta ' + openWhen + '. El reporte cambiará al registrar la salida.';
      openNotice.hidden = false;
    } else {
      openNotice.hidden = true;
      openNotice.textContent = '';
    }

    $('stat-total').textContent = RC.time.formatHours(report.totalMs);
    var reportSummary = report.summary || { ordinaryMs: 0, overtimeMs: 0, breakMs: 0 };
    if (reportSummary.ordinaryMs || reportSummary.overtimeMs || reportSummary.breakMs) {
      $('stat-total-caption').textContent = RC.time.formatHours(reportSummary.ordinaryMs || 0) + ' ordinarias · ' +
        RC.time.formatHours(reportSummary.overtimeMs || 0) + ' extra · ' +
        RC.time.formatHours(reportSummary.breakMs || 0) + ' descanso';
    } else {
      $('stat-total-caption').textContent = report.open ? 'Solo jornadas cerradas' : 'Horas de la semana';
    }
    $('stat-days').textContent = String(report.workedDays);
    $('stat-open').textContent = report.open ? 'Sí' : 'No';
    $('stat-open-caption').textContent = report.open
      ? 'Iniciada el ' + RC.time.keyLabel(RC.time.dateKeyOf(report.open.at, tz)) + ' a las ' + RC.time.timeText(report.open.at, tz)
      : 'Sin jornada abierta';

    var dayMap = {};
    for (var i = 0; i < 7; i++) {
      dayMap[RC.time.addDaysKey(report.weekStart, i)] = 0;
    }
    report.pairs.forEach(function (pair) {
      if (!pair.open && Object.prototype.hasOwnProperty.call(dayMap, pair.dateKey)) {
        dayMap[pair.dateKey] += pair.totalMs;
      }
    });
    var dayList = [];
    for (var j = 0; j < 7; j++) {
      var key = RC.time.addDaysKey(report.weekStart, j);
      dayList.push({ dateKey: key, ms: dayMap[key] });
    }

    var maxMs = dayList.reduce(function (max, d) { return Math.max(max, d.ms); }, 0);
    var stepHours = maxMs <= 12 * 3600000 ? 3 : maxMs <= 24 * 3600000 ? 6 : 12;
    var scaleHours = Math.max(9, Math.ceil(maxMs / (stepHours * 3600000)) * stepHours);
    var scaleMs = scaleHours * 3600000;
    var ticks = [];
    for (var h = 0; h <= scaleHours; h += stepHours) ticks.push(h);

    $('week-chart-yaxis').innerHTML = ticks.map(function (hour) {
      var pct = ((hour * 3600000 / scaleMs) * 100).toFixed(2);
      return '<span class="chart-tick" style="bottom:' + pct + '%">' + hour + ' h</span>';
    }).join('');

    var lines = ticks.map(function (hour) {
      var pct = ((hour * 3600000 / scaleMs) * 100).toFixed(2);
      return '<span class="chart-line' + (hour === 0 ? ' is-base' : '') + '" style="bottom:' + pct + '%"></span>';
    }).join('');

    var bars = dayList.map(function (day) {
      var pct = day.ms / scaleMs * 100;
      var isToday = day.dateKey === todayKey;
      var title = RC.time.keyLabel(day.dateKey) + ' · ' + RC.time.formatHours(day.ms);
      return '<div class="bar-col' + (isToday ? ' is-today' : '') + '" style="--h:' + pct.toFixed(3) + '%" title="' + title + '">' +
        (day.ms > 0 ? '<span class="bar-value">' + RC.time.formatHours(day.ms) + '</span>' : '') +
        '<span class="bar"></span>' +
        '</div>';
    }).join('');

    $('week-chart-plot').innerHTML = lines + '<div class="chart-bars">' + bars + '</div>';
    $('week-chart-plot').setAttribute('aria-label', 'Horas por día. ' + dayList.map(function (day) {
      return RC.time.keyLabel(day.dateKey) + ': ' + RC.time.formatHours(day.ms);
    }).join('; '));

    $('week-chart-days').innerHTML = dayList.map(function (day) {
      var isToday = day.dateKey === todayKey;
      return '<span class="chart-day' + (isToday ? ' is-today' : '') + '">' +
        '<span class="chart-day-name">' + RC.time.DAYS_SHORT[RC.time.weekdayOfKey(day.dateKey)] + '</span> ' +
        '<span class="chart-day-num">' + RC.time.parseKey(day.dateKey).day + '</span>' +
        '</span>';
    }).join('');

    var tableWrap = $('week-table');
    var incidentList = report.incidents || [];
    var pairList = report.pairs || [];
    if (!pairList.length && !incidentList.length) {
      tableWrap.innerHTML = '<p class="empty">No hay jornadas ni incidencias en esta semana</p>';
      return;
    }
    var content = '';
    if (pairList.length) {
      var sortedPairs = pairList.slice().sort(function (a, b) { return a.inAt - b.inAt; });
      var rows = sortedPairs.map(function (pair) {
        var inTimeHtml = pair.inTime + (pair.inAlternative
          ? '<span class="cell-sub">Alternativo ' + (pair.inAlternativeRegularized ? 'regularizado' : 'pendiente') + '</span>'
          : '');
        var outTimeHtml = pair.open ? 'En curso' : pair.outTime + (pair.outAlternative
          ? '<span class="cell-sub">Alternativo ' + (pair.outAlternativeRegularized ? 'regularizado' : 'pendiente') + '</span>'
          : '');
        var breakLabel = pair.open ? '—' : (pair.breakMs > 0 ? Math.round(pair.breakMs / 60000) + ' min' : '—');
        var ordinaryLabel = pair.open ? '—' : RC.time.formatHours(pair.ordinaryMs || 0);
        var overtimeLabel = '—';
        if (!pair.open && pair.overtimeMs > 0) {
          var extraParts = [];
          if (pair.overtimeDoubleMs > 0) extraParts.push('Doble ' + RC.time.formatHours(pair.overtimeDoubleMs));
          if (pair.overtimeTripleMs > 0) extraParts.push('Triple ' + RC.time.formatHours(pair.overtimeTripleMs));
          overtimeLabel = RC.time.formatHours(pair.overtimeMs) +
            '<span class="cell-sub">' + extraParts.join(' · ') + '</span>';
        }
        var shiftLabel = pair.shiftName
          ? RC.escapeHtml(pair.shiftName) + '<span class="cell-sub">' +
            RC.escapeHtml(pair.shiftStartTime + '–' + pair.shiftEndTime) + '</span>'
          : 'Jornada general<span class="cell-sub">' +
            RC.escapeHtml((report.workdayPolicy.startTime || '09:00') + '–' + (report.workdayPolicy.endTime || '18:00')) + '</span>';
        return '<tr>' +
          '<td class="tbl-date">' + RC.time.keyLabel(pair.dateKey) + '</td>' +
          '<td>' + shiftLabel + '</td>' +
          '<td class="tbl-time">' + inTimeHtml + '</td>' +
          '<td class="' + (pair.open ? 'tbl-time status open' : 'tbl-time') + '">' + outTimeHtml + '</td>' +
          '<td class="num">' + breakLabel + '</td>' +
          '<td class="num">' + ordinaryLabel + '</td>' +
          '<td class="num">' + overtimeLabel + '</td>' +
          '<td class="num tbl-hours">' + (pair.open ? '—' : RC.time.formatHours(pair.totalMs)) + '</td>' +
          '</tr>';
      }).join('');
      content += '<table class="data-table">' +
        '<thead><tr><th scope="col">Día</th><th scope="col">Turno</th><th scope="col">Entrada</th><th scope="col">Salida</th>' +
        '<th scope="col" class="num">Descanso</th><th scope="col" class="num">Ordinarias</th>' +
        '<th scope="col" class="num">Extra</th><th scope="col" class="num">Total</th></tr></thead>' +
        '<tbody>' + rows + '</tbody></table>';
    }
    if (incidentList.length) {
      var incidentRows = incidentList.map(function (item) {
        var rangeLabel = RC.time.keyLabel(item.dateKey);
        if (item.endDateKey && item.endDateKey !== item.dateKey) {
          rangeLabel += ' → ' + RC.time.keyLabel(item.endDateKey);
        }
        return '<tr>' +
          '<td class="tbl-date">' + rangeLabel + '</td>' +
          '<td>' + RC.escapeHtml(item.typeName) + '</td>' +
          '<td>' + RC.escapeHtml(item.reason) + '</td>' +
          '<td>' + RC.escapeHtml(item.evidence) + '</td>' +
          '</tr>';
      }).join('');
      content += '<p class="subtable-title">Incidencias</p><table class="data-table">' +
        '<thead><tr><th scope="col">Fechas</th><th scope="col">Tipo</th><th scope="col">Motivo</th>' +
        '<th scope="col">Evidencia</th></tr></thead><tbody>' + incidentRows + '</tbody></table>';
    }
    if ((report.warnings || []).length) {
      content += '<div class="notice report-advisories"><strong>Advertencias de jornada</strong><ul>' +
        report.warnings.map(function (warning) { return '<li>' + RC.escapeHtml(warning.message) + '</li>'; }).join('') +
        '</ul></div>';
    }
    tableWrap.innerHTML = content;
  }

  async function acceptReport() {
    var report = state.weekReport;
    if (!report) return;
    var button = $('accept-btn');
    button.disabled = true;
    var original = button.textContent;
    button.textContent = 'Guardando…';
    try {
      await RC.api.post('/api/me/report/accept', { week: report.weekStart, hash: report.hash });
      RC.toast('Reporte aceptado');
      await loadWeek(report.weekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      if (error.status === 409 && error.data && error.data.report) {
        state.weekReport = error.data.report;
        renderWeek();
        RC.toast('El reporte cambió; revisa la versión actualizada', 'error');
      } else {
        RC.toast(error.message || 'No se pudo aceptar el reporte', 'error');
        button.disabled = false;
        button.textContent = original;
      }
    }
  }

  function tick() {
    var now = nowMs();
    var key = RC.time.dateKeyOf(now, state.tz);
    $('clock-time').textContent = RC.time.clockText(now, state.tz);
    $('clock-sec').textContent = RC.time.secondsText(now, state.tz);
    $('panel-date').textContent = 'Hoy · ' + RC.time.longDateOf(now, state.tz);
    if (state.lastDayKey && key !== state.lastDayKey) {
      var previousWeek = RC.time.weekStartOfKey(state.lastDayKey);
      loadOverview();
      if (state.view === 'semana' && state.weekStart === previousWeek) loadWeek(currentWeekStart());
    }
    state.lastDayKey = key;
  }

  function openPinDialog() {
    var dialog = $('pin-dialog');
    $('pin-current').value = '';
    $('pin-new').value = '';
    $('pin-confirm').value = '';
    $('pin-error').hidden = true;
    dialog.showModal();
    $('pin-current').focus();
  }

  function showPinError(message) {
    var box = $('pin-error');
    box.textContent = message;
    box.hidden = !message;
  }

  async function changePin(event) {
    event.preventDefault();
    var currentPin = $('pin-current').value.trim();
    var newPin = $('pin-new').value.trim();
    var confirmPin = $('pin-confirm').value.trim();
    if (!/^\d{4,8}$/.test(currentPin) || !/^\d{4,8}$/.test(newPin)) {
      showPinError('El PIN debe tener de 4 a 8 dígitos');
      return;
    }
    if (newPin !== confirmPin) {
      showPinError('Los PIN nuevos no coinciden');
      return;
    }
    var save = $('pin-save');
    save.disabled = true;
    showPinError('');
    try {
      await RC.api.post('/api/me/pin', { currentPin: currentPin, newPin: newPin });
      $('pin-dialog').close();
      RC.toast('PIN actualizado');
    } catch (error) {
      if (handleAuth(error)) return;
      showPinError(error.message || 'No se pudo cambiar el PIN');
    } finally {
      save.disabled = false;
    }
  }

  function setupInstall() {
    var button = $('install-btn');
    function refresh() {
      button.hidden = !RC.canInstall();
    }
    document.addEventListener('rc:installable', refresh);
    document.addEventListener('rc:installed', refresh);
    button.addEventListener('click', async function () {
      var accepted = await RC.promptInstall();
      if (accepted) RC.toast('App instalada');
      refresh();
    });
    refresh();
  }

  function monogramOf(value) {
    var text = String(value || '').trim();
    if (!text) return '\u2014';
    var words = text.split(/\s+/);
    if (words.length > 1) return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
    return text.charAt(0).toUpperCase();
  }

  function renderEmployeeBrand(company) {
    RC.applyCompanyBrand(company);
    var wrap = $('employee-company-brand');
    var image = $('employee-company-logo');
    var monogram = $('employee-company-monogram');
    if (!wrap || !image || !monogram) return;
    var name = String((company && company.name) || '').trim();
    var shortName = String((company && company.shortName) || name).trim();
    var logoUrl = company && company.logoUrl;
    if (!name && !logoUrl) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    wrap.title = name;
    wrap.setAttribute('aria-label', name ? 'Empresa: ' + name : 'Empresa');
    function showMonogram() {
      image.hidden = true;
      image.removeAttribute('src');
      image.onerror = null;
      monogram.hidden = false;
      monogram.textContent = monogramOf(shortName);
    }
    if (logoUrl) {
      image.alt = '';
      image.onerror = showMonogram;
      image.src = logoUrl;
      image.hidden = false;
      monogram.hidden = true;
    } else {
      showMonogram();
    }
  }

  async function init() {
    var session;
    try {
      session = await RC.api.get('/api/auth/me');
    } catch (error) {
      RC.toast('No se pudo conectar con el servidor', 'error');
      return;
    }
    if (!session.employee) {
      window.location.href = session.admin ? '/admin.html' : '/';
      return;
    }
    state.tz = session.tz;
    state.offset = session.now - Date.now();
    renderEmployeeBrand(session.company || {});

    $('logout-btn').addEventListener('click', function () { RC.logout(); });
    $('punch-btn').addEventListener('click', punch);
    $('accept-btn').addEventListener('click', acceptReport);
    $('print-btn').addEventListener('click', function () { window.print(); });
    $('employee-export-date').value = RC.time.dateKeyOf(nowMs(), state.tz);
    $('employee-export-period').addEventListener('change', updateEmployeeExportLinks);
    $('employee-export-date').addEventListener('input', updateEmployeeExportLinks);
    $('employee-export-date').addEventListener('change', updateEmployeeExportLinks);
    updateEmployeeExportLinks();
    $('prev-week').addEventListener('click', function () {
      loadWeek(RC.time.addDaysKey(state.weekStart || currentWeekStart(), -7));
    });
    $('next-week').addEventListener('click', function () {
      var currentStart = currentWeekStart();
      var next = RC.time.addDaysKey(state.weekStart || currentStart, 7);
      if (next <= currentStart) loadWeek(next);
    });
    $('pin-btn').addEventListener('click', openPinDialog);
    $('pin-form').addEventListener('submit', changePin);
    $('manual-btn').addEventListener('click', openEmployeeManual);
    document.querySelectorAll('#manual-dialog [data-close]').forEach(function (button) {
      button.addEventListener('click', function () { $('manual-dialog').close(); });
    });
    $('guideline-banner-btn').addEventListener('click', function () {
      window.location.hash = 'lineamientos';
      showView('lineamientos');
    });
    $('employee-guideline-content').addEventListener('click', function (event) {
      var button = event.target.closest('#employee-guideline-accept');
      if (button) acceptGuidelines(button);
    });
    document.querySelectorAll('#pin-dialog [data-close]').forEach(function (button) {
      button.addEventListener('click', function () { $('pin-dialog').close(); });
    });
    $('pin-dialog').addEventListener('close', function () {
      $('pin-current').value = '';
      $('pin-new').value = '';
      $('pin-confirm').value = '';
    });
    $('employee-channel-options').addEventListener('click', async function (event) {
      var button = event.target.closest('button[data-channel-action="link"]');
      if (!button) return;
      button.disabled = true;
      try {
        await requestChannelLink(button.getAttribute('data-channel'));
      } catch (error) {
        if (handleAuth(error)) return;
        RC.toast(error.message || 'No se pudo generar el enlace', 'error');
      } finally {
        button.disabled = false;
      }
    });
    $('employee-channel-link').addEventListener('click', async function (event) {
      var button = event.target.closest('button[data-link-action]');
      if (!button) return;
      var action = button.getAttribute('data-link-action');
      if (action === 'dismiss') {
        clearChannelLinkPrompt();
        return;
      }
      if (action === 'refresh') {
        button.disabled = true;
        try {
          await refreshChannelLinkStatus();
        } catch (error) {
          if (handleAuth(error)) return;
          RC.toast(error.message || 'No se pudo actualizar el estado', 'error');
        } finally {
          button.disabled = false;
        }
      }
    });

    setupInstall();
    window.addEventListener('hashchange', function () {
      showView(window.location.hash === '#semana' ? 'semana' : window.location.hash === '#canales' ? 'canales' :
        window.location.hash === '#lineamientos' ? 'lineamientos' : 'checar');
    });

    await loadOverview();
    await loadGuidelines();
    var startView = window.location.hash === '#semana' ? 'semana' : window.location.hash === '#canales' ? 'canales' :
      window.location.hash === '#lineamientos' ? 'lineamientos' : 'checar';
    $('app-root').hidden = false;
    showView(startView);
    tick();
    setInterval(tick, 1000);
    RC.registerServiceWorker();
  }

  init();
})();

(function () {
  'use strict';
  var RC = window.RC;

  var state = {
    tz: 'America/Mexico_City',
    offset: 0,
    weekStart: null,
    currentWeekStart: null,
    weekData: null,
    filter: 'all',
    view: 'asistencia',
    tab: 'pairs',
    employees: [],
    employeesLoaded: false,
    sites: [],
    requireLocation: false,
    channels: null,
    channelBusy: false,
    telegramAudience: null,
    broadcastDraft: '',
    broadcastImage: null,
    broadcastBusy: false,
    weekSeq: 0,
    voidPunchId: null,
    regularizePunchId: null,
    revokeLinksEmployee: null
  };

  var ACTION_LABELS = {
    'auth.login': 'Inicio de sesión',
    'auth.logout': 'Cierre de sesión',
    'auth.login.failed': 'Intento de acceso fallido',
    'auth.kiosk_failed': 'Intento fallido en kiosco',
    'employee.created': 'Empleado creado',
    'employee.updated': 'Empleado actualizado',
    'employee.pin_changed': 'PIN actualizado',
    'employee.channels_revoked': 'Vínculos de mensajería revocados',
    'punch.created': 'Marca registrada',
    'punch.created_manual': 'Marca manual agregada',
    'punch.alternative_created': 'Registro alternativo capturado',
    'punch.alternative_regularized': 'Registro alternativo regularizado',
    'punch.voided': 'Marca anulada',
    'report.accepted': 'Reporte semanal aceptado',
    'export.csv': 'Exportación CSV',
    'admin.password_changed': 'Contraseña actualizada',
    'admin.password_reset_requested': 'Enlace de recuperación solicitado',
    'admin.password_reset': 'Contraseña restablecida por correo',
    'site.created': 'Ubicación creada',
    'site.updated': 'Ubicación actualizada',
    'settings.updated': 'Preferencia actualizada',
    'channel.updated': 'Canal de mensajería actualizado',
    'telegram.broadcast': 'Comunicado enviado por Telegram',
    'telegram.linked': 'Chat de Telegram vinculado',
    'telegram.unlinked': 'Chat de Telegram desvinculado',
    'whatsapp.linked': 'WhatsApp vinculado'
  };

  function $(id) {
    return document.getElementById(id);
  }

  function nowMs() {
    return Date.now() + state.offset;
  }

  function todayKey() {
    return RC.time.dateKeyOf(nowMs(), state.tz);
  }

  function escapeHtml(value) {
    return RC.escapeHtml(value);
  }

  function handleAuth(error) {
    if (error && error.status === 401) {
      window.location.href = '/';
      return true;
    }
    return false;
  }

  function setError(id, message) {
    var el = $(id);
    if (!el) return;
    el.textContent = message || '';
    el.hidden = !message;
  }

  function openDialog(id) {
    var dialog = $(id);
    if (dialog && !dialog.open) dialog.showModal();
  }

  function closeDialog(id) {
    var dialog = $(id);
    if (dialog && dialog.open) dialog.close();
  }

  function locationKindLabel(kind) {
    return {
      site: 'Empresa',
      external: 'Visita exterior',
      kiosk: 'Kiosco',
      unknown: 'Sin ubicación'
    }[kind] || 'Sin ubicación';
  }

  function fullLocationLabel(kind, label) {
    var base = locationKindLabel(kind);
    if (kind === 'site' && label) return base + ' · ' + label;
    return base;
  }

  function locationClass(kind) {
    if (kind === 'external') return 'is-external';
    if (kind === 'unknown') return 'is-unknown';
    return '';
  }

  function sourceLabel(source) {
    return { kiosk: 'Kiosco', web: 'Web', whatsapp: 'WhatsApp', telegram: 'Telegram', admin: 'Manual' }[source] || source || '';
  }

  function formatPhone(phone) {
    var digits = String(phone || '').replace(/\D/g, '');
    if (digits.length === 10) return digits.slice(0, 2) + ' ' + digits.slice(2, 6) + ' ' + digits.slice(6);
    return digits || '';
  }

  function mapLink(lat, lon) {
    if (lat === null || lat === undefined || lon === null || lon === undefined) return '';
    return 'https://www.google.com/maps?q=' + encodeURIComponent(lat + ',' + lon);
  }

  function filteredReports() {
    if (!state.weekData) return [];
    return state.weekData.employees.filter(function (report) {
      return state.filter === 'all' || String(report.employee.id) === String(state.filter);
    });
  }

  function filteredPunches() {
    if (!state.weekData) return [];
    return state.weekData.punches.filter(function (punch) {
      return state.filter === 'all' || String(punch.employeeId) === String(state.filter);
    });
  }

  function scopeName() {
    if (state.filter === 'all') return 'Equipo completo';
    var report = state.weekData ? state.weekData.employees.find(function (r) {
      return String(r.employee.id) === String(state.filter);
    }) : null;
    return report ? report.employee.name : 'Empleado';
  }

  /* ---------- views ---------- */

  function showView(view) {
    var valid = ['asistencia', 'empleados', 'ubicaciones', 'canales', 'comunicados', 'bitacora'];
    var target = valid.indexOf(view) >= 0 ? view : 'asistencia';
    state.view = target;
    document.querySelectorAll('.view').forEach(function (el) {
      el.hidden = el.dataset.view !== target;
    });
    document.querySelectorAll('.nav-item').forEach(function (button) {
      var active = button.dataset.view === target;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (target === 'empleados') loadEmployees();
    else if (target === 'ubicaciones') loadSites();
    else if (target === 'canales') loadChannels();
    else if (target === 'comunicados') loadTelegramAudience();
    else if (target === 'bitacora') {
      loadAudit();
      prepareIntegrityForm();
    }
    else if (target === 'asistencia' && !state.weekData) loadWeek(state.weekStart || state.currentWeekStart);
  }

  /* ---------- weekly attendance ---------- */

  function syncEmployeeFilter() {
    var select = $('employee-filter');
    var reports = state.weekData ? state.weekData.employees : [];
    var options = ['<option value="all">Todos</option>'];
    reports.forEach(function (report) {
      options.push('<option value="' + report.employee.id + '">' + escapeHtml(report.employee.name) +
        (report.employee.active ? '' : ' (inactivo)') + '</option>');
    });
    select.innerHTML = options.join('');
    var exists = state.filter === 'all' || reports.some(function (report) {
      return String(report.employee.id) === String(state.filter);
    });
    if (!exists) state.filter = 'all';
    select.value = String(state.filter);
  }

  async function loadWeek(weekStart) {
    var seq = ++state.weekSeq;
    state.weekStart = weekStart;
    $('week-range').textContent = RC.time.weekRangeLabel(weekStart);
    $('next-week').disabled = weekStart >= state.currentWeekStart;
    try {
      var data = await RC.api.get('/api/admin/week?week=' + encodeURIComponent(weekStart));
      if (seq !== state.weekSeq) return;
      state.weekData = data;
      state.weekStart = data.weekStart;
      if (data.currentWeekStart) state.currentWeekStart = data.currentWeekStart;
      syncEmployeeFilter();
      renderWeek();
    } catch (error) {
      if (seq !== state.weekSeq) return;
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo cargar la semana', 'error');
    }
  }

  function renderWeek() {
    var data = state.weekData;
    if (!data) return;
    var reports = filteredReports();
    var punches = filteredPunches();
    var todayKeyValue = todayKey();
    var weekLabel = RC.time.weekRangeLabel(data.weekStart);

    $('week-range').textContent = weekLabel;
    $('next-week').disabled = data.weekStart >= state.currentWeekStart;
    $('chart-sub').textContent = scopeName() + ' · ' + weekLabel;

    var totalMs = 0;
    var openCount = 0;
    var withData = 0;
    var accepted = 0;
    reports.forEach(function (report) {
      report.pairs.forEach(function (pair) {
        if (!pair.open) totalMs += pair.totalMs;
      });
      if (report.open) openCount += 1;
      if (report.pairs.length > 0) {
        withData += 1;
        if (report.acceptance && report.acceptance.matches) accepted += 1;
      }
    });
    var external = 0;
    var unknown = 0;
    punches.forEach(function (punch) {
      if (punch.status !== 'active') return;
      if (punch.locationKind === 'external') external += 1;
      if (punch.locationKind === 'unknown') unknown += 1;
    });

    $('stat-total').textContent = RC.time.formatHours(totalMs);
    $('stat-open').textContent = String(openCount);
    $('stat-accepted').textContent = String(accepted);
    $('stat-accepted-caption').textContent = 'De ' + withData + ' con datos';
    $('stat-external').textContent = String(external);
    $('stat-external-caption').textContent = unknown + ' sin ubicación';

    // Chart
    var dayTotals = {};
    reports.forEach(function (report) {
      report.pairs.forEach(function (pair) {
        if (pair.open) return;
        dayTotals[pair.dateKey] = (dayTotals[pair.dateKey] || 0) + pair.totalMs;
      });
    });
    var days = [];
    for (var i = 0; i < 7; i++) {
      var key = RC.time.addDaysKey(data.weekStart, i);
      days.push({ dateKey: key, ms: dayTotals[key] || 0 });
    }
    var maxMs = days.reduce(function (max, day) { return Math.max(max, day.ms); }, 0);
    var stepHours = maxMs <= 12 * 3600000 ? 3 : maxMs <= 24 * 3600000 ? 6 : 12;
    var scaleHours = Math.max(9, Math.ceil(maxMs / (stepHours * 3600000)) * stepHours);
    var scaleMs = scaleHours * 3600000;
    var ticks = [];
    for (var h = 0; h <= scaleHours; h += stepHours) ticks.push(h);

    $('admin-chart-yaxis').innerHTML = ticks.map(function (hour) {
      var pct = ((hour * 3600000 / scaleMs) * 100).toFixed(2);
      return '<span class="chart-tick" style="bottom:' + pct + '%">' + hour + ' h</span>';
    }).join('');

    var lines = ticks.map(function (hour) {
      var pct = ((hour * 3600000 / scaleMs) * 100).toFixed(2);
      return '<span class="chart-line' + (hour === 0 ? ' is-base' : '') + '" style="bottom:' + pct + '%"></span>';
    }).join('');

    var bars = days.map(function (day) {
      var pct = day.ms / scaleMs * 100;
      var isToday = day.dateKey === todayKeyValue;
      var label = RC.time.keyLabel(day.dateKey) + ' · ' + RC.time.formatHours(day.ms);
      return '<div class="bar-col' + (isToday ? ' is-today' : '') + '" style="--h:' + pct.toFixed(3) + '%" title="' + label + '">' +
        (day.ms > 0 ? '<span class="bar-value">' + RC.time.formatHours(day.ms) + '</span>' : '') +
        '<span class="bar"></span>' +
        '</div>';
    }).join('');
    $('admin-chart-plot').innerHTML = lines + '<div class="chart-bars">' + bars + '</div>';
    $('admin-chart-plot').setAttribute('aria-label', 'Horas por día. ' + days.map(function (day) {
      return RC.time.keyLabel(day.dateKey) + ': ' + RC.time.formatHours(day.ms);
    }).join('; '));

    $('admin-chart-days').innerHTML = days.map(function (day) {
      var isToday = day.dateKey === todayKeyValue;
      return '<span class="chart-day' + (isToday ? ' is-today' : '') + '">' +
        '<span class="chart-day-name">' + RC.time.DAYS_SHORT[RC.time.weekdayOfKey(day.dateKey)] + '</span> ' +
        '<span class="chart-day-num">' + RC.time.parseKey(day.dateKey).day + '</span>' +
        '</span>';
    }).join('');

    renderRecords();
    updateExportLinks();
  }

  function renderRecords() {
    if (!state.weekData) return;
    var wrap = $('records-table');
    var reports = filteredReports();
    var punches = filteredPunches();
    var tabButtons = document.querySelectorAll('[data-tab]');
    tabButtons.forEach(function (button) {
      var active = button.dataset.tab === state.tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (state.tab === 'pairs') {
      $('records-sub').textContent = 'Jornadas iniciadas en la semana';
      var rows = [];
      reports.forEach(function (report) {
        var acceptance = report.acceptance;
        var accState = acceptance
          ? (acceptance.matches ? { cls: 'ok', label: 'Aceptado' } : { cls: 'changed', label: 'Cambió' })
          : { cls: 'pending', label: 'Pendiente' };
        report.pairs.forEach(function (pair) {
          rows.push({ report: report, pair: pair, accState: accState, acceptance: acceptance });
        });
      });
      rows.sort(function (a, b) { return b.pair.inAt - a.pair.inAt; });
      if (!rows.length) {
        wrap.innerHTML = '<p class="empty">No hay jornadas en esta semana</p>';
        return;
      }
      var body = rows.map(function (row) {
        var pair = row.pair;
        var inLabel = fullLocationLabel(pair.inLocationKind, pair.inLocationLabel);
        var locText = inLabel;
        var locClass = locationClass(pair.inLocationKind);
        if (pair.outAt) {
          var outLabel = fullLocationLabel(pair.outLocationKind, pair.outLocationLabel);
          if (outLabel !== inLabel) locText = inLabel + ' → ' + outLabel;
          if (pair.outLocationKind === 'external' || pair.outLocationKind === 'unknown') {
            locClass = locationClass(pair.outLocationKind);
          }
        }
        var accTitle = row.acceptance ? ' title="Aceptado el ' + RC.time.dateTimeLabel(row.acceptance.acceptedAt, state.tz) + '"' : '';
        var inTimeHtml = pair.inTime + (pair.inAlternative
          ? '<span class="cell-sub">Alternativo ' + (pair.inAlternativeRegularized ? 'regularizado' : 'pendiente') + '</span>'
          : '');
        var outTimeHtml = pair.open ? 'En curso' : pair.outTime + (pair.outAlternative
          ? '<span class="cell-sub">Alternativo ' + (pair.outAlternativeRegularized ? 'regularizado' : 'pendiente') + '</span>'
          : '');
        return '<tr>' +
          '<td class="tbl-date">' + RC.time.keyLabel(pair.dateKey) + '</td>' +
          '<td class="tbl-employee">' + escapeHtml(row.report.employee.name) +
            '<span class="cell-sub">' + escapeHtml(row.report.employee.code) + '</span></td>' +
          '<td class="tbl-time">' + inTimeHtml + '</td>' +
          '<td class="' + (pair.open ? 'tbl-time status open' : 'tbl-time') + '">' + outTimeHtml + '</td>' +
          '<td class="num tbl-hours">' + (pair.open ? '—' : RC.time.formatHours(pair.totalMs)) + '</td>' +
          '<td><span class="loc ' + locClass + '">' + escapeHtml(locText) + '</span></td>' +
          '<td><span class="status ' + row.accState.cls + '"' + accTitle + '>' + row.accState.label + '</span></td>' +
          '</tr>';
      }).join('');
      wrap.innerHTML = '<table class="data-table">' +
        '<thead><tr>' +
          '<th scope="col">Día</th>' +
          '<th scope="col">Empleado</th>' +
          '<th scope="col">Entrada</th>' +
          '<th scope="col">Salida</th>' +
          '<th scope="col" class="num">Horas</th>' +
          '<th scope="col">Ubicación</th>' +
          '<th scope="col">Aceptación</th>' +
        '</tr></thead><tbody>' + body + '</tbody></table>';
      return;
    }

    $('records-sub').textContent = 'Marcas de la semana, incluidas las anuladas';
    if (!punches.length) {
      wrap.innerHTML = '<p class="empty">No hay marcas en esta semana</p>';
      return;
    }
    var punchBody = punches.map(function (punch) {
      var loc = '<span class="loc ' + locationClass(punch.locationKind) + '">' +
        escapeHtml(fullLocationLabel(punch.locationKind, punch.locationLabel)) + '</span>';
      var subParts = [];
      if (typeof punch.accuracyM === 'number') subParts.push('±' + Math.round(punch.accuracyM) + ' m');
      var url = mapLink(punch.lat, punch.lon);
      if (url) {
        subParts.push('<a class="map-link" href="' + url + '" target="_blank" rel="noopener">Ver mapa</a>');
      }
      if (subParts.length) loc += '<span class="cell-sub">' + subParts.join(' · ') + '</span>';

      var estado = punch.status === 'voided'
        ? '<span class="status pending">Anulada</span>' + (punch.voidReason ? '<span class="cell-sub">' + escapeHtml(punch.voidReason) + '</span>' : '')
        : '<span class="status ok">Activa</span>';
      var isAlternative = !!punch.alternative;
      var regularized = !!punch.regularized;
      var regularization = '<span class="muted">—</span>';
      if (isAlternative) {
        regularization = regularized
          ? '<span class="status ok">Regularizado</span>' +
            '<span class="cell-sub">' + escapeHtml(punch.regularizedAt ? RC.time.dateTimeLabel(punch.regularizedAt, state.tz) : '') +
            (punch.regularizedBy ? ' · ' + escapeHtml(punch.regularizedBy) : '') + '</span>' +
            (punch.regularizationNote ? '<span class="cell-sub">' + escapeHtml(punch.regularizationNote) + '</span>' : '')
          : '<span class="status pending">Pendiente</span>';
      }
      var actionButtons = [];
      if (punch.status === 'active') {
        if (isAlternative && !regularized) {
          actionButtons.push('<button class="row-action" type="button" data-regularize="' + punch.id + '">Regularizar</button>');
        }
        actionButtons.push('<button class="row-action" type="button" data-void="' + punch.id + '">Anular</button>');
      }
      var action = actionButtons.length ? actionButtons.join(' ') : '<span class="muted">—</span>';
      var origen = isAlternative ? 'Registro alternativo' : escapeHtml(sourceLabel(punch.source));
      if (punch.note) origen += '<span class="cell-sub">' + escapeHtml(punch.note) + '</span>';
      if (isAlternative) {
        if (punch.alternativeEvidence) origen += '<span class="cell-sub">Evidencia: ' + escapeHtml(punch.alternativeEvidence) + '</span>';
        if (punch.alternativeResponsible) origen += '<span class="cell-sub">Responsable: ' + escapeHtml(punch.alternativeResponsible) + '</span>';
      }
      return '<tr' + (punch.status === 'voided' ? ' class="is-voided"' : '') + '>' +
        '<td class="tbl-date">' + RC.time.keyLabel(punch.dateKey) + '</td>' +
        '<td class="tbl-time">' + punch.time + '</td>' +
        '<td class="tbl-employee">' + escapeHtml(punch.employeeName) +
          '<span class="cell-sub">' + escapeHtml(punch.employeeCode) + '</span></td>' +
        '<td>' + (punch.kind === 'in' ? 'Entrada' : 'Salida') + '</td>' +
        '<td>' + origen + '</td>' +
        '<td>' + loc + '</td>' +
        '<td>' + estado + '</td>' +
        '<td>' + regularization + '</td>' +
        '<td>' + action + '</td>' +
        '</tr>';
    }).join('');
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr>' +
        '<th scope="col">Día</th>' +
        '<th scope="col">Hora</th>' +
        '<th scope="col">Empleado</th>' +
        '<th scope="col">Tipo</th>' +
        '<th scope="col">Origen</th>' +
        '<th scope="col">Ubicación</th>' +
        '<th scope="col">Estado</th>' +
        '<th scope="col">Regularización</th>' +
        '<th scope="col">Acción</th>' +
      '</tr></thead><tbody>' + punchBody + '</tbody></table>';
  }

  function updateExportLinks() {
    if (!state.weekData) return;
    var base = '/api/admin/export?week=' + encodeURIComponent(state.weekStart) + '&type=';
    var employee = state.filter === 'all' ? '' : '&employeeId=' + encodeURIComponent(state.filter);
    $('export-punches').href = base + 'punches' + employee;
    $('export-summary').href = base + 'summary' + employee;
  }

  /* ---------- employees ---------- */

  async function loadEmployees() {
    try {
      var data = await RC.api.get('/api/admin/employees');
      state.employees = data.employees;
      state.employeesLoaded = true;
      renderEmployees();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar los empleados', 'error');
    }
  }

  function renderEmployees() {
    var wrap = $('employees-table');
    var employees = state.employees || [];
    var activeCount = employees.filter(function (e) { return e.active; }).length;
    $('employees-sub').textContent = employees.length ? activeCount + ' activos de ' + employees.length : 'Sin empleados';
    if (!employees.length) {
      wrap.innerHTML = '<p class="empty">Aún no hay empleados. Crea el primero para empezar.</p>';
      return;
    }
    var rows = employees.map(function (emp) {
      var phone;
      if (emp.phone) {
        phone = '<span class="tbl-time">' + escapeHtml(formatPhone(emp.phone)) + '</span>' +
          '<span class="cell-sub">' + (emp.telegramLinked ? 'Telegram vinculado' : 'Telegram sin vincular') + '</span>';
      } else {
        phone = '<span class="muted">Sin teléfono</span>';
      }
      var actions = '<button class="row-action" type="button" data-edit-employee="' + emp.id + '">Editar</button>';
      if (emp.channelLinked || emp.telegramLinked) {
        actions += ' <button class="row-action" type="button" data-revoke-links="' + emp.id + '">Desvincular</button>';
      }
      return '<tr>' +
        '<td class="tbl-date">' + escapeHtml(emp.code) + '</td>' +
        '<td class="tbl-employee">' + escapeHtml(emp.name) + '</td>' +
        '<td>' + (emp.role ? escapeHtml(emp.role) : '<span class="muted">—</span>') + '</td>' +
        '<td>' + phone + '</td>' +
        '<td><span class="status ' + (emp.active ? 'ok' : 'pending') + '">' + (emp.active ? 'Activo' : 'Inactivo') + '</span></td>' +
        '<td>' + actions + '</td>' +
        '</tr>';
    }).join('');
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr>' +
        '<th scope="col">Código</th>' +
        '<th scope="col">Empleado</th>' +
        '<th scope="col">Puesto</th>' +
        '<th scope="col">Teléfono</th>' +
        '<th scope="col">Estado</th>' +
        '<th scope="col">Acción</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function openEmployeeDialog(employee) {
    var editing = !!employee;
    $('employee-dialog-title').textContent = editing ? 'Editar empleado' : 'Nuevo empleado';
    $('employee-dialog-sub').textContent = editing
      ? 'Actualiza sus datos, PIN o estado.'
      : 'Crea su código y PIN para la app y el kiosco.';
    $('emp-id').value = editing ? employee.id : '';
    $('emp-code').value = editing ? employee.code : '';
    $('emp-code').disabled = editing;
    $('emp-name').value = editing ? employee.name : '';
    $('emp-role').value = editing ? employee.role : '';
    $('emp-phone').value = editing ? employee.phone : '';
    $('emp-pin').value = '';
    $('emp-pin').placeholder = editing ? 'Dejar vacío para conservar' : '4 a 8 dígitos';
    $('emp-active-field').hidden = !editing;
    $('emp-active').checked = editing ? employee.active : true;
    setError('emp-error', '');
    openDialog('employee-dialog');
    (editing ? $('emp-name') : $('emp-code')).focus();
  }

  async function saveEmployee(event) {
    event.preventDefault();
    var id = $('emp-id').value;
    var editing = !!id;
    var code = $('emp-code').value.trim();
    var name = $('emp-name').value.trim();
    var role = $('emp-role').value.trim();
    var phone = $('emp-phone').value.trim();
    var pin = $('emp-pin').value.trim();
    var active = $('emp-active').checked;

    if (!editing && !/^\d{1,8}$/.test(code)) return setError('emp-error', 'El código debe tener de 1 a 8 dígitos');
    if (!name) return setError('emp-error', 'El nombre legal es obligatorio');
    if (!role) return setError('emp-error', 'El puesto o área es obligatorio');
    if (!editing && !/^\d{4,8}$/.test(pin)) return setError('emp-error', 'El PIN debe tener de 4 a 8 dígitos');
    if (editing && pin && !/^\d{4,8}$/.test(pin)) return setError('emp-error', 'El PIN debe tener de 4 a 8 dígitos');

    var payload = { name: name, role: role, phone: phone };
    if (pin) payload.pin = pin;
    if (editing) payload.active = active;
    else payload.code = code;

    var saveButton = $('emp-save');
    saveButton.disabled = true;
    setError('emp-error', '');
    try {
      if (editing) await RC.api.patch('/api/admin/employees/' + encodeURIComponent(id), payload);
      else await RC.api.post('/api/admin/employees', payload);
      closeDialog('employee-dialog');
      RC.toast(editing ? 'Empleado actualizado' : 'Empleado creado. Comparte su código y PIN.');
      await Promise.all([loadEmployees(), loadWeek(state.weekStart || state.currentWeekStart)]);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('emp-error', error.message || 'No se pudo guardar el empleado');
    } finally {
      saveButton.disabled = false;
    }
  }

  function openRevokeLinksDialog(employee) {
    state.revokeLinksEmployee = employee;
    $('revoke-links-sub').textContent = 'Empleado: ' + employee.name + ' (' + employee.code + ')';
    $('revoke-links-confirm').disabled = false;
    openDialog('revoke-links-dialog');
  }

  async function revokeLinks() {
    var employee = state.revokeLinksEmployee;
    if (!employee) return;
    var button = $('revoke-links-confirm');
    button.disabled = true;
    try {
      await RC.api.post('/api/admin/employees/' + encodeURIComponent(employee.id) + '/revoke-links');
      closeDialog('revoke-links-dialog');
      RC.toast('Vínculos de mensajería revocados');
      await loadEmployees();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron revocar los vínculos', 'error');
    } finally {
      button.disabled = false;
    }
  }

  /* ---------- sites ---------- */

  var siteMap = null;
  var siteMarker = null;

  function siteFormCoordinates() {
    var latText = $('site-lat').value.trim();
    var lonText = $('site-lon').value.trim();
    if (!latText || !lonText) return null;
    var lat = Number(latText);
    var lon = Number(lonText);
    if (!isFinite(lat) || lat < -90 || lat > 90 || !isFinite(lon) || lon < -180 || lon > 180) return null;
    return { lat: lat, lon: lon };
  }

  function setSiteMarker(lat, lon, center) {
    if (!siteMap || !window.L) return;
    var point = [lat, lon];
    if (!siteMarker) {
      siteMarker = window.L.marker(point, { draggable: true }).addTo(siteMap);
      siteMarker.on('dragend', function () {
        var position = siteMarker.getLatLng();
        $('site-lat').value = position.lat.toFixed(6);
        $('site-lon').value = position.lng.toFixed(6);
      });
    } else {
      siteMarker.setLatLng(point);
    }
    if (center) siteMap.setView(point, Math.max(siteMap.getZoom(), 15));
  }

  function setSiteCoordinates(lat, lon, center) {
    $('site-lat').value = lat.toFixed(6);
    $('site-lon').value = lon.toFixed(6);
    setSiteMarker(lat, lon, center);
  }

  function syncSiteMapFromForm(center) {
    if (!siteMap) return;
    var coords = siteFormCoordinates();
    if (!coords) return;
    setSiteMarker(coords.lat, coords.lon, center);
  }

  function ensureSiteMap() {
    if (siteMap) return siteMap;
    var wrap = $('site-map-wrap');
    if (!window.L) {
      if (wrap) wrap.hidden = true;
      return null;
    }
    window.L.Icon.Default.imagePath = '/vendor/leaflet/images/';
    siteMap = window.L.map('site-map', {
      scrollWheelZoom: false,
      zoomControl: true
    }).setView([19.4326, -99.1332], 5);
    var tiles = window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      // OSM exige un Referer válido; la política global de Tlapo es same-origin.
      referrerPolicy: 'strict-origin-when-cross-origin',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
    });
    var tileErrorShown = false;
    tiles.on('tileerror', function () {
      if (tileErrorShown) return;
      tileErrorShown = true;
      $('site-map-hint').textContent = 'No se pudo cargar el mapa; puedes escribir las coordenadas manualmente.';
    });
    tiles.addTo(siteMap);
    siteMap.on('click', function (event) {
      setSiteCoordinates(event.latlng.lat, event.latlng.lng, false);
      setError('site-error', '');
    });
    return siteMap;
  }

  function prepareSiteMap() {
    var map = ensureSiteMap();
    if (!map) return;
    setTimeout(function () {
      map.invalidateSize();
      var coords = siteFormCoordinates();
      if (coords) {
        setSiteMarker(coords.lat, coords.lon, true);
        return;
      }
      var first = (state.sites || [])[0];
      if (first && isFinite(Number(first.lat)) && isFinite(Number(first.lon))) {
        map.setView([Number(first.lat), Number(first.lon)], 14);
      } else {
        map.setView([19.4326, -99.1332], 5);
      }
    }, 30);
  }

  async function loadSites() {
    try {
      var data = await RC.api.get('/api/admin/sites');
      state.sites = data.sites;
      state.requireLocation = !!data.requireLocation;
      $('require-location').checked = state.requireLocation;
      renderSites();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar las ubicaciones', 'error');
    }
  }

  function renderSites() {
    var wrap = $('sites-table');
    var sites = state.sites || [];
    var activeCount = sites.filter(function (site) { return site.active; }).length;
    $('sites-sub').textContent = sites.length
      ? activeCount + ' activas de ' + sites.length
      : 'Sin ubicaciones configuradas';
    if (!sites.length) {
      wrap.innerHTML = '<p class="empty">Sin ubicaciones configuradas. Las marcas con GPS se clasificarán como visita exterior.</p>';
      return;
    }
    var rows = sites.map(function (site) {
      return '<tr>' +
        '<td class="tbl-employee">' + escapeHtml(site.name) +
          (site.address ? '<span class="cell-sub">' + escapeHtml(site.address) + '</span>' : '') + '</td>' +
        '<td class="tbl-time">' + Number(site.lat).toFixed(5) + ', ' + Number(site.lon).toFixed(5) +
          '<span class="cell-sub"><a class="map-link" href="' + mapLink(site.lat, site.lon) + '" target="_blank" rel="noopener">Ver mapa</a></span></td>' +
        '<td class="tbl-time">' + Math.round(Number(site.radiusM)) + ' m</td>' +
        '<td><span class="status ' + (site.active ? 'ok' : 'pending') + '">' + (site.active ? 'Activa' : 'Inactiva') + '</span></td>' +
        '<td><button class="row-action" type="button" data-edit-site="' + site.id + '">Editar</button></td>' +
        '</tr>';
    }).join('');
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr>' +
        '<th scope="col">Nombre</th>' +
        '<th scope="col">Coordenadas</th>' +
        '<th scope="col">Radio</th>' +
        '<th scope="col">Estado</th>' +
        '<th scope="col">Acción</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function openSiteDialog(site) {
    var editing = !!site;
    $('site-dialog-title').textContent = editing ? 'Editar ubicación' : 'Nueva ubicación';
    $('site-id').value = editing ? site.id : '';
    $('site-name').value = editing ? site.name : '';
    $('site-address').value = editing ? (site.address || '') : '';
    $('site-lat').value = editing ? String(site.lat) : '';
    $('site-lon').value = editing ? String(site.lon) : '';
    $('site-radius').value = editing ? String(site.radiusM) : '150';
    $('site-active').checked = editing ? !!site.active : true;
    setError('site-error', '');
    openDialog('site-dialog');
    $('site-name').focus();
    prepareSiteMap();
  }

  async function saveSite(event) {
    event.preventDefault();
    var id = $('site-id').value;
    var editing = !!id;
    var name = $('site-name').value.trim();
    var address = $('site-address').value.trim();
    var lat = Number($('site-lat').value);
    var lon = Number($('site-lon').value);
    var radiusM = Number($('site-radius').value);
    var active = $('site-active').checked;
    if (!name) return setError('site-error', 'El nombre es obligatorio');
    if (!address) return setError('site-error', 'El domicilio del centro de trabajo es obligatorio');
    if (!isFinite(lat) || lat < -90 || lat > 90 || !isFinite(lon) || lon < -180 || lon > 180) {
      return setError('site-error', 'La latitud o la longitud no son válidas');
    }
    if (!isFinite(radiusM) || radiusM < 1 || radiusM > 50000) {
      return setError('site-error', 'El radio debe estar entre 1 y 50,000 metros');
    }
    var payload = { name: name, address: address, lat: lat, lon: lon, radiusM: radiusM, active: active };
    var saveButton = $('site-save');
    saveButton.disabled = true;
    setError('site-error', '');
    try {
      if (editing) await RC.api.patch('/api/admin/sites/' + encodeURIComponent(id), payload);
      else await RC.api.post('/api/admin/sites', payload);
      closeDialog('site-dialog');
      RC.toast(editing ? 'Ubicación actualizada' : 'Ubicación creada');
      await loadSites();
    } catch (error) {
      if (handleAuth(error)) return;
      setError('site-error', error.message || 'No se pudo guardar la ubicación');
    } finally {
      saveButton.disabled = false;
    }
  }

  function useDeviceLocation() {
    if (!navigator.geolocation || !window.isSecureContext) {
      setError('site-error', 'La ubicación del dispositivo requiere HTTPS o localhost');
      return;
    }
    var button = $('site-use-geo');
    var original = button.textContent;
    button.disabled = true;
    button.textContent = 'Ubicando…';
    navigator.geolocation.getCurrentPosition(
      function (position) {
        $('site-lat').value = position.coords.latitude.toFixed(6);
        $('site-lon').value = position.coords.longitude.toFixed(6);
        syncSiteMapFromForm(true);
        setError('site-error', '');
        button.disabled = false;
        button.textContent = original;
      },
      function () {
        setError('site-error', 'No se pudo obtener la ubicación del dispositivo. Revisa el permiso del navegador.');
        button.disabled = false;
        button.textContent = original;
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }

  async function toggleRequireLocation() {
    var box = $('require-location');
    var value = box.checked;
    box.disabled = true;
    try {
      var result = await RC.api.patch('/api/admin/settings', { requireLocation: value });
      state.requireLocation = !!result.requireLocation;
      box.checked = state.requireLocation;
      RC.toast(state.requireLocation ? 'Ubicación obligatoria activada' : 'Ubicación obligatoria desactivada');
    } catch (error) {
      if (handleAuth(error)) return;
      box.checked = !value;
      RC.toast(error.message || 'No se pudo guardar la preferencia', 'error');
    } finally {
      box.disabled = false;
    }
  }

  /* ---------- messaging channels ---------- */

  var CHANNEL_META = {
    whatsapp: {
      name: 'WhatsApp',
      description: 'Marcas por WhatsApp con las credenciales de Meta Cloud API.'
    },
    telegram: {
      name: 'Telegram',
      description: 'Marcas por un bot de Telegram; cada empleado vincula su chat compartiendo su número.'
    }
  };

  var CHANNEL_MISSING_LABELS = {
    WHATSAPP_VERIFY_TOKEN: 'Verify token',
    WHATSAPP_APP_SECRET: 'App Secret',
    WHATSAPP_ACCESS_TOKEN: 'Access token',
    WHATSAPP_PHONE_NUMBER_ID: 'Phone number ID',
    TELEGRAM_BOT_TOKEN: 'Bot token',
    TELEGRAM_WEBHOOK_SECRET: 'Secreto del webhook'
  };

  function missingChannelText(list) {
    return (list || []).map(function (key) { return CHANNEL_MISSING_LABELS[key] || key; }).join(', ');
  }

  async function loadChannels() {
    try {
      var data = await RC.api.get('/api/admin/channels');
      state.channels = data.channels;
      renderChannels();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar los canales', 'error');
    }
  }

  function renderChannels() {
    if (!state.channels) return;
    var wrap = $('channel-options');
    var ids = ['whatsapp', 'telegram'];
    var missingActive = [];
    wrap.innerHTML = ids.map(function (id) {
      var info = state.channels[id] || {};
      var meta = CHANNEL_META[id];
      var origin = info.source === 'platform' ? 'Canal de Tlapo' : 'Canal propio';
      var description = info.source === 'platform'
        ? (id === 'whatsapp'
            ? 'Marcas por el WhatsApp compartido de Tlapo; vincula tu número desde la app.'
            : 'Marcas por el bot compartido de Tlapo; vincula tu chat desde la app.')
        : meta.description;
      var active = !!info.enabled;
      var configured = !!info.configured;
      if (active && !configured) missingActive.push(meta.name);
      var missing = info.missing || [];
      var modeLabel = info.mode === 'webhook' ? 'Webhook' : 'Long polling';
      var configLine = configured
        ? '<span class="channel-status is-ok">Configurado · ' + modeLabel + (info.dryRun ? ' · modo prueba' : '') + '</span>'
        : '<span class="channel-status is-missing">Falta configurar: ' + escapeHtml(missingChannelText(missing) || 'credenciales del canal') + '</span>';
      return '<article class="channel-card' + (active ? ' is-active' : '') + '">' +
        '<div class="channel-card-head">' +
          '<div>' +
            '<h3 class="channel-name">' + meta.name + '</h3>' +
            '<p class="channel-desc">' + description + '</p>' +
            '<p class="channel-origin">' + origin + '</p>' +
          '</div>' +
          '<span class="status ' + (active ? 'ok' : 'pending') + '">' + (active ? 'Activo' : 'Inactivo') + '</span>' +
        '</div>' +
        '<div class="channel-config">' + configLine + '</div>' +
        '<div class="channel-actions">' +
          '<button class="btn btn-sm' + (active ? '' : ' btn-primary') + '" type="button" data-channel="' + id + '" data-enabled="' + (!active) + '"' + (state.channelBusy ? ' disabled' : '') + '>' +
            (active ? 'Desactivar' : 'Activar') +
          '</button>' +
        '</div>' +
        '</article>';
    }).join('');

    var notice = $('channel-config-notice');
    if (missingActive.length) {
      notice.textContent = 'Canales activos con credenciales incompletas: ' + missingActive.join(', ') + '. Pide a la plataforma de Tlapo que las complete; la empresa solo puede activar o desactivar cada canal.';
      notice.hidden = false;
    } else {
      notice.textContent = '';
      notice.hidden = true;
    }
  }

  async function toggleChannel(channel, enabled) {
    if (state.channelBusy) return;
    state.channelBusy = true;
    renderChannels();
    try {
      var data = await RC.api.patch('/api/admin/channels', { channel: channel, enabled: enabled });
      state.channels = data.channels;
      state.channelBusy = false;
      renderChannels();
      RC.toast((enabled ? 'Canal activado: ' : 'Canal desactivado: ') +
        (channel === 'whatsapp' ? 'WhatsApp' : 'Telegram'));
    } catch (error) {
      state.channelBusy = false;
      if (handleAuth(error)) return;
      renderChannels();
      RC.toast(error.message || 'No se pudo actualizar el canal', 'error');
    }
  }

  /* ---------- Telegram broadcasts ---------- */

  function broadcastChannelIssue(info) {
    var channel = info.channel || {};
    if (!channel.configured) return 'El canal de Telegram no está configurado. Pide a la plataforma de Tlapo que complete las credenciales.';
    if (!channel.enabled) return 'El canal de Telegram está desactivado. Actívalo en Canales para poder enviar comunicados.';
    if (channel.dryRun) return 'El canal de Telegram está en modo de prueba. Desactiva “No enviar mensajes reales” en Canales antes de enviar.';
    if (!info.recipients) return 'No hay empleados activos con Telegram vinculado. Pídeles que vinculen su chat desde la app.';
    return '';
  }

  function renderTelegramAudience() {
    var info = state.telegramAudience;
    var notice = $('broadcast-notice');
    if (!info) {
      $('broadcast-audience').textContent = 'No se pudo consultar el canal';
      $('broadcast-submit').disabled = true;
      return;
    }
    var issue = broadcastChannelIssue(info);
    notice.textContent = issue;
    notice.hidden = !issue;
    var totalLabel = info.activeEmployees === 1 ? 'empleado activo' : 'empleados activos';
    var origin = info.channel.source === 'platform' ? 'Canal de Tlapo' : 'Canal propio';
    $('broadcast-audience').textContent = info.recipients + ' de ' + info.activeEmployees + ' ' + totalLabel + ' con Telegram vinculado · ' + origin;
    $('broadcast-submit').disabled = !!issue || state.broadcastBusy;
  }

  async function loadTelegramAudience() {
    $('broadcast-audience').textContent = 'Cargando…';
    $('broadcast-submit').disabled = true;
    state.telegramAudience = null;
    setError('broadcast-error', '');
    try {
      state.telegramAudience = await RC.api.get('/api/admin/telegram/audience');
      renderTelegramAudience();
    } catch (error) {
      if (handleAuth(error)) return;
      state.telegramAudience = null;
      renderTelegramAudience();
      RC.toast(error.message || 'No se pudo consultar el canal de Telegram', 'error');
    }
  }

  function broadcastMessageLimit() {
    return state.broadcastImage ? 1024 : 3000;
  }

  function updateBroadcastCount() {
    var input = $('broadcast-message');
    var limit = broadcastMessageLimit();
    input.maxLength = limit;
    $('broadcast-count').textContent = input.value.length + ' / ' + limit;
  }

  function insertBroadcastEmoji(emoji) {
    var input = $('broadcast-message');
    var start = typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    var end = typeof input.selectionEnd === 'number' ? input.selectionEnd : start;
    if (input.value.length - (end - start) + emoji.length > broadcastMessageLimit()) {
      setError('broadcast-error', state.broadcastImage
        ? 'El mensaje con imagen no puede exceder 1024 caracteres'
        : 'El mensaje no puede exceder 3000 caracteres');
      return;
    }
    input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
    var caret = start + emoji.length;
    input.focus();
    if (typeof input.setSelectionRange === 'function') input.setSelectionRange(caret, caret);
    updateBroadcastCount();
    setError('broadcast-error', '');
  }

  function formatImageBytes(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function clearBroadcastImage() {
    state.broadcastImage = null;
    $('broadcast-image').value = '';
    $('broadcast-image-preview').hidden = true;
    $('broadcast-image-thumb').removeAttribute('src');
    $('broadcast-image-name').textContent = '';
    updateBroadcastCount();
  }

  function showBroadcastImageError(message) {
    clearBroadcastImage();
    setError('broadcast-error', message);
  }

  function setBroadcastImage(file) {
    if (['image/jpeg', 'image/png', 'image/webp'].indexOf(file.type) < 0) {
      showBroadcastImageError('La imagen debe ser JPG, PNG o WebP');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showBroadcastImageError('La imagen no puede exceder 5 MB');
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      if (typeof reader.result !== 'string' || !/^data:image\/(?:png|jpeg|webp);base64,/.test(reader.result)) {
        showBroadcastImageError('No se pudo leer la imagen');
        return;
      }
      state.broadcastImage = { name: file.name || 'Imagen', dataUrl: reader.result };
      $('broadcast-image-thumb').src = reader.result;
      $('broadcast-image-name').textContent = (file.name || 'Imagen') + ' · ' + formatImageBytes(file.size);
      $('broadcast-image-preview').hidden = false;
      setError('broadcast-error', '');
      updateBroadcastCount();
    };
    reader.onerror = function () { showBroadcastImageError('No se pudo leer la imagen'); };
    reader.readAsDataURL(file);
  }

  function openBroadcastConfirm(event) {
    if (event) event.preventDefault();
    if (state.broadcastBusy) return;
    setError('broadcast-error', '');
    setError('broadcast-confirm-error', '');
    var message = $('broadcast-message').value.trim();
    if (!message) {
      setError('broadcast-error', 'Escribe el mensaje del comunicado');
      $('broadcast-message').focus();
      return;
    }
    if (message.length > broadcastMessageLimit()) {
      setError('broadcast-error', state.broadcastImage
        ? 'El mensaje con imagen no puede exceder 1024 caracteres'
        : 'El mensaje no puede exceder 3000 caracteres');
      return;
    }
    var info = state.telegramAudience;
    if (!info || broadcastChannelIssue(info)) return;
    state.broadcastDraft = message;
    $('broadcast-confirm-sub').textContent = 'Se enviará a ' + info.recipients + ' ' +
      (info.recipients === 1 ? 'empleado activo' : 'empleados activos') + ' con Telegram vinculado.';
    $('broadcast-confirm-preview').textContent = message;
    var confirmImage = $('broadcast-confirm-image');
    if (state.broadcastImage) {
      confirmImage.src = state.broadcastImage.dataUrl;
      confirmImage.hidden = false;
    } else {
      confirmImage.removeAttribute('src');
      confirmImage.hidden = true;
    }
    openDialog('broadcast-confirm-dialog');
  }

  async function sendTelegramBroadcast() {
    if (state.broadcastBusy) return;
    var message = state.broadcastDraft;
    if (!message) {
      closeDialog('broadcast-confirm-dialog');
      return;
    }
    state.broadcastBusy = true;
    $('broadcast-confirm-send').disabled = true;
    $('broadcast-confirm-send').textContent = 'Enviando…';
    setError('broadcast-confirm-error', '');
    try {
      var payload = { message: message };
      if (state.broadcastImage) payload.imageDataUrl = state.broadcastImage.dataUrl;
      var result = await RC.api.post('/api/admin/telegram/broadcast', payload);
      state.broadcastBusy = false;
      closeDialog('broadcast-confirm-dialog');
      $('broadcast-message').value = '';
      clearBroadcastImage();
      state.broadcastDraft = '';
      if (result.failed) {
        RC.toast('Comunicado enviado a ' + result.sent + ' de ' + result.total + ' empleados. ' + result.failed + ' fallaron', 'error');
      } else {
        RC.toast('Comunicado enviado a ' + result.sent + (result.sent === 1 ? ' empleado' : ' empleados'));
      }
    } catch (error) {
      if (handleAuth(error)) return;
      setError('broadcast-confirm-error', error.message || 'No se pudo enviar el comunicado');
    } finally {
      state.broadcastBusy = false;
      $('broadcast-confirm-send').disabled = false;
      $('broadcast-confirm-send').textContent = 'Enviar ahora';
      renderTelegramAudience();
    }
  }

  /* ---------- manual punches ---------- */

  async function openPunchDialog() {
    if (!state.employeesLoaded) await loadEmployees();
    if (!state.employees.length) {
      RC.toast('Crea un empleado antes de agregar registros');
      showView('empleados');
      return;
    }
    var select = $('manual-employee');
    select.innerHTML = state.employees.map(function (emp) {
      return '<option value="' + emp.id + '">' + escapeHtml(emp.name) + ' (' + escapeHtml(emp.code) + ')' +
        (emp.active ? '' : ' · inactivo') + '</option>';
    }).join('');
    if (state.filter !== 'all') select.value = String(state.filter);
    $('manual-kind').value = 'in';
    $('manual-date').value = todayKey();
    $('manual-time').value = RC.time.clockText(nowMs(), state.tz);
    $('manual-reason').value = '';
    $('manual-alternative').checked = false;
    $('manual-responsible').value = '';
    $('manual-evidence').value = '';
    toggleManualAlternativeFields();
    setError('manual-error', '');
    openDialog('punch-dialog');
  }

  function toggleManualAlternativeFields() {
    $('manual-alternative-fields').hidden = !$('manual-alternative').checked;
  }

  async function saveManualPunch(event) {
    event.preventDefault();
    var reason = $('manual-reason').value.trim();
    if (reason.length < 3) return setError('manual-error', 'Indica el motivo de la corrección');
    var alternative = $('manual-alternative').checked;
    var responsible = $('manual-responsible').value.trim();
    var evidence = $('manual-evidence').value.trim();
    if (alternative && responsible.length < 3) {
      return setError('manual-error', 'Indica el responsable de la captura');
    }
    if (alternative && evidence.length < 3) {
      return setError('manual-error', 'Indica la evidencia del registro alternativo');
    }
    var payload = {
      employeeId: Number($('manual-employee').value),
      kind: $('manual-kind').value,
      date: $('manual-date').value,
      time: $('manual-time').value,
      reason: reason,
      alternative: alternative
    };
    if (alternative) {
      payload.evidence = evidence;
      payload.responsible = responsible;
    }
    var saveButton = $('manual-save');
    saveButton.disabled = true;
    setError('manual-error', '');
    try {
      await RC.api.post('/api/admin/punches', payload);
      closeDialog('punch-dialog');
      RC.toast(alternative ? 'Registro alternativo agregado' : 'Registro agregado');
      await loadWeek(state.weekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('manual-error', error.message || 'No se pudo agregar el registro');
    } finally {
      saveButton.disabled = false;
    }
  }

  function openVoidDialog(punch) {
    state.voidPunchId = punch.id;
    $('void-summary').textContent =
      punch.employeeName + ' · ' + (punch.kind === 'in' ? 'Entrada' : 'Salida') + ' · ' +
      RC.time.keyLabel(punch.dateKey) + ' ' + punch.time;
    $('void-reason').value = '';
    setError('void-error', '');
    openDialog('void-dialog');
  }

  async function saveVoid(event) {
    event.preventDefault();
    var reason = $('void-reason').value.trim();
    if (reason.length < 3) return setError('void-error', 'Indica el motivo de la anulación');
    var saveButton = $('void-save');
    saveButton.disabled = true;
    setError('void-error', '');
    try {
      await RC.api.post('/api/admin/punches/' + encodeURIComponent(state.voidPunchId) + '/void', { reason: reason });
      closeDialog('void-dialog');
      RC.toast('Marca anulada');
      await loadWeek(state.weekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('void-error', error.message || 'No se pudo anular la marca');
    } finally {
      saveButton.disabled = false;
    }
  }

  function openRegularizeDialog(punch) {
    state.regularizePunchId = punch.id;
    $('regularize-summary').textContent =
      punch.employeeName + ' · ' + (punch.kind === 'in' ? 'Entrada' : 'Salida') + ' · ' +
      RC.time.keyLabel(punch.dateKey) + ' ' + punch.time;
    var details = [];
    if (punch.alternativeResponsible) details.push('Responsable de la captura: ' + punch.alternativeResponsible);
    if (punch.alternativeEvidence) details.push('Evidencia: ' + punch.alternativeEvidence);
    if (punch.note) details.push('Motivo: ' + punch.note);
    $('regularize-details').textContent = details.join('\n');
    $('regularize-note').value = '';
    setError('regularize-error', '');
    openDialog('regularize-dialog');
  }

  async function saveRegularize(event) {
    event.preventDefault();
    var note = $('regularize-note').value.trim();
    if (note.length < 3) return setError('regularize-error', 'Indica la nota de regularización');
    var saveButton = $('regularize-save');
    saveButton.disabled = true;
    setError('regularize-error', '');
    try {
      await RC.api.post('/api/admin/punches/' + encodeURIComponent(state.regularizePunchId) + '/regularize', { note: note });
      closeDialog('regularize-dialog');
      state.regularizePunchId = null;
      RC.toast('Registro alternativo regularizado');
      await loadWeek(state.weekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('regularize-error', error.message || 'No se pudo regularizar el registro');
    } finally {
      saveButton.disabled = false;
    }
  }

  /* ---------- audit ---------- */

  async function loadAudit() {
    try {
      var data = await RC.api.get('/api/admin/audit?limit=200');
      renderAudit(data.entries || []);
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo cargar la bitácora', 'error');
    }
  }

  function auditDetail(entry) {
    var d = entry.details || {};
    switch (entry.action) {
      case 'punch.created':
        return [
          d.kind === 'out' ? 'Salida' : 'Entrada',
          sourceLabel(d.source),
          d.employeeCode ? 'Código ' + d.employeeCode : '',
          d.locationKind ? locationKindLabel(d.locationKind) : ''
        ].filter(Boolean).join(' · ');
      case 'punch.created_manual':
        return [
          d.kind === 'out' ? 'Salida' : 'Entrada',
          RC.time.dateTimeLabel(d.at, state.tz),
          'Motivo: ' + (d.note || '')
        ].filter(Boolean).join(' · ');
      case 'punch.alternative_created':
        return [
          d.kind === 'out' ? 'Salida' : 'Entrada',
          RC.time.dateTimeLabel(d.at, state.tz),
          d.responsible ? 'Responsable: ' + d.responsible : '',
          'Motivo: ' + (d.note || ''),
          d.evidence ? 'Evidencia: ' + d.evidence : ''
        ].filter(Boolean).join(' · ');
      case 'punch.alternative_regularized':
        return [
          d.kind === 'out' ? 'Salida' : 'Entrada',
          RC.time.dateTimeLabel(d.at, state.tz),
          'Nota: ' + (d.note || '')
        ].filter(Boolean).join(' · ');
      case 'punch.voided':
        return [
          d.kind === 'out' ? 'Salida' : 'Entrada',
          RC.time.dateTimeLabel(d.at, state.tz),
          'Motivo: ' + (d.reason || '')
        ].filter(Boolean).join(' · ');
      case 'employee.created':
        return [d.code ? 'Código ' + d.code : '', d.name, d.role].filter(Boolean).join(' · ');
      case 'employee.updated': {
        var parts = [];
        if ('name' in d) parts.push('Nombre');
        if ('role' in d) parts.push('Puesto');
        if ('phone' in d) parts.push('Teléfono');
        if (d.pinReset) parts.push('PIN restablecido');
        if ('active' in d) parts.push(d.active ? 'Activado' : 'Desactivado');
        if (d.channelsRevoked) parts.push('Vínculos de mensajería revocados');
        return parts.join(' · ') || 'Cambios';
      }
      case 'employee.pin_changed':
        return d.selfService ? 'Cambio desde la app' : 'Restablecido por administración';
      case 'employee.channels_revoked':
        return [
          'Canales: ' + (d.channelLinks || 0),
          'Telegram: ' + (d.telegramLinks || 0),
          'Códigos: ' + (d.tokens || 0)
        ].join(' · ');
      case 'report.accepted':
        return ['Semana del ' + RC.time.keyDateLabel(d.weekStart), RC.time.formatHours(d.totalMs || 0)].join(' · ');
      case 'auth.login.failed':
        return [(d.role || 'acceso'), d.code || d.username || ''].filter(Boolean).join(' · ');
      case 'auth.kiosk_failed':
        return d.code ? 'Código ' + d.code : '';
      case 'site.created':
      case 'site.updated':
        return [
          d.name,
          typeof d.lat === 'number' && typeof d.lon === 'number' ? d.lat + ', ' + d.lon : '',
          d.radiusM ? 'Radio ' + d.radiusM + ' m' : '',
          'active' in d ? (d.active ? 'Activa' : 'Inactiva') : ''
        ].filter(Boolean).join(' · ');
      case 'settings.updated':
        return d.requireLocation ? 'Exigir ubicación: activado' : 'Exigir ubicación: desactivado';
      case 'channel.updated':
        return (d.channel === 'telegram' ? 'Telegram' : 'WhatsApp') + ': ' + (d.enabled ? 'activado' : 'desactivado');
      case 'telegram.broadcast':
        return [
          (d.sent || 0) + ' enviados',
          (d.failed || 0) + ' fallidos',
          d.total ? 'de ' + d.total : ''
        ].filter(Boolean).join(' · ');
      case 'telegram.linked':
        return 'Chat de Telegram vinculado';
      case 'telegram.unlinked':
        return 'Chat de Telegram desvinculado';
      case 'whatsapp.linked':
        return 'WhatsApp vinculado';
      case 'export.csv':
        return [
          d.type === 'summary' ? 'Resumen' : 'Detalle',
          d.weekStart ? 'Semana del ' + RC.time.keyDateLabel(d.weekStart) : ''
        ].filter(Boolean).join(' · ');
      case 'admin.password_changed':
        return 'Contraseña actualizada';
      case 'admin.password_reset_requested':
        return d.username ? 'Cuenta: ' + d.username : 'Enlace enviado por correo';
      case 'admin.password_reset':
        return 'Restablecida desde el enlace enviado por correo';
      case 'auth.login':
      case 'auth.logout':
        return d.role === 'admin' ? 'Administración' : d.role === 'employee' ? 'Empleado' : '';
      default:
        if (d && typeof d === 'object' && Object.keys(d).length) return JSON.stringify(d);
        return '';
    }
  }

  function renderAudit(entries) {
    var wrap = $('audit-table');
    $('audit-sub').textContent = entries.length ? entries.length + ' movimientos' : 'Sin movimientos';
    if (!entries.length) {
      wrap.innerHTML = '<p class="empty">No hay movimientos registrados</p>';
      return;
    }
    var rows = entries.map(function (entry) {
      var actor = entry.actorLabel || (entry.actorType === 'system' ? 'Sistema' : entry.actorType === 'admin' ? 'Administración' : 'Empleado');
      var actorCell = escapeHtml(actor) + (entry.ip ? '<span class="cell-sub">' + escapeHtml(entry.ip) + '</span>' : '');
      return '<tr>' +
        '<td class="tbl-date">' + RC.time.dateTimeLabel(entry.at, state.tz) + '</td>' +
        '<td>' + actorCell + '</td>' +
        '<td>' + escapeHtml(ACTION_LABELS[entry.action] || entry.action) + '</td>' +
        '<td>' + escapeHtml(auditDetail(entry)) + '</td>' +
        '</tr>';
    }).join('');
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr>' +
        '<th scope="col">Fecha y hora</th>' +
        '<th scope="col">Actor</th>' +
        '<th scope="col">Movimiento</th>' +
        '<th scope="col">Detalle</th>' +
      '</tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function renderIntegrityEmployees() {
    var select = $('report-integrity-employee');
    var current = select.value;
    if (!state.employees.length) {
      select.innerHTML = '<option value="">Sin empleados</option>';
      return;
    }
    select.innerHTML = state.employees.map(function (emp) {
      return '<option value="' + emp.id + '">' + escapeHtml(emp.code + ' · ' + emp.name) + (emp.active ? '' : ' · inactivo') + '</option>';
    }).join('');
    if (current && state.employees.some(function (emp) { return String(emp.id) === current; })) select.value = current;
  }

  async function prepareIntegrityForm() {
    var weekInput = $('report-integrity-week');
    if (weekInput && !weekInput.value) weekInput.value = state.weekStart || state.currentWeekStart || todayKey();
    try {
      if (!state.employeesLoaded) await loadEmployees();
      renderIntegrityEmployees();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar los empleados', 'error');
    }
  }

  function integrityProblemText(problem) {
    var labels = {
      sequence: 'secuencia incorrecta',
      previous_hash: 'enlace anterior no coincide',
      entry_hash: 'hash del evento no coincide',
      missing_head: 'falta el sello actual',
      head_mismatch: 'el sello actual no coincide',
      head_without_entries: 'hay sello sin eventos'
    };
    return (labels[problem.code] || problem.code) + (problem.seq ? ' (evento ' + problem.seq + ')' : '');
  }

  async function verifyAuditIntegrity() {
    var button = $('integrity-verify-btn');
    var result = $('integrity-result');
    button.disabled = true;
    setError('integrity-error', '');
    result.hidden = true;
    try {
      var data = await RC.api.get('/api/admin/integrity');
      result.classList.toggle('is-error', !data.ok);
      if (data.ok) {
        result.textContent = 'Bitácora íntegra. ' + data.entries + (data.entries === 1 ? ' evento' : ' eventos') +
          '. Sello actual: ' + (data.head && data.head.hash ? data.head.hash : '—');
      } else {
        var details = (data.problems || []).map(integrityProblemText).join(', ');
        result.textContent = 'Se detectaron alteraciones en la bitácora: ' + data.totalProblems +
          (data.totalProblems === 1 ? ' problema' : ' problemas') + '. ' + details;
      }
      result.hidden = false;
    } catch (error) {
      if (handleAuth(error)) return;
      setError('integrity-error', error.message || 'No se pudo verificar la integridad');
    } finally {
      button.disabled = false;
    }
  }

  async function verifyReportIntegrity(event) {
    event.preventDefault();
    var button = $('report-integrity-submit');
    setError('report-integrity-error', '');
    $('report-integrity-result').hidden = true;
    var employeeId = $('report-integrity-employee').value;
    var week = $('report-integrity-week').value;
    var hash = $('report-integrity-hash').value.trim().toLowerCase();
    if (!employeeId) return setError('report-integrity-error', 'Selecciona un empleado');
    if (!week) return setError('report-integrity-error', 'Indica el lunes de la semana');
    if (!/^[0-9a-f]{64}$/.test(hash)) {
      return setError('report-integrity-error', 'El hash debe tener 64 caracteres hexadecimales');
    }
    button.disabled = true;
    try {
      var data = await RC.api.post('/api/admin/integrity/report', {
        employeeId: Number(employeeId),
        week: week,
        hash: hash
      });
      var result = $('report-integrity-result');
      result.classList.toggle('is-error', !data.matches);
      if (data.matches) {
        result.textContent = 'El hash coincide con el reporte actual de ' + data.employee.code + ' · ' +
          data.employee.name + ' para la semana del ' + data.weekStart + '.';
      } else {
        result.textContent = 'El hash no coincide con el reporte actual; los datos cambiaron después de la exportación. Hash actual: ' + data.hash;
      }
      result.hidden = false;
    } catch (error) {
      if (handleAuth(error)) return;
      setError('report-integrity-error', error.message || 'No se pudo verificar el reporte');
    } finally {
      button.disabled = false;
    }
  }

  /* ---------- password ---------- */

  function openPasswordDialog() {
    $('pw-current').value = '';
    $('pw-new').value = '';
    $('pw-confirm').value = '';
    setError('pw-error', '');
    openDialog('password-dialog');
    $('pw-current').focus();
  }

  async function savePassword(event) {
    event.preventDefault();
    var current = $('pw-current').value;
    var next = $('pw-new').value;
    var confirm = $('pw-confirm').value;
    if (!current) return setError('pw-error', 'Escribe la contraseña actual');
    if (next.length < 10) return setError('pw-error', 'La nueva contraseña debe tener al menos 10 caracteres');
    if (next !== confirm) return setError('pw-error', 'Las contraseñas nuevas no coinciden');
    var saveButton = $('pw-save');
    saveButton.disabled = true;
    setError('pw-error', '');
    try {
      await RC.api.post('/api/admin/password', { currentPassword: current, newPassword: next });
      closeDialog('password-dialog');
      RC.toast('Contraseña actualizada');
    } catch (error) {
      if (handleAuth(error)) return;
      setError('pw-error', error.message || 'No se pudo cambiar la contraseña');
    } finally {
      saveButton.disabled = false;
    }
  }

  /* ---------- init ---------- */

  function bindEvents() {
    $('logout-btn').addEventListener('click', function () { RC.logout(); });
    $('password-btn').addEventListener('click', openPasswordDialog);

    document.querySelectorAll('.nav-item').forEach(function (button) {
      button.addEventListener('click', function () { showView(button.dataset.view); });
    });

    $('prev-week').addEventListener('click', function () {
      loadWeek(RC.time.addDaysKey(state.weekStart || state.currentWeekStart, -7));
    });
    $('next-week').addEventListener('click', function () {
      var next = RC.time.addDaysKey(state.weekStart || state.currentWeekStart, 7);
      if (next <= state.currentWeekStart) loadWeek(next);
    });
    $('employee-filter').addEventListener('change', function () {
      state.filter = $('employee-filter').value;
      renderWeek();
    });

    document.querySelectorAll('[data-tab]').forEach(function (button) {
      button.addEventListener('click', function () {
        state.tab = button.dataset.tab === 'punches' ? 'punches' : 'pairs';
        renderRecords();
      });
    });

    $('records-table').addEventListener('click', function (event) {
      var regularizeButton = event.target.closest('[data-regularize]');
      if (regularizeButton && state.weekData) {
        var toRegularize = state.weekData.punches.find(function (p) { return String(p.id) === String(regularizeButton.dataset.regularize); });
        if (toRegularize) openRegularizeDialog(toRegularize);
        return;
      }
      var button = event.target.closest('[data-void]');
      if (!button || !state.weekData) return;
      var punch = state.weekData.punches.find(function (p) { return String(p.id) === String(button.dataset.void); });
      if (punch) openVoidDialog(punch);
    });

    $('add-punch-btn').addEventListener('click', openPunchDialog);
    $('punch-form').addEventListener('submit', saveManualPunch);
    $('manual-alternative').addEventListener('change', toggleManualAlternativeFields);
    $('void-form').addEventListener('submit', saveVoid);
    $('regularize-form').addEventListener('submit', saveRegularize);
    $('regularize-dialog').addEventListener('close', function () {
      state.regularizePunchId = null;
    });

    $('add-employee-btn').addEventListener('click', function () { openEmployeeDialog(null); });
    $('employee-form').addEventListener('submit', saveEmployee);
    $('employees-table').addEventListener('click', function (event) {
      var revokeButton = event.target.closest('[data-revoke-links]');
      if (revokeButton) {
        var toRevoke = state.employees.find(function (e) { return String(e.id) === String(revokeButton.dataset.revokeLinks); });
        if (toRevoke) openRevokeLinksDialog(toRevoke);
        return;
      }
      var button = event.target.closest('[data-edit-employee]');
      if (!button) return;
      var employee = state.employees.find(function (e) { return String(e.id) === String(button.dataset.editEmployee); });
      if (employee) openEmployeeDialog(employee);
    });

    $('add-site-btn').addEventListener('click', function () { openSiteDialog(null); });
    $('site-form').addEventListener('submit', saveSite);
    $('site-use-geo').addEventListener('click', useDeviceLocation);
    $('site-lat').addEventListener('change', function () { syncSiteMapFromForm(true); });
    $('site-lon').addEventListener('change', function () { syncSiteMapFromForm(true); });
    $('require-location').addEventListener('change', toggleRequireLocation);
    $('channel-options').addEventListener('click', function (event) {
      var button = event.target.closest('[data-channel]');
      if (!button || state.channelBusy) return;
      toggleChannel(button.dataset.channel, button.dataset.enabled === 'true');
    });
    $('broadcast-form').addEventListener('submit', openBroadcastConfirm);
    $('broadcast-message').addEventListener('input', updateBroadcastCount);
    $('broadcast-emojis').addEventListener('mousedown', function (event) {
      if (event.target.closest('[data-emoji]')) event.preventDefault();
    });
    $('broadcast-emojis').addEventListener('click', function (event) {
      var button = event.target.closest('[data-emoji]');
      if (button) insertBroadcastEmoji(button.dataset.emoji);
    });
    $('broadcast-image-btn').addEventListener('click', function () { $('broadcast-image').click(); });
    $('broadcast-image').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      event.target.value = '';
      if (file) setBroadcastImage(file);
    });
    $('broadcast-image-remove').addEventListener('click', function () {
      clearBroadcastImage();
      setError('broadcast-error', '');
    });
    $('broadcast-confirm-send').addEventListener('click', sendTelegramBroadcast);
    $('broadcast-confirm-dialog').addEventListener('close', function () {
      state.broadcastDraft = '';
      setError('broadcast-confirm-error', '');
      $('broadcast-confirm-image').hidden = true;
      $('broadcast-confirm-image').removeAttribute('src');
    });
    $('sites-table').addEventListener('click', function (event) {
      var button = event.target.closest('[data-edit-site]');
      if (!button) return;
      var site = state.sites.find(function (s) { return String(s.id) === String(button.dataset.editSite); });
      if (site) openSiteDialog(site);
    });

    $('refresh-audit-btn').addEventListener('click', loadAudit);
    $('integrity-verify-btn').addEventListener('click', verifyAuditIntegrity);
    $('report-integrity-form').addEventListener('submit', verifyReportIntegrity);
    $('password-form').addEventListener('submit', savePassword);
    $('revoke-links-confirm').addEventListener('click', revokeLinks);
    $('revoke-links-dialog').addEventListener('close', function () {
      state.revokeLinksEmployee = null;
    });

    document.querySelectorAll('dialog [data-close]').forEach(function (button) {
      button.addEventListener('click', function () {
        var dialog = button.closest('dialog');
        if (dialog && dialog.open) dialog.close();
      });
    });
  }

  function monogramOf(value) {
    var text = String(value || '').trim();
    if (!text) return '—';
    var words = text.split(/\s+/);
    if (words.length > 1) return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
    return text.charAt(0).toUpperCase();
  }

  function renderAdminBrand(company) {
    RC.applyCompanyBrand(company);
    var wrap = $('admin-company-brand');
    var image = $('admin-company-logo');
    var monogram = $('admin-company-monogram');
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
    if (!session.admin) {
      window.location.href = session.employee ? '/app.html' : '/';
      return;
    }
    state.tz = session.tz;
    state.offset = session.now - Date.now();
    $('admin-username').textContent = session.admin.username;
    renderAdminBrand(session.company || {});
    try {
      var sync = await RC.syncTime();
      state.tz = sync.tz;
      state.offset = sync.offset;
    } catch (error) {
      /* se usa la hora de la sesión */
    }
    state.currentWeekStart = RC.time.weekStartOfKey(todayKey());
    state.weekStart = state.currentWeekStart;

    bindEvents();
    await loadWeek(state.weekStart);
    $('app-root').hidden = false;
    showView('asistencia');
    RC.registerServiceWorker();
  }

  init();
})();

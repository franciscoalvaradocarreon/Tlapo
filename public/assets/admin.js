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
    attendanceSection: 'semana',
    attendanceNavOpen: true,
    communicationsSection: 'enviar',
    communicationsNavOpen: false,
    complianceNavOpen: false,
    complianceSection: 'lineamientos',
    formalExportEmployee: '',
    guidelinesData: null,
    manualLoaded: false,
    manualLoading: false,
    tab: 'pairs',
    employees: [],
    employeesLoaded: false,
    sites: [],
    sitesLoaded: false,
    requireLocation: false,
    workdayConfig: null,
    incidentTypes: null,
    shifts: [],
    shiftRotations: [],
    channels: null,
    channelBusy: false,
    telegramAudience: null,
    broadcastDraft: '',
    broadcastImage: null,
    broadcastBusy: false,
    broadcastGroupId: '',
    employeeGroups: [],
    groupMemberDraft: [],
    groupAvailableSelection: [],
    groupSelectedSelection: [],
    groupSearch: '',
    groupSelectedSearch: '',
    groupTransferMessage: '',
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
    'export.formal': 'Expediente formal exportado',
    'admin.password_changed': 'Contraseña actualizada',
    'admin.password_reset_requested': 'Enlace de recuperación solicitado',
    'admin.password_reset': 'Contraseña restablecida por correo',
    'site.created': 'Ubicación creada',
    'site.updated': 'Ubicación actualizada',
    'settings.updated': 'Preferencia actualizada',
    'workday.policy.updated': 'Jornada actualizada',
    'break.created': 'Descanso agregado',
    'break.deleted': 'Descanso eliminado',
    'incident.created': 'Incidencia agregada',
    'incident.deleted': 'Incidencia eliminada',
    'shift.created': 'Turno creado',
    'shift.updated': 'Turno actualizado',
    'shift.deleted': 'Turno eliminado',
    'shift.rotation.created': 'Rotación de turnos asignada',
    'shift.rotation.updated': 'Rotación de turnos actualizada',
    'shift.rotation.deleted': 'Rotación de turnos eliminada',
    'channel.updated': 'Canal de mensajería actualizado',
    'telegram.broadcast': 'Comunicado enviado por Telegram',
    'employee_group.created': 'Grupo de empleados creado',
    'employee_group.updated': 'Grupo de empleados actualizado',
    'employee_group.deleted': 'Grupo de empleados eliminado',
    'guideline.version.created': 'Borrador de lineamientos creado',
    'guideline.version.updated': 'Borrador de lineamientos actualizado',
    'guideline.version.deleted': 'Borrador de lineamientos eliminado',
    'guideline.version.published': 'Lineamientos publicados',
    'guideline.accepted': 'Lineamientos aceptados',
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

  function filteredBreaks() {
    if (!state.weekData) return [];
    return (state.weekData.breaks || []).filter(function (item) {
      return state.filter === 'all' || String(item.employeeId) === String(state.filter);
    });
  }

  function filteredIncidents() {
    if (!state.weekData) return [];
    return (state.weekData.incidents || []).filter(function (item) {
      return state.filter === 'all' || String(item.employeeId) === String(state.filter);
    });
  }

  function breakKindLabel(kind) {
    return { break: 'Pausa', meal: 'Comida', rest: 'Descanso' }[kind] || kind || '';
  }

  function incidentRangeLabel(item) {
    var start = RC.time.keyLabel(item.dateKey);
    var end = item.endDateKey && item.endDateKey !== item.dateKey ? RC.time.keyLabel(item.endDateKey) : '';
    return start + (end ? ' → ' + end : '');
  }

  function scopeName() {
    if (state.filter === 'all') return 'Equipo completo';
    var report = state.weekData ? state.weekData.employees.find(function (r) {
      return String(r.employee.id) === String(state.filter);
    }) : null;
    return report ? report.employee.name : 'Empleado';
  }

  /* ---------- views ---------- */

  var ATTENDANCE_SECTIONS = {
    semana: { title: 'Asistencia', sub: 'Semana del equipo, marcas y reportes' },
    descansos: { title: 'Descansos', sub: 'Comidas, pausas y descansos que se restan del tiempo trabajado' },
    incidencias: { title: 'Incidencias', sub: 'Vacaciones, incapacidades, permisos y justificantes por rango de fechas' },
    jornada: { title: 'Jornada', sub: 'Horas ordinarias, extraordinarias, avisos y horario de referencia' },
    turnos: { title: 'Turnos', sub: 'Catálogo de turnos y rotación mensual por empleado' }
  };

  function normalizeAttendanceSection(section) {
    return Object.prototype.hasOwnProperty.call(ATTENDANCE_SECTIONS, section) ? section : 'semana';
  }

  function updateAttendanceNav() {
    var onAsistencia = state.view === 'asistencia';
    var toggle = $('nav-asistencia-toggle');
    var sub = $('nav-asistencia-sub');
    if (!toggle || !sub) return;
    sub.hidden = !state.attendanceNavOpen;
    toggle.setAttribute('aria-expanded', state.attendanceNavOpen ? 'true' : 'false');
    toggle.classList.toggle('is-active', onAsistencia);
    document.querySelectorAll('.nav-subitem[data-attendance-section]').forEach(function (button) {
      var active = onAsistencia && button.dataset.attendanceSection === state.attendanceSection;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function renderAttendanceSection() {
    var section = normalizeAttendanceSection(state.attendanceSection);
    state.attendanceSection = section;
    var isSemana = section === 'semana';
    var isDescansos = section === 'descansos';
    var isIncidencias = section === 'incidencias';
    var isJornada = section === 'jornada';
    var isTurnos = section === 'turnos';
    var isSettings = isJornada || isTurnos;
    var meta = ATTENDANCE_SECTIONS[section];
    $('asistencia-title').textContent = meta.title;
    $('asistencia-sub').textContent = meta.sub;
    $('asistencia-toolbar').hidden = isSettings;
    $('asistencia-stats').hidden = !isSemana;
    $('asistencia-chart').hidden = !isSemana;
    $('asistencia-records').hidden = isSettings;
    $('asistencia-jornada').hidden = !isJornada;
    $('asistencia-turnos').hidden = !isTurnos;
    $('records-title').textContent = isDescansos ? 'Descansos' : isIncidencias ? 'Incidencias' : 'Checados';
    $('records-tabs').hidden = !isSemana;
    $('add-punch-btn').hidden = !isSemana;
    $('add-break-btn').hidden = !isDescansos;
    $('add-break-btn').classList.toggle('btn-primary', isDescansos);
    $('add-incident-btn').hidden = !isIncidencias;
    $('add-incident-btn').classList.toggle('btn-primary', isIncidencias);
    $('export-punches').hidden = !isSemana;
    $('export-summary').hidden = !isSemana;
    $('export-breaks').hidden = !isDescansos;
    $('export-incidents').hidden = !isIncidencias;
    if (!isSettings) {
      renderRecords();
      updateExportLinks();
    }
    updateAttendanceNav();
  }

  function showAttendanceSection(section) {
    var next = normalizeAttendanceSection(section);
    state.attendanceSection = next;
    if (next === 'descansos') state.tab = 'breaks';
    else if (next === 'incidencias') state.tab = 'incidents';
    else if (state.tab !== 'pairs' && state.tab !== 'punches') state.tab = 'pairs';
    state.attendanceNavOpen = true;
    if (state.view !== 'asistencia') {
      showView('asistencia');
    } else {
      renderAttendanceSection();
      if (next === 'jornada') loadWorkdayPanel();
      else if (next === 'turnos') loadShiftsPanel();
    }
  }

  function toggleAttendanceNav() {
    if (state.view !== 'asistencia') {
      state.attendanceNavOpen = true;
      showAttendanceSection(state.attendanceSection || 'semana');
      return;
    }
    state.attendanceNavOpen = !state.attendanceNavOpen;
    updateAttendanceNav();
  }

  var COMMUNICATIONS_SECTIONS = {
    enviar: { title: 'Comunicados', sub: 'Envía un mensaje por Telegram al equipo o a un grupo' },
    grupos: { title: 'Grupos de empleados', sub: 'Organiza a las personas para enviar comunicados a un grupo' }
  };

  function normalizeCommunicationsSection(section) {
    return Object.prototype.hasOwnProperty.call(COMMUNICATIONS_SECTIONS, section) ? section : 'enviar';
  }

  function updateCommunicationsNav() {
    var onComunicados = state.view === 'comunicados';
    var toggle = $('nav-comunicados-toggle');
    var sub = $('nav-comunicados-sub');
    if (!toggle || !sub) return;
    sub.hidden = !state.communicationsNavOpen;
    toggle.setAttribute('aria-expanded', state.communicationsNavOpen ? 'true' : 'false');
    toggle.classList.toggle('is-active', onComunicados);
    document.querySelectorAll('.nav-subitem[data-communications-section]').forEach(function (button) {
      var active = onComunicados && button.dataset.communicationsSection === state.communicationsSection;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
  }

  function renderCommunicationsSection() {
    var section = normalizeCommunicationsSection(state.communicationsSection);
    state.communicationsSection = section;
    var isEnviar = section === 'enviar';
    $('comunicados-title').textContent = COMMUNICATIONS_SECTIONS[section].title;
    $('comunicados-sub').textContent = COMMUNICATIONS_SECTIONS[section].sub;
    $('comunicados-send-panel').hidden = !isEnviar;
    $('comunicados-groups-panel').hidden = isEnviar;
    $('add-group-btn').hidden = isEnviar;
    updateCommunicationsNav();
  }

  function showCommunicationsSection(section) {
    var next = normalizeCommunicationsSection(section);
    state.communicationsSection = next;
    state.communicationsNavOpen = true;
    if (state.view !== 'comunicados') {
      showView('comunicados');
    } else {
      renderCommunicationsSection();
      if (next === 'enviar') loadTelegramAudience();
      else loadEmployeeGroups();
    }
  }

  function toggleCommunicationsNav() {
    if (state.view !== 'comunicados') {
      state.communicationsNavOpen = true;
      showCommunicationsSection(state.communicationsSection || 'enviar');
      return;
    }
    state.communicationsNavOpen = !state.communicationsNavOpen;
    updateCommunicationsNav();
  }

  var COMPLIANCE_SECTIONS = {
    lineamientos: { title: 'Lineamientos internos', sub: 'Versión vigente, aprobación y acuses del personal' },
    expedientes: { title: 'Expedientes formales', sub: 'Descarga por empleado y periodo en PDF, JSON o CSV' }
  };

  function normalizeComplianceSection(section) {
    return Object.prototype.hasOwnProperty.call(COMPLIANCE_SECTIONS, section) ? section : 'lineamientos';
  }

  function updateComplianceNav() {
    var onCompliance = state.view === 'cumplimiento';
    var toggle = $('nav-compliance-toggle');
    var sub = $('nav-compliance-sub');
    if (!toggle || !sub) return;
    sub.hidden = !state.complianceNavOpen;
    toggle.setAttribute('aria-expanded', state.complianceNavOpen ? 'true' : 'false');
    toggle.classList.toggle('is-active', onCompliance);
    document.querySelectorAll('[data-compliance-section]').forEach(function (item) {
      var active = onCompliance && item.dataset.complianceSection === state.complianceSection;
      item.classList.toggle('is-active', active);
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
  }

  function renderComplianceSection() {
    var section = normalizeComplianceSection(state.complianceSection);
    state.complianceSection = section;
    $('cumplimiento-title').textContent = COMPLIANCE_SECTIONS[section].title;
    $('cumplimiento-sub').textContent = COMPLIANCE_SECTIONS[section].sub;
    $('compliance-lineamientos-panel').hidden = section !== 'lineamientos';
    $('compliance-expedientes-panel').hidden = section !== 'expedientes';
    $('add-guideline-btn').hidden = section !== 'lineamientos';
    updateComplianceNav();
  }

  function showComplianceSection(section) {
    state.complianceSection = normalizeComplianceSection(section);
    state.complianceNavOpen = true;
    if (state.view !== 'cumplimiento') {
      showView('cumplimiento');
      return;
    }
    renderComplianceSection();
    if (state.complianceSection === 'expedientes') prepareFormalExportControls();
    else loadGuidelinesAdmin();
  }

  function toggleComplianceNav() {
    if (state.view !== 'cumplimiento') {
      state.complianceNavOpen = true;
      showView('cumplimiento');
      return;
    }
    state.complianceNavOpen = !state.complianceNavOpen;
    updateComplianceNav();
  }

  function showView(view) {
    var valid = ['asistencia', 'empleados', 'ubicaciones', 'canales', 'comunicados', 'cumplimiento', 'bitacora'];
    var target = valid.indexOf(view) >= 0 ? view : 'asistencia';
    state.view = target;
    document.querySelectorAll('.view').forEach(function (el) {
      el.hidden = el.dataset.view !== target;
    });
    document.querySelectorAll('.nav-item[data-view]').forEach(function (button) {
      var active = button.dataset.view === target;
      button.classList.toggle('is-active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    if (target === 'asistencia') {
      state.attendanceNavOpen = true;
      renderAttendanceSection();
      if (state.attendanceSection === 'jornada') loadWorkdayPanel();
      else if (state.attendanceSection === 'turnos') loadShiftsPanel();
    } else {
      state.attendanceNavOpen = false;
      updateAttendanceNav();
    }
    if (target === 'comunicados') {
      state.communicationsNavOpen = true;
      renderCommunicationsSection();
    } else {
      state.communicationsNavOpen = false;
      updateCommunicationsNav();
    }
    if (target === 'cumplimiento') {
      state.complianceNavOpen = true;
      renderComplianceSection();
    } else {
      state.complianceNavOpen = false;
      updateComplianceNav();
    }
    if (target === 'empleados') {
      loadEmployees();
      if (!state.sitesLoaded) loadSites();
    }
    else if (target === 'ubicaciones') loadSites();
    else if (target === 'canales') loadChannels();
    else if (target === 'comunicados') loadCommunicationsData();
    else if (target === 'cumplimiento') {
      if (state.complianceSection === 'expedientes') prepareFormalExportControls();
      else loadGuidelinesAdmin();
    }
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
    var ordinaryMs = 0;
    var overtimeMs = 0;
    var breakMs = 0;
    var openCount = 0;
    var withData = 0;
    var accepted = 0;
    reports.forEach(function (report) {
      report.pairs.forEach(function (pair) {
        if (!pair.open) totalMs += pair.totalMs;
      });
      if (report.summary) {
        ordinaryMs += report.summary.ordinaryMs;
        overtimeMs += report.summary.overtimeMs;
        breakMs += report.summary.breakMs;
      }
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
    $('stat-total-caption').textContent = ordinaryMs || overtimeMs || breakMs
      ? RC.time.formatHours(ordinaryMs) + ' ordinarias · ' + RC.time.formatHours(overtimeMs) +
        ' extra · ' + RC.time.formatHours(breakMs) + ' descanso'
      : 'Solo jornadas cerradas';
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
    var breaks = filteredBreaks();
    var incidents = filteredIncidents();
    var tabButtons = document.querySelectorAll('[data-tab]');
    tabButtons.forEach(function (button) {
      var active = button.dataset.tab === state.tab;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (state.tab === 'breaks') {
      $('records-sub').textContent = 'Descansos y comidas que se restan del tiempo trabajado';
      if (!breaks.length) {
        wrap.innerHTML = '<p class="empty">No hay descansos en esta semana</p>';
        return;
      }
      wrap.innerHTML = '<table class="data-table">' +
        '<thead><tr>' +
          '<th scope="col">Día</th><th scope="col">Empleado</th><th scope="col">Inicio</th><th scope="col">Fin</th>' +
          '<th scope="col">Tipo</th><th scope="col" class="num">Duración</th><th scope="col">Nota</th><th scope="col">Acción</th>' +
        '</tr></thead><tbody>' +
        breaks.map(function (item) {
          var endLabel = item.endDateKey && item.endDateKey !== item.dateKey
            ? item.endTime + '<span class="cell-sub">' + escapeHtml(item.endDateKey) + '</span>'
            : item.endTime;
          return '<tr>' +
            '<td class="tbl-date">' + RC.time.keyLabel(item.dateKey) + '</td>' +
            '<td class="tbl-employee">' + escapeHtml(item.employeeName) +
              '<span class="cell-sub">' + escapeHtml(item.employeeCode) + '</span></td>' +
            '<td class="tbl-time">' + escapeHtml(item.startTime) + '</td>' +
            '<td class="tbl-time">' + endLabel + '</td>' +
            '<td>' + escapeHtml(breakKindLabel(item.kind)) + '</td>' +
            '<td class="num">' + item.minutes + ' min</td>' +
            '<td>' + (item.note ? escapeHtml(item.note) : '<span class="muted">—</span>') + '</td>' +
            '<td><button class="row-action" type="button" data-remove-break="' + item.id + '">Quitar</button></td>' +
            '</tr>';
        }).join('') +
        '</tbody></table>';
      return;
    }

    if (state.tab === 'incidents') {
      $('records-sub').textContent = 'Incidencias y justificantes de la semana';
      if (!incidents.length) {
        wrap.innerHTML = '<p class="empty">No hay incidencias en esta semana</p>';
        return;
      }
      wrap.innerHTML = '<table class="data-table">' +
        '<thead><tr>' +
          '<th scope="col">Fechas</th><th scope="col">Empleado</th><th scope="col">Tipo</th><th scope="col">Motivo</th>' +
          '<th scope="col">Evidencia</th><th scope="col">Registró</th><th scope="col">Acción</th>' +
        '</tr></thead><tbody>' +
        incidents.map(function (item) {
          return '<tr>' +
            '<td class="tbl-date">' + incidentRangeLabel(item) + '</td>' +
            '<td class="tbl-employee">' + escapeHtml(item.employeeName) +
              '<span class="cell-sub">' + escapeHtml(item.employeeCode) + '</span></td>' +
            '<td><span class="status pending">' + escapeHtml(item.typeName) + '</span></td>' +
            '<td>' + escapeHtml(item.reason) + '</td>' +
            '<td>' + escapeHtml(item.evidence) + '</td>' +
            '<td>' + escapeHtml(item.createdByUsername || '—') +
              (item.createdAt ? '<span class="cell-sub">' + escapeHtml(RC.time.dateTimeLabel(item.createdAt, state.tz)) + '</span>' : '') + '</td>' +
            '<td><button class="row-action" type="button" data-remove-incident="' + item.id + '">Quitar</button></td>' +
            '</tr>';
        }).join('') +
        '</tbody></table>';
      return;
    }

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
          ? escapeHtml(pair.shiftName) + '<span class="cell-sub">' +
            escapeHtml(pair.shiftStartTime + '–' + pair.shiftEndTime) + '</span>'
          : '<span class="muted">—</span>';
        return '<tr>' +
          '<td class="tbl-date">' + RC.time.keyLabel(pair.dateKey) + '</td>' +
          '<td>' + shiftLabel + '</td>' +
          '<td class="tbl-employee">' + escapeHtml(row.report.employee.name) +
            '<span class="cell-sub">' + escapeHtml(row.report.employee.code) + '</span></td>' +
          '<td class="tbl-time">' + inTimeHtml + '</td>' +
          '<td class="' + (pair.open ? 'tbl-time status open' : 'tbl-time') + '">' + outTimeHtml + '</td>' +
          '<td class="num tbl-hours">' + (pair.open ? '—' : RC.time.formatHours(pair.totalMs)) + '</td>' +
          '<td class="num">' + breakLabel + '</td>' +
          '<td class="num">' + ordinaryLabel + '</td>' +
          '<td class="num">' + overtimeLabel + '</td>' +
          '<td><span class="loc ' + locClass + '">' + escapeHtml(locText) + '</span></td>' +
          '<td><span class="status ' + row.accState.cls + '"' + accTitle + '>' + row.accState.label + '</span></td>' +
          '</tr>';
      }).join('');
      var advisories = [];
      reports.forEach(function (report) {
        (report.warnings || []).forEach(function (warning) {
          advisories.push(report.employee.name + ': ' + warning.message);
        });
      });
      var advisoryHtml = advisories.length
        ? '<div class="notice report-advisories"><strong>Advertencias de jornada</strong><ul>' +
          advisories.map(function (text) { return '<li>' + escapeHtml(text) + '</li>'; }).join('') +
          '</ul></div>'
        : '';
      wrap.innerHTML = '<table class="data-table">' +
        '<thead><tr>' +
          '<th scope="col">Día</th>' +
          '<th scope="col">Turno</th>' +
          '<th scope="col">Empleado</th>' +
          '<th scope="col">Entrada</th>' +
          '<th scope="col">Salida</th>' +
          '<th scope="col" class="num">Horas</th>' +
          '<th scope="col" class="num">Descanso</th>' +
          '<th scope="col" class="num">Ordinarias</th>' +
          '<th scope="col" class="num">Extra</th>' +
          '<th scope="col">Ubicación</th>' +
          '<th scope="col">Aceptación</th>' +
        '</tr></thead><tbody>' + body + '</tbody></table>' + advisoryHtml;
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
    $('export-breaks').href = base + 'breaks' + employee;
    $('export-incidents').href = base + 'incidents' + employee;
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
        '<td>' + (emp.role ? escapeHtml(emp.role) : '<span class="muted">—</span>') +
          (emp.siteName ? '<span class="cell-sub">' + escapeHtml(emp.siteName) + '</span>' : '') + '</td>' +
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

  function renderEmployeeSiteOptions(selectedId) {
    var select = $('emp-site');
    var options = ['<option value="">Sin centro asignado</option>'];
    (state.sites || []).forEach(function (site) {
      options.push('<option value="' + site.id + '">' + escapeHtml(site.name) +
        (site.active ? '' : ' (inactivo)') + '</option>');
    });
    select.innerHTML = options.join('');
    select.value = selectedId ? String(selectedId) : '';
  }

  async function openEmployeeDialog(employee) {
    if (!state.sitesLoaded) await loadSites();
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
    renderEmployeeSiteOptions(editing ? (employee.siteId || '') : '');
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

    var payload = {
      name: name,
      role: role,
      phone: phone,
      siteId: $('emp-site').value ? Number($('emp-site').value) : null
    };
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
      state.sitesLoaded = true;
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

  /* ---------- employee groups ---------- */

  function renderEmployeeGroups() {
    var wrap = $('groups-table');
    var groups = state.employeeGroups || [];
    if (!groups.length) {
      wrap.innerHTML = '<p class="empty">Aún no hay grupos. Crea el primero para organizar los envíos.</p>';
      return;
    }
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr><th scope="col">Grupo</th><th scope="col" class="num">Integrantes</th>' +
      '<th scope="col" class="num">Activos</th><th scope="col" class="num">Con Telegram</th>' +
      '<th scope="col">Acción</th></tr></thead><tbody>' +
      groups.map(function (group) {
        return '<tr>' +
          '<td class="tbl-employee">' + escapeHtml(group.name) + '</td>' +
          '<td class="num">' + group.memberCount + '</td>' +
          '<td class="num">' + group.activeMemberCount + '</td>' +
          '<td class="num">' + group.telegramRecipients + '</td>' +
          '<td><button class="row-action" type="button" data-edit-group="' + group.id + '">Editar</button> ' +
            '<button class="row-action" type="button" data-remove-group="' + group.id + '">Eliminar</button></td>' +
          '</tr>';
      }).join('') +
      '</tbody></table>';
  }

  function renderBroadcastGroups() {
    var select = $('broadcast-group');
    var groups = state.employeeGroups || [];
    var options = ['<option value="">Todos los empleados activos</option>'];
    groups.forEach(function (group) {
      options.push('<option value="' + group.id + '">' + escapeHtml(group.name) +
        ' (' + group.activeMemberCount + (group.activeMemberCount === 1 ? ' activo' : ' activos') + ')</option>');
    });
    select.innerHTML = options.join('');
    if (state.broadcastGroupId && !groups.some(function (group) {
      return String(group.id) === String(state.broadcastGroupId);
    })) {
      state.broadcastGroupId = '';
    }
    select.value = state.broadcastGroupId || '';
  }

  async function loadEmployeeGroups() {
    try {
      var data = await RC.api.get('/api/admin/employee-groups');
      state.employeeGroups = data.groups || [];
      renderEmployeeGroups();
      renderBroadcastGroups();
      return true;
    } catch (error) {
      if (handleAuth(error)) return false;
      RC.toast(error.message || 'No se pudieron cargar los grupos de empleados', 'error');
      return false;
    }
  }

  async function loadCommunicationsData() {
    await loadEmployeeGroups();
    await loadTelegramAudience();
  }

  function sortGroupEmployees(list) {
    return list.slice().sort(function (a, b) {
      if (!!a.active !== !!b.active) return a.active ? -1 : 1;
      return String(a.name || '').localeCompare(String(b.name || ''), 'es', { sensitivity: 'base' });
    });
  }

  function normalizeGroupSearch(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function groupEmployeeMatches(employee, query) {
    var haystack = normalizeGroupSearch([employee.name, employee.code, employee.role].join(' '));
    return haystack.indexOf(query) >= 0;
  }

  function groupVisibleAvailableIds() {
    var draft = new Set((state.groupMemberDraft || []).map(Number));
    var query = normalizeGroupSearch(state.groupSearch);
    return (state.employees || []).filter(function (employee) {
      var id = Number(employee.id);
      if (draft.has(id)) return false;
      return !query || groupEmployeeMatches(employee, query);
    }).map(function (employee) { return Number(employee.id); });
  }

  function groupVisibleSelectedIds() {
    var draft = new Set((state.groupMemberDraft || []).map(Number));
    var query = normalizeGroupSearch(state.groupSelectedSearch);
    return (state.employees || []).filter(function (employee) {
      var id = Number(employee.id);
      if (!draft.has(id)) return false;
      return !query || groupEmployeeMatches(employee, query);
    }).map(function (employee) { return Number(employee.id); });
  }

  function groupPersonHTML(employee, selected) {
    return '<button class="group-person" type="button" data-group-employee="' + employee.id + '"' +
      ' role="option" aria-selected="' + (selected ? 'true' : 'false') + '" title="Doble clic para mover">' +
      '<span class="group-person-name">' + escapeHtml(employee.name) + '</span>' +
      '<span class="group-person-meta">' + escapeHtml(employee.code) +
        (employee.role ? ' · ' + escapeHtml(employee.role) : '') +
        (employee.active ? '' : ' · inactivo') + '</span>' +
      '</button>';
  }

  function updateGroupTransferActions() {
    var availableSelection = state.groupAvailableSelection || [];
    var selectedSelection = state.groupSelectedSelection || [];
    var visibleAvailable = groupVisibleAvailableIds();
    $('group-add-selected').disabled = !availableSelection.length;
    $('group-remove-selected').disabled = !selectedSelection.length;
    $('group-add-all').disabled = !visibleAvailable.length;
    $('group-remove-all').disabled = !groupVisibleSelectedIds().length;
    $('group-add-all').textContent = normalizeGroupSearch(state.groupSearch) ? 'Pasar visibles →' : 'Pasar todos →';
    $('group-remove-all').textContent = normalizeGroupSearch(state.groupSelectedSearch) ? '← Quitar visibles' : '← Quitar todos';
    var totalSelected = availableSelection.length + selectedSelection.length;
    $('group-transfer-status').textContent = state.groupTransferMessage ||
      (totalSelected ? totalSelected + (totalSelected === 1 ? ' seleccionado' : ' seleccionados') : '');
  }

  function renderGroupTransfer() {
    var draft = new Set((state.groupMemberDraft || []).map(Number));
    var query = normalizeGroupSearch(state.groupSearch);
    var all = sortGroupEmployees(state.employees || []);
    var availableAll = all.filter(function (employee) { return !draft.has(Number(employee.id)); });
    var available = availableAll.filter(function (employee) {
      return !query || groupEmployeeMatches(employee, query);
    });
    var selectedAll = all.filter(function (employee) { return draft.has(Number(employee.id)); });
    var selectedQuery = normalizeGroupSearch(state.groupSelectedSearch);
    var selected = selectedAll.filter(function (employee) {
      return !selectedQuery || groupEmployeeMatches(employee, selectedQuery);
    });
    state.groupAvailableSelection = (state.groupAvailableSelection || []).filter(function (id) {
      return available.some(function (employee) { return Number(employee.id) === Number(id); });
    });
    state.groupSelectedSelection = (state.groupSelectedSelection || []).filter(function (id) {
      return selected.some(function (employee) { return Number(employee.id) === Number(id); });
    });
    var availableHtml = available.length
      ? available.map(function (employee) {
        return groupPersonHTML(employee, state.groupAvailableSelection.indexOf(Number(employee.id)) >= 0);
      }).join('')
      : '<p class="group-list-empty">' + (all.length === 0
        ? 'No hay empleados. Puedes crear el grupo vacío y agregar miembros después.'
        : query
          ? 'Ningún empleado coincide con la búsqueda.'
          : 'Todos los empleados ya están en el grupo.') + '</p>';
    var selectedHtml = selected.length
      ? selected.map(function (employee) {
        return groupPersonHTML(employee, state.groupSelectedSelection.indexOf(Number(employee.id)) >= 0);
      }).join('')
      : '<p class="group-list-empty">' + (all.length === 0
        ? 'No hay empleados registrados.'
        : selectedAll.length === 0
          ? 'El grupo está vacío. Mueve personas desde la caja izquierda.'
          : 'Ningún integrante coincide con la búsqueda.') + '</p>';
    $('group-available').innerHTML = availableHtml;
    $('group-selected').innerHTML = selectedHtml;
    $('group-available-count').textContent = query
      ? available.length + ' de ' + availableAll.length
      : String(availableAll.length);
    $('group-selected-count').textContent = selectedQuery
      ? selected.length + ' de ' + selectedAll.length
      : String(selectedAll.length);
    $('group-members-count').textContent = selectedAll.length +
      (selectedAll.length === 1 ? ' empleado en el grupo' : ' empleados en el grupo');
    updateGroupTransferActions();
  }

  function toggleGroupSelection(side, employeeId) {
    var list = side === 'available' ? state.groupAvailableSelection : state.groupSelectedSelection;
    var id = Number(employeeId);
    var index = list.indexOf(id);
    if (index >= 0) list.splice(index, 1);
    else list.push(id);
    state.groupTransferMessage = '';
    var listElement = $(side === 'available' ? 'group-available' : 'group-selected');
    var button = listElement ? listElement.querySelector('[data-group-employee="' + id + '"]') : null;
    if (button) button.setAttribute('aria-selected', index >= 0 ? 'false' : 'true');
    updateGroupTransferActions();
  }

  function moveGroupEmployees(employeeIds, direction) {
    var draft = new Set((state.groupMemberDraft || []).map(Number));
    var moved = 0;
    (employeeIds || []).forEach(function (rawId) {
      var id = Number(rawId);
      if (direction === 'add') {
        if (!draft.has(id)) {
          draft.add(id);
          moved += 1;
        }
      } else if (draft.has(id)) {
        draft.delete(id);
        moved += 1;
      }
    });
    if (!moved) return;
    state.groupMemberDraft = Array.from(draft);
    state.groupAvailableSelection = [];
    state.groupSelectedSelection = [];
    state.groupTransferMessage = direction === 'add'
      ? 'Se agregaron ' + moved + (moved === 1 ? ' empleado' : ' empleados') + ' al grupo'
      : 'Se quitaron ' + moved + (moved === 1 ? ' empleado' : ' empleados') + ' del grupo';
    renderGroupTransfer();
  }

  function onGroupPersonClick(side, event) {
    var item = event.target.closest('[data-group-employee]');
    if (!item || event.detail > 1) return;
    toggleGroupSelection(side, item.dataset.groupEmployee);
  }

  function onGroupPersonDoubleClick(side, event) {
    var item = event.target.closest('[data-group-employee]');
    if (!item) return;
    moveGroupEmployees([Number(item.dataset.groupEmployee)], side === 'available' ? 'add' : 'remove');
  }

  async function openGroupDialog(group) {
    if (!state.employeesLoaded) await loadEmployees();
    var editing = !!group;
    $('group-dialog-title').textContent = editing ? 'Editar grupo' : 'Nuevo grupo';
    $('group-id').value = editing ? group.id : '';
    $('group-name').value = editing ? group.name : '';
    state.groupMemberDraft = (editing ? (group.memberIds || []) : []).map(Number);
    state.groupAvailableSelection = [];
    state.groupSelectedSelection = [];
    state.groupSearch = '';
    state.groupSelectedSearch = '';
    state.groupTransferMessage = '';
    $('group-search').value = '';
    $('group-selected-search').value = '';
    renderGroupTransfer();
    setError('group-error', '');
    openDialog('group-dialog');
  }

  async function saveEmployeeGroup(event) {
    event.preventDefault();
    var id = $('group-id').value;
    var editing = !!id;
    var name = $('group-name').value.trim();
    if (!name) return setError('group-error', 'Indica el nombre del grupo');
    var employeeIds = (state.groupMemberDraft || []).map(Number).sort(function (a, b) { return a - b; });
    var saveButton = $('group-save');
    saveButton.disabled = true;
    setError('group-error', '');
    try {
      if (editing) await RC.api.patch('/api/admin/employee-groups/' + encodeURIComponent(id), { name: name, employeeIds: employeeIds });
      else await RC.api.post('/api/admin/employee-groups', { name: name, employeeIds: employeeIds });
      closeDialog('group-dialog');
      RC.toast(editing ? 'Grupo actualizado' : 'Grupo creado');
      await loadEmployeeGroups();
      if (state.view === 'comunicados' && state.communicationsSection === 'enviar') await loadTelegramAudience();
    } catch (error) {
      if (handleAuth(error)) return;
      setError('group-error', error.message || 'No se pudo guardar el grupo');
    } finally {
      saveButton.disabled = false;
    }
  }

  async function removeEmployeeGroup(id) {
    var group = (state.employeeGroups || []).find(function (item) { return String(item.id) === String(id); });
    if (!group) return;
    if (!window.confirm('¿Eliminar el grupo "' + group.name + '"? Los empleados no se eliminan; solo el grupo.')) return;
    try {
      await RC.api.del('/api/admin/employee-groups/' + encodeURIComponent(id));
      RC.toast('Grupo eliminado');
      if (String(state.broadcastGroupId) === String(id)) state.broadcastGroupId = '';
      await loadEmployeeGroups();
      if (state.view === 'comunicados' && state.communicationsSection === 'enviar') await loadTelegramAudience();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo eliminar el grupo', 'error');
    }
  }

  /* ---------- Telegram broadcasts ---------- */

  function broadcastChannelIssue(info) {
    var channel = info.channel || {};
    if (!channel.configured) return 'El canal de Telegram no está configurado. Pide a la plataforma de Tlapo que complete las credenciales.';
    if (!channel.enabled) return 'El canal de Telegram está desactivado. Actívalo en Canales para poder enviar comunicados.';
    if (channel.dryRun) return 'El canal de Telegram está en modo de prueba. Desactiva “No enviar mensajes reales” en Canales antes de enviar.';
    if (!info.recipients) return info.group
      ? 'No hay empleados activos con Telegram vinculado en el grupo seleccionado.'
      : 'No hay empleados activos con Telegram vinculado. Pídeles que vinculen su chat desde la app.';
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
    var scope = info.group ? 'del grupo ' + info.group.name : 'del equipo';
    $('broadcast-audience').textContent = info.recipients + ' de ' + info.activeEmployees + ' ' + totalLabel +
      ' ' + scope + ' con Telegram vinculado · ' + origin;
    $('broadcast-submit').disabled = !!issue || state.broadcastBusy;
  }

  async function loadTelegramAudience() {
    $('broadcast-audience').textContent = 'Cargando…';
    $('broadcast-submit').disabled = true;
    state.telegramAudience = null;
    setError('broadcast-error', '');
    try {
      var audienceUrl = '/api/admin/telegram/audience' +
        (state.broadcastGroupId ? '?groupId=' + encodeURIComponent(state.broadcastGroupId) : '');
      state.telegramAudience = await RC.api.get(audienceUrl);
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
      (info.recipients === 1 ? 'empleado activo' : 'empleados activos') +
      (info.group ? ' del grupo ' + info.group.name : ' del equipo') + ' con Telegram vinculado.';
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
      if (state.broadcastGroupId) payload.groupId = Number(state.broadcastGroupId);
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

  /* ---------- workday, breaks and incidents ---------- */

  function fillEmployeePicker(selectId) {
    var select = $(selectId);
    select.innerHTML = state.employees.map(function (emp) {
      return '<option value="' + emp.id + '">' + escapeHtml(emp.name) + ' (' + escapeHtml(emp.code) + ')' +
        (emp.active ? '' : ' · inactivo') + '</option>';
    }).join('');
    if (state.filter !== 'all') select.value = String(state.filter);
    else if (select.options.length) select.selectedIndex = 0;
  }

  function parseWorkdayScopeValue(value) {
    if (value === 'company') return { scope: 'company', id: null };
    var parts = String(value || '').split(':');
    return { scope: parts[0] === 'site' ? 'site' : 'employee', id: parts[1] ? Number(parts[1]) : null };
  }

  function workdayScopeContext(value) {
    var parsed = parseWorkdayScopeValue(value);
    var config = state.workdayConfig || {};
    var defaults = config.defaults || {};
    var companyEffective = config.companyEffective || defaults;
    if (parsed.scope === 'company') {
      return { scope: 'company', id: null, own: config.companyPolicy || null, inherited: defaults };
    }
    if (parsed.scope === 'site') {
      var site = (state.sites || []).find(function (item) { return Number(item.id) === Number(parsed.id); });
      return { scope: 'site', id: parsed.id, own: site && site.workdayPolicy ? site.workdayPolicy : null, inherited: companyEffective };
    }
    var emp = (state.employees || []).find(function (item) { return Number(item.id) === Number(parsed.id); });
    var siteForEmp = emp && emp.siteId
      ? (state.sites || []).find(function (item) { return Number(item.id) === Number(emp.siteId); })
      : null;
    var inherited = siteForEmp && siteForEmp.workdayPolicy ? siteForEmp.workdayPolicy : companyEffective;
    return { scope: 'employee', id: parsed.id, own: emp && emp.workdayPolicy ? emp.workdayPolicy : null, inherited: inherited };
  }

  function fillWorkdayFields(policy) {
    $('workday-daily-hours').value = String(policy.dailyOrdinaryMinutes / 60);
    $('workday-weekly-hours').value = String(policy.weeklyOrdinaryMinutes / 60);
    $('workday-double-hours').value = String(policy.doubleOvertimeWeeklyMinutes / 60);
    $('workday-warning-hours').value = String(policy.dailyOvertimeWarningMinutes / 60);
    for (var day = 1; day <= 7; day += 1) {
      $('workday-day-' + day).checked = (policy.workdays || []).indexOf(day) >= 0;
    }
    $('workday-start').value = policy.startTime || '09:00';
    $('workday-end').value = policy.endTime || '18:00';
  }

  function syncWorkdayScope() {
    var ctx = workdayScopeContext($('workday-scope').value);
    fillWorkdayFields(ctx.own || ctx.inherited);
    var clearButton = $('workday-clear');
    clearButton.hidden = !ctx.own;
    clearButton.textContent = ctx.scope === 'company' ? 'Restablecer jornada predeterminada' : 'Quitar jornada propia';
    var hint = $('workday-scope-hint');
    if (ctx.scope === 'company') {
      hint.textContent = ctx.own ? 'Jornada general de la empresa.' : 'Usando la jornada predeterminada de Tlapo.';
    } else if (ctx.own) {
      hint.textContent = ctx.scope === 'site' ? 'Jornada propia de este centro.' : 'Jornada propia de este empleado.';
    } else {
      hint.textContent = ctx.scope === 'site'
        ? 'Sin jornada propia: hereda la jornada general de la empresa.'
        : 'Sin jornada propia: hereda la de su centro asignado o, si no tiene, la general de la empresa.';
    }
  }

  async function loadWorkdayPanel(preserveScope) {
    if (!state.employeesLoaded) await loadEmployees();
    if (!state.sitesLoaded) await loadSites();
    var previousScope = preserveScope && $('workday-scope').options.length ? $('workday-scope').value : '';
    try {
      state.workdayConfig = await RC.api.get('/api/admin/workday-policy');
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo cargar la jornada', 'error');
      return;
    }
    var select = $('workday-scope');
    var options = ['<option value="company">Empresa (jornada general)</option>'];
    (state.sites || []).forEach(function (site) {
      options.push('<option value="site:' + site.id + '">Centro: ' + escapeHtml(site.name) + '</option>');
    });
    (state.employees || []).forEach(function (emp) {
      options.push('<option value="employee:' + emp.id + '">Empleado: ' + escapeHtml(emp.name) + ' (' + escapeHtml(emp.code) + ')</option>');
    });
    select.innerHTML = options.join('');
    var filterValue = state.filter !== 'all' ? 'employee:' + state.filter : 'company';
    var desired = previousScope || filterValue;
    var hasDesired = Array.prototype.some.call(select.options, function (option) { return option.value === desired; });
    select.value = hasDesired ? desired : 'company';
    setError('workday-error', '');
    syncWorkdayScope();
  }

  function policyFromWorkdayForm() {
    var workdays = [];
    for (var day = 1; day <= 7; day += 1) {
      if ($('workday-day-' + day).checked) workdays.push(day);
    }
    var daily = Number($('workday-daily-hours').value);
    var weekly = Number($('workday-weekly-hours').value);
    var doubleHours = Number($('workday-double-hours').value);
    var warning = Number($('workday-warning-hours').value);
    if (!isFinite(daily) || !isFinite(weekly) || !isFinite(doubleHours) || !isFinite(warning)) {
      return { error: 'Revisa las horas capturadas' };
    }
    if (!workdays.length) return { error: 'Selecciona al menos un día laborable' };
    return {
      policy: {
        dailyOrdinaryMinutes: Math.round(daily * 60),
        weeklyOrdinaryMinutes: Math.round(weekly * 60),
        doubleOvertimeWeeklyMinutes: Math.round(doubleHours * 60),
        dailyOvertimeWarningMinutes: Math.round(warning * 60),
        workdays: workdays,
        startTime: $('workday-start').value,
        endTime: $('workday-end').value
      }
    };
  }

  async function saveWorkday(event) {
    event.preventDefault();
    var parsed = parseWorkdayScopeValue($('workday-scope').value);
    var result = policyFromWorkdayForm();
    if (result.error) return setError('workday-error', result.error);
    var saveButton = $('workday-save');
    saveButton.disabled = true;
    setError('workday-error', '');
    try {
      var payload = { scope: parsed.scope, policy: result.policy };
      if (parsed.scope !== 'company') payload.id = parsed.id;
      await RC.api.patch('/api/admin/workday-policy', payload);
      RC.toast('Jornada actualizada');
      state.workdayConfig = null;
      await Promise.all([
        loadEmployees(),
        loadSites(),
        loadWeek(state.weekStart || state.currentWeekStart)
      ]);
      await loadWorkdayPanel(true);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('workday-error', error.message || 'No se pudo guardar la jornada');
    } finally {
      saveButton.disabled = false;
    }
  }

  async function clearWorkday() {
    var parsed = parseWorkdayScopeValue($('workday-scope').value);
    var ctx = workdayScopeContext($('workday-scope').value);
    if (!ctx.own) return;
    var message = parsed.scope === 'company'
      ? '¿Restablecer la jornada predeterminada de Tlapo?'
      : '¿Quitar la jornada propia de este ámbito y heredar la configuración superior?';
    if (!window.confirm(message)) return;
    var clearButton = $('workday-clear');
    clearButton.disabled = true;
    setError('workday-error', '');
    try {
      var payload = { scope: parsed.scope, policy: null };
      if (parsed.scope !== 'company') payload.id = parsed.id;
      await RC.api.patch('/api/admin/workday-policy', payload);
      RC.toast('Jornada restablecida');
      state.workdayConfig = null;
      await Promise.all([
        loadEmployees(),
        loadSites(),
        loadWeek(state.weekStart || state.currentWeekStart)
      ]);
      await loadWorkdayPanel(true);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('workday-error', error.message || 'No se pudo restablecer la jornada');
    } finally {
      clearButton.disabled = false;
    }
  }

  async function openBreakDialog() {
    if (!state.employeesLoaded) await loadEmployees();
    if (!state.employees.length) {
      RC.toast('Crea un empleado antes de agregar descansos');
      showView('empleados');
      return;
    }
    fillEmployeePicker('break-employee');
    $('break-date').value = todayKey();
    $('break-start').value = RC.time.timeText(nowMs(), state.tz);
    $('break-end').value = RC.time.timeText(nowMs() + 3600000, state.tz);
    $('break-kind').value = 'meal';
    $('break-note').value = '';
    setError('break-error', '');
    openDialog('break-dialog');
  }

  async function saveBreak(event) {
    event.preventDefault();
    var payload = {
      employeeId: Number($('break-employee').value),
      date: $('break-date').value,
      startTime: $('break-start').value,
      endTime: $('break-end').value,
      kind: $('break-kind').value,
      note: $('break-note').value.trim()
    };
    if (!payload.employeeId) return setError('break-error', 'Selecciona un empleado');
    if (!payload.date) return setError('break-error', 'Indica la fecha');
    if (!payload.startTime || !payload.endTime) return setError('break-error', 'Indica la hora de inicio y fin');
    var saveButton = $('break-save');
    saveButton.disabled = true;
    setError('break-error', '');
    try {
      await RC.api.post('/api/admin/breaks', payload);
      closeDialog('break-dialog');
      state.tab = 'breaks';
      RC.toast('Descanso agregado');
      await loadWeek(state.weekStart || state.currentWeekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('break-error', error.message || 'No se pudo agregar el descanso');
    } finally {
      saveButton.disabled = false;
    }
  }

  async function removeBreakRecord(id) {
    if (!window.confirm('¿Quitar este descanso? Las marcas originales no se modifican.')) return;
    try {
      await RC.api.del('/api/admin/breaks/' + encodeURIComponent(id));
      RC.toast('Descanso eliminado');
      await loadWeek(state.weekStart || state.currentWeekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo quitar el descanso', 'error');
    }
  }

  function toggleIncidentTypeField() {
    $('incident-type-name-field').hidden = $('incident-type').value !== '__other__';
  }

  async function openIncidentDialog() {
    if (!state.employeesLoaded) await loadEmployees();
    if (!state.employees.length) {
      RC.toast('Crea un empleado antes de agregar incidencias');
      showView('empleados');
      return;
    }
    try {
      var data = await RC.api.get('/api/admin/incident-types');
      state.incidentTypes = data.types || [];
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar los tipos de incidencia', 'error');
      return;
    }
    fillEmployeePicker('incident-employee');
    var typeSelect = $('incident-type');
    typeSelect.innerHTML = state.incidentTypes.map(function (item) {
      return '<option value="' + item.id + '">' + escapeHtml(item.name) + '</option>';
    }).join('') + '<option value="__other__">Otro tipo…</option>';
    typeSelect.value = state.incidentTypes.length ? String(state.incidentTypes[0].id) : '__other__';
    $('incident-start-date').value = todayKey();
    $('incident-end-date').value = todayKey();
    $('incident-type-name').value = '';
    $('incident-reason').value = '';
    $('incident-evidence').value = '';
    setError('incident-error', '');
    toggleIncidentTypeField();
    openDialog('incident-dialog');
  }

  function syncIncidentDateRange() {
    var start = $('incident-start-date').value;
    var end = $('incident-end-date').value;
    if (start && (!end || end < start)) $('incident-end-date').value = start;
  }

  async function saveIncident(event) {
    event.preventDefault();
    var typeValue = $('incident-type').value;
    var reason = $('incident-reason').value.trim();
    var evidence = $('incident-evidence').value.trim();
    var startDate = $('incident-start-date').value;
    var endDate = $('incident-end-date').value;
    if (!Number($('incident-employee').value)) return setError('incident-error', 'Selecciona un empleado');
    if (!startDate) return setError('incident-error', 'Indica la fecha de inicio');
    if (!endDate) return setError('incident-error', 'Indica la fecha de fin');
    if (endDate < startDate) return setError('incident-error', 'La fecha de fin no puede ser anterior a la de inicio');
    if (reason.length < 3) return setError('incident-error', 'Indica el motivo de la incidencia');
    if (evidence.length < 3) return setError('incident-error', 'Indica la evidencia de la incidencia');
    var payload = {
      employeeId: Number($('incident-employee').value),
      startDate: startDate,
      endDate: endDate,
      reason: reason,
      evidence: evidence
    };
    if (typeValue === '__other__') {
      var typeName = $('incident-type-name').value.trim();
      if (typeName.length < 2) return setError('incident-error', 'Indica el nombre del nuevo tipo');
      payload.typeName = typeName;
    } else {
      payload.typeId = Number(typeValue);
    }
    var saveButton = $('incident-save');
    saveButton.disabled = true;
    setError('incident-error', '');
    try {
      await RC.api.post('/api/admin/incidents', payload);
      closeDialog('incident-dialog');
      state.tab = 'incidents';
      state.incidentTypes = null;
      RC.toast('Incidencia agregada');
      await loadWeek(state.weekStart || state.currentWeekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      setError('incident-error', error.message || 'No se pudo agregar la incidencia');
    } finally {
      saveButton.disabled = false;
    }
  }

  async function removeIncidentRecord(id) {
    if (!window.confirm('¿Quitar esta incidencia? Las marcas originales no se modifican.')) return;
    try {
      await RC.api.del('/api/admin/incidents/' + encodeURIComponent(id));
      RC.toast('Incidencia eliminada');
      await loadWeek(state.weekStart || state.currentWeekStart);
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo quitar la incidencia', 'error');
    }
  }

  /* ---------- shifts and monthly rotation ---------- */

  function shiftDaysLabel(workdays) {
    var labels = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    return (workdays || []).map(function (day) { return labels[day]; }).filter(Boolean).join(' · ');
  }

  function shiftScheduleLabel(shift) {
    return shift.startTime + '–' + shift.endTime + (shift.overnight ? ' (cruza medianoche)' : '');
  }

  function rotationPatternLabel(pattern) {
    return (pattern || []).map(function (item) { return item.name; }).join(' → ');
  }

  function renderShifts() {
    var wrap = $('shifts-table');
    var list = state.shifts || [];
    if (!list.length) {
      wrap.innerHTML = '<p class="empty">Aún no hay turnos. Agrega el primero para poder asignar rotaciones.</p>';
      return;
    }
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr><th scope="col">Turno</th><th scope="col">Horario</th><th scope="col">Días</th>' +
      '<th scope="col" class="num">Horas ord.</th><th scope="col" class="num">Orden</th>' +
      '<th scope="col">Estado</th><th scope="col">Acción</th></tr></thead><tbody>' +
      list.map(function (shift) {
        return '<tr' + (shift.active ? '' : ' class="is-voided"') + '>' +
          '<td class="tbl-employee">' + escapeHtml(shift.name) + '</td>' +
          '<td class="tbl-time">' + escapeHtml(shiftScheduleLabel(shift)) + '</td>' +
          '<td>' + escapeHtml(shiftDaysLabel(shift.workdays)) + '</td>' +
          '<td class="num">' + RC.time.formatHours(shift.dailyOrdinaryMinutes * 60000) + '</td>' +
          '<td class="num">' + shift.sortOrder + '</td>' +
          '<td><span class="status ' + (shift.active ? 'ok' : 'pending') + '">' + (shift.active ? 'Activo' : 'Inactivo') + '</span></td>' +
          '<td><button class="row-action" type="button" data-edit-shift="' + shift.id + '">Editar</button> ' +
            '<button class="row-action" type="button" data-remove-shift="' + shift.id + '">Eliminar</button></td>' +
          '</tr>';
      }).join('') +
      '</tbody></table>';
  }

  function renderShiftRotations() {
    var wrap = $('rotations-table');
    var rotations = state.shiftRotations || [];
    if (!rotations.length) {
      wrap.innerHTML = '<p class="empty">Sin rotaciones asignadas.</p>';
      return;
    }
    wrap.innerHTML = '<table class="data-table">' +
      '<thead><tr><th scope="col">Empleado</th><th scope="col">Vigente desde</th><th scope="col">Ciclo mensual</th>' +
      '<th scope="col">Acción</th></tr></thead><tbody>' +
      rotations.map(function (rotation) {
        return '<tr>' +
          '<td class="tbl-employee">' + escapeHtml(rotation.employeeName) +
            '<span class="cell-sub">' + escapeHtml(rotation.employeeCode) + '</span></td>' +
          '<td class="tbl-time">' + escapeHtml(rotation.effectiveFromMonth.slice(0, 7)) + '</td>' +
          '<td>' + escapeHtml(rotationPatternLabel(rotation.pattern)) + '</td>' +
          '<td><button class="row-action" type="button" data-remove-rotation="' + rotation.id + '">Quitar</button></td>' +
          '</tr>';
      }).join('') +
      '</tbody></table>';
  }

  function activeShiftsInOrder() {
    return (state.shifts || []).filter(function (shift) { return shift.active; }).slice()
      .sort(function (a, b) { return (a.sortOrder - b.sortOrder) || (a.id - b.id); });
  }

  function updateRotationPreview() {
    var active = activeShiftsInOrder();
    var selected = $('rotation-start-shift').value;
    var startIndex = active.findIndex(function (shift) { return String(shift.id) === String(selected); });
    var preview = $('rotation-preview');
    if (!active.length) {
      preview.textContent = 'No hay turnos activos. Agrega uno para asignar una rotación.';
      return;
    }
    if (active.length === 1) {
      preview.textContent = active[0].name + ': con un solo turno activo el ciclo no cambia. Agrega otro turno activo para rotar.';
      return;
    }
    if (startIndex < 0) startIndex = 0;
    var cycle = active.slice(startIndex).concat(active.slice(0, startIndex));
    preview.textContent = 'Ciclo mensual: ' + cycle.map(function (shift) { return shift.name; }).join(' → ') +
      '. Se repite cada ' + cycle.length + ' meses.';
  }

  function updateRotationStartOptions() {
    var active = activeShiftsInOrder();
    var select = $('rotation-start-shift');
    var previous = select.value;
    select.innerHTML = active.map(function (shift) {
      return '<option value="' + shift.id + '">' + escapeHtml(shift.name) + '</option>';
    }).join('');
    if (previous && active.some(function (shift) { return String(shift.id) === previous; })) {
      select.value = previous;
    } else if (active.length) {
      select.selectedIndex = 0;
    }
    updateRotationPreview();
  }

  async function loadShiftData() {
    var data = await RC.api.get('/api/admin/shifts');
    state.shifts = data.shifts || [];
    state.shiftRotations = data.rotations || [];
    renderShifts();
    renderShiftRotations();
    updateRotationStartOptions();
  }

  async function loadShiftsPanel() {
    if (!state.employeesLoaded) await loadEmployees();
    try {
      await loadShiftData();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar los turnos', 'error');
      return;
    }
    fillEmployeePicker('rotation-employee');
    if (!$('rotation-month').value) $('rotation-month').value = todayKey().slice(0, 7);
    setError('rotation-error', '');
  }

  function refreshShiftReport() {
    return loadWeek(state.weekStart || state.currentWeekStart);
  }

  function openShiftDialog(shift) {
    var editing = !!shift;
    $('shift-dialog-title').textContent = editing ? 'Editar turno' : 'Nuevo turno';
    $('shift-id').value = editing ? shift.id : '';
    $('shift-name').value = editing ? shift.name : '';
    var maxOrder = (state.shifts || []).reduce(function (max, item) { return Math.max(max, item.sortOrder || 0); }, 0);
    $('shift-sort-order').value = editing ? String(shift.sortOrder) : String(maxOrder + 1);
    $('shift-start').value = editing ? shift.startTime : '09:00';
    $('shift-end').value = editing ? shift.endTime : '18:00';
    $('shift-daily-hours').value = editing ? String(shift.dailyOrdinaryMinutes / 60) : '8';
    $('shift-active').checked = editing ? !!shift.active : true;
    var workdays = editing ? (shift.workdays || []) : [1, 2, 3, 4, 5, 6];
    for (var day = 1; day <= 7; day += 1) {
      $('shift-day-' + day).checked = workdays.indexOf(day) >= 0;
    }
    setError('shift-error', '');
    openDialog('shift-edit-dialog');
  }

  async function saveShift(event) {
    event.preventDefault();
    var id = $('shift-id').value;
    var editing = !!id;
    var name = $('shift-name').value.trim();
    var startTime = $('shift-start').value;
    var endTime = $('shift-end').value;
    var dailyHours = Number($('shift-daily-hours').value);
    var sortOrder = Number($('shift-sort-order').value);
    var workdays = [];
    for (var day = 1; day <= 7; day += 1) {
      if ($('shift-day-' + day).checked) workdays.push(day);
    }
    if (!name) return setError('shift-error', 'Indica el nombre del turno');
    if (!startTime || !endTime) return setError('shift-error', 'Indica el inicio y el fin del turno');
    if (startTime === endTime) return setError('shift-error', 'El inicio y el fin del turno deben ser distintos');
    if (!isFinite(dailyHours) || dailyHours < 0.25 || dailyHours > 24) return setError('shift-error', 'Las horas ordinarias del turno deben estar entre 0.25 y 24');
    if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) return setError('shift-error', 'El orden debe ser un entero entre 0 y 999');
    if (!workdays.length) return setError('shift-error', 'Selecciona al menos un día laborable del turno');
    var payload = {
      name: name,
      startTime: startTime,
      endTime: endTime,
      workdays: workdays,
      dailyOrdinaryMinutes: Math.round(dailyHours * 60),
      sortOrder: sortOrder,
      active: $('shift-active').checked
    };
    var saveButton = $('shift-save');
    saveButton.disabled = true;
    setError('shift-error', '');
    try {
      if (editing) await RC.api.patch('/api/admin/shifts/' + encodeURIComponent(id), payload);
      else await RC.api.post('/api/admin/shifts', payload);
      closeDialog('shift-edit-dialog');
      RC.toast(editing ? 'Turno actualizado' : 'Turno creado');
      await loadShiftData();
      await refreshShiftReport();
    } catch (error) {
      if (handleAuth(error)) return;
      setError('shift-error', error.message || 'No se pudo guardar el turno');
    } finally {
      saveButton.disabled = false;
    }
  }

  async function removeShift(id) {
    var shift = (state.shifts || []).find(function (item) { return String(item.id) === String(id); });
    if (!shift) return;
    if (!window.confirm('¿Eliminar el turno "' + shift.name + '"? Las rotaciones ya asignadas conservan su copia.')) return;
    try {
      await RC.api.del('/api/admin/shifts/' + encodeURIComponent(id));
      RC.toast('Turno eliminado');
      await loadShiftData();
      await refreshShiftReport();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo eliminar el turno', 'error');
    }
  }

  async function saveRotation(event) {
    event.preventDefault();
    var employeeId = Number($('rotation-employee').value);
    var effectiveFromMonth = $('rotation-month').value;
    var startShiftId = Number($('rotation-start-shift').value);
    if (!employeeId) return setError('rotation-error', 'Selecciona un empleado');
    if (!effectiveFromMonth) return setError('rotation-error', 'Indica el mes de vigencia');
    if (!startShiftId) return setError('rotation-error', 'Selecciona el turno inicial');
    var saveButton = $('rotation-save');
    saveButton.disabled = true;
    setError('rotation-error', '');
    try {
      await RC.api.post('/api/admin/shift-rotations', {
        employeeId: employeeId,
        effectiveFromMonth: effectiveFromMonth,
        startShiftId: startShiftId
      });
      RC.toast('Rotación asignada');
      await loadShiftData();
      await refreshShiftReport();
    } catch (error) {
      if (handleAuth(error)) return;
      setError('rotation-error', error.message || 'No se pudo asignar la rotación');
    } finally {
      saveButton.disabled = false;
    }
  }

  async function removeShiftRotation(id) {
    if (!window.confirm('¿Eliminar esta rotación? Las semanas desde su mes de vigencia se recalcularán sin el turno.')) return;
    try {
      await RC.api.del('/api/admin/shift-rotations/' + encodeURIComponent(id));
      RC.toast('Rotación eliminada');
      await loadShiftData();
      await refreshShiftReport();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo eliminar la rotación', 'error');
    }
  }

  /* ---------- guideline versions ---------- */

  function guidelineStatusLabel(status) {
    return { draft: 'Borrador', published: 'Vigente', retired: 'Histórica' }[status] || status;
  }

  function guidelineEmployeeStatusLabel(status) {
    return { accepted: 'Al día', pending: 'Pendiente', outdated: 'Versión anterior', no_version: 'Sin versión' }[status] || status;
  }

  async function loadGuidelinesAdmin() {
    try {
      state.guidelinesData = await RC.api.get('/api/admin/guidelines');
      renderGuidelinesAdmin();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudieron cargar los lineamientos', 'error');
    }
  }

  function renderGuidelinesAdmin() {
    var data = state.guidelinesData;
    if (!data) return;
    var current = data.current;
    if (current) {
      $('guideline-current-meta').textContent = 'Versión ' + current.versionLabel +
        (current.publishedAt ? ' · vigente desde ' + RC.time.dateTimeLabel(current.publishedAt, state.tz) : '');
      $('guideline-current-content').innerHTML =
        '<p class="field-hint">Aprobó: ' + escapeHtml(current.approvedBy || 'Sin registro') +
        (current.approvalReference ? ' · Referencia: ' + escapeHtml(current.approvalReference) : '') + '</p>' +
        '<div class="guideline-body guideline-scroll" id="guideline-current-body"></div>';
      $('guideline-current-body').textContent = current.body;
    } else {
      $('guideline-current-meta').textContent = 'No hay una versión publicada';
      $('guideline-current-content').innerHTML =
        '<p class="empty">Aún no hay lineamientos publicados. Crea un borrador y publícalo cuando el área laboral lo apruebe.</p>';
    }

    var versions = data.versions || [];
    if (!versions.length) {
      $('guideline-versions-table').innerHTML =
        '<p class="empty">Aún no hay versiones. Crea el primer borrador para comenzar.</p>';
    } else {
      $('guideline-versions-table').innerHTML = '<table class="data-table">' +
        '<thead><tr><th scope="col">Versión</th><th scope="col">Título</th><th scope="col">Estado</th>' +
        '<th scope="col">Publicada</th><th scope="col">Aprobación</th><th scope="col">Acción</th></tr></thead><tbody>' +
        versions.map(function (version) {
          var actions = '<button class="row-action" type="button" data-view-guideline="' + version.id + '">Ver</button>';
          if (version.status === 'draft') {
            actions += ' <button class="row-action" type="button" data-edit-guideline="' + version.id + '">Editar</button>' +
              ' <button class="row-action" type="button" data-publish-guideline="' + version.id + '">Publicar</button>' +
              ' <button class="row-action" type="button" data-remove-guideline="' + version.id + '">Eliminar</button>';
          }
          var approval = version.approvedBy
            ? escapeHtml(version.approvedBy) + (version.approvalReference ? '<span class="cell-sub">' + escapeHtml(version.approvalReference) + '</span>' : '')
            : '—';
          return '<tr>' +
            '<td class="tbl-employee">' + escapeHtml(version.versionLabel) + '</td>' +
            '<td>' + escapeHtml(version.title) + '</td>' +
            '<td>' + guidelineStatusLabel(version.status) + '</td>' +
            '<td>' + (version.publishedAt ? escapeHtml(RC.time.dateTimeLabel(version.publishedAt, state.tz)) : '—') + '</td>' +
            '<td>' + approval + '</td>' +
            '<td>' + actions + '</td>' +
            '</tr>';
        }).join('') + '</tbody></table>';
    }

    var summary = data.summary || {};
    $('guideline-acceptances-sub').textContent = current
      ? summary.accepted + ' de ' + summary.activeEmployees + ' empleados activos al día · ' +
        summary.pending + ' pendientes · ' + summary.outdated + ' con versión anterior'
      : 'Publica una versión para registrar acuses del personal.';
    $('export-guideline-acceptances').hidden = !current;
    var employees = data.employees || [];
    if (!current) {
      $('guideline-acceptances-table').innerHTML = '<p class="empty">No hay una versión vigente.</p>';
    } else if (!employees.length) {
      $('guideline-acceptances-table').innerHTML = '<p class="empty">No hay empleados registrados.</p>';
    } else {
      $('guideline-acceptances-table').innerHTML = '<table class="data-table">' +
        '<thead><tr><th scope="col">Código</th><th scope="col">Empleado</th><th scope="col">Puesto</th>' +
        '<th scope="col">Estado</th><th scope="col">Última versión aceptada</th><th scope="col">Fecha del acuse</th>' +
        '<th scope="col">Hash del texto</th></tr></thead><tbody>' +
        employees.map(function (employee) {
          var last = employee.lastAcceptance;
          return '<tr>' +
            '<td class="mono">' + escapeHtml(employee.code) + '</td>' +
            '<td class="tbl-employee">' + escapeHtml(employee.name) +
              (employee.active ? '' : '<span class="cell-sub">Inactivo</span>') + '</td>' +
            '<td>' + escapeHtml(employee.role || '—') + '</td>' +
            '<td>' + guidelineEmployeeStatusLabel(employee.status) + '</td>' +
            '<td>' + (last ? escapeHtml(last.versionLabel) : '—') + '</td>' +
            '<td>' + (last ? escapeHtml(last.acceptedAt ? RC.time.dateTimeLabel(last.acceptedAt, state.tz) : '') : '—') + '</td>' +
            '<td>' + (last && last.contentHash ? '<span class="mono" title="' + escapeHtml(last.contentHash) + '">' + escapeHtml(last.contentHash.slice(0, 12)) + '…</span>' : '—') + '</td>' +
            '</tr>';
        }).join('') + '</tbody></table>';
    }
  }

  async function prepareFormalExportControls() {
    if (!state.employeesLoaded) await loadEmployees();
    var select = $('formal-export-employee');
    var previous = state.formalExportEmployee || select.value || '';
    var options = ['<option value="">Todos los empleados activos</option>'];
    (state.employees || []).forEach(function (employee) {
      options.push('<option value="' + employee.id + '">' + escapeHtml(employee.name) + ' (' +
        escapeHtml(employee.code) + ')' + (employee.active ? '' : ' · inactivo') + '</option>');
    });
    select.innerHTML = options.join('');
    var exists = previous && (state.employees || []).some(function (employee) {
      return String(employee.id) === String(previous);
    });
    state.formalExportEmployee = exists ? previous : '';
    select.value = state.formalExportEmployee;
    if (!$('formal-export-date').value) $('formal-export-date').value = todayKey();
    updateFormalExportLinks();
  }

  function updateFormalExportLinks() {
    var employeeId = $('formal-export-employee').value;
    var period = $('formal-export-period').value;
    var date = $('formal-export-date').value;
    ['pdf', 'json', 'csv'].forEach(function (format) {
      $('formal-export-' + format).href = '/api/admin/export/formal?format=' + format +
        '&period=' + encodeURIComponent(period) + '&date=' + encodeURIComponent(date) +
        (employeeId ? '&employeeId=' + encodeURIComponent(employeeId) : '');
    });
  }

  function openGuidelineDialog(version) {
    var editing = !!version;
    $('guideline-dialog-title').textContent = editing ? 'Editar borrador' : 'Nuevo borrador';
    $('guideline-id').value = editing ? version.id : '';
    $('guideline-version-label').value = editing ? version.versionLabel : '';
    $('guideline-title').value = editing ? version.title : 'Lineamientos internos de registro electrónico de jornada';
    $('guideline-body').value = editing ? version.body : '';
    setError('guideline-error', '');
    openDialog('guideline-dialog');
  }

  async function saveGuidelineDraft(event) {
    event.preventDefault();
    var id = $('guideline-id').value;
    var editing = !!id;
    var versionLabel = $('guideline-version-label').value.trim();
    var title = $('guideline-title').value.trim();
    var content = $('guideline-body').value.trim();
    if (!versionLabel) return setError('guideline-error', 'Indica la versión de los lineamientos');
    if (!title) return setError('guideline-error', 'Indica el título de los lineamientos');
    if (content.length < 20) return setError('guideline-error', 'Escribe el texto de los lineamientos (mínimo 20 caracteres)');
    var saveButton = $('guideline-save');
    saveButton.disabled = true;
    setError('guideline-error', '');
    try {
      if (editing) await RC.api.patch('/api/admin/guidelines/' + encodeURIComponent(id), { versionLabel: versionLabel, title: title, body: content });
      else await RC.api.post('/api/admin/guidelines', { versionLabel: versionLabel, title: title, body: content });
      closeDialog('guideline-dialog');
      RC.toast(editing ? 'Borrador actualizado' : 'Borrador creado');
      await loadGuidelinesAdmin();
    } catch (error) {
      if (handleAuth(error)) return;
      setError('guideline-error', error.message || 'No se pudo guardar el borrador');
    } finally {
      saveButton.disabled = false;
    }
  }

  function openGuidelinePublishDialog(id) {
    var version = ((state.guidelinesData || {}).versions || []).find(function (item) { return String(item.id) === String(id); });
    if (!version) return;
    $('guideline-publish-id').value = version.id;
    $('guideline-publish-summary').textContent = 'Versión ' + version.versionLabel + ' · ' + version.title;
    $('guideline-approved-by').value = '';
    $('guideline-approval-reference').value = '';
    $('guideline-approval-confirm').checked = false;
    setError('guideline-publish-error', '');
    openDialog('guideline-publish-dialog');
  }

  async function publishGuidelineVersion(event) {
    event.preventDefault();
    var id = $('guideline-publish-id').value;
    var approvedBy = $('guideline-approved-by').value.trim();
    var approvalReference = $('guideline-approval-reference').value.trim();
    if (!approvedBy) return setError('guideline-publish-error', 'Indica quién aprobó los lineamientos');
    if (!approvalReference) return setError('guideline-publish-error', 'Indica la referencia de la aprobación');
    if (!$('guideline-approval-confirm').checked) {
      return setError('guideline-publish-error', 'Confirma que el área laboral revisó y aprobó este texto');
    }
    var publishButton = $('guideline-publish-confirm');
    publishButton.disabled = true;
    setError('guideline-publish-error', '');
    try {
      await RC.api.post('/api/admin/guidelines/' + encodeURIComponent(id) + '/publish', {
        legalApprovalConfirmed: true,
        approvedBy: approvedBy,
        approvalReference: approvalReference
      });
      closeDialog('guideline-publish-dialog');
      RC.toast('Lineamientos publicados');
      await loadGuidelinesAdmin();
    } catch (error) {
      if (handleAuth(error)) return;
      setError('guideline-publish-error', error.message || 'No se pudieron publicar los lineamientos');
    } finally {
      publishButton.disabled = false;
    }
  }

  function viewGuidelineVersion(id) {
    var version = ((state.guidelinesData || {}).versions || []).find(function (item) { return String(item.id) === String(id); });
    if (!version) return;
    $('guideline-view-title').textContent = version.title;
    $('guideline-view-meta').textContent = 'Versión ' + version.versionLabel + ' · ' + guidelineStatusLabel(version.status) +
      (version.approvedBy ? ' · Aprobó: ' + version.approvedBy : '');
    $('guideline-view-body').textContent = version.body;
    openDialog('guideline-view-dialog');
  }

  async function removeGuidelineVersion(id) {
    var version = ((state.guidelinesData || {}).versions || []).find(function (item) { return String(item.id) === String(id); });
    if (!version) return;
    if (!window.confirm('¿Eliminar el borrador de la versión "' + version.versionLabel + '"? Esta acción no se puede deshacer.')) return;
    try {
      await RC.api.del('/api/admin/guidelines/' + encodeURIComponent(id));
      RC.toast('Borrador eliminado');
      await loadGuidelinesAdmin();
    } catch (error) {
      if (handleAuth(error)) return;
      RC.toast(error.message || 'No se pudo eliminar el borrador', 'error');
    }
  }

  async function openManual() {
    openDialog('manual-dialog');
    var dialog = $('manual-dialog');
    dialog.scrollTop = 0;
    if (state.manualLoaded || state.manualLoading) return;
    state.manualLoading = true;
    setError('user-manual-error', '');
    $('manual-content').innerHTML = '<p class="field-hint">Cargando manual…</p>';
    try {
      var data = await RC.api.get('/api/admin/manual');
      $('manual-content').innerHTML = data && data.html
        ? data.html
        : '<p class="field-hint">El manual está vacío.</p>';
      state.manualLoaded = true;
    } catch (error) {
      if (handleAuth(error)) return;
      $('manual-content').innerHTML = '';
      setError('user-manual-error', error.message || 'No se pudo cargar el manual');
    } finally {
      state.manualLoading = false;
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
      case 'workday.policy.updated': {
        var scopeLabel = { company: 'Empresa', site: 'Centro', employee: 'Empleado' }[d.scope] || d.scope || '';
        if (!d.policy) return scopeLabel + ': hereda la configuración superior';
        return [
          scopeLabel,
          (d.policy.dailyOrdinaryMinutes / 60) + ' h diarias',
          (d.policy.weeklyOrdinaryMinutes / 60) + ' h semanales',
          d.policy.doubleOvertimeWeeklyMinutes / 60 + ' h extra dobles'
        ].join(' · ');
      }
      case 'break.created':
        return [d.dateKey, (d.minutes || 0) + ' min', breakKindLabel(d.kind), d.note || ''].filter(Boolean).join(' · ');
      case 'break.deleted':
        return [
          d.startAt ? RC.time.keyLabel(RC.time.dateKeyOf(d.startAt, state.tz)) : '',
          breakKindLabel(d.kind),
          'Eliminado'
        ].filter(Boolean).join(' · ');
      case 'incident.created':
        return [incidentRangeLabel(d), d.typeName, d.reason || ''].filter(Boolean).join(' · ');
      case 'incident.deleted':
        return [incidentRangeLabel(d), d.typeName, 'Eliminada'].filter(Boolean).join(' · ');
      case 'shift.created':
      case 'shift.updated':
      case 'shift.deleted':
        return [d.name, d.startTime && d.endTime ? d.startTime + '–' + d.endTime : ''].filter(Boolean).join(' · ');
      case 'shift.rotation.created':
      case 'shift.rotation.updated':
      case 'shift.rotation.deleted':
        return [
          d.employeeCode || '',
          d.effectiveFromMonth ? d.effectiveFromMonth.slice(0, 7) : '',
          (d.pattern || []).map(function (item) { return item.name; }).join(' → ')
        ].filter(Boolean).join(' · ');
      case 'employee_group.created':
      case 'employee_group.updated':
      case 'employee_group.deleted':
        return [d.name, ((d.memberIds || []).length) + ' integrantes'].join(' · ');
      case 'guideline.version.created':
      case 'guideline.version.updated':
      case 'guideline.version.deleted':
      case 'guideline.version.published':
        return [
          d.versionLabel || '',
          d.title || '',
          d.approvedBy ? 'Aprobó: ' + d.approvedBy : '',
          d.approvalReference || ''
        ].filter(Boolean).join(' · ');
      case 'guideline.accepted':
        return [d.versionLabel || '', d.versionId ? 'Versión ' + d.versionId : ''].filter(Boolean).join(' · ');
      case 'channel.updated':
        return (d.channel === 'telegram' ? 'Telegram' : 'WhatsApp') + ': ' + (d.enabled ? 'activado' : 'desactivado');
      case 'telegram.broadcast':
        return [
          (d.sent || 0) + ' enviados',
          (d.failed || 0) + ' fallidos',
          d.total ? 'de ' + d.total : '',
          d.groupName ? 'Grupo: ' + d.groupName : ''
        ].filter(Boolean).join(' · ');
      case 'telegram.linked':
        return 'Chat de Telegram vinculado';
      case 'telegram.unlinked':
        return 'Chat de Telegram desvinculado';
      case 'whatsapp.linked':
        return 'WhatsApp vinculado';
      case 'export.csv':
        return [
          d.type === 'summary' ? 'Resumen' : d.type === 'breaks' ? 'Descansos' : d.type === 'incidents' ? 'Incidencias' : 'Detalle',
          d.weekStart ? 'Semana del ' + RC.time.keyDateLabel(d.weekStart) : ''
        ].filter(Boolean).join(' · ');
      case 'export.formal':
        return [
          (d.format || '').toUpperCase(),
          d.startDate && d.endDate ? d.startDate + ' a ' + d.endDate : '',
          d.employeeCode ? 'Empleado ' + d.employeeCode : (d.employeeCount ? d.employeeCount + ' empleados' : '')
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

    document.querySelectorAll('.nav-item[data-view]').forEach(function (button) {
      button.addEventListener('click', function () { showView(button.dataset.view); });
    });
    $('nav-asistencia-toggle').addEventListener('click', toggleAttendanceNav);
    document.querySelectorAll('.nav-subitem[data-attendance-section]').forEach(function (button) {
      button.addEventListener('click', function () {
        showAttendanceSection(button.dataset.attendanceSection);
      });
    });
    $('nav-comunicados-toggle').addEventListener('click', toggleCommunicationsNav);
    document.querySelectorAll('.nav-subitem[data-communications-section]').forEach(function (button) {
      button.addEventListener('click', function () {
        showCommunicationsSection(button.dataset.communicationsSection);
      });
    });
    $('nav-compliance-toggle').addEventListener('click', toggleComplianceNav);
    $('manual-btn').addEventListener('click', openManual);
    document.querySelectorAll('[data-compliance-section]').forEach(function (button) {
      button.addEventListener('click', function () { showComplianceSection(button.dataset.complianceSection); });
    });
    $('formal-export-employee').addEventListener('change', function () {
      state.formalExportEmployee = $('formal-export-employee').value;
      updateFormalExportLinks();
    });
    $('formal-export-period').addEventListener('change', updateFormalExportLinks);
    $('formal-export-date').addEventListener('input', updateFormalExportLinks);
    $('formal-export-date').addEventListener('change', updateFormalExportLinks);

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
        var nextTab = button.dataset.tab;
        state.tab = ['pairs', 'punches', 'breaks', 'incidents'].indexOf(nextTab) >= 0 ? nextTab : 'pairs';
        renderRecords();
      });
    });

    $('records-table').addEventListener('click', function (event) {
      var removeBreakButton = event.target.closest('[data-remove-break]');
      if (removeBreakButton) {
        removeBreakRecord(removeBreakButton.dataset.removeBreak);
        return;
      }
      var removeIncidentButton = event.target.closest('[data-remove-incident]');
      if (removeIncidentButton) {
        removeIncidentRecord(removeIncidentButton.dataset.removeIncident);
        return;
      }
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
    $('workday-form').addEventListener('submit', saveWorkday);
    $('workday-scope').addEventListener('change', syncWorkdayScope);
    $('workday-clear').addEventListener('click', clearWorkday);
    $('add-break-btn').addEventListener('click', openBreakDialog);
    $('break-form').addEventListener('submit', saveBreak);
    $('add-incident-btn').addEventListener('click', openIncidentDialog);
    $('incident-form').addEventListener('submit', saveIncident);
    $('incident-type').addEventListener('change', toggleIncidentTypeField);
    $('incident-start-date').addEventListener('change', syncIncidentDateRange);
    $('add-shift-btn').addEventListener('click', function () { openShiftDialog(null); });
    $('shift-form').addEventListener('submit', saveShift);
    $('rotation-form').addEventListener('submit', saveRotation);
    $('rotation-start-shift').addEventListener('change', updateRotationPreview);
    $('shifts-table').addEventListener('click', function (event) {
      var editButton = event.target.closest('[data-edit-shift]');
      if (editButton) {
        var shiftToEdit = (state.shifts || []).find(function (item) { return String(item.id) === String(editButton.dataset.editShift); });
        if (shiftToEdit) openShiftDialog(shiftToEdit);
        return;
      }
      var removeButton = event.target.closest('[data-remove-shift]');
      if (removeButton) removeShift(removeButton.dataset.removeShift);
    });
    $('rotations-table').addEventListener('click', function (event) {
      var removeButton = event.target.closest('[data-remove-rotation]');
      if (removeButton) removeShiftRotation(removeButton.dataset.removeRotation);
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
    $('broadcast-group').addEventListener('change', function () {
      state.broadcastGroupId = $('broadcast-group').value;
      loadTelegramAudience();
    });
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
    $('add-group-btn').addEventListener('click', function () { openGroupDialog(null); });
    $('group-form').addEventListener('submit', saveEmployeeGroup);
    $('group-search').addEventListener('input', function () {
      state.groupSearch = $('group-search').value;
      state.groupTransferMessage = '';
      renderGroupTransfer();
    });
    $('group-selected-search').addEventListener('input', function () {
      state.groupSelectedSearch = $('group-selected-search').value;
      state.groupTransferMessage = '';
      renderGroupTransfer();
    });
    $('group-available').addEventListener('click', function (event) {
      onGroupPersonClick('available', event);
    });
    $('group-available').addEventListener('dblclick', function (event) {
      onGroupPersonDoubleClick('available', event);
    });
    $('group-selected').addEventListener('click', function (event) {
      onGroupPersonClick('selected', event);
    });
    $('group-selected').addEventListener('dblclick', function (event) {
      onGroupPersonDoubleClick('selected', event);
    });
    $('group-add-selected').addEventListener('click', function () {
      moveGroupEmployees((state.groupAvailableSelection || []).slice(), 'add');
    });
    $('group-add-all').addEventListener('click', function () {
      moveGroupEmployees(groupVisibleAvailableIds(), 'add');
    });
    $('group-remove-selected').addEventListener('click', function () {
      moveGroupEmployees((state.groupSelectedSelection || []).slice(), 'remove');
    });
    $('group-remove-all').addEventListener('click', function () {
      moveGroupEmployees(groupVisibleSelectedIds(), 'remove');
    });
    $('groups-table').addEventListener('click', function (event) {
      var editButton = event.target.closest('[data-edit-group]');
      if (editButton) {
        var groupToEdit = (state.employeeGroups || []).find(function (item) {
          return String(item.id) === String(editButton.dataset.editGroup);
        });
        if (groupToEdit) openGroupDialog(groupToEdit);
        return;
      }
      var removeButton = event.target.closest('[data-remove-group]');
      if (removeButton) removeEmployeeGroup(removeButton.dataset.removeGroup);
    });
    $('add-guideline-btn').addEventListener('click', function () { openGuidelineDialog(null); });
    $('guideline-form').addEventListener('submit', saveGuidelineDraft);
    $('guideline-publish-form').addEventListener('submit', publishGuidelineVersion);
    $('guideline-versions-table').addEventListener('click', function (event) {
      var viewButton = event.target.closest('[data-view-guideline]');
      if (viewButton) {
        viewGuidelineVersion(viewButton.dataset.viewGuideline);
        return;
      }
      var editButton = event.target.closest('[data-edit-guideline]');
      if (editButton) {
        var versionToEdit = ((state.guidelinesData || {}).versions || []).find(function (item) {
          return String(item.id) === String(editButton.dataset.editGuideline);
        });
        if (versionToEdit) openGuidelineDialog(versionToEdit);
        return;
      }
      var publishButton = event.target.closest('[data-publish-guideline]');
      if (publishButton) {
        openGuidelinePublishDialog(publishButton.dataset.publishGuideline);
        return;
      }
      var removeButton = event.target.closest('[data-remove-guideline]');
      if (removeButton) removeGuidelineVersion(removeButton.dataset.removeGuideline);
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

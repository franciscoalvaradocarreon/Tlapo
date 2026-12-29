'use strict';

const time = require('./time');

const DEFAULT_POLICY = Object.freeze({
  dailyOrdinaryMinutes: 480,
  weeklyOrdinaryMinutes: 2880,
  doubleOvertimeWeeklyMinutes: 540,
  dailyOvertimeWarningMinutes: 180,
  workdays: Object.freeze([1, 2, 3, 4, 5, 6]),
  startTime: '09:00',
  endTime: '18:00'
});

const POLICY_FIELDS = [
  'dailyOrdinaryMinutes',
  'weeklyOrdinaryMinutes',
  'doubleOvertimeWeeklyMinutes',
  'dailyOvertimeWarningMinutes',
  'workdays',
  'startTime',
  'endTime'
];

function validInteger(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function validClock(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function normalizePolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'La configuración de jornada debe ser un objeto' };
  }
  const policy = {};
  for (const field of POLICY_FIELDS) {
    const value = Object.prototype.hasOwnProperty.call(input, field) ? input[field] : DEFAULT_POLICY[field];
    if (field === 'workdays') {
      if (!Array.isArray(value) || value.length < 1 || value.length > 7) {
        return { ok: false, error: 'Selecciona al menos un día laborable' };
      }
      const days = [];
      for (const day of value) {
        if (!Number.isInteger(day) || day < 1 || day > 7) {
          return { ok: false, error: 'Los días laborables deben estar entre lunes (1) y domingo (7)' };
        }
        if (!days.includes(day)) days.push(day);
      }
      policy.workdays = days.sort((a, b) => a - b);
    } else if (field === 'startTime' || field === 'endTime') {
      if (!validClock(value)) {
        return { ok: false, error: 'El horario debe usar HH:MM de 24 horas' };
      }
      policy[field] = value;
    } else {
      const min = field === 'doubleOvertimeWeeklyMinutes' || field === 'dailyOvertimeWarningMinutes' ? 0 : 1;
      const max = field === 'weeklyOrdinaryMinutes' || field === 'doubleOvertimeWeeklyMinutes' ? 10080 : 1440;
      if (!validInteger(value, min, max)) {
        return { ok: false, error: 'Revisa los minutos configurados para la jornada (valor fuera de rango)' };
      }
      policy[field] = value;
    }
  }
  if (policy.startTime === policy.endTime) {
    return { ok: false, error: 'La hora de inicio y la hora de fin deben ser distintas' };
  }
  return { ok: true, policy };
}

function parseStoredPolicy(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch (_) { return null; }
  }
  const result = normalizePolicy(value);
  return result.ok ? result.policy : null;
}

function resolvePolicy({ company, site, employee } = {}) {
  const employeePolicy = parseStoredPolicy(employee);
  if (employeePolicy) return { policy: employeePolicy, source: 'employee' };
  const sitePolicy = parseStoredPolicy(site);
  if (sitePolicy) return { policy: sitePolicy, source: 'site' };
  const companyPolicy = parseStoredPolicy(company);
  if (companyPolicy) return { policy: companyPolicy, source: 'company' };
  return {
    policy: Object.assign({}, DEFAULT_POLICY, { workdays: DEFAULT_POLICY.workdays.slice() }),
    source: 'default'
  };
}

function isoWeekday(dateKey) {
  const day = time.weekdayOfDateKey(dateKey);
  return day === 0 ? 7 : day;
}

function overlapMs(startA, endA, startB, endB) {
  const start = Math.max(startA, startB);
  const end = Math.min(endA, endB);
  return Math.max(0, end - start);
}

function hoursText(ms) {
  const hours = ms / 3600000;
  let text = hours.toFixed(1);
  if (text.endsWith('.0')) text = text.slice(0, -2);
  return text + ' h';
}

function classifyWeek(input) {
  const { pairs, breaks = [], policy, dayShifts = {} } = input;
  const dailyOrdinaryMs = policy.dailyOrdinaryMinutes * 60000;
  const weeklyOrdinaryMs = policy.weeklyOrdinaryMinutes * 60000;
  const doubleCapMs = policy.doubleOvertimeWeeklyMinutes * 60000;
  const dailyWarningMs = policy.dailyOvertimeWarningMinutes * 60000;
  let remainingWeeklyOrdinary = weeklyOrdinaryMs;
  let remainingDouble = doubleCapMs;
  const warnings = [];

  const classified = pairs
    .slice()
    .sort((a, b) => (a.inAt - b.inAt) || (String(a.inId).localeCompare(String(b.inId))))
    .map((pair) => {
      const open = !!pair.open;
      let breakMs = 0;
      if (!open) {
        for (const item of breaks) {
          breakMs += overlapMs(pair.inAt, pair.outAt, item.startAt, item.endAt);
        }
      }
      const grossMs = open ? 0 : Math.max(0, pair.outAt - pair.inAt);
      const workedMs = open ? 0 : Math.max(0, grossMs - breakMs);
      const shift = dayShifts[pair.dateKey] || null;
      const scheduledDay = (shift ? shift.workdays : policy.workdays).includes(isoWeekday(pair.dateKey));
      const dayOrdinaryMs = shift && Number.isFinite(shift.dailyOrdinaryMinutes)
        ? shift.dailyOrdinaryMinutes * 60000
        : dailyOrdinaryMs;
      const dailyCapacity = scheduledDay ? Math.min(dayOrdinaryMs, remainingWeeklyOrdinary) : 0;
      const ordinaryMs = Math.min(workedMs, dailyCapacity);
      remainingWeeklyOrdinary -= ordinaryMs;
      const overtimeMs = workedMs - ordinaryMs;
      const overtimeDoubleMs = Math.min(overtimeMs, remainingDouble);
      const overtimeTripleMs = overtimeMs - overtimeDoubleMs;
      remainingDouble -= overtimeDoubleMs;

      if (!open && dailyWarningMs > 0 && overtimeMs > dailyWarningMs) {
        warnings.push({
          code: 'daily_overtime_excess',
          dateKey: pair.dateKey,
          overtimeMs,
          limitMs: dailyWarningMs,
          message: 'Las horas extraordinarias del ' + pair.dateKey + ' superan el límite diario configurado (' +
            hoursText(dailyWarningMs) + ')'
        });
      }
      if (!open && !scheduledDay && workedMs > 0) {
        warnings.push({
          code: 'non_workday',
          dateKey: pair.dateKey,
          workedMs,
          message: 'Se registró tiempo trabajado en un día no laborable configurado para el ' + pair.dateKey
        });
      }
      return Object.assign({}, pair, {
        totalMs: workedMs,
        grossMs,
        breakMs,
        workedMs,
        ordinaryMs,
        overtimeMs,
        overtimeDoubleMs,
        overtimeTripleMs,
        scheduledDay
      });
    });

  const summary = classified.reduce((totals, pair) => {
    totals.grossMs += pair.grossMs;
    totals.breakMs += pair.breakMs;
    totals.workedMs += pair.workedMs;
    totals.ordinaryMs += pair.ordinaryMs;
    totals.overtimeMs += pair.overtimeMs;
    totals.overtimeDoubleMs += pair.overtimeDoubleMs;
    totals.overtimeTripleMs += pair.overtimeTripleMs;
    return totals;
  }, {
    grossMs: 0,
    breakMs: 0,
    workedMs: 0,
    ordinaryMs: 0,
    overtimeMs: 0,
    overtimeDoubleMs: 0,
    overtimeTripleMs: 0
  });

  if (summary.overtimeMs > doubleCapMs) {
    warnings.push({
      code: 'weekly_overtime_excess',
      overtimeMs: summary.overtimeMs,
      limitMs: doubleCapMs,
      message: 'Las horas extraordinarias de la semana (' + hoursText(summary.overtimeMs) +
        ') superan el límite configurado para pago doble (' + hoursText(doubleCapMs) +
        '); el exceso se calcula como triple'
    });
  }

  return { pairs: classified, summary, warnings };
}

module.exports = {
  DEFAULT_POLICY,
  POLICY_FIELDS,
  normalizePolicy,
  parseStoredPolicy,
  resolvePolicy,
  isoWeekday,
  classifyWeek
};

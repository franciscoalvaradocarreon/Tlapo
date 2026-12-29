'use strict';

const time = require('./time');

const SHIFT_FIELDS = ['name', 'startTime', 'endTime', 'workdays', 'dailyOrdinaryMinutes', 'sortOrder', 'active'];

function validClock(value) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function parseWorkdays(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch (_) { return []; }
  }
  if (!Array.isArray(value)) return [];
  return value.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)
    .filter((day, index, list) => list.indexOf(day) === index)
    .sort((a, b) => a - b);
}

function normalizeShift(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'El turno debe ser un objeto' };
  }
  const name = typeof input.name === 'string' ? input.name.replace(/\s+/g, ' ').trim() : '';
  if (!name || name.length > 60) return { ok: false, error: 'El nombre del turno es obligatorio y debe tener hasta 60 caracteres' };
  if (!validClock(input.startTime) || !validClock(input.endTime)) {
    return { ok: false, error: 'El inicio y el fin del turno deben usar HH:MM de 24 horas' };
  }
  if (input.startTime === input.endTime) return { ok: false, error: 'El inicio y el fin del turno deben ser distintos' };
  const workdays = parseWorkdays(input.workdays);
  if (!workdays.length || (Array.isArray(input.workdays) && workdays.length !== input.workdays.length)) {
    return { ok: false, error: 'Selecciona al menos un día laborable válido para el turno' };
  }
  if (!Number.isInteger(input.dailyOrdinaryMinutes) || input.dailyOrdinaryMinutes < 1 || input.dailyOrdinaryMinutes > 1440) {
    return { ok: false, error: 'Las horas ordinarias del turno deben estar entre 0.25 y 24 horas' };
  }
  const sortOrder = input.sortOrder === undefined ? 0 : input.sortOrder;
  if (!Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) {
    return { ok: false, error: 'El orden del turno debe ser un entero entre 0 y 999' };
  }
  let active = true;
  if (input.active !== undefined) {
    if (typeof input.active !== 'boolean') return { ok: false, error: 'El estado del turno debe ser verdadero o falso' };
    active = input.active;
  }
  return {
    ok: true,
    shift: {
      name,
      startTime: input.startTime,
      endTime: input.endTime,
      workdays,
      dailyOrdinaryMinutes: input.dailyOrdinaryMinutes,
      sortOrder,
      active
    }
  };
}

function shiftView(row) {
  return {
    id: row.id,
    name: row.name,
    startTime: row.start_time,
    endTime: row.end_time,
    workdays: parseWorkdays(row.workdays),
    dailyOrdinaryMinutes: row.daily_ordinary_minutes,
    sortOrder: row.sort_order,
    active: !!row.active,
    overnight: row.end_time < row.start_time,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function normalizeEffectiveMonth(value) {
  if (typeof value !== 'string') return null;
  let text = value.trim();
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) text += '-01';
  if (!time.isValidDateKey(text)) return null;
  const month = text.slice(0, 7) + '-01';
  return time.isValidDateKey(month) ? month : null;
}

function monthDiff(fromMonth, toMonth) {
  const from = String(fromMonth).slice(0, 7).split('-').map(Number);
  const to = String(toMonth).slice(0, 7).split('-').map(Number);
  return (to[0] - from[0]) * 12 + (to[1] - from[1]);
}

function buildPattern(activeShifts, startShiftId) {
  const sorted = activeShifts.slice().sort((a, b) => (a.sort_order - b.sort_order) || (a.id - b.id));
  const startIndex = sorted.findIndex((row) => String(row.id) === String(startShiftId));
  if (startIndex < 0) return null;
  const rotated = sorted.slice(startIndex).concat(sorted.slice(0, startIndex));
  return rotated.map((row) => ({
    shiftId: row.id,
    name: row.name,
    startTime: row.start_time,
    endTime: row.end_time,
    workdays: parseWorkdays(row.workdays),
    dailyOrdinaryMinutes: row.daily_ordinary_minutes
  }));
}

function parsePattern(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch (_) { return []; }
  }
  if (!Array.isArray(value)) return [];
  return value.filter((item) => item && item.shiftId && typeof item.name === 'string' &&
    validClock(item.startTime) && validClock(item.endTime) &&
    Array.isArray(item.workdays) && Number.isInteger(item.dailyOrdinaryMinutes)).map((item) => ({
      shiftId: item.shiftId,
      name: item.name,
      startTime: item.startTime,
      endTime: item.endTime,
      workdays: item.workdays.filter((day) => Number.isInteger(day) && day >= 1 && day <= 7),
      dailyOrdinaryMinutes: item.dailyOrdinaryMinutes
    })).filter((item) => item.workdays.length > 0);
}

function rotationView(row) {
  return {
    id: row.id,
    employeeId: row.employee_id,
    employeeCode: row.employee_code || '',
    employeeName: row.employee_name || '',
    effectiveFromMonth: row.effective_from_month,
    pattern: parsePattern(row.pattern),
    createdAt: row.created_at
  };
}

function resolveRotationShift(rotations, dateKey) {
  if (!Array.isArray(rotations) || !rotations.length) return null;
  const targetMonth = dateKey.slice(0, 7) + '-01';
  const sorted = rotations.slice().sort((a, b) => String(a.effective_from_month).localeCompare(String(b.effective_from_month)));
  let selected = null;
  for (const row of sorted) {
    if (row.effective_from_month <= targetMonth) selected = row;
  }
  if (!selected) return null;
  const pattern = parsePattern(selected.pattern);
  if (!pattern.length) return null;
  const diff = monthDiff(selected.effective_from_month, targetMonth);
  const shift = pattern[((diff % pattern.length) + pattern.length) % pattern.length];
  return Object.assign({ rotationId: selected.id, effectiveFromMonth: selected.effective_from_month }, shift);
}

module.exports = {
  SHIFT_FIELDS,
  validClock,
  parseWorkdays,
  normalizeShift,
  shiftView,
  normalizeEffectiveMonth,
  monthDiff,
  buildPattern,
  parsePattern,
  rotationView,
  resolveRotationShift
};

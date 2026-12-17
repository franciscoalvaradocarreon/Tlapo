'use strict';

const DEFAULT_TZ = 'America/Mexico_City';

const formatterCache = new Map();

function getFormatter(tz) {
  let formatter = formatterCache.get(tz);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
    formatterCache.set(tz, formatter);
  }
  return formatter;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function localParts(ms, tz) {
  const parts = getFormatter(tz).formatToParts(new Date(ms));
  const out = {};
  for (const part of parts) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  return out;
}

function dateKey(ms, tz) {
  const p = localParts(ms, tz);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

function timeLabel(ms, tz) {
  const p = localParts(ms, tz);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

function isValidDateKey(key) {
  if (typeof key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function weekdayOfDateKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addDateKey(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function weekStartKey(ms, tz) {
  const key = dateKey(ms, tz);
  return addDateKey(key, -((weekdayOfDateKey(key) + 6) % 7));
}

function normalizeWeekStart(key) {
  if (!isValidDateKey(key)) return null;
  return addDateKey(key, -((weekdayOfDateKey(key) + 6) % 7));
}

function offsetMs(utcMs, tz) {
  const p = localParts(utcMs, tz);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

function zonedTimeToUtc(parts, tz) {
  const { year, month, day, hour = 0, minute = 0, second = 0 } = parts;
  const naive = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = naive;
  for (let i = 0; i < 2; i++) {
    guess = naive - offsetMs(guess, tz);
  }
  return guess;
}

function dateKeyToUtcMs(key, tz) {
  const [year, month, day] = key.split('-').map(Number);
  return zonedTimeToUtc({ year, month, day }, tz);
}

function weekRangeUtc(weekStart, tz) {
  return {
    startMs: dateKeyToUtcMs(weekStart, tz),
    endMs: dateKeyToUtcMs(addDateKey(weekStart, 7), tz)
  };
}

function dateTimeToMs(dateKeyValue, timeValue, tz) {
  if (!isValidDateKey(dateKeyValue)) return null;
  const match = /^(\d{2}):(\d{2})$/.exec(timeValue || '');
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  const [year, month, day] = dateKeyValue.split('-').map(Number);
  return zonedTimeToUtc({ year, month, day, hour, minute }, tz);
}

function isoLocal(ms, tz) {
  const p = localParts(ms, tz);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)} ${pad2(p.hour)}:${pad2(p.minute)}`;
}

module.exports = {
  DEFAULT_TZ,
  localParts,
  dateKey,
  timeLabel,
  isValidDateKey,
  weekdayOfDateKey,
  addDateKey,
  weekStartKey,
  normalizeWeekStart,
  zonedTimeToUtc,
  dateKeyToUtcMs,
  weekRangeUtc,
  dateTimeToMs,
  isoLocal
};

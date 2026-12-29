'use strict';

const crypto = require('node:crypto');
const time = require('./time');
const integrity = require('./integrity');
const workday = require('./workday');
const shifts = require('./shifts');

const DAY_MS = 86400000;

function publicEmployee(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    role: row.role || '',
    active: !!row.active
  };
}

function adminEmployee(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    role: row.role || '',
    phone: row.phone || '',
    active: !!row.active,
    siteId: row.site_id || null,
    siteName: row.site_name || '',
    workdayPolicy: workday.parseStoredPolicy(row.workday_policy),
    telegramLinked: !!row.telegram_linked,
    channelLinked: !!row.channel_linked,
    createdAt: row.created_at,
    deactivatedAt: row.deactivated_at || null
  };
}

async function writeAudit(db, entry) {
  if (!entry || !entry.companyId) throw new Error('writeAudit requiere companyId');
  const at = entry.at || Date.now();
  const detailsText = entry.details === undefined ? null : JSON.stringify(entry.details);
  const write = async (tx) => {
    await tx.prepare('SELECT pg_advisory_xact_lock(hashtext(?))').get('tlapo_audit|' + entry.companyId);
    const head = await tx.prepare('SELECT chain_seq, entry_hash FROM integrity_heads WHERE company_id = ?').get(entry.companyId);
    const seq = head ? Number(head.chain_seq) + 1 : 1;
    const prevHash = head ? head.entry_hash : integrity.AUDIT_GENESIS_HASH;
    const fields = integrity.auditFieldsFromRow({
      company_id: entry.companyId,
      chain_seq: seq,
      at: at,
      actor_type: entry.actorType || 'system',
      actor_id: entry.actorId === undefined ? null : entry.actorId,
      actor_label: entry.actorLabel || null,
      action: entry.action,
      entity: entry.entity || null,
      entity_id: entry.entityId === undefined || entry.entityId === null ? null : String(entry.entityId),
      details: detailsText,
      ip: entry.ip || null
    });
    const hash = integrity.computeAuditHash(fields, prevHash);
    const inserted = await tx.prepare(`
      INSERT INTO audit_log (
        company_id, at, actor_type, actor_id, actor_label, action, entity, entity_id, details, ip,
        chain_seq, prev_hash, entry_hash
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id
    `).run(
      fields.companyId, fields.at, fields.actorType, fields.actorId, fields.actorLabel,
      fields.action, fields.entity, fields.entityId, fields.details, fields.ip,
      fields.seq, prevHash, hash
    );
    await tx.prepare(`
      INSERT INTO integrity_heads (company_id, chain_seq, entry_hash, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (company_id) DO UPDATE SET
        chain_seq = excluded.chain_seq,
        entry_hash = excluded.entry_hash,
        updated_at = excluded.updated_at
    `).run(fields.companyId, fields.seq, hash, fields.at);
    return inserted.lastInsertRowid;
  };
  if (db.isTransaction) return write(db);
  return db.tx(write);
}

async function getSetting(db, companyId, key, fallback = null) {
  const row = await db.prepare('SELECT value FROM settings WHERE company_id = ? AND key = ?').get(companyId, key);
  return row ? row.value : fallback;
}

async function setSetting(db, companyId, key, value) {
  await db.prepare(
    'INSERT INTO settings (company_id, key, value) VALUES (?, ?, ?) ON CONFLICT (company_id, key) DO UPDATE SET value = excluded.value'
  ).run(companyId, key, String(value));
}

function sortPunches(list) {
  return list.slice().sort((a, b) => a.at - b.at || a.id - b.id);
}

async function activePunches(db, companyId, employeeId) {
  const rows = await db.prepare(
    "SELECT * FROM punches WHERE company_id = ? AND employee_id = ? AND status = 'active' ORDER BY at ASC, id ASC"
  ).all(companyId, employeeId);
  return sortPunches(rows);
}

async function lastActivePunch(db, companyId, employeeId) {
  return db.prepare(
    "SELECT * FROM punches WHERE company_id = ? AND employee_id = ? AND status = 'active' ORDER BY at DESC, id DESC LIMIT 1"
  ).get(companyId, employeeId);
}

function nextKindFrom(last) {
  return last && last.kind === 'in' ? 'out' : 'in';
}

function isValidSequence(punches) {
  let previous = null;
  for (const punch of punches) {
    if (!punch || (punch.kind !== 'in' && punch.kind !== 'out')) return false;
    if (!previous) {
      if (punch.kind !== 'in') return false;
    } else if (punch.kind === previous.kind) {
      return false;
    }
    previous = punch;
  }
  return true;
}

function pairPunches(punches) {
  const pairs = [];
  let openIn = null;
  for (const punch of sortPunches(punches)) {
    if (punch.kind === 'in') {
      openIn = punch;
    } else if (punch.kind === 'out' && openIn) {
      pairs.push({
        in: openIn,
        out: punch,
        totalMs: Math.max(0, punch.at - openIn.at),
        open: false
      });
      openIn = null;
    }
  }
  if (openIn) {
    pairs.push({ in: openIn, out: null, totalMs: 0, open: true });
  }
  return pairs;
}

function formatHours(ms) {
  const hours = ms / 3600000;
  if (!(hours > 0)) return '0 h';
  let text = hours.toFixed(1);
  if (text.endsWith('.0')) text = text.slice(0, -2);
  return text + ' h';
}

async function registerPunch(db, options) {
  const {
    companyId,
    employeeId,
    kind = 'auto',
    source,
    note = null,
    ip = null,
    device = null,
    waMessageId = null,
    locationKind = 'unknown',
    locationLabel = null,
    locationSiteId = null,
    lat = null,
    lon = null,
    accuracyM = null,
    now = Date.now()
  } = options;
  if (!companyId) throw new Error('registerPunch requiere companyId');

  return db.tx(async (tx) => {
    // Bloquea al empleado para serializar checadas concurrentes del mismo empleado.
    const employee = await tx.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, employeeId);
    if (!employee) return { ok: false, error: 'not_found', message: 'Empleado no encontrado' };
    if (!employee.active) return { ok: false, error: 'inactive', message: 'El empleado está inactivo' };

    const last = await lastActivePunch(tx, companyId, employeeId);
    const expected = nextKindFrom(last);
    if (kind !== 'auto' && kind !== expected) {
      return {
        ok: false,
        error: 'sequence',
        expected,
        last,
        message: expected === 'in'
          ? 'No hay una entrada abierta para registrar la salida'
          : 'Ya existe una entrada abierta; primero registra la salida'
      };
    }

    const insert = await tx.prepare(
      "INSERT INTO punches (company_id, employee_id, kind, at, source, status, note, location_kind, location_label, location_site_id, lat, lon, accuracy_m, created_at, ip, device, wa_message_id) VALUES (?,?,?,?,?,'active',?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (company_id, wa_message_id) DO NOTHING RETURNING id"
    ).run(
      companyId, employeeId, expected, now, source, note,
      locationKind || 'unknown', locationLabel, locationSiteId, lat, lon, accuracyM,
      now, ip, device, waMessageId
    );

    if (!insert.rows.length) {
      if (waMessageId) {
        const existing = await tx.prepare('SELECT * FROM punches WHERE company_id = ? AND wa_message_id = ?').get(companyId, waMessageId);
        if (existing) return { ok: true, punch: existing, kind: existing.kind, nextKind: nextKindFrom(existing), duplicate: true };
      }
      throw new Error('No se pudo registrar la marca');
    }

    const punch = await tx.prepare('SELECT * FROM punches WHERE company_id = ? AND id = ?').get(companyId, insert.lastInsertRowid);
    await writeAudit(tx, {
      companyId,
      actorType: 'employee',
      actorId: employee.id,
      actorLabel: employee.name,
      action: 'punch.created',
      entity: 'punch',
      entityId: punch.id,
      details: { kind: expected, source, at: now, employeeCode: employee.code, locationKind: locationKind || 'unknown' },
      ip
    });
    return { ok: true, punch, kind: expected, nextKind: expected === 'in' ? 'out' : 'in' };
  });
}

async function insertManualPunch(db, options) {
  const {
    companyId,
    employeeId,
    kind,
    at,
    note,
    adminId,
    alternative = false,
    evidence = null,
    responsible = null,
    ip = null,
    now = Date.now(),
    backdateDays = 90
  } = options;
  if (!companyId) throw new Error('insertManualPunch requiere companyId');

  if (kind !== 'in' && kind !== 'out') {
    return { ok: false, error: 'invalid_kind', message: 'El tipo de registro es inválido' };
  }
  if (!Number.isFinite(at)) {
    return { ok: false, error: 'invalid_time', message: 'La fecha y hora son inválidas' };
  }
  if (typeof note !== 'string' || note.trim().length < 3) {
    return { ok: false, error: 'missing_reason', message: 'Indica el motivo de la corrección' };
  }
  if (alternative && (typeof evidence !== 'string' || evidence.trim().length < 3)) {
    return { ok: false, error: 'missing_evidence', message: 'Indica la evidencia del registro alternativo' };
  }
  if (alternative && (typeof responsible !== 'string' || responsible.trim().length < 3)) {
    return { ok: false, error: 'missing_responsible', message: 'Indica el responsable de la captura' };
  }
  if (at > now + 2 * 60000) {
    return { ok: false, error: 'future', message: 'No se pueden registrar marcas en el futuro' };
  }
  if (at < now - backdateDays * DAY_MS) {
    return { ok: false, error: 'too_old', message: 'La fecha está fuera del periodo permitido para correcciones' };
  }

  return db.tx(async (tx) => {
    const employee = await tx.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, employeeId);
    if (!employee) return { ok: false, error: 'not_found', message: 'Empleado no encontrado' };

    const active = await activePunches(tx, companyId, employeeId);
    if (active.some((p) => p.at === at)) {
      return { ok: false, error: 'duplicate_time', message: 'Ya existe una marca activa en esa fecha y hora' };
    }

    const candidate = { id: Number.MAX_SAFE_INTEGER, kind, at, employee_id: employeeId, status: 'active' };
    const nextSequence = sortPunches(active.concat([candidate]));
    if (!isValidSequence(nextSequence)) {
      return {
        ok: false,
        error: 'sequence',
        message: 'La marca rompe la secuencia entrada/salida. Ajusta primero las marcas necesarias.'
      };
    }

    const normalizedEvidence = alternative ? evidence.trim().slice(0, 300) : null;
    const normalizedResponsible = alternative ? responsible.trim().slice(0, 150) : null;
    const insert = await tx.prepare(
      "INSERT INTO punches (company_id, employee_id, kind, at, source, status, note, alternative, alternative_evidence, alternative_responsible, created_at, created_by, ip) VALUES (?,?,?,?,'admin','active',?,?,?,?,?,?,?) RETURNING id"
    ).run(
      companyId, employeeId, kind, at, note.trim().slice(0, 300),
      alternative ? 1 : 0, normalizedEvidence, normalizedResponsible,
      now, adminId, ip
    );
    const punch = await tx.prepare('SELECT * FROM punches WHERE company_id = ? AND id = ?').get(companyId, insert.lastInsertRowid);

    await writeAudit(tx, {
      companyId,
      actorType: 'admin',
      actorId: adminId,
      action: alternative ? 'punch.alternative_created' : 'punch.created_manual',
      entity: 'punch',
      entityId: punch.id,
      details: {
        employeeId,
        employeeCode: employee.code,
        kind,
        at,
        note: note.trim(),
        createdAt: now,
        alternative: !!alternative,
        evidence: normalizedEvidence,
        responsible: normalizedResponsible
      },
      ip
    });
    return { ok: true, punch };
  });
}

async function voidPunch(db, options) {
  const { companyId, punchId, reason, adminId, ip = null, now = Date.now() } = options;
  if (!companyId) throw new Error('voidPunch requiere companyId');
  if (typeof reason !== 'string' || reason.trim().length < 3) {
    return { ok: false, error: 'missing_reason', message: 'Indica el motivo de la anulación' };
  }

  return db.tx(async (tx) => {
    const base = await tx.prepare('SELECT employee_id FROM punches WHERE company_id = ? AND id = ?').get(companyId, punchId);
    if (!base) return { ok: false, error: 'not_found', message: 'Marca no encontrada' };
    await tx.prepare('SELECT id FROM employees WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, base.employee_id);
    const punch = await tx.prepare('SELECT * FROM punches WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, punchId);
    if (!punch) return { ok: false, error: 'not_found', message: 'Marca no encontrada' };
    if (punch.status === 'voided') return { ok: false, error: 'already_voided', message: 'La marca ya está anulada' };

    const remaining = (await activePunches(tx, companyId, punch.employee_id)).filter((p) => p.id !== punch.id);
    if (!isValidSequence(remaining)) {
      return {
        ok: false,
        error: 'sequence',
        message: 'Al anular esta marca la secuencia quedaría inválida. Corrige primero las marcas necesarias.'
      };
    }

    await tx.prepare(
      "UPDATE punches SET status = 'voided', void_reason = ?, voided_at = ?, voided_by = ? WHERE company_id = ? AND id = ?"
    ).run(reason.trim().slice(0, 300), now, adminId, companyId, punch.id);

    await writeAudit(tx, {
      companyId,
      actorType: 'admin',
      actorId: adminId,
      action: 'punch.voided',
      entity: 'punch',
      entityId: punch.id,
      details: {
        employeeId: punch.employee_id,
        kind: punch.kind,
        at: punch.at,
        reason: reason.trim(),
        previousStatus: 'active',
        newStatus: 'voided',
        voidedAt: now,
        voidedBy: adminId
      },
      ip
    });
    return { ok: true, punch: await tx.prepare('SELECT * FROM punches WHERE company_id = ? AND id = ?').get(companyId, punch.id) };
  });
}

async function regularizeAlternativePunch(db, options) {
  const { companyId, punchId, note, adminId, ip = null, now = Date.now() } = options;
  if (!companyId) throw new Error('regularizeAlternativePunch requiere companyId');
  if (typeof note !== 'string' || note.trim().length < 3) {
    return { ok: false, error: 'missing_note', message: 'Indica la nota de regularización' };
  }

  return db.tx(async (tx) => {
    const base = await tx.prepare('SELECT employee_id FROM punches WHERE company_id = ? AND id = ?').get(companyId, punchId);
    if (!base) return { ok: false, error: 'not_found', message: 'Marca no encontrada' };
    await tx.prepare('SELECT id FROM employees WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, base.employee_id);
    const punch = await tx.prepare('SELECT * FROM punches WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, punchId);
    if (!punch) return { ok: false, error: 'not_found', message: 'Marca no encontrada' };
    if (!punch.alternative) {
      return { ok: false, error: 'not_alternative', message: 'La marca no es un registro alternativo' };
    }
    if (punch.status !== 'active') {
      return { ok: false, error: 'inactive', message: 'La marca está anulada y no se puede regularizar' };
    }

    const existing = await tx.prepare(
      'SELECT * FROM punch_regularizations WHERE company_id = ? AND punch_id = ?'
    ).get(companyId, punchId);
    if (existing) {
      return {
        ok: true,
        already: true,
        punch,
        regularization: {
          id: existing.id,
          note: existing.note,
          adminId: existing.admin_id,
          regularizedAt: existing.regularized_at
        }
      };
    }

    const normalizedNote = note.trim().slice(0, 300);
    const inserted = await tx.prepare(
      'INSERT INTO punch_regularizations (company_id, punch_id, note, admin_id, regularized_at) VALUES (?,?,?,?,?) RETURNING id'
    ).run(companyId, punchId, normalizedNote, adminId, now);
    await writeAudit(tx, {
      companyId,
      actorType: 'admin',
      actorId: adminId,
      action: 'punch.alternative_regularized',
      entity: 'punch',
      entityId: punch.id,
      details: {
        employeeId: punch.employee_id,
        kind: punch.kind,
        at: punch.at,
        note: normalizedNote,
        evidence: punch.alternative_evidence || null,
        responsible: punch.alternative_responsible || null,
        originalPunchId: punch.id
      },
      ip,
      at: now
    });
    return {
      ok: true,
      already: false,
      punch,
      regularization: {
        id: inserted.lastInsertRowid,
        note: normalizedNote,
        adminId,
        regularizedAt: now
      }
    };
  });
}

function breakView(row, tz) {
  return {
    id: row.id,
    employeeId: row.employee_id,
    dateKey: time.dateKey(row.start_at, tz),
    endDateKey: time.dateKey(row.end_at, tz),
    startAt: row.start_at,
    endAt: row.end_at,
    startTime: time.timeLabel(row.start_at, tz),
    endTime: time.timeLabel(row.end_at, tz),
    minutes: Math.round((row.end_at - row.start_at) / 60000),
    kind: row.kind,
    note: row.note || null,
    createdAt: row.created_at
  };
}

function incidentView(row) {
  return {
    id: row.id,
    employeeId: row.employee_id,
    dateKey: row.date_key,
    startDateKey: row.date_key,
    endDateKey: row.end_date_key || row.date_key,
    typeId: row.type_id,
    typeName: row.type_name || row.incident_type_name || '',
    reason: row.reason,
    evidence: row.evidence,
    createdAt: row.created_at,
    createdBy: row.created_by || null,
    createdByUsername: row.created_by_username || null
  };
}

async function resolveEmployeeWorkday(db, companyId, employee) {
  const companyRow = await db.prepare(
    "SELECT value FROM settings WHERE company_id = ? AND key = 'workday_policy'"
  ).get(companyId);
  const siteRow = employee.site_id
    ? await db.prepare('SELECT workday_policy FROM sites WHERE company_id = ? AND id = ?').get(companyId, employee.site_id)
    : null;
  return workday.resolvePolicy({
    company: companyRow ? companyRow.value : null,
    site: siteRow ? siteRow.workday_policy : null,
    employee: employee.workday_policy
  });
}

async function buildWeekReport(db, options) {
  const { companyId, employeeId, weekStart, tz, now = Date.now() } = options;
  if (!companyId) throw new Error('buildWeekReport requiere companyId');
  const employee = await db.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ?').get(companyId, employeeId);
  if (!employee) return null;

  const weekEnd = time.addDateKey(weekStart, 6);
  const allActive = await activePunches(db, companyId, employeeId);
  let regularizedIds = new Set();
  if (allActive.some((punch) => punch.alternative)) {
    const rows = await db.prepare(
      'SELECT punch_id FROM punch_regularizations WHERE company_id = ?'
    ).all(companyId);
    regularizedIds = new Set(rows.map((row) => row.punch_id));
  }
  const allPairs = pairPunches(allActive);
  const rotationRows = await db.prepare(
    'SELECT * FROM shift_rotations WHERE company_id = ? AND employee_id = ? ORDER BY effective_from_month ASC, id ASC'
  ).all(companyId, employeeId);

  const inWeek = (pair) => {
    const key = time.dateKey(pair.in.at, tz);
    return key >= weekStart && key <= weekEnd;
  };

  const rawPairs = allPairs.filter(inWeek).map((pair) => {
    const dateKeyValue = time.dateKey(pair.in.at, tz);
    const shift = shifts.resolveRotationShift(rotationRows, dateKeyValue);
    return {
      inId: pair.in.id,
      outId: pair.out ? pair.out.id : null,
      inAt: pair.in.at,
      outAt: pair.out ? pair.out.at : null,
      dateKey: dateKeyValue,
      inTime: time.timeLabel(pair.in.at, tz),
      outTime: pair.out ? time.timeLabel(pair.out.at, tz) : null,
      totalMs: pair.totalMs,
      open: pair.open,
      sourceIn: pair.in.source,
      sourceOut: pair.out ? pair.out.source : null,
      inAlternative: !!pair.in.alternative,
      inAlternativeRegularized: !!pair.in.alternative && regularizedIds.has(pair.in.id),
      outAlternative: pair.out ? !!pair.out.alternative : false,
      outAlternativeRegularized: pair.out && pair.out.alternative ? regularizedIds.has(pair.out.id) : false,
      inLocationKind: pair.in.location_kind || 'unknown',
      inLocationLabel: pair.in.location_label || null,
      outLocationKind: pair.out ? (pair.out.location_kind || 'unknown') : null,
      outLocationLabel: pair.out ? (pair.out.location_label || null) : null,
      shiftId: shift ? shift.shiftId : null,
      shiftName: shift ? shift.name : null,
      shiftStartTime: shift ? shift.startTime : null,
      shiftEndTime: shift ? shift.endTime : null,
      shiftWorkdays: shift ? shift.workdays : null,
      shiftDailyOrdinaryMinutes: shift ? shift.dailyOrdinaryMinutes : null,
      shiftEffectiveFromMonth: shift ? shift.effectiveFromMonth : null
    };
  });

  const minPairAt = rawPairs.length ? Math.min.apply(null, rawPairs.map((pair) => pair.inAt)) : 0;
  const maxPairAt = rawPairs.length ? Math.max.apply(null, rawPairs.map((pair) => pair.outAt || pair.inAt)) : 0;
  const breakRows = rawPairs.length
    ? await db.prepare(
      'SELECT * FROM workday_breaks WHERE company_id = ? AND employee_id = ? AND end_at > ? AND start_at < ? ORDER BY start_at ASC, id ASC'
    ).all(companyId, employeeId, minPairAt, maxPairAt)
    : [];
  const incidentRows = await db.prepare(`
    SELECT i.*, t.name AS type_name, a.username AS created_by_username
    FROM incidents i
    JOIN incident_types t ON t.id = i.type_id AND t.company_id = i.company_id
    LEFT JOIN admins a ON a.id = i.created_by AND a.company_id = i.company_id
    WHERE i.company_id = ? AND i.employee_id = ? AND i.date_key <= ? AND COALESCE(i.end_date_key, i.date_key) >= ?
    ORDER BY i.date_key ASC, i.id ASC
  `).all(companyId, employeeId, weekEnd, weekStart);
  const workdayConfig = await resolveEmployeeWorkday(db, companyId, employee);
  const dayShifts = {};
  for (const pair of rawPairs) {
    if (pair.shiftId) {
      dayShifts[pair.dateKey] = {
        workdays: pair.shiftWorkdays,
        dailyOrdinaryMinutes: pair.shiftDailyOrdinaryMinutes
      };
    }
  }
  const classified = workday.classifyWeek({
    pairs: rawPairs,
    breaks: breakRows.map((row) => ({ startAt: row.start_at, endAt: row.end_at })),
    policy: workdayConfig.policy,
    dayShifts
  });
  const pairs = classified.pairs;
  const summary = classified.summary;
  const warnings = classified.warnings;
  const breakViews = breakRows.map((row) => breakView(row, tz));
  const incidentViews = incidentRows.map(incidentView);

  const openAll = allPairs.find((pair) => pair.open) || null;
  const open = openAll && inWeek(openAll)
    ? {
        inId: openAll.in.id,
        at: openAll.in.at,
        dateKey: time.dateKey(openAll.in.at, tz),
        sinceMs: Math.max(0, now - openAll.in.at),
        alternative: !!openAll.in.alternative,
        alternativeRegularized: !!openAll.in.alternative && regularizedIds.has(openAll.in.id)
      }
    : null;

  const totalMs = summary.workedMs;
  const workedDays = new Set(
    pairs.filter((pair) => !pair.open && pair.totalMs > 0).map((pair) => pair.dateKey)
  ).size;

  const canonicalData = {
    employeeId: employee.id,
    weekStart,
    weekEnd,
    totalMs,
    openIn: open ? open.at : null,
    pairs: pairs.map((pair) => ({
      inId: pair.inId,
      outId: pair.outId,
      inAt: pair.inAt,
      outAt: pair.outAt,
      inLocationKind: pair.inLocationKind,
      outLocationKind: pair.outLocationKind
    }))
  };
  if (workdayConfig.source !== 'default' || breakRows.length > 0 || incidentRows.length > 0 ||
      pairs.some((pair) => !!pair.shiftId)) {
    canonicalData.workdayPolicy = workdayConfig.policy;
    canonicalData.summary = summary;
    canonicalData.breaks = breakRows.map((row) => ({
      id: row.id,
      startAt: row.start_at,
      endAt: row.end_at,
      kind: row.kind,
      note: row.note || null
    }));
    canonicalData.incidents = incidentRows.map((row) => {
      const item = {
        id: row.id,
        dateKey: row.date_key,
        typeId: row.type_id,
        typeName: row.type_name || '',
        reason: row.reason,
        evidence: row.evidence
      };
      if (row.end_date_key && row.end_date_key !== row.date_key) item.endDateKey = row.end_date_key;
      return item;
    });
    canonicalData.pairs = pairs.map((pair) => {
      const item = {
        inId: pair.inId,
        outId: pair.outId,
        inAt: pair.inAt,
        outAt: pair.outAt,
        inLocationKind: pair.inLocationKind,
        outLocationKind: pair.outLocationKind,
        breakMs: pair.breakMs,
        ordinaryMs: pair.ordinaryMs,
        overtimeMs: pair.overtimeMs,
        overtimeDoubleMs: pair.overtimeDoubleMs,
        overtimeTripleMs: pair.overtimeTripleMs
      };
      if (pair.shiftId) {
        item.shiftId = pair.shiftId;
        item.shiftName = pair.shiftName;
        item.shiftStartTime = pair.shiftStartTime;
        item.shiftEndTime = pair.shiftEndTime;
        item.shiftWorkdays = pair.shiftWorkdays;
        item.shiftDailyOrdinaryMinutes = pair.shiftDailyOrdinaryMinutes;
      }
      return item;
    });
  }
  const canonical = JSON.stringify(canonicalData);
  const hash = crypto.createHash('sha256').update(canonical).digest('hex');

  const acceptanceRow = await db.prepare(
    'SELECT * FROM acceptances WHERE company_id = ? AND employee_id = ? AND period_start = ? ORDER BY accepted_at DESC, id DESC LIMIT 1'
  ).get(companyId, employeeId, weekStart);
  const acceptance = acceptanceRow
    ? {
        acceptedAt: acceptanceRow.accepted_at,
        hash: acceptanceRow.report_hash,
        matches: acceptanceRow.report_hash === hash,
        method: acceptanceRow.method
      }
    : null;

  return {
    employee: publicEmployee(employee),
    weekStart,
    weekEnd,
    tz,
    pairs,
    breaks: breakViews,
    incidents: incidentViews,
    workdayPolicy: workdayConfig.policy,
    workdayPolicySource: workdayConfig.source,
    summary,
    warnings,
    totalMs,
    workedDays,
    open,
    hash,
    generatedAt: now,
    acceptance
  };
}

async function buildEmployeeOverview(db, options) {
  const { companyId, employee, weekStart, tz, now = Date.now() } = options;
  if (!companyId) throw new Error('buildEmployeeOverview requiere companyId');
  const last = await lastActivePunch(db, companyId, employee.id);
  const report = await buildWeekReport(db, { companyId, employeeId: employee.id, weekStart, tz, now });
  const recent = await db.prepare(
    "SELECT id, kind, at, source, note, status, location_kind, location_label, lat, lon, accuracy_m, created_at FROM punches WHERE company_id = ? AND employee_id = ? AND status = 'active' ORDER BY at DESC, id DESC LIMIT 8"
  ).all(companyId, employee.id);

  return {
    employee: publicEmployee(employee),
    now,
    tz,
    nextKind: nextKindFrom(last),
    open: last && last.kind === 'in' ? { at: last.at, sinceMs: Math.max(0, now - last.at) } : null,
    recent: recent.map((p) => ({
      id: p.id,
      kind: p.kind,
      at: p.at,
      source: p.source,
      note: p.note || null,
      locationKind: p.location_kind || 'unknown',
      locationLabel: p.location_label || null,
      lat: p.lat === null || p.lat === undefined ? null : p.lat,
      lon: p.lon === null || p.lon === undefined ? null : p.lon,
      accuracyM: p.accuracy_m === null || p.accuracy_m === undefined ? null : p.accuracy_m
    })),
    report
  };
}

async function buildAdminWeek(db, options) {
  const { companyId, weekStart, tz, now = Date.now() } = options;
  if (!companyId) throw new Error('buildAdminWeek requiere companyId');
  const weekEnd = time.addDateKey(weekStart, 6);
  const employees = await db.prepare(
    'SELECT * FROM employees WHERE company_id = ? ORDER BY active DESC, LOWER(name) ASC, id ASC'
  ).all(companyId);

  const reports = [];
  for (const employee of employees) {
    reports.push(await buildWeekReport(db, { companyId, employeeId: employee.id, weekStart, tz, now }));
  }

  const range = time.weekRangeUtc(weekStart, tz);
  const rawPunches = await db.prepare(`
    SELECT p.*, e.code AS employee_code, e.name AS employee_name, e.role AS employee_role,
           s.name AS site_name, s.address AS site_address,
           r.id AS regularization_id, r.note AS regularization_note, r.regularized_at,
           ra.username AS regularized_by
    FROM punches p
    JOIN employees e ON e.id = p.employee_id AND e.company_id = p.company_id
    LEFT JOIN sites s ON s.id = p.location_site_id AND s.company_id = p.company_id
    LEFT JOIN punch_regularizations r ON r.company_id = p.company_id AND r.punch_id = p.id
    LEFT JOIN admins ra ON ra.company_id = r.company_id AND ra.id = r.admin_id
    WHERE p.company_id = ? AND p.at >= ? AND p.at < ?
    ORDER BY p.at DESC, p.id DESC
  `).all(companyId, range.startMs, range.endMs);

  const punches = rawPunches.map((p) => ({
    id: p.id,
    employeeId: p.employee_id,
    employeeCode: p.employee_code,
    employeeName: p.employee_name,
    employeeRole: p.employee_role || '',
    kind: p.kind,
    at: p.at,
    dateKey: time.dateKey(p.at, tz),
    time: time.timeLabel(p.at, tz),
    source: p.source,
    status: p.status,
    note: p.note || null,
    alternative: !!p.alternative,
    alternativeEvidence: p.alternative_evidence || null,
    alternativeResponsible: p.alternative_responsible || null,
    regularized: !!p.regularization_id,
    regularizedAt: p.regularized_at || null,
    regularizedBy: p.regularized_by || null,
    regularizationNote: p.regularization_note || null,
    alternativeStatus: !p.alternative ? 'not_applicable' : (p.regularization_id ? 'regularized' : 'pending'),
    voidReason: p.void_reason || null,
    createdAt: p.created_at,
    voidedAt: p.voided_at || null,
    device: p.device || null,
    locationKind: p.location_kind || 'unknown',
    locationLabel: p.location_label || null,
    locationSiteId: p.location_site_id || null,
    siteName: p.site_name || null,
    siteAddress: p.site_address || '',
    lat: p.lat === null || p.lat === undefined ? null : p.lat,
    lon: p.lon === null || p.lon === undefined ? null : p.lon,
    accuracyM: p.accuracy_m === null || p.accuracy_m === undefined ? null : p.accuracy_m
  }));

  const adminBreakRows = await db.prepare(`
    SELECT b.*, e.code AS employee_code, e.name AS employee_name
    FROM workday_breaks b
    JOIN employees e ON e.id = b.employee_id AND e.company_id = b.company_id
    WHERE b.company_id = ? AND b.start_at >= ? AND b.start_at < ?
    ORDER BY b.start_at DESC, b.id DESC
  `).all(companyId, range.startMs, range.endMs);
  const breaks = adminBreakRows.map((row) => Object.assign(breakView(row, tz), {
    employeeCode: row.employee_code,
    employeeName: row.employee_name
  }));

  const adminIncidentRows = await db.prepare(`
    SELECT i.*, t.name AS type_name, e.code AS employee_code, e.name AS employee_name,
           a.username AS created_by_username
    FROM incidents i
    JOIN employees e ON e.id = i.employee_id AND e.company_id = i.company_id
    JOIN incident_types t ON t.id = i.type_id AND t.company_id = i.company_id
    LEFT JOIN admins a ON a.id = i.created_by AND a.company_id = i.company_id
    WHERE i.company_id = ? AND i.date_key <= ? AND COALESCE(i.end_date_key, i.date_key) >= ?
    ORDER BY i.date_key DESC, i.id DESC
  `).all(companyId, weekEnd, weekStart);
  const incidents = adminIncidentRows.map((row) => Object.assign(incidentView(row), {
    employeeCode: row.employee_code,
    employeeName: row.employee_name
  }));

  const totals = new Map();
  for (const report of reports) {
    for (const pair of report.pairs) {
      if (pair.open) continue;
      const day = totals.get(pair.dateKey) || {
        totalMs: 0, ordinaryMs: 0, overtimeMs: 0, overtimeDoubleMs: 0, overtimeTripleMs: 0, breakMs: 0
      };
      day.totalMs += pair.totalMs;
      day.ordinaryMs += pair.ordinaryMs;
      day.overtimeMs += pair.overtimeMs;
      day.overtimeDoubleMs += pair.overtimeDoubleMs;
      day.overtimeTripleMs += pair.overtimeTripleMs;
      day.breakMs += pair.breakMs;
      totals.set(pair.dateKey, day);
    }
  }
  const days = [];
  for (let i = 0; i < 7; i++) {
    const key = time.addDateKey(weekStart, i);
    const day = totals.get(key) || {
      totalMs: 0, ordinaryMs: 0, overtimeMs: 0, overtimeDoubleMs: 0, overtimeTripleMs: 0, breakMs: 0
    };
    days.push(Object.assign({ dateKey: key }, day));
  }

  return {
    weekStart,
    weekEnd,
    tz,
    now,
    employees: reports,
    punches,
    breaks,
    incidents,
    days
  };
}

async function acceptReport(db, options) {
  const {
    companyId,
    employeeId,
    weekStart,
    hash,
    method = 'web',
    ip = null,
    userAgent = null,
    tz,
    now = Date.now()
  } = options;
  if (!companyId) throw new Error('acceptReport requiere companyId');

  if (typeof hash !== 'string' || !/^[0-9a-f]{64}$/.test(hash)) {
    return { ok: false, error: 'invalid_hash', message: 'El hash del reporte es inválido' };
  }
  if (weekStart > time.weekStartKey(now, tz)) {
    return { ok: false, error: 'future', message: 'No se puede aceptar una semana futura' };
  }

  return db.tx(async (tx) => {
    const employee = await tx.prepare('SELECT * FROM employees WHERE company_id = ? AND id = ? FOR UPDATE').get(companyId, employeeId);
    if (!employee) return { ok: false, error: 'not_found', message: 'Empleado no encontrado' };

    const report = await buildWeekReport(tx, { companyId, employeeId, weekStart, tz, now });
    if (report.hash !== hash) {
      return { ok: false, error: 'stale', message: 'El reporte cambió; vuelve a revisarlo', report };
    }
    if (report.pairs.length === 0 && report.incidents.length === 0) {
      return { ok: false, error: 'empty', message: 'No hay registros en esa semana' };
    }

    const existing = await tx.prepare(
      'SELECT * FROM acceptances WHERE company_id = ? AND employee_id = ? AND period_start = ? AND report_hash = ? ORDER BY accepted_at DESC, id DESC LIMIT 1'
    ).get(companyId, employeeId, weekStart, hash);
    if (existing) {
      return {
        ok: true,
        already: true,
        acceptance: {
          id: existing.id,
          acceptedAt: existing.accepted_at,
          hash: existing.report_hash,
          periodStart: existing.period_start,
          periodEnd: existing.period_end
        }
      };
    }

    const snapshot = JSON.stringify({
      employee: report.employee,
      weekStart: report.weekStart,
      weekEnd: report.weekEnd,
      pairs: report.pairs,
      breaks: report.breaks,
      incidents: report.incidents,
      workdayPolicy: report.workdayPolicy,
      workdayPolicySource: report.workdayPolicySource,
      summary: report.summary,
      warnings: report.warnings,
      totalMs: report.totalMs,
      open: report.open,
      hash: report.hash,
      generatedAt: report.generatedAt
    });

    const insert = await tx.prepare(
      'INSERT INTO acceptances (company_id, employee_id, period_start, period_end, report_hash, accepted_at, method, ip, user_agent, snapshot) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id'
    ).run(companyId, employeeId, weekStart, report.weekEnd, hash, now, method, ip, userAgent, snapshot);

    await writeAudit(tx, {
      companyId,
      actorType: 'employee',
      actorId: employee.id,
      actorLabel: employee.name,
      action: 'report.accepted',
      entity: 'acceptance',
      entityId: insert.lastInsertRowid,
      details: { weekStart, weekEnd: report.weekEnd, hash, totalMs: report.totalMs },
      ip
    });

    return {
      ok: true,
      already: false,
      acceptance: {
        id: insert.lastInsertRowid,
        acceptedAt: now,
        hash,
        periodStart: weekStart,
        periodEnd: report.weekEnd
      }
    };
  });
}

module.exports = {
  DAY_MS,
  publicEmployee,
  adminEmployee,
  writeAudit,
  getSetting,
  setSetting,
  sortPunches,
  activePunches,
  lastActivePunch,
  nextKindFrom,
  isValidSequence,
  pairPunches,
  formatHours,
  registerPunch,
  insertManualPunch,
  voidPunch,
  regularizeAlternativePunch,
  breakView,
  incidentView,
  buildWeekReport,
  buildEmployeeOverview,
  buildAdminWeek,
  acceptReport
};

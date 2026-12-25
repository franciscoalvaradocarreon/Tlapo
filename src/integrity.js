'use strict';

const crypto = require('node:crypto');

const AUDIT_GENESIS_HASH = '0'.repeat(64);

function optionalActorId(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : String(value);
}

function auditFieldsFromRow(row) {
  return {
    companyId: Number(row.company_id !== undefined ? row.company_id : row.companyId),
    seq: Number(row.chain_seq !== undefined ? row.chain_seq : row.seq),
    at: Number(row.at),
    actorType: row.actor_type !== undefined ? row.actor_type : row.actorType,
    actorId: optionalActorId(row.actor_id !== undefined ? row.actor_id : row.actorId),
    actorLabel: row.actor_label !== undefined ? row.actor_label : (row.actorLabel === undefined ? null : row.actorLabel),
    action: row.action,
    entity: row.entity === undefined ? null : row.entity,
    entityId: row.entity_id !== undefined ? row.entity_id : (row.entityId === undefined ? null : row.entityId),
    details: row.details === undefined ? null : row.details,
    ip: row.ip === undefined ? null : row.ip
  };
}

function canonicalAuditEntry(fields) {
  return JSON.stringify([
    1,
    fields.companyId,
    fields.seq,
    fields.at,
    fields.actorType,
    fields.actorId === undefined ? null : fields.actorId,
    fields.actorLabel === undefined ? null : fields.actorLabel,
    fields.action,
    fields.entity === undefined ? null : fields.entity,
    fields.entityId === undefined ? null : fields.entityId,
    fields.details === undefined ? null : fields.details,
    fields.ip === undefined ? null : fields.ip
  ]);
}

function computeAuditHash(fields, prevHash) {
  return crypto.createHash('sha256')
    .update(String(prevHash || AUDIT_GENESIS_HASH))
    .update('\n')
    .update(canonicalAuditEntry(fields))
    .digest('hex');
}

function verifyAuditChain(rows, head) {
  const problems = [];
  let expectedSeq = 1;
  let previousHash = AUDIT_GENESIS_HASH;

  for (const row of rows) {
    const sequence = Number(row.chain_seq);
    if (sequence !== expectedSeq) {
      problems.push({ code: 'sequence', expectedSeq, foundSeq: row.chain_seq === null ? null : sequence, auditId: row.id });
    }
    if ((row.prev_hash || null) !== previousHash) {
      problems.push({ code: 'previous_hash', seq: sequence, auditId: row.id });
    }
    const fields = auditFieldsFromRow(row);
    const computed = computeAuditHash(fields, previousHash);
    if (row.entry_hash !== computed) {
      problems.push({ code: 'entry_hash', seq: sequence, auditId: row.id });
    }
    previousHash = row.entry_hash;
    expectedSeq += 1;
  }

  const last = rows.length ? rows[rows.length - 1] : null;
  if (!last) {
    if (head) problems.push({ code: 'head_without_entries' });
  } else if (!head) {
    problems.push({ code: 'missing_head' });
  } else if (Number(head.chain_seq) !== Number(last.chain_seq) || head.entry_hash !== last.entry_hash) {
    problems.push({ code: 'head_mismatch', seq: last.chain_seq });
  }

  return {
    ok: problems.length === 0,
    entries: rows.length,
    head: last ? { sequence: Number(last.chain_seq), hash: last.entry_hash } : null,
    problems: problems.slice(0, 20),
    totalProblems: problems.length
  };
}

async function verifyCompanyAudit(db, companyId) {
  const rows = await db.prepare(`
    SELECT a.id, a.company_id, a.chain_seq, a.prev_hash, a.entry_hash, a.at, a.actor_type,
           a.actor_id, a.actor_label, a.action, a.entity, a.entity_id, a.details, a.ip,
           h.chain_seq AS head_chain_seq, h.entry_hash AS head_entry_hash
    FROM integrity_heads h
    FULL OUTER JOIN audit_log a ON a.company_id = h.company_id
    WHERE COALESCE(h.company_id, a.company_id) = ?
    ORDER BY a.chain_seq ASC NULLS FIRST, a.id ASC
  `).all(companyId);
  const headRow = rows.find((row) => row.head_chain_seq !== null && row.head_chain_seq !== undefined);
  const head = headRow ? { chain_seq: headRow.head_chain_seq, entry_hash: headRow.head_entry_hash } : null;
  return verifyAuditChain(rows.filter((row) => row.id !== null), head);
}

module.exports = {
  AUDIT_GENESIS_HASH,
  auditFieldsFromRow,
  canonicalAuditEntry,
  computeAuditHash,
  verifyAuditChain,
  verifyCompanyAudit
};

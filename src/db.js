'use strict';

const { AsyncLocalStorage } = require('node:async_hooks');
const { Pool, types } = require('pg');
const integrity = require('./integrity');

// Los IDs y las marcas de tiempo se guardan como BIGINT (milisegundos epoch).
// Convertimos int8 y numeric a Number; los valores del dominio caben en 2^53.
types.setTypeParser(20, (value) => Number(value));
types.setTypeParser(1700, (value) => Number(value));

const RLS_TABLES = [
  'acceptances',
  'admins',
  'admin_password_reset_tokens',
  'audit_log',
  'channel_link_tokens',
  'channel_links',
  'company_channels',
  'employee_group_members',
  'employee_groups',
  'employees',
  'guideline_acceptances',
  'guideline_versions',
  'incident_types',
  'incidents',
  'integrity_heads',
  'platform_audit',
  'punch_regularizations',
  'punches',
  'sessions',
  'settings',
  'shift_rotations',
  'shifts',
  'workday_breaks',
  'sites',
  'telegram_links',
  'telegram_locations',
  'telegram_messages',
  'whatsapp_locations',
  'whatsapp_messages'
];

const RLS_SQL = RLS_TABLES.map((table) => `
ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;
ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_isolation ON ${table};
CREATE POLICY company_isolation ON ${table}
  USING (
    current_setting('app.is_platform', true) = 'on'
    OR company_id = NULLIF(current_setting('app.company_id', true), '')::bigint
  )
  WITH CHECK (
    current_setting('app.is_platform', true) = 'on'
    OR company_id = NULLIF(current_setting('app.company_id', true), '')::bigint
  );
`).join('');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_admins (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_secret TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
ALTER TABLE platform_admins ADD COLUMN IF NOT EXISTS active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE platform_admins ADD COLUMN IF NOT EXISTS totp_secret TEXT;
ALTER TABLE platform_admins ADD COLUMN IF NOT EXISTS totp_enabled INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS platform_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_platform_sessions_expires ON platform_sessions(expires_at);

CREATE TABLE IF NOT EXISTS platform_login_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_platform_login_challenges_expires ON platform_login_challenges(expires_at);

CREATE TABLE IF NOT EXISTS platform_recovery_codes (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES platform_admins(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  used_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_platform_recovery_user ON platform_recovery_codes(user_id, used_at);

CREATE TABLE IF NOT EXISTS companies (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_name TEXT,
  logo_data TEXT,
  brand_color TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'America/Mexico_City',
  country TEXT NOT NULL DEFAULT 'MX',
  legal_name TEXT,
  legal_address TEXT,
  rfc TEXT,
  legal_representative TEXT,
  privacy_contact_name TEXT,
  privacy_email TEXT,
  arco_contact TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
ALTER TABLE companies ADD COLUMN IF NOT EXISTS short_name TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS logo_data TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS brand_color TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_address TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS rfc TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS legal_representative TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS privacy_contact_name TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS privacy_email TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS arco_contact TEXT;

CREATE TABLE IF NOT EXISTS company_channels (
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'telegram')),
  enabled INTEGER NOT NULL DEFAULT 1,
  mode TEXT NOT NULL DEFAULT 'polling' CHECK (mode IN ('polling', 'webhook')),
  credential_source TEXT NOT NULL DEFAULT 'company' CHECK (credential_source IN ('company', 'platform')),
  config_encrypted TEXT,
  config_updated_at BIGINT,
  updated_by BIGINT REFERENCES platform_admins(id) ON DELETE SET NULL,
  PRIMARY KEY (company_id, channel)
);

CREATE TABLE IF NOT EXISTS admins (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  username TEXT NOT NULL,
  email TEXT,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  UNIQUE (company_id, username),
  UNIQUE (company_id, id)
);
ALTER TABLE admins ADD COLUMN IF NOT EXISTS active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admins ADD COLUMN IF NOT EXISTS email TEXT;
CREATE INDEX IF NOT EXISTS idx_admins_company ON admins(company_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admins_company_email ON admins(company_id, lower(email)) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS admin_password_reset_tokens (
  token_hash TEXT PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  admin_id BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  requested_ip TEXT,
  FOREIGN KEY (company_id, admin_id) REFERENCES admins(company_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_admin_password_reset_admin ON admin_password_reset_tokens(company_id, admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_password_reset_expires ON admin_password_reset_tokens(expires_at);

CREATE TABLE IF NOT EXISTS employees (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT '',
  phone TEXT,
  pin_hash TEXT NOT NULL,
  site_id BIGINT,
  workday_policy TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  deactivated_at BIGINT,
  UNIQUE (company_id, code),
  UNIQUE (company_id, phone),
  UNIQUE (company_id, id)
);
CREATE INDEX IF NOT EXISTS idx_employees_company ON employees(company_id);
ALTER TABLE employees ADD COLUMN IF NOT EXISTS site_id BIGINT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS workday_policy TEXT;

CREATE TABLE IF NOT EXISTS sites (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  address TEXT,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  radius_m DOUBLE PRECISION NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  workday_policy TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
ALTER TABLE sites ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE sites ADD COLUMN IF NOT EXISTS workday_policy TEXT;
CREATE INDEX IF NOT EXISTS idx_sites_company ON sites(company_id);

CREATE TABLE IF NOT EXISTS settings (
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (company_id, key)
);

CREATE TABLE IF NOT EXISTS punches (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out')),
  at BIGINT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('kiosk', 'web', 'whatsapp', 'telegram', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'voided')),
  note TEXT,
  alternative INTEGER NOT NULL DEFAULT 0,
  alternative_evidence TEXT,
  alternative_responsible TEXT,
  location_kind TEXT NOT NULL DEFAULT 'unknown',
  location_label TEXT,
  location_site_id BIGINT,
  lat DOUBLE PRECISION,
  lon DOUBLE PRECISION,
  accuracy_m DOUBLE PRECISION,
  void_reason TEXT,
  voided_at BIGINT,
  voided_by BIGINT,
  created_at BIGINT NOT NULL,
  created_by BIGINT,
  ip TEXT,
  device TEXT,
  wa_message_id TEXT,
  UNIQUE (company_id, wa_message_id),
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, voided_by) REFERENCES admins(company_id, id),
  FOREIGN KEY (company_id, created_by) REFERENCES admins(company_id, id)
);
CREATE INDEX IF NOT EXISTS idx_punches_employee_at ON punches(company_id, employee_id, at);
CREATE INDEX IF NOT EXISTS idx_punches_at ON punches(company_id, at);
ALTER TABLE punches ADD COLUMN IF NOT EXISTS alternative INTEGER NOT NULL DEFAULT 0;
ALTER TABLE punches ADD COLUMN IF NOT EXISTS alternative_evidence TEXT;
ALTER TABLE punches ADD COLUMN IF NOT EXISTS alternative_responsible TEXT;

CREATE TABLE IF NOT EXISTS punch_regularizations (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  punch_id BIGINT NOT NULL REFERENCES punches(id) ON DELETE RESTRICT,
  note TEXT NOT NULL,
  admin_id BIGINT NOT NULL,
  regularized_at BIGINT NOT NULL,
  UNIQUE (company_id, punch_id),
  FOREIGN KEY (company_id, admin_id) REFERENCES admins(company_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_punch_regularizations_company ON punch_regularizations(company_id, regularized_at);

CREATE TABLE IF NOT EXISTS workday_breaks (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  start_at BIGINT NOT NULL,
  end_at BIGINT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'meal' CHECK (kind IN ('break', 'meal', 'rest')),
  note TEXT,
  created_by BIGINT,
  created_at BIGINT NOT NULL,
  CHECK (end_at > start_at),
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, created_by) REFERENCES admins(company_id, id)
);
CREATE INDEX IF NOT EXISTS idx_workday_breaks_employee_at ON workday_breaks(company_id, employee_id, start_at);

CREATE TABLE IF NOT EXISTS incident_types (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  UNIQUE (company_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_incident_types_name ON incident_types(company_id, lower(name));

CREATE TABLE IF NOT EXISTS incidents (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  date_key TEXT NOT NULL,
  end_date_key TEXT,
  type_id BIGINT NOT NULL,
  reason TEXT NOT NULL,
  evidence TEXT NOT NULL,
  created_by BIGINT,
  created_at BIGINT NOT NULL,
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, type_id) REFERENCES incident_types(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, created_by) REFERENCES admins(company_id, id)
);
CREATE INDEX IF NOT EXISTS idx_incidents_company_date ON incidents(company_id, date_key);
CREATE INDEX IF NOT EXISTS idx_incidents_employee_date ON incidents(company_id, employee_id, date_key);
ALTER TABLE incidents ADD COLUMN IF NOT EXISTS end_date_key TEXT;
UPDATE incidents SET end_date_key = date_key WHERE end_date_key IS NULL;

CREATE TABLE IF NOT EXISTS shifts (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  workdays TEXT NOT NULL,
  daily_ordinary_minutes INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE (company_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shifts_company_name ON shifts(company_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_shifts_company ON shifts(company_id, active, sort_order, id);

CREATE TABLE IF NOT EXISTS shift_rotations (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  effective_from_month TEXT NOT NULL,
  pattern TEXT NOT NULL,
  created_by BIGINT,
  created_at BIGINT NOT NULL,
  UNIQUE (company_id, employee_id, effective_from_month),
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, created_by) REFERENCES admins(company_id, id)
);
CREATE INDEX IF NOT EXISTS idx_shift_rotations_employee ON shift_rotations(company_id, employee_id, effective_from_month);

CREATE TABLE IF NOT EXISTS employee_groups (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL,
  UNIQUE (company_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_employee_groups_name ON employee_groups(company_id, lower(name));
CREATE INDEX IF NOT EXISTS idx_employee_groups_company ON employee_groups(company_id, lower(name));

CREATE TABLE IF NOT EXISTS employee_group_members (
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  group_id BIGINT NOT NULL,
  employee_id BIGINT NOT NULL,
  PRIMARY KEY (group_id, employee_id),
  FOREIGN KEY (company_id, group_id) REFERENCES employee_groups(company_id, id) ON DELETE CASCADE,
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_employee_group_members_employee ON employee_group_members(company_id, employee_id);

CREATE TABLE IF NOT EXISTS acceptances (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  report_hash TEXT NOT NULL,
  accepted_at BIGINT NOT NULL,
  method TEXT NOT NULL DEFAULT 'web',
  ip TEXT,
  user_agent TEXT,
  snapshot TEXT NOT NULL,
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_acceptances_employee_period ON acceptances(company_id, employee_id, period_start);

CREATE TABLE IF NOT EXISTS guideline_versions (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  version_label TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  approved_by TEXT,
  approval_reference TEXT,
  approved_at BIGINT,
  created_by BIGINT,
  created_at BIGINT NOT NULL,
  updated_by BIGINT,
  updated_at BIGINT NOT NULL,
  published_by BIGINT,
  published_at BIGINT,
  retired_at BIGINT,
  UNIQUE (company_id, id),
  FOREIGN KEY (company_id, created_by) REFERENCES admins(company_id, id),
  FOREIGN KEY (company_id, updated_by) REFERENCES admins(company_id, id),
  FOREIGN KEY (company_id, published_by) REFERENCES admins(company_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_guideline_versions_label ON guideline_versions(company_id, lower(version_label));
CREATE UNIQUE INDEX IF NOT EXISTS idx_guideline_versions_one_published ON guideline_versions(company_id) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS idx_guideline_versions_company ON guideline_versions(company_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS guideline_acceptances (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  version_id BIGINT NOT NULL,
  version_label TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  accepted_at BIGINT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  method TEXT NOT NULL DEFAULT 'web',
  UNIQUE (company_id, employee_id, version_id),
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (company_id, version_id) REFERENCES guideline_versions(company_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_guideline_acceptances_employee ON guideline_acceptances(company_id, employee_id, accepted_at DESC);
CREATE INDEX IF NOT EXISTS idx_guideline_acceptances_version ON guideline_acceptances(company_id, version_id, accepted_at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  at BIGINT NOT NULL,
  actor_type TEXT NOT NULL,
  actor_id BIGINT,
  actor_label TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  details TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(company_id, at);
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS chain_seq BIGINT;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS entry_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_chain_seq ON audit_log(company_id, chain_seq);

CREATE TABLE IF NOT EXISTS integrity_heads (
  company_id BIGINT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  chain_seq BIGINT NOT NULL,
  entry_hash TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  user_type TEXT NOT NULL CHECK (user_type IN ('admin', 'employee')),
  user_id BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  ip TEXT,
  user_agent TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(company_id, expires_at);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  wa_message_id TEXT NOT NULL,
  at BIGINT NOT NULL,
  from_phone TEXT,
  text TEXT,
  result TEXT,
  UNIQUE (company_id, wa_message_id)
);

CREATE TABLE IF NOT EXISTS whatsapp_locations (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  received_at BIGINT NOT NULL,
  used_at BIGINT,
  wa_message_id TEXT
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_locations_phone ON whatsapp_locations(company_id, phone, received_at);

CREATE TABLE IF NOT EXISTS telegram_links (
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  employee_id BIGINT NOT NULL,
  linked_at BIGINT NOT NULL,
  PRIMARY KEY (company_id, chat_id),
  UNIQUE (company_id, employee_id),
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS telegram_messages (
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  update_id BIGINT NOT NULL,
  chat_id TEXT,
  from_id TEXT,
  message_id BIGINT,
  text TEXT,
  received_at BIGINT NOT NULL,
  result TEXT,
  PRIMARY KEY (company_id, update_id)
);

CREATE TABLE IF NOT EXISTS telegram_locations (
  id BIGSERIAL PRIMARY KEY,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  chat_id TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lon DOUBLE PRECISION NOT NULL,
  accuracy_m DOUBLE PRECISION,
  received_at BIGINT NOT NULL,
  used_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_telegram_locations_chat ON telegram_locations(company_id, chat_id, received_at);

CREATE TABLE IF NOT EXISTS platform_audit (
  id BIGSERIAL PRIMARY KEY,
  at BIGINT NOT NULL,
  actor_id BIGINT REFERENCES platform_admins(id) ON DELETE SET NULL,
  actor_label TEXT,
  action TEXT NOT NULL,
  company_id BIGINT REFERENCES companies(id) ON DELETE SET NULL,
  details TEXT,
  ip TEXT
);
CREATE INDEX IF NOT EXISTS idx_platform_audit_at ON platform_audit(at);

CREATE TABLE IF NOT EXISTS platform_channels (
  channel TEXT PRIMARY KEY CHECK (channel IN ('whatsapp', 'telegram')),
  mode TEXT NOT NULL DEFAULT 'polling' CHECK (mode IN ('polling', 'webhook')),
  config_encrypted TEXT,
  config_updated_at BIGINT,
  updated_by BIGINT REFERENCES platform_admins(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS channel_link_tokens (
  token_hash TEXT PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'telegram')),
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL,
  used_at BIGINT,
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_channel_link_tokens_expires ON channel_link_tokens(expires_at);

CREATE TABLE IF NOT EXISTS channel_links (
  channel TEXT NOT NULL CHECK (channel IN ('whatsapp', 'telegram')),
  external_id TEXT NOT NULL,
  company_id BIGINT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  employee_id BIGINT NOT NULL,
  active INTEGER NOT NULL DEFAULT 0,
  linked_at BIGINT NOT NULL,
  last_used_at BIGINT,
  PRIMARY KEY (channel, external_id, company_id),
  FOREIGN KEY (company_id, employee_id) REFERENCES employees(company_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_channel_links_active
  ON channel_links(channel, external_id) WHERE active = 1;
CREATE INDEX IF NOT EXISTS idx_channel_links_employee
  ON channel_links(company_id, employee_id, channel);

ALTER TABLE company_channels
  ADD COLUMN IF NOT EXISTS credential_source TEXT NOT NULL DEFAULT 'company'
  CHECK (credential_source IN ('company', 'platform'));

CREATE OR REPLACE FUNCTION tl_punches_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Las marcas no se pueden eliminar';
  END IF;
  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'Una marca anulada no se puede modificar';
  END IF;
  IF (to_jsonb(OLD) - ARRAY['status', 'void_reason', 'voided_at', 'voided_by'])
     IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status', 'void_reason', 'voided_at', 'voided_by']) THEN
    RAISE EXCEPTION 'Los datos originales de la marca son inalterables';
  END IF;
  IF NEW.status <> 'voided' THEN
    RAISE EXCEPTION 'Solo se permite anular una marca activa';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS punches_integrity_guard ON punches;
CREATE TRIGGER punches_integrity_guard
  BEFORE UPDATE OR DELETE ON punches
  FOR EACH ROW EXECUTE FUNCTION tl_punches_guard();

CREATE OR REPLACE FUNCTION tl_audit_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La bitacora es de solo anexo: no se permite %', TG_OP;
END;
$$;

CREATE OR REPLACE FUNCTION tl_punch_regularizations_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Las regularizaciones son de solo anexo: no se permite %', TG_OP;
END;
$$;
DROP TRIGGER IF EXISTS punch_regularizations_guard ON punch_regularizations;
CREATE TRIGGER punch_regularizations_guard
  BEFORE UPDATE OR DELETE ON punch_regularizations
  FOR EACH ROW EXECUTE FUNCTION tl_punch_regularizations_guard();
DROP TRIGGER IF EXISTS punch_regularizations_no_truncate ON punch_regularizations;
CREATE TRIGGER punch_regularizations_no_truncate
  BEFORE TRUNCATE ON punch_regularizations
  FOR EACH STATEMENT EXECUTE FUNCTION tl_punch_regularizations_guard();

${RLS_SQL}
`;

const AUDIT_GUARD_SQL = `
DROP TRIGGER IF EXISTS audit_log_guard ON audit_log;
CREATE TRIGGER audit_log_guard
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION tl_audit_guard();
DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log;
CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION tl_audit_guard();
`;

/**
 * Convierte marcadores `?` internos a `$1, $2...` de PostgreSQL,
 * ignorando los que estén dentro de cadenas, identificadores entre comillas o comentarios.
 * Las consultas del proyecto se mantienen con `?` para reducir el riesgo del refactor.
 */
function sqlToPg(sql) {
  const text = String(sql);
  let out = '';
  let index = 0;
  let i = 0;
  let state = 'normal';
  while (i < text.length) {
    const ch = text[i];
    if (state === 'normal') {
      if (ch === "'") { state = 'single'; out += ch; i++; }
      else if (ch === '"') { state = 'double'; out += ch; i++; }
      else if (ch === '-' && text[i + 1] === '-') { state = 'lineComment'; out += '--'; i += 2; }
      else if (ch === '/' && text[i + 1] === '*') { state = 'blockComment'; out += '/*'; i += 2; }
      else if (ch === '?') { index++; out += '$' + index; i++; }
      else { out += ch; i++; }
    } else if (state === 'single') {
      out += ch; i++;
      if (ch === "'") {
        if (text[i] === "'") { out += "'"; i++; } else state = 'normal';
      }
    } else if (state === 'double') {
      out += ch; i++;
      if (ch === '"') {
        if (text[i] === '"') { out += '"'; i++; } else state = 'normal';
      }
    } else if (state === 'lineComment') {
      out += ch; i++;
      if (ch === '\n') state = 'normal';
    } else if (state === 'blockComment') {
      out += ch; i++;
      if (ch === '*' && text[i] === '/') { out += '/'; i++; state = 'normal'; }
    }
  }
  return out;
}

function normalizeParams(args) {
  if (args.length === 1 && Array.isArray(args[0])) return args[0];
  return args;
}

function makeAccess(queryRunner, execRunner) {
  function query(sql, params) {
    return queryRunner(sqlToPg(sql), Array.isArray(params) ? params : (params === undefined || params === null ? [] : [params]));
  }

  function get(sql, params) {
    return query(sql, params).then((result) => result.rows[0] || null);
  }

  function all(sql, params) {
    return query(sql, params).then((result) => result.rows);
  }

  function prepare(sql) {
    return {
      get: (...args) => get(sql, normalizeParams(args)),
      all: (...args) => all(sql, normalizeParams(args)),
      run: (...args) => query(sql, normalizeParams(args)).then((result) => ({
        changes: result.rowCount,
        lastInsertRowid: result.rows[0] && result.rows[0].id !== undefined ? Number(result.rows[0].id) : null,
        rows: result.rows
      }))
    };
  }

  return {
    query,
    prepare,
    get,
    all,
    async run(sql, params) {
      const result = await query(sql, params);
      return {
        changes: result.rowCount,
        lastInsertRowid: result.rows[0] && result.rows[0].id !== undefined ? Number(result.rows[0].id) : null,
        rows: result.rows
      };
    },
    async exec(sql) {
      if (execRunner) return execRunner(sql);
      return queryRunner(sql, []);
    }
  };
}

function normalizeRlsContext(context) {
  if (context && context.platform === true) return { platform: true, companyId: null };
  const companyId = context ? Number(context.companyId) : NaN;
  if (Number.isSafeInteger(companyId) && companyId > 0) {
    return { platform: false, companyId };
  }
  throw new Error('Contexto RLS inválido: se requiere companyId o platform');
}

async function setRlsContext(client, context) {
  await client.query(
    "SELECT set_config('app.is_platform', $1, true), set_config('app.company_id', $2, true)",
    [context.platform ? 'on' : 'off', context.platform ? '' : String(context.companyId)]
  );
}

function createDatabase(options = {}) {
  const connectionString = options.connectionString || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('Falta DATABASE_URL para conectar con PostgreSQL');
  const schema = options.schema !== undefined ? options.schema : (process.env.DB_SCHEMA || null);
  const poolConfig = {
    connectionString,
    max: Number(options.max || process.env.PG_POOL_MAX || 10),
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: Number(options.connectionTimeoutMillis || 10000)
  };
  if (schema) poolConfig.options = '-c search_path="' + String(schema).replace(/"/g, '""') + '"';
  const pool = new Pool(poolConfig);
  const requestContext = new AsyncLocalStorage();
  pool.on('error', (error) => {
    console.error('[db] error inesperado del pool:', error.message);
  });

  async function runScopedQuery(sql, params) {
    const context = requestContext.getStore() || { platform: true, companyId: null };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await setRlsContext(client, context);
      const result = await client.query(sql, params);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
      throw error;
    } finally {
      client.release();
    }
  }

  const db = makeAccess(runScopedQuery, (sql) => runScopedQuery(sql, []));
  db.pool = pool;
  db.schema = schema;
  db.connectionString = connectionString;
  db.runWithContext = function runWithContext(context, fn) {
    return requestContext.run(normalizeRlsContext(context), fn);
  };

  db.tx = async function withTransaction(fn) {
    const context = requestContext.getStore() || { platform: true, companyId: null };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await setRlsContext(client, context);
      const txdb = Object.assign(
        makeAccess(
          (sql, params) => client.query(sql, params),
          (sql) => client.query(sql)
        ),
        { tx: db.tx, isTransaction: true }
      );
      const result = await fn(txdb);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
      throw error;
    } finally {
      client.release();
    }
  };

  db.close = async function close() {
    await pool.end();
  };

  return db;
}

async function backfillAuditIntegrity(client) {
  const stats = await client.query(`
    SELECT COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE chain_seq IS NULL OR prev_hash IS NULL OR entry_hash IS NULL)::int AS missing
    FROM audit_log
  `);
  const total = stats.rows[0].total;
  const missing = stats.rows[0].missing;
  if (!total || missing === 0) return;
  if (missing !== total) {
    console.error('[integridad] la bitácora tiene entradas con y sin sello; no se completó automáticamente');
    return;
  }

  const result = await client.query(`
    SELECT id, company_id, at, actor_type, actor_id, actor_label, action, entity, entity_id, details, ip
    FROM audit_log
    ORDER BY company_id, id
  `);
  let currentCompany = null;
  let sequence = 0;
  let previousHash = integrity.AUDIT_GENESIS_HASH;
  const heads = new Map();
  for (const row of result.rows) {
    if (row.company_id !== currentCompany) {
      currentCompany = row.company_id;
      sequence = 0;
      previousHash = integrity.AUDIT_GENESIS_HASH;
    }
    sequence += 1;
    const fields = integrity.auditFieldsFromRow(Object.assign({}, row, { chain_seq: sequence }));
    const hash = integrity.computeAuditHash(fields, previousHash);
    await client.query(
      'UPDATE audit_log SET chain_seq = $1, prev_hash = $2, entry_hash = $3 WHERE id = $4',
      [sequence, previousHash, hash, row.id]
    );
    previousHash = hash;
    heads.set(currentCompany, { sequence, hash, at: row.at });
  }
  await client.query('DELETE FROM integrity_heads');
  for (const [companyId, head] of heads) {
    await client.query(
      'INSERT INTO integrity_heads (company_id, chain_seq, entry_hash, updated_at) VALUES ($1, $2, $3, $4)',
      [companyId, head.sequence, head.hash, head.at]
    );
  }
}

async function ensureSchema(db) {
  // Un solo cliente + advisory xact lock evita que dos instancias creen el esquema a la vez.
  const client = await db.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('tlapo_schema'))");
    await client.query(SCHEMA);
    await client.query("SELECT set_config('app.is_platform', 'on', true)");
    await client.query('DROP TRIGGER IF EXISTS audit_log_guard ON audit_log');
    await client.query('DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log');
    await backfillAuditIntegrity(client);
    await client.query(AUDIT_GUARD_SQL);
    await client.query('COMMIT');
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* ignore */ }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  SCHEMA,
  createDatabase,
  ensureSchema,
  sqlToPg
};

'use strict';

const crypto = require('node:crypto');
const time = require('./time');

const FORMAT_ID = 'tlapo.expediente-jornada';
const FORMAT_VERSION = '1.0';

function stableStringify(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    return '[' + value.map((item) => stableStringify(item === undefined ? null : item)).join(',') + ']';
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value).filter((key) => value[key] !== undefined).sort();
    return '{' + keys.map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}';
  }
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  return 'null';
}

function documentHash(document) {
  const content = Object.assign({}, document);
  delete content.integrity;
  return crypto.createHash('sha256').update(stableStringify(content), 'utf8').digest('hex');
}

function verifyDocument(document) {
  return !!(document && document.integrity &&
    document.integrity.algorithm === 'sha256' &&
    document.integrity.hash === documentHash(document));
}

function withIntegrity(document) {
  const integrity = {
    algorithm: 'sha256',
    canonicalization: 'stable-json-v1',
    scope: 'document-without-integrity',
    hash: documentHash(document)
  };
  return Object.assign({}, document, { integrity });
}

function resolvePeriod(type, referenceDateKey) {
  const allowed = ['week', 'fortnight', 'month'];
  const periodType = allowed.indexOf(type) >= 0 ? type : 'week';
  if (!time.isValidDateKey(referenceDateKey)) return null;
  const [year, month, day] = referenceDateKey.split('-').map(Number);
  let startDate;
  let endDate;
  if (periodType === 'week') {
    startDate = time.normalizeWeekStart(referenceDateKey);
    endDate = time.addDateKey(startDate, 6);
  } else if (periodType === 'fortnight') {
    if (day <= 15) {
      startDate = year + '-' + String(month).padStart(2, '0') + '-01';
      endDate = year + '-' + String(month).padStart(2, '0') + '-15';
    } else {
      startDate = year + '-' + String(month).padStart(2, '0') + '-16';
      const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
      endDate = year + '-' + String(month).padStart(2, '0') + '-' + String(lastDay).padStart(2, '0');
    }
  } else {
    startDate = year + '-' + String(month).padStart(2, '0') + '-01';
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    endDate = year + '-' + String(month).padStart(2, '0') + '-' + String(lastDay).padStart(2, '0');
  }
  const label = (periodType === 'week' ? 'Semana del ' : periodType === 'fortnight' ? 'Quincena del ' : 'Mes del ') +
    startDate + ' al ' + endDate;
  return { type: periodType, startDate, endDate, referenceDate: referenceDateKey, label };
}

function durationLabel(ms) {
  if (!ms) return '0 h';
  const minutes = Math.round(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours + ' h' + (rest ? ' ' + rest + ' min' : '');
}

function minutesLabel(ms) {
  return Math.round((ms || 0) / 60000) + ' min';
}

function row(parts) {
  return parts.map(csvCell).join(';');
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[;"\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

function renderCsv(document) {
  const lines = [];
  lines.push('EXPEDIENTE FORMAL DE REGISTRO DE JORNADA');
  lines.push(row(['FORMATO', document.format, 'VERSION', document.formatVersion]));
  lines.push(row(['GENERADO_EN', document.generatedAtLocal, 'ZONA_HORARIA', document.timezone, 'TIMESTAMP_MS', document.generatedAt]));
  lines.push(row(['PERIODO', document.period.type, document.period.startDate, document.period.endDate, 'REFERENCIA', document.period.referenceDate, document.period.label]));
  lines.push(row(['GENERADO_POR', document.generatedBy.role, document.generatedBy.id, document.generatedBy.label]));
  lines.push(row(['EMPRESA', document.company.name, document.company.legalName, document.company.rfc, document.company.legalAddress, document.company.legalRepresentative]));
  lines.push('');
  lines.push('EMPLEADOS');
  lines.push(row(['CODIGO', 'NOMBRE', 'PUESTO', 'ACTIVO', 'ID']));
  for (const employee of document.employees) {
    lines.push(row([employee.code, employee.name, employee.role, employee.active ? 'Sí' : 'No', employee.id]));
  }
  lines.push('');
  lines.push('JORNADAS');
  lines.push(row(['CODIGO', 'NOMBRE', 'FECHA', 'ENTRADA', 'SALIDA', 'ENTRADA_LOCAL', 'SALIDA_LOCAL', 'ORDINARIAS_MS',
    'EXTRA_DOBLE_MS', 'EXTRA_TRIPLE_MS', 'DESCANSO_MS', 'TRABAJADO_MS', 'ABIERTA', 'TURNO']));
  for (const employee of document.employees) {
    for (const journey of employee.journeys) {
      lines.push(row([
        employee.code, employee.name, journey.dateKey, journey.inTime || '', journey.outTime || '',
        journey.inLocal || '', journey.outLocal || '', journey.ordinaryMs, journey.overtimeDoubleMs,
        journey.overtimeTripleMs, journey.breakMs, journey.workedMs, journey.open ? 'Sí' : 'No',
        journey.shift ? journey.shift.name : ''
      ]));
    }
  }
  lines.push('');
  lines.push('DESCANSOS');
  lines.push(row(['CODIGO', 'NOMBRE', 'FECHA', 'INICIO', 'FIN', 'MINUTOS', 'TIPO', 'NOTA']));
  for (const employee of document.employees) {
    for (const item of employee.breaks) {
      lines.push(row([employee.code, employee.name, item.dateKey, item.startTime, item.endTime, item.minutes, item.kind, item.note || '']));
    }
  }
  lines.push('');
  lines.push('INCIDENCIAS');
  lines.push(row(['CODIGO', 'NOMBRE', 'DESDE', 'HASTA', 'TIPO', 'MOTIVO', 'EVIDENCIA']));
  for (const employee of document.employees) {
    for (const item of employee.incidents) {
      lines.push(row([employee.code, employee.name, item.startDateKey, item.endDateKey, item.typeName, item.reason, item.evidence || '']));
    }
  }
  lines.push('');
  lines.push('CORRECCIONES');
  lines.push(row(['CODIGO', 'NOMBRE', 'ID_MARCA', 'TIPO', 'FECHA', 'HORA', 'ORIGEN', 'ESTADO', 'MOTIVO', 'EVIDENCIA', 'RESPONSABLE', 'REGULARIZADA']));
  for (const employee of document.employees) {
    for (const item of employee.corrections) {
      lines.push(row([
        employee.code, employee.name, item.id, item.kind, item.dateKey, item.time, item.source, item.status,
        [item.note, item.voidReason].filter(Boolean).join(' | '), item.alternativeEvidence || '',
        item.alternativeResponsible || '', item.regularized ? 'Sí' : 'No'
      ]));
    }
  }
  lines.push('');
  lines.push('ANULACIONES');
  lines.push(row(['CODIGO', 'NOMBRE', 'ID_MARCA', 'TIPO', 'FECHA', 'HORA', 'MOTIVO', 'ANULADA_EN']));
  for (const employee of document.employees) {
    for (const item of employee.voidedPunches) {
      lines.push(row([employee.code, employee.name, item.id, item.kind, item.dateKey, item.time,
        item.voidReason || '', item.voidedAt ? time.isoLocal(item.voidedAt, document.timezone) : '']));
    }
  }
  lines.push('');
  lines.push('ACEPTACIONES_SEMANALES');
  lines.push(row(['CODIGO', 'NOMBRE', 'SEMANA_INICIO', 'SEMANA_FIN', 'ACEPTADA_EN', 'HASH', 'METODO', 'COINCIDE']));
  for (const employee of document.employees) {
    for (const item of employee.acceptances) {
      lines.push(row([
        employee.code, employee.name, item.weekStart, item.weekEnd,
        item.acceptedAt ? time.isoLocal(item.acceptedAt, document.timezone) : '',
        item.hash, item.method, item.matches ? 'Sí' : 'No'
      ]));
    }
  }
  lines.push('');
  lines.push('RESUMEN');
  lines.push(row(['CODIGO', 'NOMBRE', 'JORNADAS', 'ABIERTAS', 'DIAS_TRABAJADOS', 'ORDINARIAS_MS', 'EXTRA_DOBLE_MS',
    'EXTRA_TRIPLE_MS', 'DESCANSO_MS', 'TRABAJADO_MS']));
  for (const employee of document.employees) {
    const s = employee.summary;
    lines.push(row([employee.code, employee.name, s.journeyCount, s.openCount, s.daysWorked, s.ordinaryMs,
      s.overtimeDoubleMs, s.overtimeTripleMs, s.breakMs, s.workedMs]));
  }
  lines.push('');
  lines.push(row(['INTEGRIDAD', document.integrity.algorithm, document.integrity.canonicalization, document.integrity.hash]));
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

class PdfLayout {
  constructor() {
    this.width = 612;
    this.height = 792;
    this.margin = 36;
    this.bottomMargin = 44;
    this.pages = [];
    this.y = this.height - this.margin;
    this.addPage();
  }

  addPage() {
    this.pages.push([]);
    this.y = this.height - this.margin;
  }

  ensure(space) {
    if (this.y - space < this.bottomMargin) this.addPage();
  }

  raw(command) {
    this.pages[this.pages.length - 1].push(command);
  }

  escape(value) {
    const normalized = String(value === null || value === undefined ? '' : value)
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/\u2026/g, '...')
      .replace(/\u2022/g, '-')
      .replace(/\u2192/g, '->')
      .replace(/\u2190/g, '<-')
      .replace(/\u00a0/g, ' ');
    let out = '';
    for (const char of normalized) {
      const code = char.codePointAt(0);
      if (code === 40 || code === 41 || code === 92) out += '\\' + char;
      else if (code >= 32 && code <= 126) out += char;
      else if (code >= 32 && code <= 255) out += '\\' + code.toString(8).padStart(3, '0');
      else out += '?';
    }
    return out;
  }

  wrap(value, maxWidth, size, bold) {
    const maxChars = Math.max(12, Math.floor(maxWidth / (size * (bold ? 0.55 : 0.52))));
    const result = [];
    const paragraphs = String(value === null || value === undefined ? '' : value).split(/\r?\n/);
    for (const paragraph of paragraphs) {
      if (!paragraph) {
        result.push('');
        continue;
      }
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        let current = word;
        while (current.length > maxChars) {
          if (line) {
            result.push(line);
            line = '';
          }
          result.push(current.slice(0, maxChars));
          current = current.slice(maxChars);
        }
        if (!line) line = current;
        else if (line.length + 1 + current.length <= maxChars) line += ' ' + current;
        else {
          result.push(line);
          line = current;
        }
      }
      if (line) result.push(line);
    }
    return result.length ? result : [''];
  }

  text(value, options) {
    const opts = options || {};
    const size = opts.size || 10;
    const bold = !!opts.bold;
    const indent = opts.indent || 0;
    const leading = opts.leading || size * 1.35;
    const gray = opts.gray === undefined ? 0 : opts.gray;
    const lines = this.wrap(value, this.width - this.margin * 2 - indent, size, bold);
    for (const line of lines) {
      this.ensure(leading);
      this.y -= size;
      this.raw('BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + gray + ' g 1 0 0 1 ' +
        (this.margin + indent).toFixed(2) + ' ' + this.y.toFixed(2) + ' Tm (' + this.escape(line) + ') Tj ET');
      this.y -= (leading - size);
    }
    if (opts.gapAfter) this.y -= opts.gapAfter;
  }

  space(height) {
    this.y -= height;
    if (this.y < this.bottomMargin) this.addPage();
  }

  rule(gray) {
    this.ensure(12);
    const shade = gray === undefined ? 0.78 : gray;
    this.raw('q ' + shade + ' G 0.6 w ' + this.margin + ' ' + this.y.toFixed(2) + ' m ' +
      (this.width - this.margin) + ' ' + this.y.toFixed(2) + ' l S Q');
    this.y -= 9;
  }

  heading(value, size) {
    this.ensure((size || 13) * 2.3);
    this.text(value, { size: size || 13, bold: true, gapAfter: 3 });
  }

  toBuffer(footerText) {
    const pageCount = this.pages.length;
    this.pages.forEach((ops, index) => {
      ops.push('BT /F1 6.8 Tf 0.42 g 1 0 0 1 ' + this.margin + ' 22 Tm (' + this.escape(footerText) + ') Tj ET');
      const pageText = 'Pagina ' + (index + 1) + ' de ' + pageCount;
      const pageWidth = pageText.length * 6.8 * 0.5;
      ops.push('BT /F1 7 Tf 0.42 g 1 0 0 1 ' + (this.width - this.margin - pageWidth).toFixed(2) + ' 22 Tm (' +
        this.escape(pageText) + ') Tj ET');
    });
    const objects = [];
    objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    const pageIds = [];
    for (let i = 0; i < pageCount; i += 1) pageIds.push(5 + i * 2);
    objects[2] = '<< /Type /Pages /Kids [' + pageIds.map((id) => id + ' 0 R').join(' ') + '] /Count ' + pageCount + ' >>';
    objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    this.pages.forEach((ops, index) => {
      const pageId = 5 + index * 2;
      const contentId = pageId + 1;
      const content = ops.join('\n');
      objects[pageId] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + this.width + ' ' + this.height +
        '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentId + ' 0 R >>';
      objects[contentId] = '<< /Length ' + Buffer.byteLength(content, 'latin1') + ' >>\nstream\n' + content + '\nendstream';
    });
    const count = objects.length - 1;
    const chunks = [];
    let offset = 0;
    function write(value) {
      const buffer = Buffer.from(value, 'latin1');
      chunks.push(buffer);
      offset += buffer.length;
    }
    write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const offsets = [0];
    for (let id = 1; id <= count; id += 1) {
      offsets[id] = offset;
      write(id + ' 0 obj\n' + objects[id] + '\nendobj\n');
    }
    const xrefOffset = offset;
    write('xref\n0 ' + (count + 1) + '\n0000000000 65535 f \n');
    for (let id = 1; id <= count; id += 1) {
      write(String(offsets[id]).padStart(10, '0') + ' 00000 n \n');
    }
    write('trailer\n<< /Size ' + (count + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n');
    return Buffer.concat(chunks);
  }
}

function breakKindLabel(kind) {
  return { break: 'Pausa', meal: 'Comida', rest: 'Descanso' }[kind] || kind;
}

function punchLabel(kind) {
  return kind === 'in' ? 'Entrada' : kind === 'out' ? 'Salida' : kind;
}

function renderPdf(document) {
  const pdf = new PdfLayout();
  const hash = document.integrity.hash;
  pdf.text('EXPEDIENTE FORMAL DE REGISTRO DE JORNADA', { size: 16, bold: true, gapAfter: 2 });
  pdf.text('Documento electrónico generado por Tlapo', { size: 9, gray: 0.4, gapAfter: 8 });
  pdf.rule();
  pdf.text('Formato: ' + document.format + ' · Versión: ' + document.formatVersion, { size: 9, gapAfter: 1 });
  pdf.text('Periodo: ' + document.period.label, { size: 9, gapAfter: 1 });
  pdf.text('Zona horaria: ' + document.timezone, { size: 9, gapAfter: 1 });
  pdf.text('Generado: ' + document.generatedAtLocal + ' · Por: ' + document.generatedBy.role + ' ' + document.generatedBy.label, { size: 9, gapAfter: 1 });
  pdf.text('Hash de integridad (SHA-256): ' + hash, { size: 8, gray: 0.25, gapAfter: 5 });
  pdf.heading('Empresa', 12);
  pdf.text('Nombre: ' + (document.company.name || 'No registrado'), { size: 9.3, gapAfter: 1 });
  pdf.text('Razón social: ' + (document.company.legalName || 'No registrada'), { size: 9.3, gapAfter: 1 });
  pdf.text('RFC: ' + (document.company.rfc || 'No registrado'), { size: 9.3, gapAfter: 1 });
  pdf.text('Domicilio: ' + (document.company.legalAddress || 'No registrado'), { size: 9.3, gapAfter: 1 });
  pdf.text('Representante legal: ' + (document.company.legalRepresentative || 'No registrado'), { size: 9.3, gapAfter: 6 });
  pdf.heading('Resumen general', 12);
  const total = document.summary || {};
  pdf.text('Empleados en el expediente: ' + (total.employeeCount || 0) + ' · Jornadas: ' + (total.journeyCount || 0) +
    ' (abiertas: ' + (total.openCount || 0) + ')', { size: 9.3, gapAfter: 1 });
  pdf.text('Ordinarias: ' + durationLabel(total.ordinaryMs) + ' · Extra doble: ' + durationLabel(total.overtimeDoubleMs) +
    ' · Extra triple: ' + durationLabel(total.overtimeTripleMs), { size: 9.3, gapAfter: 1 });
  pdf.text('Descansos: ' + durationLabel(total.breakMs) + ' · Total trabajado: ' + durationLabel(total.workedMs), { size: 9.3, gapAfter: 8 });

  for (const employee of document.employees) {
    pdf.heading('Empleado: ' + employee.name + ' (' + employee.code + ')', 12);
    pdf.text('ID: ' + employee.id + ' · Puesto: ' + (employee.role || 'No registrado') + ' · ' + (employee.active ? 'Activo' : 'Inactivo'), { size: 9, gapAfter: 1 });
    const summary = employee.summary;
    pdf.text('Jornadas: ' + summary.journeyCount + ' · Ordinarias: ' + durationLabel(summary.ordinaryMs) +
      ' · Extra doble: ' + durationLabel(summary.overtimeDoubleMs) + ' · Extra triple: ' + durationLabel(summary.overtimeTripleMs), { size: 9, gapAfter: 1 });
    pdf.text('Descansos: ' + durationLabel(summary.breakMs) + ' · Total trabajado: ' + durationLabel(summary.workedMs), { size: 9, gapAfter: 5 });

    pdf.heading('Jornadas', 10.5);
    if (!employee.journeys.length) pdf.text('Sin jornadas en el periodo.', { size: 9, gray: 0.35, gapAfter: 3 });
    for (const journey of employee.journeys) {
      const span = journey.open
        ? 'Entrada ' + (journey.inTime || 'sin registro') + ' · Jornada abierta'
        : 'Entrada ' + (journey.inTime || '') + ' · Salida ' + (journey.outTime || '');
      pdf.text(journey.dateKey + ' · ' + span + (journey.shift ? ' · Turno: ' + journey.shift.name : ''), { size: 9.1, bold: true, gapAfter: 0 });
      pdf.text('Ordinarias: ' + durationLabel(journey.ordinaryMs) + ' · Extra doble: ' + durationLabel(journey.overtimeDoubleMs) +
        ' · Extra triple: ' + durationLabel(journey.overtimeTripleMs) + ' · Descanso: ' + durationLabel(journey.breakMs) +
        ' · Trabajado: ' + durationLabel(journey.workedMs), { size: 8.7, gray: 0.2, gapAfter: 3 });
    }
    pdf.heading('Descansos', 10.5);
    if (!employee.breaks.length) pdf.text('Sin descansos registrados en el periodo.', { size: 9, gray: 0.35, gapAfter: 3 });
    for (const item of employee.breaks) {
      pdf.text(item.dateKey + ' · ' + item.startTime + ' a ' + item.endTime + ' · ' + breakKindLabel(item.kind) +
        ' · ' + item.minutes + ' min' + (item.note ? ' · ' + item.note : ''), { size: 8.8, gapAfter: 1 });
    }
    pdf.heading('Incidencias', 10.5);
    if (!employee.incidents.length) pdf.text('Sin incidencias registradas en el periodo.', { size: 9, gray: 0.35, gapAfter: 3 });
    for (const item of employee.incidents) {
      pdf.text(item.startDateKey + (item.endDateKey && item.endDateKey !== item.startDateKey ? ' a ' + item.endDateKey : '') +
        ' · ' + item.typeName + ' · ' + item.reason + (item.evidence ? ' · Evidencia: ' + item.evidence : ''), { size: 8.8, gapAfter: 1 });
    }
    pdf.heading('Correcciones y anulaciones', 10.5);
    if (!employee.corrections.length && !employee.voidedPunches.length) {
      pdf.text('Sin correcciones ni anulaciones en el periodo.', { size: 9, gray: 0.35, gapAfter: 3 });
    }
    for (const item of employee.corrections) {
      pdf.text('Marca #' + item.id + ' · ' + punchLabel(item.kind) + ' · ' + item.dateKey + ' ' + item.time +
        ' · ' + item.source + ' · ' + item.status + (item.note ? ' · Motivo: ' + item.note : '') +
        (item.alternativeEvidence ? ' · Evidencia: ' + item.alternativeEvidence : '') +
        (item.alternativeResponsible ? ' · Responsable: ' + item.alternativeResponsible : '') +
        (item.regularized ? ' · Regularizada' : ''), { size: 8.6, gapAfter: 1 });
    }
    for (const item of employee.voidedPunches) {
      pdf.text('Anulada #' + item.id + ' · ' + punchLabel(item.kind) + ' · ' + item.dateKey + ' ' + item.time +
        ' · Motivo: ' + (item.voidReason || 'No registrado'), { size: 8.6, gapAfter: 1 });
    }
    pdf.heading('Aceptaciones semanales', 10.5);
    if (!employee.weeklyReports.length) pdf.text('Sin reportes semanales en el periodo.', { size: 9, gray: 0.35, gapAfter: 3 });
    for (const item of employee.weeklyReports) {
      const acceptance = item.acceptance;
      pdf.text('Semana ' + item.weekStart + ' a ' + item.weekEnd + ' · Hash del reporte: ' + item.reportHash, { size: 8.3, gray: 0.2, gapAfter: 0 });
      pdf.text(acceptance
        ? 'Aceptación: ' + (acceptance.acceptedAt ? time.isoLocal(acceptance.acceptedAt, document.timezone) : '') +
          ' · Método: ' + acceptance.method + ' · Coincide: ' + (acceptance.matches ? 'Sí' : 'No') + ' · Hash aceptado: ' + acceptance.hash
        : 'Aceptación: sin acuse para esta semana.', { size: 8.3, gapAfter: 2 });
    }
    pdf.space(5);
    pdf.rule();
  }

  pdf.heading('Integridad del documento', 12);
  pdf.text('Algoritmo: ' + document.integrity.algorithm + ' · Canonicalización: ' + document.integrity.canonicalization +
    ' · Ámbito: ' + document.integrity.scope, { size: 8.8, gapAfter: 2 });
  pdf.text('SHA-256: ' + hash, { size: 8.8, bold: true, gapAfter: 3 });
  pdf.text('El hash corresponde al JSON canónico del expediente sin el bloque integrity. El mismo valor se conserva en el JSON y el CSV del periodo.', { size: 8.3, gray: 0.3, gapAfter: 4 });
  return pdf.toBuffer('TLAPO · Expediente formal de jornada · v' + document.formatVersion + ' · SHA-256 ' + hash);
}

module.exports = {
  FORMAT_ID,
  FORMAT_VERSION,
  stableStringify,
  documentHash,
  verifyDocument,
  withIntegrity,
  resolvePeriod,
  durationLabel,
  minutesLabel,
  renderCsv,
  renderPdf
};

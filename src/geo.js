'use strict';

const EARTH_RADIUS_M = 6371000;

function toRadians(degrees) {
  return degrees * Math.PI / 180;
}

function haversineMeters(lat1, lon1, lat2, lon2) {
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function isValidCoordinate(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
}

async function classifyLocation(db, companyId, lat, lon) {
  if (!isValidCoordinate(lat, lon)) {
    return { kind: 'unknown', label: null, siteId: null };
  }
  const sites = await db.prepare('SELECT * FROM sites WHERE company_id = ? AND active = 1').all(companyId);
  let best = null;
  for (const site of sites) {
    const distance = haversineMeters(lat, lon, site.lat, site.lon);
    if (distance <= site.radius_m && (!best || distance < best.distance)) {
      best = { site, distance };
    }
  }
  if (best) {
    return {
      kind: 'site',
      label: best.site.name,
      siteId: best.site.id,
      distanceMeters: Math.round(best.distance)
    };
  }
  return { kind: 'external', label: null, siteId: null };
}

function locationKindLabel(kind) {
  return {
    site: 'Empresa',
    external: 'Visita exterior',
    kiosk: 'Kiosco',
    unknown: 'Sin ubicación'
  }[kind] || 'Sin ubicación';
}

function locationFullLabel(kind, label) {
  const base = locationKindLabel(kind);
  if (kind === 'site' && label) return base + ' · ' + label;
  return base;
}

module.exports = {
  haversineMeters,
  isValidCoordinate,
  classifyLocation,
  locationKindLabel,
  locationFullLabel
};

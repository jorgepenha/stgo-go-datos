// Descarga y procesamiento de las ciclovías de la Región Metropolitana desde OpenStreetMap.
// Este archivo lo usan tanto la app como el script `npm run ciclovias` (por eso usa module.exports).

const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

// Tipos: 0 = segregada, 1 = pintada en la calzada, 2 = compartida / vereda
// Puntos de interés: 0 = biciestacionamiento, 1 = taller / tienda, 2 = estación de reparación
const POI_TYPES = [
  { key: 'estacionamiento', label: 'Biciestacionamientos', single: 'Biciestacionamiento', icon: '🅿️', color: '#0ea5e9' },
  { key: 'taller', label: 'Talleres y tiendas', single: 'Taller de bicicletas', icon: '🔧', color: '#f97316' },
  { key: 'reparacion', label: 'Estaciones de reparación', single: 'Estación de reparación', icon: '🛠️', color: '#64748b' },
];

const TYPES = [
  { key: 'segregada', label: 'Segregada', color: '#16a34a' },
  { key: 'pintada', label: 'Pintada en calzada', color: '#f59e0b' },
  { key: 'compartida', label: 'Compartida / vereda', color: '#8b5cf6' },
];

function buildQuery() {
  return `[out:json][timeout:240];
area["ISO3166-2"="CL-RM"]->.rm;
(
  way["highway"="cycleway"](area.rm);
  way["cycleway"~"^(lane|track|opposite_lane|shared_lane|share_busway)$"](area.rm);
  way["cycleway:left"~"^(lane|track|shared_lane)$"](area.rm);
  way["cycleway:right"~"^(lane|track|shared_lane)$"](area.rm);
  way["cycleway:both"~"^(lane|track|shared_lane)$"](area.rm);
  way["bicycle"="designated"]["highway"~"^(path|footway|pedestrian)$"](area.rm);
)->.c;
.c out tags geom;
(
  node["amenity"="bicycle_parking"](area.rm);
  way["amenity"="bicycle_parking"](area.rm);
  node["shop"="bicycle"](area.rm);
  way["shop"="bicycle"](area.rm);
  node["amenity"="bicycle_repair_station"](area.rm);
)->.p;
.p out tags center;`;
}

function classify(t) {
  const side = [t.cycleway, t['cycleway:left'], t['cycleway:right'], t['cycleway:both']].filter(Boolean);
  if (t.highway === 'cycleway') {
    if (t.footway === 'sidewalk' || t.cycleway === 'sidewalk' || t.segregated === 'no') return 2;
    return 0;
  }
  if (side.includes('track')) return 0;
  if (side.some((v) => v === 'lane' || v === 'opposite_lane')) return 1;
  if (side.some((v) => v === 'shared_lane' || v === 'share_busway')) return 2;
  if (t.bicycle === 'designated') return 2;
  return -1;
}

// Simplificación Douglas-Peucker (tolerancia en metros) para que el mapa sea más liviano
function simplify(pts, tol) {
  if (pts.length <= 2) return pts;
  const lat0 = pts[0][0] * Math.PI / 180;
  const kx = Math.cos(lat0) * 111320, ky = 110540;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[a][1] * kx, ay = pts[a][0] * ky, bx = pts[b][1] * kx, by = pts[b][0] * ky;
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let maxD = 0, idx = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i][1] * kx, py = pts[i][0] * ky;
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = ax + t * dx - px, ey = ay + t * dy - py;
      const d = Math.sqrt(ex * ex + ey * ey);
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD > tol && idx > 0) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function poiKind(t) {
  if (t.amenity === 'bicycle_parking') return 0;
  if (t.shop === 'bicycle') return 1;
  if (t.amenity === 'bicycle_repair_station') return 2;
  return -1;
}

// Convierte la respuesta de Overpass a un formato compacto:
// { v:2, updated,
//   ways: [[tipo, nombre, [lat1e5, lon1e5, lat1e5, lon1e5, ...]], ...],
//   pois: [[tipo, lat1e5, lon1e5, nombre, detalle], ...] }
function processOverpass(json) {
  const ways = [], pois = [];
  for (const el of json.elements || []) {
    const t = el.tags || {};
    const kind = poiKind(t);
    if (kind >= 0) {
      const lat = el.type === 'node' ? el.lat : el.center && el.center.lat;
      const lon = el.type === 'node' ? el.lon : el.center && el.center.lon;
      if (lat == null || lon == null) continue;
      const det = [];
      if (kind === 0) {
        if (t.capacity) det.push(`${t.capacity} cupos`);
        if (t.covered === 'yes') det.push('techado');
        if (t.access === 'customers') det.push('solo clientes');
        else if (t.access === 'private') det.push('privado');
      } else {
        if (t.opening_hours) det.push(`Horario: ${t.opening_hours}`);
        if (t['service:bicycle:repair'] === 'yes') det.push('reparación');
        if (t.phone || t['contact:phone']) det.push(t.phone || t['contact:phone']);
      }
      pois.push([kind, Math.round(lat * 1e5), Math.round(lon * 1e5), t.name || '', det.join(' · ')]);
      continue;
    }
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
    const type = classify(el.tags || {});
    if (type < 0) continue;
    const pts = simplify(el.geometry.map((g) => [g.lat, g.lon]), 2.5);
    const flat = [];
    for (const [la, lo] of pts) flat.push(Math.round(la * 1e5), Math.round(lo * 1e5));
    ways.push([type, (el.tags && el.tags.name) || '', flat]);
  }
  return { v: 2, updated: new Date().toISOString(), ways, pois };
}

async function downloadCycleways(fetchFn) {
  const f = fetchFn || fetch;
  const body = 'data=' + encodeURIComponent(buildQuery());
  let lastErr;
  for (const url of OVERPASS_URLS) {
    try {
      const r = await f(url, {
        method: 'POST',
        body,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'STGO-GO/1.0' },
      });
      if (!r.ok) throw new Error('HTTP ' + r.status + ' en ' + url);
      const json = await r.json();
      const data = processOverpass(json);
      if (!data.ways.length) throw new Error('Respuesta vacía de ' + url);
      return data;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('No se pudo descargar');
}

// Pasa del formato compacto a objetos listos para el mapa
function decode(data) {
  const out = [];
  (data.ways || []).forEach(([type, name, flat], id) => {
    const coords = [];
    let s = 90, n = -90, w = 180, e = -180, len = 0;
    for (let i = 0; i < flat.length; i += 2) {
      const latitude = flat[i] / 1e5, longitude = flat[i + 1] / 1e5;
      if (coords.length) {
        const p = coords[coords.length - 1];
        const dLat = (latitude - p.latitude) * 110540;
        const dLon = (longitude - p.longitude) * 111320 * Math.cos(latitude * Math.PI / 180);
        len += Math.sqrt(dLat * dLat + dLon * dLon);
      }
      coords.push({ latitude, longitude });
      s = Math.min(s, latitude); n = Math.max(n, latitude);
      w = Math.min(w, longitude); e = Math.max(e, longitude);
    }
    out.push({ id, type, name, coords, bbox: [s, w, n, e], length: len });
  });
  return out;
}

function decodePois(data) {
  return (data && data.pois ? data.pois : []).map(([kind, la, lo, name, detail], id) => ({
    id, kind, latitude: la / 1e5, longitude: lo / 1e5, name, detail,
  }));
}

module.exports = { TYPES, POI_TYPES, decodePois, buildQuery, classify, simplify, processOverpass, downloadCycleways, decode };

// Descarga las ciclovías de la RM desde OpenStreetMap (Overpass) y las publica en docs/
// para que GitHub Pages las sirva a la app STGO GO.
// Uso local: npm run actualizar   ·   En GitHub: lo ejecuta la Action cada semana.
const fs = require('fs');
const path = require('path');
const { downloadCycleways, TYPES, POI_TYPES } = require('./cyclewayData');

const MIN_WAYS = 500; // si llegan menos tramos, algo salió mal: no se reemplazan los datos buenos

(async () => {
  const out = path.join(__dirname, '..', 'docs');
  fs.mkdirSync(out, { recursive: true });
  console.log('Descargando desde Overpass…');
  const data = await downloadCycleways();
  if (!data.ways || data.ways.length < MIN_WAYS) {
    console.error(`Solo llegaron ${data.ways ? data.ways.length : 0} tramos; no se publica nada.`);
    process.exit(1);
  }
  const json = JSON.stringify(data);
  fs.writeFileSync(path.join(out, 'ciclovias.json'), json);
  const counts = TYPES.map((t, i) => ({ tipo: t.key, tramos: data.ways.filter((w) => w[0] === i).length }));
  const pois = POI_TYPES.map((t, i) => ({ tipo: t.key, puntos: (data.pois || []).filter((p) => p[0] === i).length }));
  const meta = { updated: data.updated, v: data.v, ways: data.ways.length, pois: (data.pois || []).length, bytes: Buffer.byteLength(json), counts, poiCounts: pois };
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta, null, 2));
  console.log(`Listo: ${meta.ways} tramos y ${meta.pois} puntos (${(meta.bytes / 1e6).toFixed(1)} MB)`);
})().catch((e) => { console.error('Error:', e.message); process.exit(1); });

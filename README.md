# stgo-go-datos

Datos que usa la app **STGO GO**: ciclovías, biciestacionamientos y talleres de la Región Metropolitana,
descargados de OpenStreetMap y publicados con GitHub Pages.

- Una GitHub Action los actualiza **todos los lunes** (y se puede ejecutar a mano en *Actions → Actualizar ciclovías → Run workflow*).
- La app los descarga desde `https://<tu-usuario>.github.io/stgo-go-datos/ciclovias.json`.
- Así cada teléfono no consulta los servidores públicos de Overpass: solo GitHub, una vez por semana.

Datos © colaboradores de OpenStreetMap, licencia [ODbL](https://opendatacommons.org/licenses/odbl/).

// Regenradar: OpenStreetMap-Karte, darüber Regen, Wolken und Sonne.
// Regen: Radardaten des Deutschen Wetterdienstes über Bright Sky, als Zahlen statt als Bilder. Eine Abfrage liefert
// alle rund 36 Zeitpunkte (letzte Stunde und 2 Stunden Vorhersage, alle 5 Minuten), geladen wird nur der Kartenausschnitt.
// Der Kartendienst des DWD (bis 0.4.x) brauchte je Bild 1 bis über 40 Sekunden.
// Wolken und Sonne, dazu Regen nach dem Ende der Radarvorhersage (bis 24 Stunden): Wettermodell von Open-Meteo auf einem Punktraster.

import { fetchRadar, fetchSky } from './api.js';
import { getCache, setCache } from './store.js';
import { openSheet } from './sheet.js';

// ---- Radarraster des DWD: 1 km je Feld, polarstereografisch (WGS84), Zeile 0 im Norden, Spalte 0 im Westen ----
const ROWS = 1200, COLS = 1100;
const A = 6378137, B = 6356752.3142451802, E = Math.sqrt(1 - (B / A) ** 2);
const RAD = Math.PI / 180;
const tt = (p) => Math.tan(Math.PI / 4 - p / 2) / Math.pow((1 - E * Math.sin(p)) / (1 + E * Math.sin(p)), E / 2);
const SCALE = A * Math.cos(60 * RAD) / Math.sqrt(1 - (E * Math.sin(60 * RAD)) ** 2) / tt(60 * RAD) / 1000;
function toGrid(lat, lon) {
  const r = SCALE * tt(lat * RAD), l = (lon - 10) * RAD;
  return { col: r * Math.sin(l) + 543.19683521776402, row: r * Math.cos(l) - 3622.5888619310018 };
}

// Umkehrung: Zeile und Spalte -> [Breite, Länge]
function lonLat(row, col) {
  const x = col - 543.19683521776402, y = row + 3622.5888619310018, t = Math.hypot(x, y) / SCALE;
  let p = Math.PI / 2 - 2 * Math.atan(t);
  for (let i = 0; i < 6; i++) p = Math.PI / 2 - 2 * Math.atan(t * Math.pow((1 - E * Math.sin(p)) / (1 + E * Math.sin(p)), E / 2));
  return [p / RAD, 10 + Math.atan2(x, y) / RAD];
}
// Umriss des Radargebiets (Deutschland und Umgebung)
function radarEdge() {
  const k = [0, 0.25, 0.5, 0.75], r = ROWS - 1, c = COLS - 1;
  return [...k.map((f) => lonLat(0, f * c)), ...k.map((f) => lonLat(f * r, c)), ...k.map((f) => lonLat(r, c - f * c)), ...k.map((f) => lonLat(r - f * r, 0))];
}

const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2));
const latOf = (y) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RAD;

// Kartenausschnitt { south, north, west, east } -> Felder { top, left, bottom, right } mit Rand, oder null außerhalb
function areaOf(v, margin) {
  const lons = [v.west, (v.west + v.east) / 2, v.east];
  const p = lons.flatMap((lon) => [toGrid(v.north, lon), toGrid(v.south, lon)]);
  const a = {
    top: Math.max(0, Math.floor(Math.min(...p.map((q) => q.row)) - margin)), bottom: Math.min(ROWS - 1, Math.ceil(Math.max(...p.map((q) => q.row)) + margin)),
    left: Math.max(0, Math.floor(Math.min(...p.map((q) => q.col)) - margin)), right: Math.min(COLS - 1, Math.ceil(Math.max(...p.map((q) => q.col)) + margin)),
  };
  return a.bottom - a.top > 2 && a.right - a.left > 2 ? a : null;
}
const inside = (a, b) => a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right;

// Regenfarben: Blau, je dunkler desto stärker, ab 5 mm/h Lila, ab 15 mm/h Rot. LIMITS = untere Grenzen in mm/h
const LIMITS = [0.1, 0.2, 0.4, 1, 2, 3, 5, 7.5, 10, 15, 30, 45, 75, 100, 150];
const RAIN_COLORS = ['9fd0f7', '74b5f0', '4a97e6', '2a78d6', '1a5bb8', '174697', '4a2f9c', '7a2aa6', 'a8269f', 'd11f7c', 'e0123f', 'c00d35', '9a0a2c', '780823', '5a061b'];
const RGB = RAIN_COLORS.map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)));
// Farbstufe zu einem Messwert (0,01 mm in 5 Minuten); 0 = trocken. Ab 4000 steht für „keine Daten“.
const LEVEL = new Uint8Array(4000);
for (let v = 1; v < 4000; v++) LEVEL[v] = LIMITS.filter((l) => v * 0.12 >= l).length;

// Legende direkt unter der Karte: je Stufe die Farben aus RAIN_COLORS [Name, Bereich in mm/h, erste und letzte Farbe]
const STEPS = [['leicht', 'bis 2', 0, 3], ['mäßig', '2 bis 10', 4, 7], ['stark', '10 bis 75', 8, 11], ['extrem', 'über 75', 12, 14]];
const legend = () => `<div class="radar-legend" role="group" aria-label="Legende">
      <div class="lhead"><b>Regen und Schnee</b><span>mm pro Stunde</span></div>
      <div class="lsteps">${STEPS.map(([name, range, a, b]) => `<div style="flex:${b - a + 1}"><span class="lbar" aria-hidden="true">${RAIN_COLORS.slice(a, b + 1).map((c) => `<i style="background:#${c}"></i>`).join('')}</span><b>${name}</b><small>${range}</small></div>`).join('')}</div>
      <div class="lsky" id="rsky"><span class="sw"><i style="background:linear-gradient(90deg,#fff3c4,#ffd65c)"></i>Sonne</span><span class="sw"><i style="background:linear-gradient(90deg,#e6e8eb,#a4a9b2)"></i>Wolken</span><button id="rtoggle" aria-pressed="true"></button></div>
    </div>`;

// Zahlen eines Zeitpunkts auspacken (base64, meist zlib-gepackt) und in Farbstufen umrechnen
async function levels(frame, packed) {
  const raw = Uint8Array.from(atob(frame.data), (c) => c.charCodeAt(0));
  const buf = packed ? await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer() : raw.buffer;
  const v = new Uint16Array(buf), out = new Uint8Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] < 4000 ? LEVEL[v[i]] : 0;
  return out;
}

// Zeichenfläche für einen Ausschnitt: welcher Bildpunkt (Web-Mercator) gehört zu welchem Feld des Rasters?
function makePlate(a) {
  // Grenzen in Länge/Breite: Das Raster liegt schräg, deshalb Ecken und Kantenmitten umrechnen
  const mr = (a.top + a.bottom) / 2, mc = Math.max(a.left, Math.min(a.right, 543));
  const pts = [a.top, mr, a.bottom].flatMap((r) => [a.left, mc, a.right].map((c) => lonLat(r, c)));
  const south = Math.min(...pts.map((p) => p[0])), north = Math.max(...pts.map((p) => p[0]));
  const west = Math.min(...pts.map((p) => p[1])), east = Math.max(...pts.map((p) => p[1]));
  const y0 = mercY(south), y1 = mercY(north), w0 = a.right - a.left + 1, h0 = a.bottom - a.top + 1;
  const W = Math.min(1000, Math.round(w0 * 1.6)), H = Math.round(W * (y1 - y0) / ((east - west) * RAD));
  const index = new Int32Array(W * H).fill(-1);
  const sin = new Float64Array(W), cos = new Float64Array(W);
  for (let x = 0; x < W; x++) { const l = (west + (x + 0.5) / W * (east - west) - 10) * RAD; sin[x] = Math.sin(l); cos[x] = Math.cos(l); }
  for (let y = 0; y < H; y++) {
    const r = SCALE * tt(latOf(y1 - (y + 0.5) / H * (y1 - y0)) * RAD);
    for (let x = 0; x < W; x++) {
      const c = Math.round(r * sin[x] + 543.19683521776402) - a.left, q = Math.round(r * cos[x] - 3622.5888619310018) - a.top;
      if (c >= 0 && c < w0 && q >= 0 && q < h0) index[y * W + x] = q * w0 + c;
    }
  }
  return { W, H, index, bounds: [[south, west], [north, east]] };
}

function drawRain(canvas, plate, lv) {
  canvas.width = plate.W; canvas.height = plate.H;
  const q = canvas.getContext('2d'), d = q.createImageData(plate.W, plate.H), p = d.data;
  for (let i = 0, n = plate.index.length; i < n; i++) {
    const k = plate.index[i] < 0 ? 0 : lv[plate.index[i]];
    if (!k) continue;
    const c = RGB[k - 1], j = i * 4;
    p[j] = c[0]; p[j + 1] = c[1]; p[j + 2] = c[2]; p[j + 3] = 235;
  }
  q.putImageData(d, 0, 0);
}

// ---- Wolken und Sonne ----

// Drei Raster: fein rund um den Ort (rund 30 km), mittel für Deutschland (rund 100 km) und grob für Europa (rund 250 km).
// Die gröberen werden erst geladen, wenn man so weit herauszoomt. Zusammen 520 Punkte, frei sind 600 je Minute.
const WIDE = { south: 45.6, north: 56.2, west: 1.5, east: 18.5, nx: 11, ny: 13 };
// Um den Ort herum, auf 5 Grad gerundet (für Deutschland: 34 bis 66 Nord, 14 West bis 34 Ost). Weiter lässt sich die Karte nicht schieben.
const farGrid = (p) => {
  const la = Math.max(-60, Math.min(60, Math.round(p.lat / 5) * 5)), lo = Math.round(p.lon / 5) * 5;
  return { south: la - 16, north: la + 16, west: lo - 24, east: lo + 24, nx: 16, ny: 13 };
};
const nearGrid = (p) => ({ south: p.lat - 1.6, north: p.lat + 1.6, west: p.lon - 2.4, east: p.lon + 2.4, nx: 13, ny: 13 });
// Jeder Punkt zählt beim Anbieter als Abfrage. Deshalb eine Stunde auf dem Gerät merken, auch über einen Neustart.
async function loadGrid(id, g) {
  const key = 'r24,' + [g.south, g.west, g.nx, g.ny].map((v) => v.toFixed(2)).join();
  const c = getCache(id);
  if (c && c.key === key && Date.now() - c.at < 3600e3) return c.data;
  const data = await fetchSky(g);
  setCache(id, { key, at: Date.now(), data });
  return data;
}

// Raster zum Zeitpunkt t: je Punkt Wolkendichte und Sonne, beides 0 bis 1, und Niederschlag in mm/h
function skyAt(g, t) {
  const at = (rows, n, time) => {
    const f = Math.max(0, Math.min(g.times.length - 1.001, (time - g.times[0]) / 3600e3)), k = Math.floor(f);
    return (rows[n][k] || 0) * (1 - f + k) + (rows[n][k + 1] || 0) * (f - k);
  };
  const cloud = [], sun = [], rain = [];
  for (let n = 0; n < g.nx * g.ny; n++) {
    // Tiefe Wolken decken voll, hohe Schleier kaum
    cloud.push(1 - (1 - at(g.low, n, t) / 100 * 0.95) * (1 - at(g.mid, n, t) / 100 * 0.75) * (1 - at(g.high, n, t) / 100 * 0.2));
    // Anteil der direkten Sonne an dem, was oben an der Lufthülle ankommt. Strahlung gilt für die Stunde davor: Mitte 30 min früher
    const mid = t + 1800e3, top = at(g.top, n, mid);
    sun.push(top > 5 ? Math.min(1, at(g.sun, n, mid) / top / 0.38) * Math.min(1, top / 60) : 0);
    rain.push(at(g.rain, n, mid));
  }
  return { ...g, cloud, sun, rain };
}

const ease = (z) => z * z * (3 - 2 * z);
function sample(g, v, lat, lon) {
  const u = Math.max(0, Math.min(g.nx - 1.001, (lon - g.west) / (g.east - g.west) * (g.nx - 1)));
  const w = Math.max(0, Math.min(g.ny - 1.001, (g.north - lat) / (g.north - g.south) * (g.ny - 1)));
  const x = Math.floor(u), y = Math.floor(w), a = ease(u - x), b = ease(w - y), i = y * g.nx + x;
  return (v[i] * (1 - a) + v[i + 1] * a) * (1 - b) + (v[i + g.nx] * (1 - a) + v[i + g.nx + 1] * a) * b;
}

// Wolken (grau) und Sonne (gelb) oder Regen (wet) zum Zeitpunkt t zeichnen. raws: geladene Raster vom feinsten zum gröbsten.
// Jedes Raster läuft am Rand weich aus: ins nächstgröbere, oder ins Durchsichtige. Liefert die Grenzen der Zeichnung.
function drawModel(canvas, raws, t, wet) {
  const grids = raws.map((r) => skyAt(r, t)), g = grids[grids.length - 1];
  const edge = grids.map((q) => [(q.north - q.south) * 0.08, (q.east - q.west) * 0.08]);
  const y0 = mercY(g.south), y1 = mercY(g.north), W = [wet ? 260 : 160, 300, 440][grids.length - 1], H = Math.round(W * (y1 - y0) / ((g.east - g.west) * RAD));
  canvas.width = W; canvas.height = H;
  const q = canvas.getContext('2d'), d = q.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = latOf(y1 - (y + 0.5) / H * (y1 - y0));
    for (let x = 0; x < W; x++) {
      const lon = g.west + (x + 0.5) / W * (g.east - g.west);
      let cloud = 0, sun = 0, rain = 0, show = 0;
      for (let n = 0; n < grids.length && show < 0.999; n++) {
        const r = grids[n], k = ease(Math.max(0, Math.min(1, (lat - r.south) / edge[n][0], (r.north - lat) / edge[n][0], (lon - r.west) / edge[n][1], (r.east - lon) / edge[n][1]))) * (1 - show);
        if (k <= 0) continue;
        show += k;
        if (wet) rain += sample(r, r.rain, lat, lon) * k;
        else { cloud += sample(r, r.cloud, lat, lon) * k; sun += sample(r, r.sun, lat, lon) * k; }
      }
      if (!show) continue;
      if (wet) {
        let n = 0;
        while (n < LIMITS.length && rain / show >= LIMITS[n]) n++;
        if (n) { const i = (y * W + x) * 4, c = RGB[n - 1]; d.data[i] = c[0]; d.data[i + 1] = c[1]; d.data[i + 2] = c[2]; d.data[i + 3] = 215 * show; }
        continue;
      }
      cloud /= show; sun /= show;
      const ac = 0.6 * cloud * cloud * (1 - 0.9 * sun), as = 0.85 * sun * (1 - ac), a = ac + as, i = (y * W + x) * 4;
      if (a <= 0) continue;
      d.data[i] = (140 * ac + 255 * as) / a; d.data[i + 1] = (147 * ac + 214 * as) / a; d.data[i + 2] = (158 * ac + 92 * as) / a; d.data[i + 3] = a * show * 255;
    }
  }
  q.putImageData(d, 0, 0);
  return [[g.south, g.west], [g.north, g.east]];
}

// „Wolken und Sonne“ ein oder aus, merkt sich das Gerät
const SKY_KEY = 'sonnenfenster.radarsky';
const skyWanted = () => { try { return localStorage.getItem(SKY_KEY) !== '0'; } catch (e) { return true; } };

const MIN = 60e3;
const pad2 = (n) => String(n).padStart(2, '0');
const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const dayClock = (t) => (new Date(t).getDate() === new Date().getDate() ? '' : DAYS[new Date(t).getDay()] + ' ') + clock(t); // „So 3:00“, heute ohne Tag
const clock = (t) => { const d = new Date(t); return d.getHours() + ':' + pad2(d.getMinutes()); };

// Erklärung hinter dem Info-Knopf
export function radarInfo() {
  const t = (x) => `<p class="sheet-text">${x}</p>`;
  openSheet('So liest du das Radar',
    t('<b>Zeit:</b> Der Schieber zeigt die letzte Stunde und die Vorhersage für 24 Stunden. ▶️ spielt alles ab.')
    + t('<b>Regen und Schnee</b> sind vom Radar des Deutschen Wetterdienstes gemessen. Auch die Vorhersage für die ersten zwei Stunden kommt vom Radar. Das reicht nur bis zur gestrichelten Linie rund um Deutschland. Dahinter kann es regnen, auch wenn nichts eingezeichnet ist.')
    + t('<b>Ab etwa zwei Stunden</b> kommt der Regen aus dem Wettermodell, in Schritten von einer Stunde. Das ist viel gröber: Es zeigt, wann und wo ungefähr Regen kommt. Einzelne Schauer können auch woanders niedergehen.')
    + t('<b>Sonne und Wolken</b> kommen aus dem Wettermodell und sind viel gröber: Je kräftiger die Farbe, desto mehr Sonne oder Wolken. Sie zeigen, wo es eher sonnig oder trüb ist, keine einzelnen Wolken. Weit herausgezoomt ist das Bild noch gröber.'));
}

export function mountRadar(root, place) {
  const L = window.L;
  root.innerHTML = `
    <div class="radar-wrap"><div id="map"></div><span id="rstatus" role="status"></span></div>
    ${legend()}
    <div class="radar-ctl">
      <button class="iconbtn" id="rplay" aria-label="Abspielen">▶️</button>
      <div class="rtrack"><input type="range" id="rslider" min="0" max="0" value="0" aria-label="Zeitpunkt"><div id="rticks" aria-hidden="true"></div></div>
      <div class="radar-time" id="rtime">…</div>
    </div>`;

  if (!L) { root.querySelector('#map').innerHTML = '<p class="notice">Die Karte konnte nicht geladen werden.</p>'; return () => {}; }

  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([place.lat, place.lon], 8);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 12, minZoom: 5,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Radar © <a href="https://www.dwd.de">DWD</a> · Wolken: <a href="https://open-meteo.com/">Open-Meteo</a>',
  }).addTo(map);
  L.circleMarker([place.lat, place.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#1b64be', fillOpacity: 1, pane: 'markerPane' }).addTo(map);

  // Nicht weiter schieben, als es Wolkendaten gibt
  const far = farGrid(place);
  map.setMaxBounds([[far.south, far.west], [far.north, far.east]]);
  map.options.maxBoundsViscosity = 1;
  // Radargrenze: dahinter gibt es keine Regendaten, das darf nicht nach „trocken“ aussehen
  const edge = L.polygon(radarEdge(), { pane: 'markerPane', fill: false, color: '#33475c', weight: 1.5, dashArray: '5 5', interactive: false }).addTo(map);

  const slider = root.querySelector('#rslider'), label = root.querySelector('#rtime'), status = root.querySelector('#rstatus'), play = root.querySelector('#rplay');
  const toggle = root.querySelector('#rtoggle'), skyLegend = root.querySelector('#rsky');
  let alive = true, timer = null;

  // Zeichenflächen direkt in die Karte legen (svgOverlay nimmt jedes Element): kein Umweg über Bilddateien
  const overlay = (z) => {
    const c = document.createElement('canvas');
    return { c, layer: L.svgOverlay(c, [[0, 0], [1, 1]], { interactive: false, zIndex: z, className: 'radar-canvas' }).addTo(map) };
  };
  // Die Seite füllt genau den Platz bis zur Menüleiste (CSS .radar-page); ändert er sich, zieht die Karte nach
  const watch = new ResizeObserver(() => map.invalidateSize({ animate: false }));
  watch.observe(root.querySelector('#map'));
  const skyO = overlay(1), rainO = overlay(2);

  // ---- Regen ----
  // radar: Zeitpunkte vom Radar; frames: dazu stündlich das Wettermodell bis 24 Stunden voraus (model: true)
  let area = null, radar = [], frames = [], plate = null, packed = true, cur = -1, wanted = 0, state = 'lädt …', at = 0, noRadar = false;

  const view = () => { const b = map.getBounds(); return { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() }; };

  async function loadRain() {
    const need = areaOf(view(), 0);
    if (!need) { if (!radar.length) { state = ''; noRadar = true; if (!frames.length) label.textContent = '…'; updateStatus(); } return; }
    if (area && inside(need, area) && Date.now() - at < 5 * MIN) return;
    // etwas mehr laden als sichtbar, damit kleines Verschieben ohne neue Abfrage geht
    const next = areaOf(view(), Math.max(40, (need.right - need.left) * 0.25)), my = ++wanted;
    state = 'lädt …'; updateStatus();
    try {
      const r = await fetchRadar(next);
      if (!alive || my !== wanted) return;
      area = next; radar = r.frames; packed = r.packed; plate = makePlate(next); at = Date.now(); state = '';
      arrange();
    } catch (e) {
      if (alive && my === wanted) { state = 'Radar nicht erreichbar'; updateStatus(); }
    }
  }

  // Radar und Wettermodell zu einer Zeitleiste verbinden; der gewählte Zeitpunkt bleibt stehen
  function arrange() {
    const keepT = frames[cur] && cur !== nowIndex() ? frames[cur].t : null, H = 3600e3, now = Date.now();
    const model = [];
    if (grids.some((x) => x.data)) {
      const from = radar.length ? radar[radar.length - 1].t + 20 * MIN : now - 30 * MIN;
      for (let t = Math.ceil(from / H) * H; t <= now + 24 * H; t += H) model.push({ t, fc: true, model: true });
    }
    frames = radar.concat(model);
    if (!frames.length) return;
    // Platz auf dem Schieber: Stundenschritte bekommen doppelt so viel wie 5-Minuten-Schritte, sonst sind sie mit dem Finger kaum zu treffen
    let p = 0;
    frames.forEach((f, i) => { if (i) p += f.model ? 2 : 1; f.pos = p; });
    slider.max = p;
    ticks();
    const i = keepT === null ? -1 : frames.findIndex((f) => f.t >= keepT);
    show(i >= 0 ? i : nowIndex());
  }

  // Beschriftung unter dem Schieber. Die Abstände sind ungleich: Radar alle 5 Minuten, Wettermodell stündlich
  function ticks() {
    const base = frames[nowIndex()].t, last = frames.length - 1;
    const put = [[base, 'jetzt'], [base + 2 * 3600e3, '+2 h'], [base + 12 * 3600e3, '+12 h'], [base + 24 * 3600e3, '+24 h']].map(([t, text]) => {
      let i = frames.findIndex((f) => f.t >= t - 10 * MIN);
      if (i < 0) i = frames[last].t > t - 90 * MIN ? last : -1;
      return i < 0 ? '' : `<span style="--p:${(frames[i].pos / (frames[last].pos || 1)).toFixed(3)}">${text}</span>`;
    });
    root.querySelector('#rticks').innerHTML = put.join('');
  }

  // Index der letzten Messung
  const nowIndex = () => Math.max(0, frames.findIndex((f) => f.fc) - 1);

  async function show(i) {
    const f = frames[i];
    if (!f) return;
    cur = i;
    slider.value = f.pos;
    label.innerHTML = dayClock(f.t) + ' Uhr<small>' + (f.model ? 'grobe Vorhersage' : f.fc ? 'Vorhersage' : i === nowIndex() ? 'letzte Messung' : 'gemessen') + '</small>';
    slider.setAttribute('aria-valuetext', label.textContent);
    edge.setStyle({ opacity: f.model ? 0 : 1 });
    updateStatus();
    paintSky();
    if (f.model) { paintModelRain(f.t); return; }
    const p = plate;
    try {
      if (!f.lv) { f.lv = await levels(f, packed); f.data = null; }
      if (alive && frames[cur] === f && plate === p) { rainO.layer.setBounds(L.latLngBounds(p.bounds)); drawRain(rainO.c, p, f.lv); }
    } catch (e) { state = 'Bild fehlt'; updateStatus(); }
  }

  function updateStatus() {
    const f = frames[cur];
    status.textContent = state || (f && f.model ? (noRadar ? 'Wettermodell, hier kein Radar' : 'Regen aus dem Wettermodell')
      : edge.getBounds().contains(map.getBounds()) ? '' : 'Regen nur innerhalb der Linie');
  }

  // ---- Wolken und Sonne ----
  // Vom feinsten zum gröbsten; das mittlere nur, wenn der Ort darin liegt
  const inWide = place.lat > WIDE.south + 1 && place.lat < WIDE.north - 1 && place.lon > WIDE.west + 1 && place.lon < WIDE.east - 1;
  const grids = [['himmel-nah', nearGrid(place)], ...(inWide ? [['himmel-weit', WIDE]] : []), ['himmel-fern', farGrid(place)]].map(([id, g]) => ({ id, g, data: null, busy: false }));
  let skyState = 'lädt', skyOn = skyWanted(), painted = '', retries = 0;

  // Auch bei ausgeblendeten Wolken laden: Der Regen ab zwei Stunden kommt aus denselben Daten
  async function loadSky() {
    const v = view();
    // Gröber als nötig wird nicht geladen: ein Raster nur, wenn der Ausschnitt über das nächstfeinere hinausragt
    const out = (g) => { const a = (g.north - g.south) * 0.08, b = (g.east - g.west) * 0.08; return v.south < g.south + a || v.north > g.north - a || v.west < g.west + b || v.east > g.east - b; };
    const jobs = grids.filter((x, i) => !x.data && !x.busy && (i === 0 || out(grids[i - 1].g)));
    if (!jobs.length) return;
    jobs.forEach((x) => { x.busy = true; });
    const done = await Promise.allSettled(jobs.map((x) => loadGrid(x.id, x.g).then((d) => { x.data = d; }).finally(() => { x.busy = false; })));
    if (!alive) return;
    skyState = grids.some((x) => x.data) ? 'da' : 'fehlt';
    // Nach einer Minute noch einmal versuchen (z. B. zu viele Abfragen in kurzer Zeit), höchstens zweimal
    if (done.some((r) => r.status === 'rejected') && retries++ < 2) setTimeout(() => { if (alive) loadSky(); }, 65e3);
    painted = '';
    updateToggle(); arrange(); paintSky();
  }

  const loaded = () => grids.filter((x) => x.data).map((x) => x.data);
  function paintModelRain(t) { rainO.layer.setBounds(L.latLngBounds(drawModel(rainO.c, loaded(), t, true))); }

  // Der Himmel ändert sich langsam: nur alle 15 Minuten neu zeichnen
  function paintSky() {
    const f = frames[cur], t = Math.round((f ? f.t : Date.now()) / (15 * MIN)) * 15 * MIN;
    skyO.layer.setOpacity(skyOn ? 1 : 0);
    if (!skyOn || painted === String(t) || !grids.some((x) => x.data)) return;
    skyO.layer.setBounds(L.latLngBounds(drawModel(skyO.c, loaded(), t, false)));
    painted = String(t);
  }

  function updateToggle() {
    toggle.disabled = skyOn && skyState !== 'da';
    toggle.setAttribute('aria-pressed', String(skyOn));
    toggle.textContent = !skyOn ? 'Sonne und Wolken zeigen' : skyState === 'lädt' ? 'wird geladen …' : skyState === 'fehlt' ? 'Sonne und Wolken nicht verfügbar' : 'ausblenden';
    toggle.setAttribute('aria-label', skyOn && skyState === 'da' ? 'Sonne und Wolken ausblenden' : toggle.textContent);
    skyLegend.classList.toggle('off', !skyOn || skyState === 'fehlt');
  }
  toggle.addEventListener('click', () => {
    skyOn = !skyOn;
    try { localStorage.setItem(SKY_KEY, skyOn ? '1' : '0'); } catch (e) { /* gilt dann nur bis zum Schließen */ }
    updateToggle(); paintSky();
  });

  // ---- Bedienung ----
  function togglePlay() {
    if (timer) { clearInterval(timer); timer = null; play.textContent = '▶️'; return; }
    if (!frames.length) { loadRain(); return; }
    play.textContent = '⏸️';
    timer = setInterval(() => show((cur + 1) % frames.length), 400);
  }
  slider.addEventListener('input', () => {
    const v = Number(slider.value), i = frames.reduce((m, f, n) => (Math.abs(f.pos - v) < Math.abs(frames[m].pos - v) ? n : m), 0);
    if (frames.length && i !== cur) show(i);
  });
  play.addEventListener('click', togglePlay);
  map.on('moveend', () => { if (!alive) return; updateStatus(); loadRain(); loadSky(); });

  updateToggle();
  loadRain();
  loadSky();

  return () => { alive = false; if (timer) clearInterval(timer); watch.disconnect(); map._animatingZoom = false; map.remove(); }; // sonst rechnet Leaflet einen laufenden Zoom ohne Karte zu Ende
}

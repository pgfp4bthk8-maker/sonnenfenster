// Regenradar: OpenStreetMap-Karte, darüber Regen, Wolken und Sonne.
// Regen: Radardaten des Deutschen Wetterdienstes über Bright Sky, als Zahlen statt als Bilder. Eine Abfrage liefert
// alle rund 36 Zeitpunkte (letzte Stunde und 2 Stunden Vorhersage, alle 5 Minuten), geladen wird nur der Kartenausschnitt.
// Der Kartendienst des DWD (bis 0.4.x) brauchte je Bild 1 bis über 40 Sekunden.
// Wolken und Sonne: Wettermodell von Open-Meteo auf einem Punktraster.

import { fetchRadar, fetchSky } from './api.js';
import { getCache, setCache } from './store.js';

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
      <div class="lsky" id="rsky"><span><i style="background:linear-gradient(90deg,#fff3c4,#ffd65c)"></i>Sonne</span><span><i style="background:linear-gradient(90deg,#e6e8eb,#a4a9b2)"></i>Wolken</span><span class="lhint">kräftiger = mehr</span></div>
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
  const lonLat = (row, col) => {
    const x = col - 543.19683521776402, y = row + 3622.5888619310018, t = Math.hypot(x, y) / SCALE;
    let p = Math.PI / 2 - 2 * Math.atan(t);
    for (let i = 0; i < 6; i++) p = Math.PI / 2 - 2 * Math.atan(t * Math.pow((1 - E * Math.sin(p)) / (1 + E * Math.sin(p)), E / 2));
    return [p / RAD, 10 + Math.atan2(x, y) / RAD];
  };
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

// Zwei Raster: fein rund um den Ort (rund 35 km), grob für ganz Deutschland (rund 100 km, erst wenn man herauszoomt)
const WIDE = { south: 45.6, north: 56.2, west: 1.5, east: 18.5, nx: 11, ny: 13 };
const nearGrid = (p) => ({ south: p.lat - 1.6, north: p.lat + 1.6, west: p.lon - 2.4, east: p.lon + 2.4, nx: 10, ny: 11 });
// Jeder Punkt zählt beim Anbieter als Abfrage. Deshalb eine Stunde auf dem Gerät merken, auch über einen Neustart.
async function loadGrid(g) {
  const id = g === WIDE ? 'himmel-weit' : 'himmel-nah', key = [g.south, g.west, g.nx, g.ny].map((v) => v.toFixed(2)).join();
  const c = getCache(id);
  if (c && c.key === key && Date.now() - c.at < 3600e3) return c.data;
  const data = await fetchSky(g);
  setCache(id, { key, at: Date.now(), data });
  return data;
}

// Raster zum Zeitpunkt t: je Punkt Wolkendichte und Sonne, beides 0 bis 1
function skyAt(g, t) {
  const at = (rows, n, time) => {
    const f = Math.max(0, Math.min(g.times.length - 1.001, (time - g.times[0]) / 3600e3)), k = Math.floor(f);
    return (rows[n][k] || 0) * (1 - f + k) + (rows[n][k + 1] || 0) * (f - k);
  };
  const cloud = [], sun = [];
  for (let n = 0; n < g.nx * g.ny; n++) {
    // Tiefe Wolken decken voll, hohe Schleier kaum
    cloud.push(1 - (1 - at(g.low, n, t) / 100 * 0.95) * (1 - at(g.mid, n, t) / 100 * 0.75) * (1 - at(g.high, n, t) / 100 * 0.2));
    // Anteil der direkten Sonne an dem, was oben an der Lufthülle ankommt. Strahlung gilt für die Stunde davor: Mitte 30 min früher
    const mid = t + 1800e3, top = at(g.top, n, mid);
    sun.push(top > 5 ? Math.min(1, at(g.sun, n, mid) / top / 0.38) * Math.min(1, top / 60) : 0);
  }
  return { ...g, cloud, sun };
}

const ease = (z) => z * z * (3 - 2 * z);
function sample(g, v, lat, lon) {
  const u = Math.max(0, Math.min(g.nx - 1.001, (lon - g.west) / (g.east - g.west) * (g.nx - 1)));
  const w = Math.max(0, Math.min(g.ny - 1.001, (g.north - lat) / (g.north - g.south) * (g.ny - 1)));
  const x = Math.floor(u), y = Math.floor(w), a = ease(u - x), b = ease(w - y), i = y * g.nx + x;
  return (v[i] * (1 - a) + v[i + 1] * a) * (1 - b) + (v[i + g.nx] * (1 - a) + v[i + g.nx + 1] * a) * b;
}

// Wolken (grau) und Sonne (gelb) zum Zeitpunkt t zeichnen; liefert die Grenzen der Zeichnung
function drawSky(canvas, wideRaw, nearRaw, t) {
  const wide = wideRaw && skyAt(wideRaw, t), near = nearRaw && skyAt(nearRaw, t), g = wide || near;
  const y0 = mercY(g.south), y1 = mercY(g.north), W = wide ? 300 : 160, H = Math.round(W * (y1 - y0) / ((g.east - g.west) * RAD));
  canvas.width = W; canvas.height = H;
  const q = canvas.getContext('2d'), d = q.createImageData(W, H);
  for (let y = 0; y < H; y++) {
    const lat = latOf(y1 - (y + 0.5) / H * (y1 - y0));
    for (let x = 0; x < W; x++) {
      const lon = g.west + (x + 0.5) / W * (g.east - g.west);
      let cloud = sample(g, g.cloud, lat, lon), sun = sample(g, g.sun, lat, lon), show = 1;
      if (near) {
        // Das feine Raster läuft zum Rand hin weich aus: ins grobe, oder ins Durchsichtige
        const k = ease(Math.max(0, Math.min(1, (lat - near.south) / 0.4, (near.north - lat) / 0.4, (lon - near.west) / 0.6, (near.east - lon) / 0.6)));
        if (!wide) show = k;
        else if (k > 0) {
          cloud += (sample(near, near.cloud, lat, lon) - cloud) * k;
          sun += (sample(near, near.sun, lat, lon) - sun) * k;
        }
      }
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
const clock = (t) => { const d = new Date(t); return d.getHours() + ':' + pad2(d.getMinutes()); };

export function mountRadar(root, place) {
  const L = window.L;
  root.innerHTML = `
    <div class="radar-wrap"><div id="map"></div><span id="rstatus" role="status"></span></div>
    ${legend()}
    <div class="radar-ctl">
      <button class="iconbtn" id="rplay" aria-label="Abspielen">▶️</button>
      <input type="range" id="rslider" min="0" max="0" value="0" aria-label="Zeitpunkt">
      <div class="radar-time" id="rtime">…</div>
    </div>
    <div style="padding:0 14px">
      <button class="btn secondary block" id="rtoggle" aria-pressed="true" style="margin:8px 0"></button>
    </div>
    <p class="small muted" style="padding:0 14px">Der Regler zeigt die letzte Stunde und die Vorhersage für die nächsten etwa zwei Stunden. Der Regen ist vom Radar gemessen. Wolken und Sonne kommen aus dem Wettermodell und sind viel gröber: Sie zeigen, wo es eher sonnig oder trüb ist, keine einzelnen Wolken.</p>`;

  if (!L) { root.querySelector('#map').innerHTML = '<p class="notice">Die Karte konnte nicht geladen werden.</p>'; return () => {}; }

  // Kartenhöhe = Platz bis zur Menüleiste, abzüglich Legende und Regler. Gemessen statt gerechnet: passt auch mit
  // Adressleiste, Rand am iPhone und großer Schrift.
  const box = root.querySelector('#map'), ctl = root.querySelector('.radar-ctl'), tabs = document.getElementById('tabs');
  let map = null;
  function fit() {
    if (window.scrollY > 4) return; // beim Scrollen klappt Safari die Adressleiste ein: Karte dabei nicht springen lassen
    const m = box.getBoundingClientRect(), below = ctl.getBoundingClientRect().bottom - m.bottom;
    const h = Math.max(170, Math.floor(tabs.getBoundingClientRect().top - m.top - below - 8));
    if (Math.abs(h - m.height) < 1) return;
    box.style.height = h + 'px';
    if (map) map.invalidateSize({ animate: false });
  }
  fit();
  const watch = new ResizeObserver(fit);
  [root.querySelector('.radar-legend'), ctl, tabs].forEach((x) => watch.observe(x));
  window.addEventListener('resize', fit);

  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([place.lat, place.lon], 8);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 12, minZoom: 5,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Radar © <a href="https://www.dwd.de">DWD</a> · Wolken: <a href="https://open-meteo.com/">Open-Meteo</a>',
  }).addTo(map);
  L.circleMarker([place.lat, place.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#1b64be', fillOpacity: 1, pane: 'markerPane' }).addTo(map);

  const slider = root.querySelector('#rslider'), label = root.querySelector('#rtime'), status = root.querySelector('#rstatus'), play = root.querySelector('#rplay');
  const toggle = root.querySelector('#rtoggle'), skyLegend = root.querySelector('#rsky');
  let alive = true, timer = null;

  // Zeichenflächen direkt in die Karte legen (svgOverlay nimmt jedes Element): kein Umweg über Bilddateien
  const overlay = (z) => {
    const c = document.createElement('canvas');
    return { c, layer: L.svgOverlay(c, [[0, 0], [1, 1]], { interactive: false, zIndex: z, className: 'radar-canvas' }).addTo(map) };
  };
  const skyO = overlay(1), rainO = overlay(2);

  // ---- Regen ----
  let area = null, frames = [], plate = null, packed = true, cur = -1, wanted = 0, state = 'lädt …', at = 0;

  const view = () => { const b = map.getBounds(); return { south: b.getSouth(), north: b.getNorth(), west: b.getWest(), east: b.getEast() }; };

  async function loadRain() {
    const need = areaOf(view(), 0);
    if (!need) { if (!frames.length) { state = 'hier kein Radar'; label.textContent = '–'; updateStatus(); } return; }
    if (area && inside(need, area) && Date.now() - at < 5 * MIN) return;
    // etwas mehr laden als sichtbar, damit kleines Verschieben ohne neue Abfrage geht
    const next = areaOf(view(), Math.max(40, (need.right - need.left) * 0.25)), my = ++wanted;
    state = 'lädt …'; updateStatus();
    try {
      const r = await fetchRadar(next);
      if (!alive || my !== wanted) return;
      const keepT = frames[cur] && cur !== nowIndex() ? frames[cur].t : null;
      area = next; frames = r.frames; packed = r.packed; plate = makePlate(next); at = Date.now(); state = '';
      rainO.layer.setBounds(L.latLngBounds(plate.bounds));
      slider.max = frames.length - 1;
      const i = keepT === null ? -1 : frames.findIndex((f) => f.t === keepT);
      show(i >= 0 ? i : nowIndex());
    } catch (e) {
      if (alive && my === wanted) { state = 'Radar nicht erreichbar'; updateStatus(); }
    }
  }

  // Index der letzten Messung
  const nowIndex = () => Math.max(0, frames.findIndex((f) => f.fc) - 1);

  async function show(i) {
    const f = frames[i];
    if (!f) return;
    cur = i;
    slider.value = i;
    label.innerHTML = clock(f.t) + ' Uhr<small>' + (f.fc ? 'Vorhersage' : i === nowIndex() ? 'letzte Messung' : 'gemessen') + '</small>';
    updateStatus();
    paintSky();
    const p = plate;
    try {
      if (!f.lv) { f.lv = await levels(f, packed); f.data = null; }
      if (alive && frames[cur] === f && plate === p) drawRain(rainO.c, p, f.lv);
    } catch (e) { state = 'Bild fehlt'; updateStatus(); }
  }

  function updateStatus() { status.textContent = state; }

  // ---- Wolken und Sonne ----
  const near = nearGrid(place), nearOk = toGrid(place.lat, place.lon), covered = nearOk.row > 0 && nearOk.row < ROWS && nearOk.col > 0 && nearOk.col < COLS;
  let wideData = null, nearData = null, skyState = 'lädt', skyOn = skyWanted(), painted = '', retries = 0;

  async function loadSky() {
    if (!skyOn) return;
    const v = view(), needWide = !covered || v.south < near.south + 0.3 || v.north > near.north - 0.3 || v.west < near.west + 0.4 || v.east > near.east - 0.4;
    const jobs = [];
    if (covered && !nearData) jobs.push(loadGrid(near).then((d) => { nearData = d; }));
    if (needWide && !wideData) jobs.push(loadGrid(WIDE).then((d) => { wideData = d; }));
    if (!jobs.length) return;
    await Promise.allSettled(jobs);
    if (!alive) return;
    skyState = nearData || wideData ? 'da' : 'fehlt';
    // Nach einer Minute noch einmal versuchen (z. B. zu viele Abfragen in kurzer Zeit), höchstens zweimal
    if (skyState === 'fehlt' && retries++ < 2) setTimeout(() => { if (alive) loadSky(); }, 65e3);
    painted = '';
    updateToggle(); paintSky();
  }

  // Der Himmel ändert sich langsam: nur alle 15 Minuten neu zeichnen
  function paintSky() {
    const f = frames[cur], t = Math.round((f ? f.t : Date.now()) / (15 * MIN)) * 15 * MIN;
    skyO.layer.setOpacity(skyOn ? 1 : 0);
    if (!skyOn || painted === String(t) || !(nearData || wideData)) return;
    skyO.layer.setBounds(L.latLngBounds(drawSky(skyO.c, wideData, nearData, t)));
    painted = String(t);
  }

  function updateToggle() {
    toggle.disabled = skyOn && skyState !== 'da';
    toggle.setAttribute('aria-pressed', String(skyOn));
    toggle.textContent = !skyOn ? 'Wolken und Sonne zeigen' : skyState === 'lädt' ? 'Wolken und Sonne werden geladen …'
      : skyState === 'fehlt' ? 'Wolken und Sonne gerade nicht verfügbar' : 'Wolken und Sonne ausblenden';
    skyLegend.classList.toggle('hidden', !skyOn || skyState === 'fehlt');
  }
  toggle.addEventListener('click', () => {
    skyOn = !skyOn;
    try { localStorage.setItem(SKY_KEY, skyOn ? '1' : '0'); } catch (e) { /* gilt dann nur bis zum Schließen */ }
    updateToggle(); paintSky(); loadSky();
  });

  // ---- Bedienung ----
  function togglePlay() {
    if (timer) { clearInterval(timer); timer = null; play.textContent = '▶️'; return; }
    if (!frames.length) { loadRain(); return; }
    play.textContent = '⏸️';
    timer = setInterval(() => show((cur + 1) % frames.length), 400);
  }
  slider.addEventListener('input', () => show(Number(slider.value)));
  play.addEventListener('click', togglePlay);
  map.on('moveend', () => { loadRain(); loadSky(); });

  updateToggle();
  loadRain();
  loadSky();

  return () => { alive = false; if (timer) clearInterval(timer); watch.disconnect(); window.removeEventListener('resize', fit); map.remove(); };
}

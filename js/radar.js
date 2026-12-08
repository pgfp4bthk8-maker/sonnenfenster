// Regenradar: OpenStreetMap-Karte, darüber das Niederschlagsradar des Deutschen Wetterdienstes.
// Ein Bild pro Zeitpunkt für ganz Deutschland (spart Anfragen). Die Bilder der letzten Stunde
// kommen schnell; die Vorhersagebilder rechnet der DWD-Server erst bei Bedarf (teils 15–40 s).

import { RADAR_WMS } from './api.js';

const STEP = 15 * 60e3;          // alle 15 Minuten ein Bild
const PAST = 4;                  // 4 Bilder zurück (1 Stunde)
const AHEAD = 8;                 // 8 Bilder voraus (2 Stunden Vorhersage)
const DELAY = 10 * 60e3;         // so lange dauert es, bis eine Messung beim DWD bereitsteht
// Ausschnitt Deutschland + Nachbarn (Radarverbund)
const SOUTH = 45.6, NORTH = 56.2, WEST = 1.5, EAST = 18.5;

function merc(lat, lon) {
  const R = 6378137;
  const x = R * lon * Math.PI / 180;
  const y = R * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  return [x, y];
}

function frameUrl(t) {
  const [x0, y0] = merc(SOUTH, WEST), [x1, y1] = merc(NORTH, EAST);
  const width = 1000, height = Math.round(width * (y1 - y0) / (x1 - x0));
  return RADAR_WMS + '?service=WMS&version=1.1.1&request=GetMap&layers=dwd:Niederschlagsradar&styles=' +
    '&format=image/png&transparent=true&srs=EPSG:3857' +
    `&bbox=${x0.toFixed(0)},${y0.toFixed(0)},${x1.toFixed(0)},${y1.toFixed(0)}&width=${width}&height=${height}` +
    '&time=' + new Date(t).toISOString();
}

const pad2 = (n) => String(n).padStart(2, '0');
const clock = (t) => { const d = new Date(t); return d.getHours() + ':' + pad2(d.getMinutes()); };

export function mountRadar(root, place) {
  const L = window.L;
  root.innerHTML = `
    <div class="radar-wrap"><div id="map"></div></div>
    <div class="radar-ctl">
      <button class="iconbtn" id="rplay" aria-label="Abspielen">▶️</button>
      <input type="range" id="rslider" min="0" max="0" value="0" aria-label="Zeitpunkt">
      <div class="radar-time" id="rtime">…</div>
    </div>
    <div class="radar-legend">
      <span>mm/h:</span>
      <i style="background:#33ffff"></i>&lt; 0,4
      <i style="background:#019934"></i>bis 1
      <i style="background:#99cc01"></i>2–3
      <i style="background:#ffc401"></i>7–10
      <i style="background:#fe0000"></i>30+
      <span id="rstatus" style="margin-left:auto"></span>
    </div>
    <p class="small muted" style="padding:0 14px">Ziehen am Regler zeigt die letzte Stunde und die Vorhersage für die nächsten etwa zwei Stunden. Farben wie beim Deutschen Wetterdienst: Regenmenge in Millimetern pro Stunde. Türkis ist leichter Regen, Gelb bis Rot ist Starkregen.</p>`;

  if (!L) { root.querySelector('#map').innerHTML = '<p class="notice">Die Karte konnte nicht geladen werden.</p>'; return () => {}; }

  const map = L.map('map', { zoomControl: false, attributionControl: true }).setView([place.lat, place.lon], 8);
  map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 12, minZoom: 5,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Radar © <a href="https://www.dwd.de">DWD</a>',
  }).addTo(map);
  L.circleMarker([place.lat, place.lon], { radius: 6, color: '#fff', weight: 2, fillColor: '#1b64be', fillOpacity: 1 }).addTo(map);

  const bounds = [[SOUTH, WEST], [NORTH, EAST]];
  const slider = root.querySelector('#rslider'), label = root.querySelector('#rtime'), status = root.querySelector('#rstatus'), play = root.querySelector('#rplay');
  let frames = [], cur = -1, timer = null, alive = true;

  function ensureLayer(i) {
    const f = frames[i];
    if (!f || f.layer) return;
    f.layer = L.imageOverlay(f.url, bounds, { opacity: 0, interactive: false }).addTo(map);
    f.layer.on('load', () => { f.ok = true; updateStatus(); });
    f.layer.on('error', () => { f.failed = true; updateStatus(); });
  }

  function show(i) {
    if (!frames[i]) return;
    ensureLayer(i);
    frames.forEach((f, k) => { if (f.layer) f.layer.setOpacity(k === i ? 0.75 : 0); });
    cur = i;
    slider.value = i;
    const f = frames[i];
    label.innerHTML = clock(f.t) + ' Uhr<small>' + (f.fc ? 'Vorhersage' : (i === frames.findIndex((x) => x.fc) - 1 ? 'letzte Messung' : 'gemessen')) + '</small>';
    updateStatus();
  }

  function updateStatus() {
    const f = frames[cur];
    if (!f) return;
    status.textContent = f.failed ? 'Bild fehlt' : (f.ok ? '' : 'lädt …');
  }

  function preload() {
    // alle Bilder anstoßen, damit Abspielen flüssig wird
    frames.forEach((f, i) => ensureLayer(i));
  }

  function togglePlay() {
    if (timer) { clearInterval(timer); timer = null; play.textContent = '▶️'; return; }
    preload();
    play.textContent = '⏸️';
    timer = setInterval(() => show((cur + 1) % frames.length), 900);
  }

  slider.addEventListener('input', () => show(Number(slider.value)));
  play.addEventListener('click', togglePlay);

  // Zeitpunkte selbst ausrechnen (die Liste beim DWD abzufragen dauert teils über 20 s):
  // letzte Messung = vor etwa 10 Minuten, auf 5 Minuten abgerundet.
  const last = Math.floor((Date.now() - DELAY) / 3e5) * 3e5;
  for (let k = -PAST; k <= AHEAD; k++) {
    const t = last + k * STEP;
    frames.push({ t, fc: k > 0, url: frameUrl(t) });
  }
  slider.max = frames.length - 1;
  show(PAST);
  // Vorhersagebilder schon im Hintergrund anfordern
  setTimeout(() => { if (alive) preload(); }, 300);

  return () => { alive = false; if (timer) clearInterval(timer); map.remove(); };
}

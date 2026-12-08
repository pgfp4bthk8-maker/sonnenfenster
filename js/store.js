// Speicher: Einstellungen und zuletzt geladene Prognosen – nur im Browser des Geräts (localStorage).
// Nichts davon landet im Repository.

const KEY = 'sonnenfenster.settings';
const CACHE = 'sonnenfenster.cache.';
// Aufbau der gespeicherten Daten. Bei grundlegenden Änderungen hochzählen und in normalize()
// einen Umwandlungsschritt für ältere Stände einbauen – alte Sicherungen müssen einspielbar bleiben.
export const SCHEMA = 1;

export function defaults() {
  return { schema: SCHEMA, home: null, places: [], current: 'home', pv: { sides: [], loss: 14, snaps: [] } };
}

const num = (v, lo, hi, dflt) => {
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

function normPlace(p) {
  if (!p || typeof p !== 'object') return null;
  const lat = Number(p.lat), lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    id: String(p.id || ('p' + lat.toFixed(3) + '_' + lon.toFixed(3))),
    name: String(p.name || 'Ort').slice(0, 80),
    info: String(p.info || '').slice(0, 120),
    lat, lon,
  };
}

function normSide(s, i) {
  if (!s || typeof s !== 'object') return null;
  return {
    id: String(s.id || ('s' + Date.now().toString(36) + i)),
    name: String(s.name || ('Dachseite ' + (i + 1))).slice(0, 40),
    kwp: num(s.kwp, 0, 1000, 5),
    tilt: num(s.tilt, 0, 90, 30),
    azimuth: num(s.azimuth, 0, 359, 180), // Kompass: 90 = Ost, 180 = Süd, 270 = West
    corr: num(s.corr, 10, 150, 100),      // Korrektur der Prognose in % (seit 0.3.0, fehlt in älteren Sicherungen)
  };
}

// Momentaufnahme: at = Zeitpunkt (ms), t = Ortszeit als Text, m = gemessene Watt je Dachseite,
// f = erwartete Watt je Dachseite ohne Korrektur (seit 0.3.0)
function normSnap(x) {
  if (!x || typeof x !== 'object') return null;
  const at = Number(x.at);
  if (!Number.isFinite(at)) return null;
  const watts = (o) => {
    const r = {};
    if (o && typeof o === 'object') {
      Object.keys(o).forEach((k) => {
        const n = Number(o[k]);
        if (Number.isFinite(n) && n >= 0 && n < 1e6) r[String(k).slice(0, 40)] = Math.round(n);
      });
    }
    return r;
  };
  return { at, t: String(x.t || '').slice(0, 16), m: watts(x.m), f: watts(x.f) };
}

export function normalize(s) {
  const d = defaults();
  if (!s || typeof s !== 'object') return d;
  const home = normPlace(s.home);
  if (home) home.id = 'home';
  const places = (Array.isArray(s.places) ? s.places : []).map(normPlace).filter(Boolean).filter((p) => p.id !== 'home');
  const pv = s.pv && typeof s.pv === 'object' ? s.pv : {};
  const sides = (Array.isArray(pv.sides) ? pv.sides : []).map(normSide).filter(Boolean);
  let current = String(s.current || 'home');
  if (current !== 'home' && !places.some((p) => p.id === current)) current = 'home';
  const snaps = (Array.isArray(pv.snaps) ? pv.snaps : []).map(normSnap).filter(Boolean).sort((a, b) => a.at - b.at).slice(-40);
  return { schema: SCHEMA, home, places, current, pv: { sides, loss: num(pv.loss, 0, 50, 14), snaps } };
}

export function load() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return defaults(); }
}

export function save(s) {
  localStorage.setItem(KEY, JSON.stringify(normalize(s)));
}

// ---- Zwischenspeicher der Prognosen (für Offline und schnellen Start) ----
export function getCache(id) {
  try { return JSON.parse(localStorage.getItem(CACHE + id)); } catch (e) { return null; }
}

export function setCache(id, data) {
  try {
    localStorage.setItem(CACHE + id, JSON.stringify(data));
  } catch (e) {
    // Speicher voll: alte Prognosen anderer Orte wegwerfen und noch einmal versuchen
    dropCaches(id);
    try { localStorage.setItem(CACHE + id, JSON.stringify(data)); } catch (e2) { /* dann eben ohne */ }
  }
}

export function dropCaches(keepId) {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(CACHE) && k !== CACHE + keepId)
    .forEach((k) => localStorage.removeItem(k));
}

// ---- Sicherung als Datei ----
export function backupText(s) {
  return JSON.stringify({ app: 'sonnenfenster', schema: SCHEMA, saved: new Date().toISOString(), settings: normalize(s) }, null, 2);
}

export function parseBackup(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist keine Sonnenfenster-Sicherung (kein gültiges Format).'); }
  if (!j || j.app !== 'sonnenfenster' || !j.settings) throw new Error('Die Datei ist keine Sonnenfenster-Sicherung.');
  return normalize(j.settings);
}

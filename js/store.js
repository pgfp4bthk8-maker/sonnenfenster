// Speicher: Einstellungen und zuletzt geladene Prognosen – nur im Browser des Geräts (localStorage).
// Nichts davon landet im Repository.

const KEY = 'sonnenfenster.settings';
const CACHE = 'sonnenfenster.cache.';
// Aufbau der gespeicherten Daten. Bei grundlegenden Änderungen hochzählen und in normalize()
// einen Umwandlungsschritt für ältere Stände einbauen – alte Sicherungen müssen einspielbar bleiben.
export const SCHEMA = 1;

export function defaults() {
  return { schema: SCHEMA, home: null, places: [], current: 'home', pv: { sides: [], loss: 14, snaps: [], days: [] }, backup: { at: null, key: '', snooze: 0 }, view: normView(null) };
}

// Abschnitte der Startseite (seit 0.6.0): order = Reihenfolge, hidden = ausgeblendet. Der oberste Teil (aktuelles Wetter) steht fest.
export const CARDS = ['hours', 'solar', 'days', 'details'];
function normView(v) {
  const list = (x) => [...new Set((Array.isArray(x) ? x : []).filter((c) => CARDS.includes(c)))];
  const order = list(v && v.order);
  // Abschnitte, die es beim Speichern noch nicht gab, kommen ans Ende
  return { order: order.concat(CARDS.filter((c) => !order.includes(c))), hidden: list(v && v.hidden) };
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
// c = Dachseiten, wie sie bei der Aufnahme eingetragen waren ([kWp, Neigung, Richtung]), loss = Verluste (seit 0.4.0).
//     Damit bleibt der Vergleich richtig, wenn die Anlage später geändert wird (siehe snapForecast in solar.js).
//     Aufnahmen aus 0.3.x haben das nicht; für sie gelten die Werte, die beim ersten Lesen eingetragen sind.
function normSnap(x, sides, loss) {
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
  const m = watts(x.m), f = watts(x.f), c = {};
  Object.keys(f).forEach((id) => {
    const old = x.c && x.c[id];
    const side = sides.find((s) => s.id === id);
    if (Array.isArray(old) && old.length === 3 && old.every(Number.isFinite)) c[id] = old;
    else if (side) c[id] = [side.kwp, side.tilt, side.azimuth];
  });
  return { at, t: String(x.t || '').slice(0, 16), m, f, c, loss: num(x.loss, 0, 50, loss) };
}

// Tagesvergleich (seit 0.4.0), Aufbau siehe yield.js. Prognosen ohne eingetragenen Ertrag verfallen nach 14 Tagen.
function normDay(x) {
  if (!x || typeof x !== 'object' || !/^\d{4}-\d\d-\d\d$/.test(x.d)) return null;
  const v = (n) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null);
  const r = { d: x.d, f: v(x.f), lo: v(x.lo), hi: v(x.hi), t: String(x.t || '').slice(0, 16), m: v(x.m) };
  if (r.m === null && (r.f === null || Date.parse(r.d) < Date.now() - 14 * 864e5)) return null;
  return r;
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
  const loss = num(pv.loss, 0, 50, 14);
  const snaps = (Array.isArray(pv.snaps) ? pv.snaps : []).map((x) => normSnap(x, sides, loss)).filter(Boolean).sort((a, b) => a.at - b.at).slice(-40);
  const days = (Array.isArray(pv.days) ? pv.days : []).map(normDay).filter(Boolean).sort((a, b) => a.d.localeCompare(b.d)).slice(-400);
  // Letzte Sicherung (seit 0.4.0): at = Zeitpunkt, key = Prüfsumme des Inhalts, snooze = bis dahin nicht erinnern
  const b = s.backup && typeof s.backup === 'object' ? s.backup : {};
  const backup = { at: Number.isFinite(b.at) && b.at > 0 ? b.at : null, key: String(b.key || '').slice(0, 20), snooze: num(b.snooze, 0, 1e15, 0) };
  return { schema: SCHEMA, home, places, current, pv: { sides, loss, snaps, days }, backup, view: normView(s.view) };
}

export function load() {
  try { return normalize(JSON.parse(localStorage.getItem(KEY))); } catch (e) { return defaults(); }
}

// Liefert false, wenn das Gerät das Speichern verweigert (Speicher voll oder gesperrt).
export function save(s) {
  const text = JSON.stringify(normalize(s));
  try { localStorage.setItem(KEY, text); return true; } catch (e) { /* unten noch einmal mit mehr Platz */ }
  // Die Einstellungen sind wichtiger als zwischengespeicherte Prognosen: Platz schaffen, noch einmal versuchen
  try { dropCaches(null); localStorage.setItem(KEY, text); return true; } catch (e) { return false; }
}

// ---- Zwischenspeicher der Prognosen (für Offline und schnellen Start) ----
const mem = {}; // Ersatz im Arbeitsspeicher, wenn das Gerät nichts speichern lässt

export function getCache(id) {
  if (mem[id]) return mem[id];
  try { return JSON.parse(localStorage.getItem(CACHE + id)); } catch (e) { return null; }
}

export function setCache(id, data) {
  try {
    localStorage.setItem(CACHE + id, JSON.stringify(data));
    delete mem[id];
  } catch (e) {
    // Speicher voll: alte Prognosen anderer Orte wegwerfen und noch einmal versuchen
    try { dropCaches(id); localStorage.setItem(CACHE + id, JSON.stringify(data)); delete mem[id]; } catch (e2) { mem[id] = data; }
  }
}

export function dropCaches(keepId) {
  Object.keys(localStorage)
    .filter((k) => k.startsWith(CACHE) && k !== CACHE + keepId)
    .forEach((k) => localStorage.removeItem(k));
}

// Gespeichertes Wetter eines entfernten Ortes wegräumen
export function dropPlace(id) {
  ['', 'normal-', 'modelle-', 'treffer-'].forEach((k) => { delete mem[k + id]; try { localStorage.removeItem(CACHE + k + id); } catch (e) { /* nichts zu tun */ } });
}

// ---- Sicherung als Datei ----
// Prüfsumme über alles, was in eine Sicherung gehört und was der Nutzer selbst eingetragen hat.
// Automatisch gemerkte Prognosen ohne Ertrag zählen nicht, sonst wäre jeden Tag „etwas geändert“.
export function backupKey(s) {
  const n = normalize(s);
  const text = JSON.stringify([n.home, n.places.filter((p) => p.id !== 'gps'), n.pv.sides, n.pv.loss, n.pv.snaps, n.pv.days.filter((x) => x.m !== null)]);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const REMIND_MS = 30 * 864e5;

// Stand der Sicherung: at (oder null), changed = seitdem geändert, due = jetzt daran erinnern
export function backupState(s) {
  const b = s.backup;
  const has = s.pv.sides.length > 0;
  const changed = b.key !== backupKey(s);
  const due = has && changed && Date.now() > b.snooze && (!b.at || Date.now() - b.at > REMIND_MS);
  return { at: b.at, changed, due };
}

export function backupText(s) {
  return JSON.stringify({ app: 'sonnenfenster', schema: SCHEMA, saved: new Date().toISOString(), settings: normalize(s) }, null, 2);
}

export function parseBackup(text) {
  let j;
  try { j = JSON.parse(text); } catch (e) { throw new Error('Die Datei ist keine Sonnenfenster-Sicherung (kein gültiges Format).'); }
  if (!j || j.app !== 'sonnenfenster' || !j.settings) throw new Error('Die Datei ist keine Sonnenfenster-Sicherung.');
  const s = normalize(j.settings);
  // Was gerade aus einer Sicherung kommt, ist gesichert – mit dem Datum der Datei
  s.backup = { at: Date.parse(j.saved) || Date.now(), key: backupKey(s), snooze: 0 };
  return s;
}

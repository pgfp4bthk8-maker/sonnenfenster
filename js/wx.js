// Wetter-Hilfen: Wettercodes, Zahlenformat, Zeit am Ort, Ensemble-Auswertung.

// WMO-Wettercodes (so liefert Open-Meteo das Wetter) -> Text und Symbol
const CODES = {
  0: ['Klar', '☀️', '🌙'],
  1: ['Überwiegend klar', '🌤️', '🌙'],
  2: ['Teils bewölkt', '⛅', '☁️'],
  3: ['Bedeckt', '☁️', '☁️'],
  45: ['Nebel', '🌫️'],
  48: ['Nebel mit Reif', '🌫️'],
  51: ['Leichter Nieselregen', '🌦️', '🌧️'],
  53: ['Nieselregen', '🌧️'],
  55: ['Starker Nieselregen', '🌧️'],
  56: ['Gefrierender Nieselregen (Glätte)', '🧊'],
  57: ['Gefrierender Nieselregen (Glätte)', '🧊'],
  61: ['Leichter Regen', '🌦️', '🌧️'],
  63: ['Regen', '🌧️'],
  65: ['Starker Regen', '🌧️'],
  66: ['Gefrierender Regen (Glätte)', '🧊'],
  67: ['Gefrierender Regen (Glätte)', '🧊'],
  71: ['Leichter Schneefall', '🌨️'],
  73: ['Schneefall', '🌨️'],
  75: ['Starker Schneefall', '❄️'],
  77: ['Schneegriesel', '🌨️'],
  80: ['Leichte Regenschauer', '🌦️', '🌧️'],
  81: ['Regenschauer', '🌦️', '🌧️'],
  82: ['Heftige Regenschauer', '⛈️'],
  85: ['Leichte Schneeschauer', '🌨️'],
  86: ['Schneeschauer', '🌨️'],
  95: ['Gewitter', '⛈️'],
  96: ['Gewitter mit Hagel', '⛈️'],
  99: ['Schweres Gewitter mit Hagel', '⛈️'],
};

export function wxText(code) { return (CODES[code] || ['–'])[0]; }
export function wxIcon(code, isDay = 1) {
  const c = CODES[code];
  if (!c) return '❔';
  return (!isDay && c[2]) ? c[2] : c[1];
}

// ---- Zahlen auf Deutsch ----
const nf = {};
export function fmt(v, digits = 0) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  nf[digits] = nf[digits] || new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return nf[digits].format(v);
}
export const deg = (v) => (Number.isFinite(v) ? fmt(Math.round(v) === 0 ? 0 : v, 0) + '°' : '–');
export const kwh = (v) => (Number.isFinite(v) ? fmt(v, v < 10 ? 1 : 0) : '–');
export const mm = (v) => (v >= 10 ? fmt(v, 0) : fmt(v, 1));

export function windDir(d) {
  const names = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
  return names[Math.round(((d % 360) + 360) % 360 / 45) % 8];
}

// ---- Zeit: Open-Meteo liefert Ortszeit als Text ("2026-12-08T14:00") ----
// "Jetzt" am Ort als gleicher Text, damit sich Zeiten einfach vergleichen lassen.
export function localNow(offsetSec) {
  return new Date(Date.now() + offsetSec * 1000).toISOString().slice(0, 16);
}
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MON = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const dObj = (date) => new Date(date.slice(0, 10) + 'T12:00:00Z');
export function dayShort(date, todayDate) {
  if (date === todayDate) return 'Heute';
  if (date === addDays(todayDate, 1)) return 'Morgen';
  return WD[dObj(date).getUTCDay()];
}
export function dayLong(date, todayDate) {
  const d = dObj(date);
  const base = d.getUTCDate() + '. ' + MON[d.getUTCMonth()];
  if (date === todayDate) return 'Heute, ' + base;
  if (date === addDays(todayDate, 1)) return 'Morgen, ' + base;
  return WD_LONG[d.getUTCDay()] + ', ' + base;
}
export const dateShort = (date) => { const d = dObj(date); return d.getUTCDate() + '.' + (d.getUTCMonth() + 1) + '.'; };
export function addDays(date, n) {
  const d = dObj(date); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
export const hhmm = (iso) => iso.slice(11, 16);
export const hour = (iso) => Number(iso.slice(11, 13));

// ---- Regen in den nächsten 2 Stunden ----
// Zuerst aus dem DWD-Radar (radar = { to, mm }, 5 Minuten je Wert), sonst aus dem Wettermodell
// (f.minutely_15, 15 Minuten je Wert). Alle Werte gelten für die Zeit DAVOR (13:15 = bis 13:15 Uhr).
// Liefert { wet, text } oder null, wenn die Werte fehlen oder nicht mehr weit genug reichen (alte Prognose).
const MIN = 60e3;
export function rainSoon(f, radar, nowIso) {
  const ms = (t) => Date.parse(t.slice(0, 16) + 'Z'); // Ortszeit, als wäre sie UTC – nur zum Rechnen
  const now = ms(nowIso), q = f.minutely_15;
  const model = q && q.time && q.precipitation
    ? q.time.map((t, i) => ({ to: ms(t), from: ms(t) - 15 * MIN, mm: q.precipitation[i], snow: q.snowfall ? q.snowfall[i] || 0 : 0 })) : [];
  const off = (f.utc_offset_seconds || 0) * 1000;
  const seen = radar && radar.to ? radar.to.map((t, i) => ({ to: t + off, from: t + off - 5 * MIN, mm: radar.mm[i] })) : [];
  // Teilstück ab jetzt, höchstens 2 Stunden; ohne Lücken und mindestens 80 Minuten weit
  const cut = (all) => {
    const s = all.filter((x) => x.to > now && x.from < now + 120 * MIN);
    return s.length && s.every((x) => Number.isFinite(x.mm)) && s[0].from <= now && s[s.length - 1].to >= now + 80 * MIN ? s : null;
  };
  const near = cut(model), slots = cut(seen) || near;
  if (!slots) return null;
  // Spürbarer Regen: ab etwa 0,4 mm pro Stunde
  const wet = slots.map((x) => x.mm / (x.to - x.from) * 60 * MIN >= 0.36);
  const span = slots[slots.length - 1].to - now >= 105 * MIN ? '2 Stunden' : '90 Minuten';
  const a = wet.indexOf(true), z = wet.lastIndexOf(true);
  if (a < 0) return { wet: false, text: `Die nächsten ${span} voraussichtlich trocken` };
  const clock = (t) => new Date(t).toISOString().slice(11, 16);
  const amount = mm(slots.reduce((n, x) => n + x.mm, 0));
  // Regen oder Schnee sagt nur das Modell (0,7 cm Schnee = 1 mm Wasser); rechnet es trocken, entscheidet die Temperatur
  const water = near ? near.reduce((n, x) => n + x.mm, 0) : 0, temp = f.current ? f.current.temperature_2m : 10;
  const share = water >= 0.1 ? near.reduce((n, x) => n + x.snow / 0.7, 0) / water : temp <= 0 ? 1 : temp <= 1.5 ? 0.5 : 0;
  const what = share > 0.8 ? 'Schnee' : share > 0.2 ? 'Schneeregen' : 'Regen';
  const last = z === slots.length - 1;
  const dry = slots.slice(a, z + 1).filter((x, i) => !wet[a + i]).reduce((n, x) => n + x.to - x.from, 0);
  let text;
  if (a > 0) text = last ? `${what} ab ca. ${clock(slots[a].from)} Uhr` : `${what} ca. ${clock(slots[a].from)}–${clock(slots[z].to)} Uhr`;
  else text = last ? `${what} in den nächsten ${span}` : `${what} bis ca. ${clock(slots[z].to)} Uhr`;
  return { wet: true, text: `${text}${dry >= 10 * MIN ? ' mit Pausen' : ''}, etwa ${amount}\u00a0mm` }; // geschütztes Leerzeichen
}

// "Stand: heute 9:40" – für den Zeitstempel der geladenen Prognose (Gerätezeit)
export function standText(ms) {
  if (!ms) return '';
  const d = new Date(ms), now = new Date();
  const t = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  const days = Math.round((new Date(now.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 0) return 'heute ' + t;
  if (days === 1) return 'gestern ' + t;
  return d.getDate() + '.' + (d.getMonth() + 1) + '. ' + t;
}

// ---- Ensemble: viele Modellläufe mit leicht veränderten Startwerten ----
// Liefert pro Zeitpunkt alle Werte (Hauptlauf + member01 … memberNN).
export function members(block, name) {
  const keys = Object.keys(block).filter((k) => k === name || k.startsWith(name + '_member'));
  return keys.map((k) => block[k]);
}
export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}
export function column(series, i) {
  return series.map((s) => s[i]).filter((v) => v !== null && v !== undefined).sort((a, b) => a - b);
}

// Zuverlässigkeit eines Tages: wie weit liegen die Läufe bei Höchsttemperatur und Regen auseinander?
// 3 = sicher, 2 = mittel, 1 = unsicher
export function summarizeEnsemble(j) {
  const d = j.daily;
  const tmax = members(d, 'temperature_2m_max'), tmin = members(d, 'temperature_2m_min'), pr = members(d, 'precipitation_sum');
  const out = {};
  d.time.forEach((date, i) => {
    const a = column(tmax, i), b = column(tmin, i), r = column(pr, i);
    if (a.length < 5) return;
    const spread = quantile(a, 0.9) - quantile(a, 0.1);
    const wet = r.length ? r.filter((v) => v >= 1).length / r.length : null;
    let level = 2;
    const rainClear = wet === null || wet <= 0.15 || wet >= 0.85;
    const rainSplit = wet !== null && wet > 0.3 && wet < 0.7;
    if (spread <= 2.5 && rainClear) level = 3;
    else if (spread > 5.5 || rainSplit) level = 1;
    out[date] = {
      level,
      tmaxLo: quantile(a, 0.1), tmaxHi: quantile(a, 0.9),
      tminLo: quantile(b, 0.1), tminHi: quantile(b, 0.9),
      wet,
      n: a.length,
    };
  });
  return out;
}
export const LEVEL_TEXT = { 3: 'sicher', 2: 'mittel', 1: 'unsicher' };
export function confHtml(e) {
  if (!e) return '';
  const dots = '●'.repeat(e.level) + '○'.repeat(3 - e.level);
  return `<span class="conf" title="Prognose ${LEVEL_TEXT[e.level]}">${dots}</span>`;
}

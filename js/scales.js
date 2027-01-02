// Einstufungen in Worten, dazu Mondphase. Reine Rechnung ohne Anzeige.
// level 0 = unbedenklich … 4 = sehr hoch; pos = Lage auf der Skala (0–1) für den kleinen Balken in den Kacheln.

const clamp = (v) => Math.max(0, Math.min(1, v));

// UV-Index: Stufen und Empfehlungen nach dem Bundesamt für Strahlenschutz
export function uvLevel(v) {
  const n = Math.round(v), pos = clamp(v / 11);
  if (n <= 2) return { level: 0, pos, text: 'niedrig', hint: 'Normalerweise ist kein Sonnenschutz nötig.' };
  if (n <= 5) return { level: 1, pos, text: 'mittel', hint: 'Schutz nötig: mittags in den Schatten, dazu Kleidung, Hut, Sonnenbrille und Sonnencreme.' };
  if (n <= 7) return { level: 2, pos, text: 'hoch', hint: 'Schutz nötig: mittags in den Schatten, dazu Kleidung, Hut, Sonnenbrille und Sonnencreme.' };
  if (n <= 10) return { level: 3, pos, text: 'sehr hoch', hint: 'Mittags möglichst nicht draußen sein. Im Schatten bleiben, dazu Kleidung, Hut, Sonnenbrille und Sonnencreme.' };
  return { level: 4, pos, text: 'extrem', hint: 'Mittags nicht draußen sein. Im Schatten bleiben, dazu Kleidung, Hut, Sonnenbrille und Sonnencreme.' };
}

// Europäischer Luftqualitätsindex (0–20 gut … über 100 extrem schlecht)
export function aqiLevel(v) {
  const pos = clamp(v / 100);
  if (v <= 20) return { level: 0, pos, text: 'gut' };
  if (v <= 40) return { level: 0, pos, text: 'ordentlich' };
  if (v <= 60) return { level: 1, pos, text: 'mäßig' };
  if (v <= 80) return { level: 2, pos, text: 'schlecht' };
  if (v <= 100) return { level: 3, pos, text: 'sehr schlecht' };
  return { level: 4, pos, text: 'extrem schlecht' };
}

// Pollen: Belastungsklassen von MeteoSchweiz, gültig für das Tagesmittel (Pollen je m³): ab schwach, mäßig, stark, sehr stark
const POLLEN = { alder_pollen: ['Erle', 1, 11, 70, 250], birch_pollen: ['Birke', 1, 11, 70, 300], grass_pollen: ['Gräser', 1, 20, 50, 150], mugwort_pollen: ['Beifuß', 1, 6, 15, 50], ragweed_pollen: ['Ambrosia', 1, 6, 11, 40] };
export const POLLEN_KEYS = Object.keys(POLLEN);
const POLLEN_TEXT = ['keine', 'schwach', 'mäßig', 'stark', 'sehr stark'];
// Alle Arten eines Tages, stärkste zuerst. air = { pollen: { Datum: { art: Tagesmittel } } }
export function pollenOf(air, date) {
  const d = air && air.pollen && air.pollen[date];
  if (!d) return [];
  return POLLEN_KEYS.filter((k) => Number.isFinite(d[k])).map((k) => {
    const [name, ...lim] = POLLEN[k], level = lim.filter((l) => d[k] >= l).length;
    return { key: k, name, value: d[k], level, text: POLLEN_TEXT[level] };
  }).sort((a, b) => b.level - a.level || b.value - a.value);
}

// Wie sich die Feuchte anfühlt, nach dem Taupunkt
export function dewText(d) {
  if (d >= 20) return 'sehr schwül';
  if (d >= 16) return 'schwül';
  if (d >= 10) return 'angenehm';
  if (d >= 0) return 'frisch';
  return 'trockene, kalte Luft';
}

export function visText(m) {
  if (m < 1000) return 'Nebel';
  if (m < 4000) return 'schlecht';
  if (m < 10000) return 'mäßig';
  if (m < 20000) return 'gut';
  return 'sehr gut';
}

// Windstärke in Worten (Beaufort), v in km/h
const BFT = [[1, 'windstill'], [6, 'leiser Zug'], [12, 'leichte Brise'], [20, 'schwache Brise'], [29, 'mäßige Brise'], [39, 'frische Brise'], [50, 'starker Wind'], [62, 'steifer Wind'], [75, 'stürmisch'], [89, 'Sturm'], [103, 'schwerer Sturm'], [118, 'orkanartiger Sturm']];
export function windText(v) {
  const i = BFT.findIndex(([lim]) => v < lim);
  return i < 0 ? { bft: 12, text: 'Orkan' } : { bft: i, text: BFT[i][1] };
}

// ---- Mond (Näherung nach Meeus, auf etwa eine Stunde genau) ----
const sin = (d) => Math.sin(d * Math.PI / 180);
// Winkel 0–360: 0 = Neumond, 90 = zunehmender Halbmond, 180 = Vollmond, 270 = abnehmender Halbmond
function moonAngle(t) {
  const T = (t / 864e5 + 2440587.5 - 2451545) / 36525;
  const D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, N = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T;
  const moon = D + 6.288774 * sin(N) + 1.274027 * sin(2 * D - N) + 0.658314 * sin(2 * D) + 0.213618 * sin(2 * N) - 0.185116 * sin(M) - 0.114332 * sin(2 * F);
  const sun = 1.914602 * sin(M) + 0.019993 * sin(2 * M);
  return (((moon - sun) % 360) + 360) % 360;
}
export function moon(t) {
  const a = moonAngle(t), lit = (1 - Math.cos(a * Math.PI / 180)) / 2;
  const k = Math.round(a / 45) % 8;
  const names = ['Neumond', 'zunehmende Sichel', 'zunehmender Halbmond', 'zunehmender Mond', 'Vollmond', 'abnehmender Mond', 'abnehmender Halbmond', 'abnehmende Sichel'];
  const next = (goal) => {
    const diff = (x) => (((moonAngle(x) - goal) % 360) + 540) % 360 - 180;
    let x = t;
    for (let i = 0; i < 24 * 31; i++, x += 36e5) if (diff(x) < 0 && diff(x + 36e5) >= 0) return x + 36e5 * (-diff(x) / (diff(x + 36e5) - diff(x)));
    return null;
  };
  return { angle: a, lit, icon: ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'][k], text: names[k], full: next(180), fresh: next(0) };
}

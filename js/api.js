// Datenquellen. Alle frei nutzbar, ohne Konto und ohne Schlüssel:
// - Open-Meteo (open-meteo.com): Prognose, Ensembles, Einstrahlung, Ortssuche – CC BY 4.0
// - Bright Sky (brightsky.dev): amtliche Warnungen und Radarwerte des Deutschen Wetterdienstes
// - OpenStreetMap (nominatim.openstreetmap.org): deutsche Postleitzahlen, Name des eigenen Standorts – ODbL

import { POLLEN_KEYS } from './scales.js';

const FC = 'https://api.open-meteo.com/v1/forecast';
const ENS = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const PLZ = 'https://nominatim.openstreetmap.org/search';
const ALERTS = 'https://api.brightsky.dev/alerts';
const RAIN = 'https://api.brightsky.dev/radar';
const STATION = 'https://api.brightsky.dev/current_weather';
const WEATHER = 'https://api.brightsky.dev/weather';
const AIR = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const PREVIOUS = 'https://previous-runs-api.open-meteo.com/v1/forecast';
const REVERSE = 'https://nominatim.openstreetmap.org/reverse';

export const ENS_MODEL = 'ecmwf_ifs025'; // ECMWF-Ensemble: 51 Läufe, 15 Tage

async function getJSON(url, timeoutMs = 25000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    let j = null;
    try { j = await r.json(); } catch (e) { /* kein JSON */ }
    if (!r.ok || !j || j.error) throw new Error((j && j.reason) || ('Server antwortet mit Fehler ' + r.status));
    return j;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Zeitüberschreitung – der Server antwortet nicht.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const qs = (o) => Object.entries(o).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
const ll = (p) => ({ latitude: p.lat.toFixed(4), longitude: p.lon.toFixed(4) });

export function fetchForecast(p) {
  return getJSON(FC + '?' + qs({
    ...ll(p),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,precipitation,cloud_cover,wind_speed_10m,wind_gusts_10m,wind_direction_10m',
    hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code,is_day,wind_speed_10m,wind_gusts_10m,wind_direction_10m,'
      + 'apparent_temperature,relative_humidity_2m,dew_point_2m,pressure_msl,visibility,uv_index,sunshine_duration,cloud_cover,snowfall',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,sunshine_duration,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max,snowfall_sum,apparent_temperature_max,apparent_temperature_min',
    // Viertelstundenwerte für „Regen in den nächsten 2 Stunden“, wo es kein DWD-Radar gibt (mit etwas Reserve)
    minutely_15: 'precipitation,snowfall',
    forecast_minutely_15: 14,
    past_days: 1, // gestern: für den Vergleich und den Verlauf des Luftdrucks
    timezone: 'auto',
    forecast_days: 16,
  }));
}

export function fetchEnsembleDaily(p) {
  return getJSON(ENS + '?' + qs({
    ...ll(p),
    models: ENS_MODEL,
    daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum',
    timezone: 'auto',
    forecast_days: 15,
  }));
}

// Open-Meteo zählt die Richtung ab Süden: 0 = Süd, -90 = Ost, 90 = West.
// In der App steht sie als Kompass (90 = Ost, 180 = Süd, 270 = West).
export function toOpenMeteoAzimuth(compass) {
  let a = Number(compass) - 180;
  if (a > 180) a -= 360;
  if (a < -180) a += 360;
  return a;
}

export function fetchSideForecast(p, side) {
  return getJSON(FC + '?' + qs({
    ...ll(p),
    // Bestandteile der Einstrahlung: für die eigene Umrechnung des Streulichts (siehe solar.js)
    hourly: 'global_tilted_irradiance,temperature_2m,shortwave_radiation,diffuse_radiation,direct_radiation,direct_normal_irradiance',
    tilt: side.tilt,
    azimuth: toOpenMeteoAzimuth(side.azimuth),
    timezone: 'auto',
    forecast_days: 16,
  }));
}

export function fetchSideEnsemble(p, side) {
  return getJSON(ENS + '?' + qs({
    ...ll(p),
    models: ENS_MODEL,
    hourly: 'global_tilted_irradiance',
    tilt: side.tilt,
    azimuth: toOpenMeteoAzimuth(side.azimuth),
    timezone: 'auto',
    forecast_days: 15,
  }), 40000);
}

export async function fetchAlerts(p) {
  const j = await getJSON(ALERTS + '?' + qs({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4) }));
  return { alerts: j.alerts || [], area: j.location ? j.location.name : '' };
}

// Zeitraum für Radarabfragen. Immer angeben: Ohne ihn liefert Bright Sky nur 1 Stunde Vorhersage statt 2.
const radarSpan = (back) => {
  const iso = (min) => new Date(Date.now() + min * 60e3).toISOString().slice(0, 16) + 'Z';
  return { date: iso(-back), last_date: iso(125) };
};

// Regen am Ort aus dem DWD-Radar: 5-Minuten-Werte, letzte Messungen und 2 Stunden Vorhersage (Raster 1 km).
// Liefert { to: [Ende der 5 Minuten in ms], mm: [...] } oder null (außerhalb der Radarabdeckung).
export async function fetchRain(p) {
  const j = await getJSON(RAIN + '?' + qs({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), distance: 2000, format: 'plain', ...radarSpan(15) }), 8000);
  const pos = j.latlon_position;
  if (!j.radar || !j.radar.length || !pos) return null;
  const cx = Math.round(pos.x), cy = Math.round(pos.y);
  const to = [], mm = [];
  j.radar.forEach((r) => {
    // Mittel aus dem Feld am Ort und seinen Nachbarn, damit ein einzelnes Rasterfeld nicht den Ausschlag gibt
    const v = [];
    for (let y = cy - 1; y <= cy + 1; y++) for (let x = cx - 1; x <= cx + 1; x++) {
      const n = r.precipitation_5[y] && r.precipitation_5[y][x];
      if (Number.isFinite(n)) v.push(n);
    }
    to.push(Date.parse(r.timestamp));
    mm.push(v.length ? v.reduce((a, n) => a + n, 0) / v.length / 100 : null); // geliefert in 0,01 mm
  });
  return { to, mm };
}

// Radarwerte für einen Ausschnitt des DWD-Rasters ({ top, left, bottom, right } in Feldern zu 1 km):
// { packed, frames: [{ t, fc: Vorhersage?, data: base64 }] }, alle 5 Minuten, 1 Stunde zurück bis 2 Stunden voraus
export async function fetchRadar(a) {
  const packed = typeof DecompressionStream !== 'undefined'; // fehlt auf sehr alten Geräten, dann ungepackt laden
  const j = await getJSON(RAIN + `?bbox=${a.top},${a.left},${a.bottom},${a.right}&` + qs({ format: packed ? 'compressed' : 'bytes', ...radarSpan(65) }), 20000);
  if (!j.radar || !j.radar.length) throw new Error('Keine Radardaten');
  return { packed, frames: j.radar.map((r) => {
    const t = Date.parse(r.timestamp), base = Date.parse(String(r.source).split('::')[2]);
    return { t, fc: t > base, data: r.precipitation_5 };
  }) };
}

// Bewölkung, direkte Sonne und Niederschlag aus dem Wettermodell für viele Punkte auf einmal (Raster für die Radarkarte).
// g: { south, north, west, east, nx, ny }. Reihenfolge der Punkte: zeilenweise ab Nordwest.
// Jeder Punkt zählt bei Open-Meteo als eine Abfrage (frei: 600 je Minute, 10.000 am Tag) – Raster klein halten.
export async function fetchSky(g) {
  const la = [], lo = [];
  for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) {
    la.push((g.north - (g.north - g.south) * y / (g.ny - 1)).toFixed(2));
    lo.push((((g.west + (g.east - g.west) * x / (g.nx - 1)) % 360 + 540) % 360 - 180).toFixed(2));
  }
  const j = await getJSON(FC + '?latitude=' + la.join(',') + '&longitude=' + lo.join(',') + '&' + qs({
    hourly: 'cloud_cover_low,cloud_cover_mid,cloud_cover_high,direct_radiation,terrestrial_radiation,precipitation',
    past_hours: 2, forecast_hours: 27, timezone: 'UTC',
  }));
  const pick = (k, f = 1) => j.map((p) => p.hourly[k].map((v) => Math.round(v * f) / f)); // gerundet, damit es in den Gerätespeicher passt
  return {
    ...g, times: j[0].hourly.time.map((t) => Date.parse(t + 'Z')),
    low: pick('cloud_cover_low'), mid: pick('cloud_cover_mid'), high: pick('cloud_cover_high'),
    sun: pick('direct_radiation'), top: pick('terrestrial_radiation'), rain: pick('precipitation', 10),
  };
}

export async function searchPlaces(q) {
  if (/^\d{5}$/.test(q)) return searchPostcode(q);
  const j = await getJSON(GEO + '?' + qs({ name: q, count: 10, language: 'de', format: 'json' }), 12000);
  return toPlaces(j);
}

// Fünf Ziffern sind immer eine deutsche Postleitzahl. Open-Meteo kennt nur einen Teil davon (34117 oder 10115
// fehlen), nennt dafür oft mehrere Orte. OpenStreetMap kennt alle, liefert aber nur einen Ort. Deshalb beide fragen.
// OpenStreetMap erlaubt keine Suche bei jedem Tastendruck: nur mit vollständiger Postleitzahl aufrufen.
async function searchPostcode(q) {
  const [om, osm] = await Promise.allSettled([
    getJSON(GEO + '?' + qs({ name: q, count: 10, language: 'de', format: 'json', countryCode: 'DE' }), 12000),
    getJSON(PLZ + '?' + qs({ postalcode: q, countrycodes: 'de', format: 'jsonv2', addressdetails: 1, 'accept-language': 'de', limit: 1 }), 12000),
  ]);
  const list = om.status === 'fulfilled'
    ? toPlaces({ results: (om.value.results || []).filter((r) => r.country_code === 'DE' && (r.postcodes || []).includes(q)) }, q) : [];
  const hit = osm.status === 'fulfilled' ? osm.value[0] : null;
  if (hit) {
    const a = hit.address || {};
    const name = a.city || a.town || a.village || a.municipality || a.hamlet || a.suburb || q;
    if (!list.some((x) => x.name === name)) {
      list.push({ id: 'plz' + q, name, info: [q, a.suburb !== name ? a.suburb : '', a.county, a.state].filter(Boolean).join(', '), lat: Number(hit.lat), lon: Number(hit.lon) });
    }
  }
  if (!list.length && (om.status === 'rejected' || osm.status === 'rejected')) throw (osm.reason || om.reason);
  return list;
}

function toPlaces(j, plz) {
  return (j.results || []).map((r) => ({
    id: 'g' + r.id,
    name: r.name,
    info: [plz || (r.postcodes && r.postcodes[0]), r.admin3 && r.admin3 !== r.name ? r.admin3 : r.admin2, r.admin1, r.country_code !== 'DE' ? r.country : '']
      .filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

// ---- Luft, Pollen, Messwerte, Übliches, andere Modelle (seit 0.6.0) ----

// Luftqualität und Pollen aus dem europäischen Modell CAMS: { aqi, parts: {...}, pollen: { Datum: { art: Tagesmittel } } }
export async function fetchAir(p) {
  const j = await getJSON(AIR + '?' + qs({
    ...ll(p), current: 'european_aqi,pm2_5,pm10,nitrogen_dioxide,ozone', hourly: POLLEN_KEYS.join(','), forecast_days: 4, timezone: 'auto',
  }), 12000);
  const c = j.current || {}, h = j.hourly || { time: [] }, sum = {};
  h.time.forEach((t, i) => {
    const day = sum[t.slice(0, 10)] = sum[t.slice(0, 10)] || {};
    POLLEN_KEYS.forEach((k) => { if (h[k] && Number.isFinite(h[k][i])) { const x = day[k] = day[k] || { n: 0, s: 0 }; x.n++; x.s += h[k][i]; } });
  });
  const pollen = {};
  Object.keys(sum).forEach((d) => { pollen[d] = {}; Object.keys(sum[d]).forEach((k) => { if (sum[d][k].n >= 12) pollen[d][k] = Math.round(sum[d][k].s / sum[d][k].n * 10) / 10; }); });
  return { aqi: Number.isFinite(c.european_aqi) ? c.european_aqi : null, parts: { pm2_5: c.pm2_5, pm10: c.pm10, nitrogen_dioxide: c.nitrogen_dioxide, ozone: c.ozone }, pollen };
}

// Letzte Messung der nächsten Station des Wetterdienstes (nur Deutschland und Umgebung, sonst HTTP 404)
export async function fetchStation(p) {
  const j = await getJSON(STATION + '?' + qs({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4) }), 8000);
  const w = j.weather, s = w && (j.sources || []).find((x) => x.id === w.source_id);
  if (!s || !Number.isFinite(w.temperature)) return null;
  return { at: Date.parse(w.timestamp), temp: w.temperature, wind: w.wind_speed_10, gust: w.wind_gust_speed_10, rain: w.precipitation_60, name: s.station_name, dist: s.distance / 1000, height: s.height };
}

// Übliche Höchst- und Tiefstwerte je Kalendertag: Mittel der letzten 30 Jahre, 15 Tage breit geglättet.
// Liefert { max: [366 Werte], min: [...] }. Große Abfrage (rund 250 KB) – einmal je Ort laden und behalten.
export async function fetchNormals(p) {
  const y = new Date().getUTCFullYear() - 1;
  const j = await getJSON(ARCHIVE + '?' + qs({ latitude: p.lat.toFixed(2), longitude: p.lon.toFixed(2), start_date: `${y - 29}-01-01`, end_date: `${y}-12-31`, daily: 'temperature_2m_max,temperature_2m_min', models: 'era5', timezone: 'auto' }), 30000);
  const day = (k) => {
    const n = new Array(366).fill(0), s = new Array(366).fill(0);
    j.daily.time.forEach((t, i) => { const v = j.daily[k][i]; if (Number.isFinite(v)) { const d = dayIndex(t); n[d]++; s[d] += v; } });
    return n.map((_, d) => {
      let a = 0, b = 0;
      for (let o = -7; o <= 7; o++) { const q = (d + o + 366) % 366; a += s[q]; b += n[q]; }
      return b ? Math.round(a / b * 10) / 10 : null;
    });
  };
  return { max: day('temperature_2m_max'), min: day('temperature_2m_min') };
}
// Platz eines Datums im Jahr (0–365), der 29. Februar hat immer seinen eigenen
export const dayIndex = (date) => Math.round((Date.UTC(2024, Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) - Date.UTC(2024, 0, 1)) / 864e5);

// Wetterdienste im Vergleich. Alle vier rechnen mindestens vier Tage voraus.
export const MODELS = [
  { id: 'icon_seamless', name: 'DWD', land: 'Deutschland' },
  { id: 'ecmwf_ifs025', name: 'ECMWF', land: 'Europa' },
  { id: 'meteofrance_seamless', name: 'Météo-France', land: 'Frankreich' },
  { id: 'gfs_seamless', name: 'NOAA', land: 'USA' },
];
// Liefert { Datum: [{ id, max, min, rain, sun }] }
export async function fetchModels(p) {
  const j = await getJSON(FC + '?' + qs({ ...ll(p), daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum,sunshine_duration', models: MODELS.map((m) => m.id).join(','), forecast_days: 16, timezone: 'auto' }));
  const d = j.daily, out = {};
  d.time.forEach((t, i) => {
    const v = (k, m) => (d[`${k}_${m.id}`] && Number.isFinite(d[`${k}_${m.id}`][i]) ? d[`${k}_${m.id}`][i] : null);
    out[t] = MODELS.map((m) => ({ id: m.id, max: v('temperature_2m_max', m), min: v('temperature_2m_min', m), rain: v('precipitation_sum', m), sun: v('sunshine_duration', m) }))
      .filter((x) => x.max !== null && x.min !== null);
  });
  return out;
}

// Wer lag zuletzt richtig? Vorhersagen vom Vortag gegen die Messungen der nächsten Station, letzte 14 Tage.
// Der feste Unterschied zwischen Ort und Station (z. B. Höhenlage) wird vorher für alle gemeinsam herausgerechnet.
// Liefert { station, days, models: [{ id, err: mittlere Abweichung in °C }] } oder null.
export async function fetchSkill(p) {
  const d = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
  const [run, obs] = await Promise.all([
    getJSON(PREVIOUS + '?' + qs({ ...ll(p), past_days: 14, forecast_days: 1, hourly: 'temperature_2m_previous_day1', models: MODELS.map((m) => m.id).join(','), timezone: 'UTC' }), 20000),
    getJSON(WEATHER + '?' + qs({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), date: d(14), last_date: d(0), tz: 'UTC' }), 15000),
  ]);
  const seen = {};
  (obs.weather || []).forEach((w) => { if (Number.isFinite(w.temperature)) seen[w.timestamp.slice(0, 13)] = w.temperature; });
  const h = run.hourly, now = new Date().toISOString().slice(0, 13);
  const rows = h.time.map((t, i) => ({ t: t.slice(0, 13), obs: seen[t.slice(0, 13)], v: MODELS.map((m) => (h[`temperature_2m_previous_day1_${m.id}`] || [])[i]) }))
    .filter((r) => r.t <= now && Number.isFinite(r.obs) && r.v.every(Number.isFinite));
  if (rows.length < 7 * 24) return null;
  const diffs = rows.flatMap((r) => r.v.map((x) => x - r.obs)).sort((a, b) => a - b), shift = diffs[Math.floor(diffs.length / 2)];
  const src = (obs.sources || [])[0];
  return {
    station: src ? src.station_name : '', days: Math.round(rows.length / 24),
    models: MODELS.map((m, k) => ({ id: m.id, err: rows.reduce((n, r) => n + Math.abs(r.v[k] - r.obs - shift), 0) / rows.length })).sort((a, b) => a.err - b.err),
  };
}

// Aktuelles Wetter für mehrere Orte in einer Abfrage (Ortsliste)
export async function fetchNow(places) {
  const j = await getJSON(FC + '?' + qs({ latitude: places.map((p) => p.lat.toFixed(3)).join(','), longitude: places.map((p) => p.lon.toFixed(3)).join(','), current: 'temperature_2m,weather_code,is_day', daily: 'temperature_2m_max,temperature_2m_min', forecast_days: 1, timezone: 'auto' }), 12000);
  return (Array.isArray(j) ? j : [j]).map((x) => ({ temp: x.current.temperature_2m, code: x.current.weather_code, day: x.current.is_day, max: x.daily.temperature_2m_max[0], min: x.daily.temperature_2m_min[0] }));
}

// Ortsname zu einer Position (OpenStreetMap). Nur nach einem Fingertipp oder bei deutlicher Ortsänderung aufrufen.
export async function placeAt(lat, lon) {
  const j = await getJSON(REVERSE + '?' + qs({ lat: lat.toFixed(3), lon: lon.toFixed(3), format: 'jsonv2', zoom: 14, addressdetails: 1, 'accept-language': 'de' }), 10000);
  const a = j.address || {}, name = a.city || a.town || a.village || a.municipality || a.hamlet || a.county;
  if (!name) return null;
  const part = a.suburb || a.village || a.hamlet;
  return { name, info: [part && part !== name ? part : '', a.county && a.county !== name ? a.county : '', a.state].filter(Boolean).join(', ') };
}

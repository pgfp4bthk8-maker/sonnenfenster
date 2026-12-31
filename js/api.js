// Datenquellen. Alle frei nutzbar, ohne Konto und ohne Schlüssel:
// - Open-Meteo (open-meteo.com): Prognose, Ensembles, Einstrahlung, Ortssuche – CC BY 4.0
// - Bright Sky (brightsky.dev): amtliche Warnungen und Radarwerte des Deutschen Wetterdienstes
// - OpenStreetMap (nominatim.openstreetmap.org): deutsche Postleitzahlen – ODbL

const FC = 'https://api.open-meteo.com/v1/forecast';
const ENS = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const PLZ = 'https://nominatim.openstreetmap.org/search';
const ALERTS = 'https://api.brightsky.dev/alerts';
const RAIN = 'https://api.brightsky.dev/radar';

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
    hourly: 'temperature_2m,precipitation,precipitation_probability,weather_code,is_day,wind_speed_10m,wind_gusts_10m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,sunshine_duration,wind_speed_10m_max,wind_gusts_10m_max',
    // Viertelstundenwerte für „Regen in den nächsten 2 Stunden“, wo es kein DWD-Radar gibt (mit etwas Reserve)
    minutely_15: 'precipitation,snowfall',
    forecast_minutely_15: 14,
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

// Bewölkung und direkte Sonne aus dem Wettermodell für viele Punkte auf einmal (Raster für die Radarkarte).
// g: { south, north, west, east, nx, ny }. Reihenfolge der Punkte: zeilenweise ab Nordwest.
// Jeder Punkt zählt bei Open-Meteo als eine Abfrage (frei: 600 je Minute, 10.000 am Tag) – Raster klein halten.
export async function fetchSky(g) {
  const la = [], lo = [];
  for (let y = 0; y < g.ny; y++) for (let x = 0; x < g.nx; x++) {
    la.push((g.north - (g.north - g.south) * y / (g.ny - 1)).toFixed(2));
    lo.push((g.west + (g.east - g.west) * x / (g.nx - 1)).toFixed(2));
  }
  const j = await getJSON(FC + '?latitude=' + la.join(',') + '&longitude=' + lo.join(',') + '&' + qs({
    hourly: 'cloud_cover_low,cloud_cover_mid,cloud_cover_high,direct_radiation,terrestrial_radiation',
    past_hours: 2, forecast_hours: 5, timezone: 'UTC',
  }));
  const pick = (k) => j.map((p) => p.hourly[k]);
  return {
    ...g, times: j[0].hourly.time.map((t) => Date.parse(t + 'Z')),
    low: pick('cloud_cover_low'), mid: pick('cloud_cover_mid'), high: pick('cloud_cover_high'),
    sun: pick('direct_radiation'), top: pick('terrestrial_radiation'),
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

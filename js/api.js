// Datenquellen. Alle frei nutzbar, ohne Konto und ohne Schlüssel:
// - Open-Meteo (open-meteo.com): Prognose, Ensembles, Einstrahlung, Ortssuche – CC BY 4.0
// - Bright Sky (brightsky.dev): amtliche Warnungen und Radarwerte des Deutschen Wetterdienstes
// - DWD-Kartendienst (maps.dwd.de): Niederschlagsradar mit Vorhersage

const FC = 'https://api.open-meteo.com/v1/forecast';
const ENS = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const ALERTS = 'https://api.brightsky.dev/alerts';
const RAIN = 'https://api.brightsky.dev/radar';
export const RADAR_WMS = 'https://maps.dwd.de/geoserver/ows';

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

// Regen am Ort aus dem DWD-Radar: 5-Minuten-Werte, letzte Messungen und 2 Stunden Vorhersage (Raster 1 km).
// Liefert { to: [Ende der 5 Minuten in ms], mm: [...] } oder null (außerhalb der Radarabdeckung).
export async function fetchRain(p) {
  const j = await getJSON(RAIN + '?' + qs({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), distance: 2000, format: 'plain' }), 8000);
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

export async function searchPlaces(q) {
  const j = await getJSON(GEO + '?' + qs({ name: q, count: 10, language: 'de', format: 'json' }), 12000);
  return (j.results || []).map((r) => ({
    id: 'g' + r.id,
    name: r.name,
    info: [r.postcodes && r.postcodes[0], r.admin3 && r.admin3 !== r.name ? r.admin3 : r.admin2, r.admin1, r.country_code !== 'DE' ? r.country : '']
      .filter(Boolean).join(', '),
    lat: r.latitude,
    lon: r.longitude,
  }));
}

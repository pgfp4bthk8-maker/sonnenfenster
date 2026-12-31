// Sonnenfenster – private Wetter- und Solar-App.
// Hash-Router: #/ (Wetter), #/tag/JJJJ-MM-TT, #/solar, #/radar, #/orte, #/einstellungen

import * as store from './store.js';
import * as api from './api.js';
import { computeSolar, bestWindow, solarKey, dayOf, sideKwAt, suggestCorrections, snapForecast, SNAP_MIN, SNAP_GOOD } from './solar.js';
import { timeChart, dayCurve } from './charts.js';
import { mountRadar } from './radar.js';
import { openCompass, dirName } from './compass.js';
import { openSnapshot } from './snapshot.js';
import { noteForecast, setYield, yieldStats, isLate, openYield } from './yield.js';
import {
  wxText, wxIcon, fmt, deg, kwh, mm, windDir, localNow, dayShort, dayLong, dateShort, addDays, hhmm, hour,
  standText, summarizeEnsemble, confHtml, LEVEL_TEXT, rainSoon,
} from './wx.js';

export const APP_VERSION = '0.5.0';
const FRESH_MS = 15 * 60e3;   // so lange gilt eine Prognose als frisch
const OLD_MS = 3 * 3600e3;    // ab hier wird der Zeitstempel hervorgehoben

const app = document.getElementById('app');
let S = store.load();
const loading = {};            // Ort-ID -> true, solange geladen wird
const errors = {};             // Ort-ID -> Fehlertext der letzten Abfrage
let cleanup = null;            // Aufräumen der aktuellen Ansicht (z. B. Karte)

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------------------------------------------------------------- Daten laden

function currentPlace() {
  if (S.current !== 'home') {
    const p = S.places.find((x) => x.id === S.current);
    if (p) return p;
  }
  return S.home;
}

function isStale(c) {
  if (!c) return true;
  if (Date.now() - c.fetchedAt > FRESH_MS) return true;
  if (c.placeId === 'home' && c.solarKey !== solarKey(S)) return true;
  return false;
}

async function loadSolar(p) {
  const sides = S.pv.sides.filter((s) => s.kwp > 0);
  if (!sides.length) return null;
  const det = await Promise.all(sides.map((s) => api.fetchSideForecast(p, s)));
  let ens = null;
  try { ens = await Promise.all(sides.map((s) => api.fetchSideEnsemble(p, s))); } catch (e) { ens = null; }
  return computeSolar(sides, det, ens, S.pv.loss);
}

async function refresh(p, force = false) {
  if (!p || loading[p.id]) return;
  const old = store.getCache(p.id);
  if (!force && !isStale(old)) return;
  loading[p.id] = true;
  // Schlüssel VOR dem Laden merken: Ändert sich die Anlage währenddessen, passt das Ergebnis nicht mehr dazu
  const key = p.id === 'home' ? solarKey(S) : null;
  render();
  try {
    const [fc, ens, al, rn] = await Promise.allSettled([api.fetchForecast(p), api.fetchEnsembleDaily(p), api.fetchAlerts(p), api.fetchRain(p)]);
    if (fc.status === 'rejected') throw fc.reason;
    let solar = null, solarError = null;
    if (p.id === 'home') {
      try { solar = await loadSolar(p); } catch (e) { solarError = e.message; }
    }
    const data = {
      placeId: p.id,
      lat: p.lat, lon: p.lon,
      fetchedAt: Date.now(),
      forecast: fc.value,
      ens: ens.status === 'fulfilled' ? summarizeEnsemble(ens.value) : null,
      alerts: al.status === 'fulfilled' ? al.value : null,
      rain: rn.status === 'fulfilled' ? rn.value : null,
      solar: solar || (solarError && old && old.solar) || null,
      solarError,
      // Solarabfrage misslungen: Die alte Solarprognose behält ihren alten Schlüssel und wird bald neu geladen
      solarKey: solarError ? (old && old.solarKey) || null : key,
    };
    store.setCache(p.id, data);
    if (solar && key === solarKey(S)) {
      const days = noteForecast(S.pv.days, solar, localNow(solar.offset));
      if (days) { S.pv.days = days; persist(); }
    }
    delete errors[p.id];
  } catch (e) {
    errors[p.id] = (navigator.onLine === false || e instanceof TypeError) ? 'Keine Internetverbindung oder der Wetterdienst ist nicht erreichbar.' : (e.message || 'Unbekannter Fehler.');
  } finally {
    loading[p.id] = false;
    render();
    if (key !== null && S.home && key !== solarKey(S)) refresh(S.home);
  }
}

function dataFor(p) {
  const c = p && store.getCache(p.id);
  // Ort wurde geändert (z. B. neuer Heimatort): alte Daten nicht zeigen
  if (c && (Math.abs(c.lat - p.lat) > 0.001 || Math.abs(c.lon - p.lon) > 0.001)) return null;
  return c;
}

// ---------------------------------------------------------------- Bausteine

// Heutiges Datum am Ort. Nicht einfach der erste Tag der Prognose: Offline kann die von gestern sein.
const todayOf = (f) => localNow(f.utc_offset_seconds).slice(0, 10);

// Zustand der Bedienung, gilt bis zum Schließen der App
const ui = { allDays: false, allPv: false, allYields: false, pvDay: null };
const SHORT_LIST = 7; // so viele Tage zeigen die Listen zuerst
const moreButton = (act, open, total, what, few = SHORT_LIST) => (total > few ? `<button class="btn secondary block" data-act="${act}" aria-expanded="${open}">${open ? 'Weniger zeigen' : `Alle ${total} ${what} zeigen`}</button>` : '');

function topBar(p, d, opts = {}) {
  const age = d ? Date.now() - d.fetchedAt : 0;
  let stand = loading[p.id] ? 'Wird geladen …' : (d ? 'Stand: ' + standText(d.fetchedAt) : '');
  const old = d && age > OLD_MS && !loading[p.id];
  return `<header class="top">
    <a class="place" ${opts.title ? '' : 'href="#/orte" aria-label="Ort wechseln"'} style="text-decoration:none;color:inherit">
      <b>${p.id === 'home' ? '🏠 ' : '📍 '}${esc(opts.title || p.name)}${opts.title ? '' : ' <i aria-hidden="true">▾</i>'}</b>
      <span class="${old ? 'old' : ''}">${esc(stand)}${old ? ' – nicht mehr aktuell' : ''}</span>
    </a>
    <button class="iconbtn ${loading[p.id] ? 'spin' : ''}" data-act="refresh" aria-label="Neu laden"><span>↻</span></button>
  </header>
  ${errors[p.id] ? `<p class="notice err">⚠️ Neue Daten konnten nicht geladen werden: ${esc(errors[p.id])}${d ? ' Du siehst die zuletzt geladene Prognose.' : ''}</p>` : ''}`;
}

const SEVERITY = { minor: ['Wetterwarnung', 'Stufe 1'], moderate: ['Markantes Wetter', 'Stufe 2'], severe: ['Unwetter', 'Stufe 3'], extreme: ['Extremes Unwetter', 'Stufe 4'] };
function fmtAlertTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
}
const SEV_RANK = { minor: 1, moderate: 2, severe: 3, extreme: 4 };
let alertsOpen = false; // Sammelanzeige der Warnungen aufgeklappt? (bleibt beim Neuzeichnen erhalten)

function alertsHtml(d) {
  if (!d || !d.alerts || !d.alerts.alerts.length) return '';
  const now = Date.now();
  const list = d.alerts.alerts
    .filter((a) => !a.expires || Date.parse(a.expires) > now)
    .sort((a, b) => (SEV_RANK[b.severity] || 1) - (SEV_RANK[a.severity] || 1) || String(a.onset).localeCompare(String(b.onset)));
  if (!list.length) return '';
  const one = (a) => {
    const sev = SEVERITY[a.severity] || SEVERITY.minor;
    return `<details class="alert ${esc(a.severity)}">
      <summary>⚠️ ${esc(a.headline_de || a.event_de)}
        <span class="when">${sev[1]} · ${esc(fmtAlertTime(a.onset))} bis ${esc(fmtAlertTime(a.expires))}</span></summary>
      <p>${esc(a.description_de || '')}</p>
      ${a.instruction_de ? `<p class="muted">${esc(a.instruction_de)}</p>` : ''}
      <p class="small muted">Quelle: Deutscher Wetterdienst${d.alerts.area ? ' · ' + esc(d.alerts.area) : ''}</p>
    </details>`;
  };
  if (list.length === 1) return one(list[0]);
  // Viele Warnungen: eine Sammelzeile, Einzelheiten erst nach Antippen
  const top = list[0].severity;
  const sev = SEVERITY[top] || SEVERITY.minor;
  // DWD schreibt Ereignisse in Großbuchstaben ("LEICHTER SCHNEEFALL") -> "Leichter Schneefall"
  const cap = (t) => t.toLowerCase().split(' ').map((w) => (['und', 'mit', 'oder'].includes(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  const events = [...new Set(list.map((a) => cap(String(a.event_de || a.headline_de || 'Warnung'))))];
  const until = list.reduce((m, a) => (a.expires && (!m || a.expires > m) ? a.expires : m), '');
  return `<details class="alert alerts-all ${esc(top)}" id="alerts-all" ${alertsOpen ? 'open' : ''}>
      <summary>⚠️ ${list.length} Warnungen: ${esc(events.join(', '))}
        <span class="when">Höchste Stufe: ${sev[0]} (${sev[1]})${until ? ' · bis ' + esc(fmtAlertTime(until)) : ''} · <span class="more">Einzelheiten</span></span></summary>
      <div class="alerts-list">${list.map(one).join('')}</div>
    </details>`;
}

// Auf- und Zuklappen der Sammelanzeige merken ("toggle" steigt nicht auf, deshalb in der Einfangphase)
document.addEventListener('toggle', (e) => {
  if (e.target && e.target.id === 'alerts-all') alertsOpen = e.target.open;
}, true);

function nowCard(f, radar) {
  const c = f.current;
  const i = Math.max(0, f.daily.time.indexOf(todayOf(f)));
  const rain = rainSoon(f, radar, localNow(f.utc_offset_seconds));
  return `<section class="card now">
    <div class="big-ico" aria-hidden="true">${wxIcon(c.weather_code, c.is_day)}</div>
    <div class="temp num">${deg(c.temperature_2m)}</div>
    <div class="desc">${esc(wxText(c.weather_code))} · gefühlt ${deg(c.apparent_temperature)}</div>
    ${rain ? `<a class="soon ${rain.wet ? 'wet' : ''}" href="#/radar"><span aria-hidden="true">${rain.wet ? '☔' : '🌂'}</span><span>${esc(rain.text)}</span><span class="go">Radar ›</span></a>` : ''}
    <div class="facts">
      <span>↑ ${deg(f.daily.temperature_2m_max[i])} ↓ ${deg(f.daily.temperature_2m_min[i])}</span>
      <span>💨 ${fmt(c.wind_speed_10m)} km/h ${windDir(c.wind_direction_10m)}${c.wind_gusts_10m >= 40 ? `, Böen ${fmt(c.wind_gusts_10m)}` : ''}</span>
      <span>💧 ${fmt(c.relative_humidity_2m)} %</span>
      <span>🌅 ${hhmm(f.daily.sunrise[i])} · 🌇 ${hhmm(f.daily.sunset[i])}</span>
    </div>
  </section>`;
}

// Die nächsten 24 Stunden ab der laufenden Stunde (25 Werte), oder null, wenn die Prognose dafür zu alt ist
function next24(f) {
  const h = f.hourly, nowIso = localNow(f.utc_offset_seconds).slice(0, 13);
  const start = h.time.findIndex((t) => t.slice(0, 13) === nowIso);
  if (start < 0) return null;
  const list = [];
  for (let i = start; i < Math.min(h.time.length, start + 25) && Number.isFinite(h.temperature_2m[i]); i++) {
    list.push({ t: h.time[i], h: hour(h.time[i]), temp: h.temperature_2m[i], rain: h.precipitation[i], prob: h.precipitation_probability[i], icon: wxIcon(h.weather_code[i], h.is_day[i]), night: !h.is_day[i] });
  }
  return list.length > 6 ? list : null;
}

function hoursCard(f) {
  const list = next24(f);
  if (!list) return '';
  const warm = list.reduce((a, x) => (x.temp > a.temp ? x : a)), cold = list.reduce((a, x) => (x.temp < a.temp ? x : a));
  const today = list[0].t.slice(0, 10);
  const when = (x) => (x === list[0] ? 'jetzt' : `${x.t.slice(0, 10) === today ? '' : 'morgen '}um ${x.h} Uhr`);
  const later = list.slice(1); // Regen gilt für die Stunde davor
  const sum = later.reduce((a, x) => a + (x.rain || 0), 0), risk = Math.max(0, ...later.map((x) => x.prob || 0));
  const wet = later.some((x) => x.rain >= 0.1);
  const rain = wet ? `Blaue Balken: Niederschlag je Stunde, zusammen etwa ${mm(sum)}\u00a0mm. Je kräftiger, desto wahrscheinlicher.`
    : risk >= 20 ? `Kaum Regen erwartet, Risiko höchstens ${risk}\u00a0%.` : 'Kein Regen erwartet.';
  return `<section class="card"><h2>Nächste 24 Stunden</h2>
    <p class="best" style="margin:0 0 6px">Am wärmsten ${when(warm)}: <b>${deg(warm.temp)}</b><br>Am kältesten ${when(cold)}: <b>${deg(cold.temp)}</b></p>
    <div class="chart day24" id="c-24"></div>
    <p class="chart-cap" style="margin:6px 0 0">${rain}</p></section>`;
}

function mountHours(f) {
  const el = document.getElementById('c-24'), list = next24(f);
  if (!el || !list) return;
  dayCurve(el, {
    hours: list, deg, mm, label: 'Temperatur und Niederschlag in den nächsten 24 Stunden',
    tip: (i) => {
      const x = list[i], nx = list[i + 1];
      return `${i === 0 ? 'Jetzt' : x.h + ' Uhr'}: <b>${deg(x.temp)}</b> ${x.icon}${nx ? `<br>bis ${nx.h} Uhr: ${mm(nx.rain || 0)} mm, ${nx.prob ?? '–'} %` : ''}`;
    },
  });
}

// Sonnenstunden eines Tages: { h, day: Stunden von Sonnenaufgang bis -untergang, share: Anteil 0–1 }, oder null ohne Angabe
function sunOf(dl, i) {
  const s = dl.sunshine_duration && dl.sunshine_duration[i];
  if (!Number.isFinite(s)) return null;
  const h = s / 3600, len = (Date.parse(dl.sunset[i] + 'Z') - Date.parse(dl.sunrise[i] + 'Z')) / 3600e3;
  const day = len > 0 && len <= 24 ? len : 24; // Polartag oder Polarnacht: keine brauchbaren Zeiten
  return { h, day, share: Math.min(1, h / day) };
}
const sunHours = (h) => (h < 0.05 ? '0' : fmt(h, h < 9.95 ? 1 : 0)) + '\u00a0h';

function daysList(f, ens, solar) {
  const dl = f.daily;
  const lo = Math.min(...dl.temperature_2m_min.filter(Number.isFinite));
  const hi = Math.max(...dl.temperature_2m_max.filter(Number.isFinite));
  const span = hi - lo || 1;
  const pvByDate = {};
  if (solar) solar.days.forEach((d) => { pvByDate[d.date] = d; });
  const today = todayOf(f);
  const total = dl.time.filter((t) => t >= today).length;
  let shownDays = 0;
  const rows = dl.time.map((date, i) => {
    if (date < today || (!ui.allDays && shownDays >= SHORT_LIST)) return '';
    const tmin = dl.temperature_2m_min[i], tmax = dl.temperature_2m_max[i];
    if (!Number.isFinite(tmin) || !Number.isFinite(tmax)) return '';
    shownDays++;
    const e = ens && ens[date];
    const pv = pvByDate[date];
    const rp = dl.precipitation_probability_max[i];
    const rs = dl.precipitation_sum[i];
    const sun = sunOf(dl, i);
    return `<li><a class="day" href="#/tag/${date}">
      <span class="wd">${dayShort(date, today)}<small>${dateShort(date)}</small></span>
      <span class="ic" aria-hidden="true">${wxIcon(dl.weather_code[i], 1)}</span>
      <span class="rain">${rp >= 20 || rs >= 0.5 ? `${rp ?? '–'} %${rs >= 0.5 ? `<small>${mm(rs)} mm</small>` : ''}` : ''}</span>
      <span class="range"><span class="lo">${deg(tmin)}</span>
        <span class="bar"><i style="left:${((tmin - lo) / span * 100).toFixed(1)}%;right:${((hi - tmax) / span * 100).toFixed(1)}%"></i></span>
        <span class="hi">${deg(tmax)}</span></span>
      ${sun ? `<span class="range sun"><span class="lo" role="img" aria-label="Sonne">☀️</span>
        <span class="bar"><i style="left:0;width:${(sun.share * 100).toFixed(1)}%"></i></span>
        <span class="hi">${sunHours(sun.h)}</span></span>` : ''}
      <span class="extra">
        ${e ? `<span>${confHtml(e)} ${LEVEL_TEXT[e.level]}</span>` : '<span class="conf">keine Angabe</span>'}
        ${pv ? `<span class="pv">🔆 <b>${kwh(pv.kwh)}</b> kWh</span>` : ''}
        <span>${wxText(dl.weather_code[i])}</span>
      </span>
    </a></li>`;
  }).join('');
  return `<section class="card"><h2>Die nächsten Tage</h2><ul class="days">${rows}</ul>
    ${moreButton('alldays', ui.allDays, total, 'Tage')}
    <p class="small muted" style="margin:10px 0 0">Gelber Balken: erwartete Sonnenstunden. Voll heißt Sonne von Aufgang bis Untergang.</p>
    <p class="small muted" style="margin:6px 0 0">Punkte: wie sicher die Prognose ist (●●● sicher, ●●○ mittel, ●○○ unsicher). Sie zeigen, wie einig sich 51 Rechenläufe des europäischen Wettermodells sind.</p></section>`;
}

function solarSummary(d) {
  if (!S.pv.sides.length) {
    return `<section class="card"><h2>🔆 Solar</h2>
      <p style="margin:0 0 10px">Trag deine Solaranlage ein, dann siehst du hier den erwarteten Ertrag.</p>
      <a class="btn" href="#/einstellungen">Solaranlage eintragen</a></section>`;
  }
  const s = d.solar;
  if (!s) {
    return `<section class="card"><h2>🔆 Solar</h2><p class="muted" style="margin:0">${d.solarError ? 'Solarprognose konnte nicht geladen werden: ' + esc(d.solarError) : 'Wird beim nächsten Laden berechnet.'}</p></section>`;
  }
  return `<section class="card"><h2>🔆 Solar <a class="more" href="#/solar">Details ›</a></h2>
    ${solarPanel(d)}
  </section>`;
}

// Kacheln Heute/Morgen; die gewählte bestimmt das Diagramm darunter. Nach Sonnenuntergang zuerst morgen.
function pvDay(d) {
  const f = d.forecast, nowIso = localNow(f.utc_offset_seconds), today = nowIso.slice(0, 10);
  const i = f.daily.time.indexOf(today);
  const over = i >= 0 && nowIso >= f.daily.sunset[i];
  const pick = ui.pvDay || (over ? 'morgen' : 'heute');
  return { today, tomorrow: addDays(today, 1), nowIso, pick, date: pick === 'heute' ? today : addDays(today, 1) };
}

function solarPanel(d) {
  const s = d.solar, t = pvDay(d);
  const tile = (id, lbl, date) => {
    const x = s.days.find((y) => y.date === date);
    return `<button class="pv-tile" data-act="pvday" data-id="${id}" aria-pressed="${t.pick === id}"><span class="lbl">${lbl}</span>
      <span class="val">${x ? kwh(x.kwh) : '–'} <small>kWh</small></span>
      <span class="rng">${x && x.lo !== null ? `Spanne ${kwh(x.lo)}–${kwh(x.hi)}` : '&nbsp;'}</span></button>`;
  };
  return `<div class="pv-head">${tile('heute', 'Heute', t.today)}${tile('morgen', 'Morgen', t.tomorrow)}</div>
    <p class="chart-cap" style="margin-top:12px">Ertrag je Stunde ${t.pick} in kWh, hell: Spanne der Rechenläufe</p>
    <div class="chart" id="pv-chart"></div>
    ${bestHtml(s, t.today, t.tomorrow, t.nowIso)}`;
}

function mountSolarPanel(d, height) {
  const t = pvDay(d);
  mountSolarChart(document.getElementById('pv-chart'), d.solar, t.date, t.nowIso, height);
}

function bestDayHtml(s, date, nowIso) {
  const w = bestWindow(s, date, 3, nowIso);
  return w ? `<p class="best">💡 Beste Zeit für große Verbraucher: <b>${w.from}–${w.to} Uhr</b> (≈ ${kwh(w.kwh)} kWh)</p>` : '';
}

function bestHtml(s, today, tomorrow, nowIso) {
  const a = bestWindow(s, today, 3, nowIso), b = bestWindow(s, tomorrow, 3);
  const txt = (w) => `<b>${w.from}–${w.to} Uhr</b> (≈ ${kwh(w.kwh)} kWh, Ø ${fmt(w.avgKw, 1)} kW)`;
  if (!a && !b) return '<p class="best muted">Heute und morgen kaum Sonnenstrom zu erwarten.</p>';
  return `<p class="best">💡 Beste Zeit für große Verbraucher:<br>
    ${a ? 'heute ' + txt(a) : 'heute nichts mehr'}${b ? '<br>morgen ' + txt(b) : ''}</p>`;
}

// Stundenwerte eines Tages für Diagramme. Solarwerte gelten für die Stunde davor → Mitte der Stunde.
function solarDaySeries(s, date) {
  const x = [], y = [], lo = [], hi = [], labels = [];
  const bandAt = {};
  if (s.band) s.band.times.forEach((t, i) => { bandAt[t] = i; });
  s.times.forEach((t, i) => {
    if (dayOf(t) !== date) return;
    const h = (Number(t.slice(11, 13)) || 24) - 0.5;
    x.push(h); y.push(s.total[i]);
    const b = bandAt[t];
    lo.push(b !== undefined ? s.band.lo[b] : null); hi.push(b !== undefined ? s.band.hi[b] : null);
    labels.push(`${Math.floor(h)}–${Math.floor(h) + 1} Uhr`);
  });
  return { x, y, lo, hi, labels };
}

function mountSolarChart(el, s, date, nowIso, height = 140) {
  if (!el) return;
  const ser = solarDaySeries(s, date);
  const hasBand = ser.lo.some((v) => v !== null);
  // nur die hellen Stunden zeigen
  const lit = ser.x.filter((_, i) => ser.y[i] > 0.005 || (ser.hi[i] || 0) > 0.005);
  const xMin = lit.length ? Math.max(0, Math.floor(Math.min(...lit)) - 1) : 6;
  const xMax = lit.length ? Math.min(24, Math.ceil(Math.max(...lit)) + 1) : 18;
  const ticks = [];
  for (let h = Math.ceil(xMin / 2) * 2; h <= xMax; h += 2) ticks.push({ x: h, label: h + '' });
  // Punkte außerhalb des gezeigten Bereichs weglassen
  const keep = ser.x.map((x, i) => (x >= xMin && x <= xMax ? i : -1)).filter((i) => i >= 0);
  ['x', 'y', 'lo', 'hi', 'labels'].forEach((k) => { ser[k] = keep.map((i) => ser[k][i]); });
  const nowH = nowIso.slice(0, 10) === date ? hour(nowIso) + Number(nowIso.slice(14, 16)) / 60 : undefined;
  timeChart(el, {
    x: ser.x, y: ser.y, lo: hasBand ? ser.lo : null, hi: hasBand ? ser.hi : null,
    type: 'area', color: 'var(--c-sun)', band: 'var(--c-sun-band)', zero: true, minSpan: 0.5,
    xMin, xMax, xTicks: ticks, nowX: nowH, height, unit: 'kWh', peakLabel: true,
    fmt: (v) => fmt(v, v < 10 && v % 1 ? 1 : 0),
    label: 'Solarertrag pro Stunde',
    tip: (i) => `${ser.labels[i]}: <b>${fmt(ser.y[i], 2)} kWh</b>${ser.lo[i] !== null ? `<br>Spanne ${fmt(ser.lo[i], 2)}–${fmt(ser.hi[i], 2)}` : ''}`,
  });
}

function sourcesFooter() {
  return `<footer class="src">Wetterdaten: <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) ·
    Warnungen und Radar: <a href="https://www.dwd.de" target="_blank" rel="noopener">DWD</a> über <a href="https://brightsky.dev" target="_blank" rel="noopener">Bright Sky</a><br>Sonnenfenster ${APP_VERSION}</footer>`;
}

// ---------------------------------------------------------------- Ansichten

function viewWelcome() {
  return {
    html: `<div class="welcome">
      <img src="icons/icon-192.png" alt="">
      <h1>Sonnenfenster</h1>
      <p class="muted">Wetter und Solarprognose für zu Hause.<br>Such zuerst deinen Heimatort – er bleibt nur auf diesem Gerät gespeichert.</p>
    </div>
    <section class="card">${searchBox('home')}</section>
    <p class="small muted" style="text-align:center">Du hast eine Sicherung? <a href="#/einstellungen">Sicherung einlesen</a></p>`,
    after: () => wireSearch('home', (p) => { S.home = { ...p, id: 'home' }; S.current = 'home'; persist(); location.hash = '#/'; }),
  };
}

function viewStart() {
  const p = currentPlace();
  const d = dataFor(p);
  if (!d) {
    return { html: topBar(p, null) + (loading[p.id] || !errors[p.id] ? '<p class="notice">Prognose wird geladen …</p>' : '') };
  }
  const f = d.forecast;
  const home = p.id === 'home';
  return {
    html: topBar(p, d) + alertsHtml(d) + nowCard(f, d.rain) + (home ? solarSummary(d) : '') + hoursCard(f) + daysList(f, d.ens, home ? d.solar : null) + sourcesFooter(),
    after: () => {
      if (home && d.solar) mountSolarPanel(d, 110);
      mountHours(f);
    },
  };
}

function viewDay(date) {
  const p = currentPlace();
  const d = dataFor(p);
  if (!d) return viewStart();
  const f = d.forecast, dl = f.daily;
  const i = dl.time.indexOf(date);
  if (i < 0) return { html: `<a class="back" href="#/">‹ Zurück</a><p class="notice">Für diesen Tag gibt es keine Prognose mehr.</p>` };
  const today = todayOf(f);
  // Blättern: voriger und nächster Tag, soweit es eine Prognose gibt
  const step = (k, sign) => {
    const t = dl.time[k];
    return t && t >= today && Number.isFinite(dl.temperature_2m_max[k])
      ? `<button class="btn secondary" data-act="goday" data-d="${t}" aria-label="${dayLong(t, today)}">${sign < 0 ? '‹ ' : ''}${dayShort(t, today)}${sign > 0 ? ' ›' : ''}</button>` : '';
  };
  const e = d.ens && d.ens[date];
  const home = p.id === 'home';
  const pv = home && d.solar ? d.solar.days.find((x) => x.date === date) : null;
  const nowIso = localNow(f.utc_offset_seconds);
  const sun = sunOf(dl, i);
  const fact = (lbl, val) => `<div class="fact"><div class="lbl">${lbl}</div><div class="val">${val}</div></div>`;
  return {
    html: `<nav class="daynav" aria-label="Tage"><a class="back" href="#/">‹ ${esc(p.name)}</a><span>${step(i - 1, -1)}${step(i + 1, 1)}</span></nav>
      <section class="card">
        <h2 style="font-size:1.2rem">${dayLong(date, today)}</h2>
        <p style="margin:4px 0 12px;font-size:1.05rem">${wxIcon(dl.weather_code[i], 1)} ${esc(wxText(dl.weather_code[i]))}</p>
        <div class="facts-grid">
          ${fact('Höchstwert', deg(dl.temperature_2m_max[i]) + (e ? ` <span class="muted small">(${deg(e.tmaxLo)} bis ${deg(e.tmaxHi)})</span>` : ''))}
          ${fact('Tiefstwert', deg(dl.temperature_2m_min[i]) + (e ? ` <span class="muted small">(${deg(e.tminLo)} bis ${deg(e.tminHi)})</span>` : ''))}
          ${fact('Regen', `${mm(dl.precipitation_sum[i])} mm · ${dl.precipitation_probability_max[i] ?? '–'} %`)}
          ${fact('Sonnenstunden', sun ? `${sunHours(sun.h)} <span class="muted small">(von ${sunHours(sun.day)})</span>` : '–')}
          ${fact('Wind / Böen', `${fmt(dl.wind_speed_10m_max[i])} / ${fmt(dl.wind_gusts_10m_max[i])} km/h`)}
          ${fact('Sonne', `🌅 ${hhmm(dl.sunrise[i])} · 🌇 ${hhmm(dl.sunset[i])}`)}
          ${e ? fact('Zuverlässigkeit', `${confHtml(e)} ${LEVEL_TEXT[e.level]}`) : ''}
          ${pv ? fact('Solarertrag', `${kwh(pv.kwh)} kWh${pv.lo !== null ? ` <span class="muted small">(${kwh(pv.lo)}–${kwh(pv.hi)})</span>` : ''}`) : ''}
        </div>
        ${e ? `<p class="small muted" style="margin:10px 0 0">Werte in Klammern: Spanne, in der 8 von 10 Rechenläufen liegen.${e.wet !== null ? ` ${Math.round(e.wet * 100)} % der Läufe bringen mindestens 1 mm Regen.` : ''}</p>` : ''}
      </section>
      <section class="card"><h2>🌡️ Temperatur</h2><div class="chart" id="c-temp"></div></section>
      <section class="card"><h2>🌧️ Niederschlag pro Stunde</h2><div class="chart" id="c-rain"></div>
        <p class="chart-cap">Kräftige Balken: hohe Regenwahrscheinlichkeit. Antippen zeigt die Werte.</p></section>
      ${pv ? `<section class="card"><h2>🔆 Solarertrag pro Stunde</h2><div class="chart" id="c-pv"></div>
        <p class="chart-cap">Linie: erwarteter Ertrag in kWh je Stunde. Helles Band: Spanne der Rechenläufe.</p>
        ${bestDayHtml(d.solar, date, date === today ? nowIso : '')}</section>` : ''}
      ${sourcesFooter()}`,
    after: () => {
      const h = f.hourly;
      const idx = [];
      h.time.forEach((t, k) => { if (t.slice(0, 10) === date) idx.push(k); });
      const x = idx.map((k) => hour(h.time[k]));
      const ticks = [0, 3, 6, 9, 12, 15, 18, 21].map((v) => ({ x: v, label: v + '' }));
      const nowH = nowIso.slice(0, 10) === date ? hour(nowIso) + Number(nowIso.slice(14, 16)) / 60 : undefined;
      timeChart(document.getElementById('c-temp'), {
        x, y: idx.map((k) => h.temperature_2m[k]), type: 'line', color: 'var(--c-temp)', xMin: 0, xMax: 23, xTicks: ticks, nowX: nowH,
        fmt: (v) => fmt(v) + '°', minSpan: 4, label: 'Temperatur',
        tip: (j) => `${x[j]} Uhr: <b>${deg(h.temperature_2m[idx[j]])}</b> ${wxIcon(h.weather_code[idx[j]], h.is_day[idx[j]])}`,
      });
      // Regen gilt für die Stunde davor: Der Wert um 0 Uhr gehört zum Vortag
      const ri = [];
      h.time.forEach((t, k) => { if (dayOf(t) === date) ri.push(k); });
      const rx = ri.map((k) => hour(h.time[k]) || 24);
      timeChart(document.getElementById('c-rain'), {
        x: rx.map((v) => v - 0.5), y: ri.map((k) => h.precipitation[k]), type: 'bar', color: 'var(--c-rain)', xMin: 0, xMax: 24, slots: 24, xTicks: ticks,
        zero: true, minSpan: 1, fmt: (v) => fmt(v, v % 1 ? 1 : 0), nowX: nowH, label: 'Niederschlag',
        opacity: (j) => 0.35 + 0.65 * ((h.precipitation_probability[ri[j]] ?? 50) / 100),
        tip: (j) => `${rx[j] - 1}–${rx[j]} Uhr: <b>${mm(h.precipitation[ri[j]])} mm</b>, ${h.precipitation_probability[ri[j]] ?? '–'} %`,
      });
      if (pv) mountSolarChart(document.getElementById('c-pv'), d.solar, date, nowIso);
    },
  };
}

// ---- Abgleich mit der echten Anlage (Momentaufnahmen) ----

const snapTime = (sn) => {
  const t = sn.t || '';
  return t ? `${dateShort(t.slice(0, 10))} ${t.slice(11, 16)}` : new Date(sn.at).toLocaleString('de-DE');
};

function calibHtml() {
  const snaps = S.pv.snaps || [];
  const sides = S.pv.sides.filter((x) => x.kwp > 0);
  const sug = suggestCorrections(snaps, sides, S.pv.loss);
  let result = '';
  if (sug.used >= SNAP_MIN) {
    const rows = sug.sides.map((x) => `<tr><td>${esc(x.name)}</td><td>${fmt(x.cur)} %</td><td><b>${x.pct === null ? '–' : fmt(x.pct) + ' %'}</b></td></tr>`).join('');
    const changed = sug.sides.some((x) => x.pct !== null && x.pct !== x.cur);
    result = `<table class="sides"><thead><tr><th>Seite</th><th>jetzt</th><th>Vorschlag</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="small muted" style="margin:8px 0">${sug.used < SNAP_GOOD ? `Vorläufig – ab ${SNAP_GOOD} Aufnahmen wird der Vorschlag sicherer.` : `Aus ${sug.used} Aufnahmen.`}
      Insgesamt lag die Anlage bei ${fmt(sug.level * 100)} % der Prognose.</p>
      ${changed ? '<button class="btn block" data-act="applycorr">Vorschläge übernehmen</button>' : '<p class="small" style="margin:0">✓ Die Korrekturen sind auf dem Stand der Aufnahmen.</p>'}`;
  } else {
    const left = SNAP_MIN - sug.used;
    result = `<p class="small muted" style="margin:0 0 10px">${sug.used ? `${sug.used} brauchbare Aufnahme${sug.used > 1 ? 'n' : ''} – ` : ''}noch ${left} Aufnahme${left > 1 ? 'n' : ''} bis zum ersten Vorschlag.</p>`;
  }
  const list = snaps.slice().reverse().map((sn) => {
    const parts = sides.filter((x) => sn.m[x.id] !== undefined).map((x) => {
      const f = snapForecast(sn, x, S.pv.loss);
      return `${esc(x.name)} ${fmt(sn.m[x.id])} W <span class="muted">(${f !== null ? 'Prognose ' + fmt(f) + ' W' : 'zählt nicht mehr: Neigung oder Richtung geändert'})</span>`;
    }).join('<br>');
    return `<li><span class="grow small"><b>${snapTime(sn)}</b>${parts || '<span class="muted">Dachseiten inzwischen geändert</span>'}</span>
      <button class="iconbtn" data-act="delsnap" data-at="${sn.at}" aria-label="Aufnahme löschen">🗑️</button></li>`;
  }).join('');
  return `<section class="card"><h2>📏 Abgleich mit deiner Anlage</h2>
      ${sug.used >= SNAP_MIN ? '' : `<p class="hint" style="margin-top:0">Lies in der App deines Wechselrichters ab, was jede Dachseite gerade liefert, und trag es hier ein.
      Aus mehreren Aufnahmen an verschiedenen Tagen berechnet Sonnenfenster für jede Dachseite eine Korrektur der Prognose.</p>`}
      ${result}
      <button class="btn ${sug.used >= SNAP_MIN ? 'secondary ' : ''}block" data-act="snap" style="margin-top:10px">Momentaufnahme machen</button>
      ${snaps.length ? `<details data-keep="snaps" style="margin-top:10px"><summary class="small" style="cursor:pointer;min-height:32px">Bisherige Aufnahmen (${snaps.length})</summary>
        <ul class="list snaps">${list}</ul></details>` : ''}
    </section>`;
}

function startSnapshot() {
  const d = dataFor(S.home);
  const s = d && d.solar;
  const sides = S.pv.sides.filter((x) => x.kwp > 0);
  // solarKey: Die Prognose muss mit genau den Angaben gerechnet sein, die jetzt eingetragen sind
  if (!s || d.solarKey !== solarKey(S) || !sides.every((x) => s.sides.some((y) => y.id === x.id))) {
    refresh(S.home);
    alert('Die Solarprognose wird gerade für deine Dachseiten neu berechnet. Bitte kurz warten und dann noch einmal tippen. Dafür braucht die App Internet.');
    return;
  }
  const loss = S.pv.loss;
  const nowIso = localNow(s.offset || 0);
  const kw = sideKwAt(s, nowIso);
  if (!kw) {
    alert('Die geladene Prognose ist zu alt. Bitte oben auf ↻ tippen und dann noch einmal versuchen.');
    return;
  }
  const total = kw.reduce((a, v) => a + v, 0);
  if (total < 0.05) {
    alert('Gerade erwartet die App keinen nennenswerten Ertrag (Nacht oder sehr dunkel). Mach die Aufnahme lieber tagsüber, am besten um die Mittagszeit.');
    return;
  }
  const list = s.sides.map((x, k) => ({ id: x.id, name: x.name, kw: kw[k] }));
  openSnapshot(list, nowIso.slice(11, 16), (m) => {
    const f = {}, c = {};
    list.forEach((x) => {
      f[x.id] = Math.round(x.kw * 1000);
      const side = sides.find((y) => y.id === x.id);
      c[x.id] = [side.kwp, side.tilt, side.azimuth];
    });
    S.pv.snaps = (S.pv.snaps || []).concat([{ at: Date.now(), t: nowIso, m, f, c, loss }]);
    persist(); render(true);
    const used = suggestCorrections(S.pv.snaps, S.pv.sides.filter((x) => x.kwp > 0), S.pv.loss).used;
    toast(used >= SNAP_MIN ? 'Aufnahme gespeichert – Vorschlag aktualisiert' : `Aufnahme gespeichert (${used} von ${SNAP_MIN})`);
  });
}

// ---- Tagesvergleich: Prognose und echter Ertrag ----

function yieldHtml() {
  const st = yieldStats(S.pv.days);
  const diff = (x) => {
    if (x.f === null) return '–';
    const d = x.m - x.f;
    const sign = (v, n) => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v), n);
    // Bei sehr kleinen Erträgen sagt ein Prozentwert nichts aus
    return x.f < 1 ? sign(Math.round(d * 10) / 10, 1) + ' kWh' : sign(Math.round(d / x.f * 100), 0) + ' %';
  };
  const hit = (x) => x.lo !== null && x.hi !== null && x.m >= x.lo && x.m <= x.hi;
  const few = 4;
  const rows = (ui.allYields ? st.list : st.list.slice(0, few)).map((x) => `<tr><td><b>${dateShort(x.d)}</b>${x.f !== null && isLate(x) ? '<br><small class="muted">Prognose von ' + hhmm(x.t) + '</small>' : ''}</td>
      <td>${x.f === null ? '–' : fmt(x.f, 1)}</td><td>${fmt(x.m, 1)}</td><td>${diff(x)}${hit(x) ? ' <span class="good" title="in der Spanne">✓</span>' : ''}</td>
      <td><button class="iconbtn sm" data-act="delyield" data-d="${x.d}" aria-label="Ertrag vom ${dateShort(x.d)} löschen">🗑️</button></td></tr>`).join('');
  const p = st.pct === null ? null : Math.round(st.pct);
  return `<section class="card"><h2>📊 Prognose und Ertrag</h2>
      ${st.list.length ? `${p !== null && st.n >= 3 ? `<p class="best" style="margin:0 0 8px">${p === 0 ? 'Prognose und Ertrag stimmen im Schnitt überein' : `Deine Anlage lieferte <b>${fmt(Math.abs(p))} % ${p < 0 ? 'weniger' : 'mehr'}</b> als vorhergesagt`} (${st.n} Tage, ${kwh(st.m)} statt ${kwh(st.f)} kWh).</p>` : ''}
        <table class="sides yields"><thead><tr><th>Tag</th><th>Prognose</th><th>Ertrag</th><th>Abweichung</th><th></th></tr></thead><tbody>${rows}</tbody></table>
        <p class="chart-cap" style="margin-top:8px">Werte in kWh. ✓ heißt: Der Ertrag lag in der vorhergesagten Spanne.</p>
        ${st.list.length > few ? `<div style="margin-bottom:8px">${moreButton('allyields', ui.allYields, st.list.length, 'Einträge', few)}</div>` : ''}`
    : '<p class="hint" style="margin-top:0">Trag abends den Tagesertrag aus der App deines Wechselrichters ein. Dann siehst du, wie gut die Prognose vom Morgen war.</p>'}
      <button class="btn ${st.list.length ? 'secondary ' : ''}block" data-act="yield">Ertrag eintragen</button>
    </section>`;
}

function startYield() {
  const d = dataFor(S.home);
  const off = d ? d.forecast.utc_offset_seconds : -new Date().getTimezoneOffset() * 60;
  const nowIso = localNow(off), today = nowIso.slice(0, 10);
  const i = d ? d.forecast.daily.time.indexOf(today) : -1;
  const sunset = i >= 0 ? d.forecast.daily.sunset[i] : null;
  openYield({
    days: S.pv.days, today, sunset: sunset && hhmm(sunset),
    todayDone: nowIso >= (sunset || today + 'T21:00'),
    kwp: S.pv.sides.reduce((a, x) => a + x.kwp, 0),
    onSave: (date, v) => {
      S.pv.days = setYield(S.pv.days, date, v);
      persist(); render(true);
      toast(`Ertrag vom ${dateShort(date)} gespeichert`);
    },
  });
}

function applyCorrections() {
  const sides = S.pv.sides.filter((x) => x.kwp > 0);
  const sug = suggestCorrections(S.pv.snaps, sides, S.pv.loss).sides.filter((x) => x.pct !== null && x.pct !== x.cur);
  if (!sug.length) return;
  const what = sug.map((x) => `${x.name}: ${x.cur} % → ${x.pct} %`).join('\n');
  if (!confirm(`Korrekturen übernehmen?\n\n${what}\n\nDu kannst sie unter „Mehr“ jederzeit ändern.`)) return;
  sug.forEach((x) => { const side = S.pv.sides.find((y) => y.id === x.id); if (side) side.corr = x.pct; });
  persist(); render(true); refresh(S.home);
  toast('Korrekturen übernommen – Prognose wird neu berechnet');
}

function viewSolar() {
  const home = S.home;
  if (!S.pv.sides.length) {
    return { html: `<header class="top"><span class="place"><b>🔆 Solar</b></span></header>
      <section class="card"><p style="margin-top:0">Noch keine Solaranlage eingetragen.</p>
      <p class="muted small">Du brauchst pro Dachseite: Leistung in kWp (steht im Datenblatt oder auf der Rechnung), Neigung der Module und Himmelsrichtung. Ungefähre Werte reichen.</p>
      <a class="btn" href="#/einstellungen">Solaranlage eintragen</a></section>` };
  }
  const d = dataFor(home);
  if (!d) return { html: topBar(home, null, { title: 'Solar zu Hause' }) + '<p class="notice">Prognose wird geladen …</p>' };
  const s = d.solar;
  if (!s) return { html: topBar(home, d, { title: 'Solar zu Hause' }) + `<p class="notice">${d.solarError ? 'Solarprognose konnte nicht geladen werden: ' + esc(d.solarError) : 'Wird berechnet …'}</p>` };
  const f = d.forecast;
  const today = todayOf(f), tomorrow = addDays(today, 1);
  const days = s.days.filter((x) => x.date >= today);
  const maxDay = Math.max(...days.map((x) => Math.max(x.kwh, x.hi || 0)), 0.1);
  const rows = (ui.allPv ? days : days.slice(0, SHORT_LIST)).map((x) => `<li class="pvday">
      <span><b>${dayShort(x.date, today)}</b> <small class="muted">${dateShort(x.date)}</small></span>
      <span class="pvbar" title="Spanne ${x.lo !== null ? kwh(x.lo) + '–' + kwh(x.hi) : 'unbekannt'} kWh">
        ${x.lo !== null ? `<span class="band" style="left:${(x.lo / maxDay * 100).toFixed(1)}%;width:${((x.hi - x.lo) / maxDay * 100).toFixed(1)}%"></span>` : ''}
        <span class="main" style="width:${(x.kwh / maxDay * 100).toFixed(1)}%;height:6px;top:3px"></span>
      </span>
      <span class="v">${kwh(x.kwh)} <small class="muted">kWh</small></span>
    </li>`).join('');
  const sideRows = s.sides.map((side, k) => {
    const t = s.days.find((x) => x.date === today), m = s.days.find((x) => x.date === tomorrow);
    const c = Number.isFinite(side.corr) && side.corr !== 100 ? `<br><small class="muted">Korrektur ${fmt(side.corr)} %</small>` : '';
    return `<tr><td>${esc(side.name)}${c}</td><td>${fmt(side.kwp, 1)}</td><td>${t ? kwh(t.sides[k]) : '–'}</td><td>${m ? kwh(m.sides[k]) : '–'}</td></tr>`;
  }).join('');
  const week = days.slice(0, 7).reduce((a, x) => a + x.kwh, 0);
  return {
    html: topBar(home, d, { title: 'Solar zu Hause' }) + `
      <section class="card">${solarPanel(d)}</section>
      ${backupHint()}
      ${yieldHtml()}
      <section class="card"><h2>Die nächsten Tage <span class="muted small" style="margin-left:auto;font-weight:400">7 Tage: ≈ ${kwh(week)} kWh</span></h2>
        <ul class="pvdays">${rows}</ul>
        ${moreButton('allpv', ui.allPv, days.length, 'Tage')}
        <p class="chart-cap" style="margin-top:10px">Dunkler Balken: Prognose. Heller Bereich: Spanne der Rechenläufe – je breiter, desto unsicherer.</p></section>
      ${calibHtml()}
      <section class="card"><details data-keep="sides"><summary><h2>Dachseiten einzeln</h2></summary>
        <table class="sides"><thead><tr><th>Seite</th><th>kWp</th><th>heute</th><th>morgen</th></tr></thead><tbody>${sideRows}</tbody></table>
        <p class="small muted" style="margin:8px 0 0">Gesamt ${fmt(s.kwp, 1)} kWp, Verluste ${fmt(S.pv.loss)} %. Ändern unter <a href="#/einstellungen">Mehr</a>.</p></details></section>
      <section class="card"><details data-keep="how"><summary><h2>So rechnet die App</h2></summary>
        <p class="small muted" style="margin:0">Open-Meteo liefert für jede Dachseite die Sonneneinstrahlung auf die schräge Modulfläche.
        Die App rechnet das Streulicht so um, dass der helle Himmel rund um die Sonne vor allem der Sonnenseite zugutekommt.
        Daraus ergibt sich mit der Leistung (kWp), den Verlusten, einem Abschlag für warme Module und für schwaches Licht
        und deiner Korrektur je Dachseite der Ertrag.
        Schatten, Schnee auf den Modulen und eine Begrenzung durch den Wechselrichter kennt die App nicht – die Werte sind Schätzungen.</p></details></section>` + sourcesFooter(),
    after: () => mountSolarPanel(d, 140),
  };
}

function viewRadar() {
  const p = currentPlace();
  return {
    html: `<header class="top"><span class="place"><b>📡 Regenradar</b><span>${esc(p.name)}</span></span></header><div id="radar"></div>`,
    after: () => { cleanup = mountRadar(document.getElementById('radar'), p); },
  };
}

function viewPlaces() {
  const item = (p) => `<li>
    <button class="grow ${S.current === p.id ? 'active' : ''}" data-act="pick" data-id="${esc(p.id)}">
      <b>${p.id === 'home' ? '🏠 ' : '📍 '}${esc(p.name)}</b><span>${esc(p.id === 'home' ? 'Heimatort – mit Solarprognose' : p.info)}</span></button>
    ${p.id === 'home' ? '' : `<button class="iconbtn" data-act="delplace" data-id="${esc(p.id)}" aria-label="${esc(p.name)} entfernen">🗑️</button>`}
  </li>`;
  return {
    html: `<header class="top"><span class="place"><b>📍 Orte</b><span>Antippen zum Umschalten</span></span></header>
      <section class="card"><ul class="list">${[S.home, ...S.places].filter(Boolean).map(item).join('')}</ul></section>
      <section class="card"><h2>Ort hinzufügen</h2>${searchBox('add')}</section>`,
    after: () => wireSearch('add', (p) => {
      if (!S.places.some((x) => x.id === p.id)) S.places.push(p);
      S.current = p.id; persist(); location.hash = '#/';
    }),
  };
}

const DIRS = [['N', 0], ['NNO', 23], ['NO', 45], ['ONO', 68], ['O', 90], ['OSO', 113], ['SO', 135], ['SSO', 158], ['S', 180], ['SSW', 203], ['SW', 225], ['WSW', 248], ['W', 270], ['WNW', 293], ['NW', 315], ['NNW', 338]];
const DIR_NAMES = { N: 'Nord', NNO: 'Nordnordost', NO: 'Nordost', ONO: 'Ostnordost', O: 'Ost', OSO: 'Ostsüdost', SO: 'Südost', SSO: 'Südsüdost', S: 'Süd', SSW: 'Südsüdwest', SW: 'Südwest', WSW: 'Westsüdwest', W: 'West', WNW: 'Westnordwest', NW: 'Nordwest', NNW: 'Nordnordwest' };
function dirOptions(v) {
  let has = false;
  const opts = DIRS.map(([n, a]) => {
    const sel = a === v; if (sel) has = true;
    return `<option value="${a}" ${sel ? 'selected' : ''}>${DIR_NAMES[n] || n} (${a}°)</option>`;
  });
  if (!has) opts.unshift(`<option value="${v}" selected>${v}° gemessen (etwa ${dirName(v)})</option>`);
  return opts.join('');
}

// Kurzangabe einer Dachseite, z. B. "5 kWp · 35° · Süd"
const sideInfo = (s) => `${fmt(s.kwp, s.kwp % 1 ? 1 : 0)} kWp · ${fmt(s.tilt)}° · ${dirName(s.azimuth)}${s.corr !== 100 ? ` · Korrektur ${fmt(s.corr)} %` : ''}`;
let openSide = null; // diese Dachseite nach dem Anlegen aufgeklappt zeigen

function viewSettings() {
  const bak = store.backupState(S);
  const sides = S.pv.sides.map((s, i) => `<details class="side-card" data-side="${esc(s.id)}" data-keep="side-${esc(s.id)}" ${openSide === s.id ? 'open' : ''}>
      <summary><b>${esc(s.name)}</b><span>${sideInfo(s)}</span></summary>
      <div class="row">
        <label class="field"><span>Name</span><input type="text" data-f="name" value="${esc(s.name)}" maxlength="40"></label>
        <button class="iconbtn" style="flex:0 0 44px" data-act="delside" data-id="${esc(s.id)}" aria-label="Dachseite löschen">🗑️</button>
      </div>
      <div class="row">
        <label class="field"><span>Leistung (kWp)</span><input type="number" inputmode="decimal" step="0.01" min="0" max="1000" data-f="kwp" value="${s.kwp}"></label>
        <label class="field"><span>Neigung (°)</span><input type="number" inputmode="numeric" step="1" min="0" max="90" data-f="tilt" value="${s.tilt}"></label>
      </div>
      <label class="field"><span>Richtung, in die die Module zeigen</span><select data-f="azimuth">${dirOptions(s.azimuth)}</select></label>
      <button class="btn secondary block" data-act="compass" data-id="${esc(s.id)}">🧭 Richtung mit Kompass messen</button>
      <label class="field" style="margin-top:8px"><span>Korrektur der Prognose (%) – 100 = keine</span>
        <input type="number" inputmode="numeric" step="5" min="10" max="150" data-f="corr" value="${s.corr}"></label>
    </details>`).join('');
  openSide = null;
  return {
    html: `<header class="top"><span class="place"><b>⚙️ Einstellungen</b></span></header>
      <section class="card"><h2>🏠 Heimatort</h2>
        <p style="margin:0 0 8px">${S.home ? `<b>${esc(S.home.name)}</b> <span class="muted small">${esc(S.home.info)}</span>` : 'Noch nicht festgelegt.'}</p>
        <details><summary class="small" style="cursor:pointer;min-height:32px">Heimatort ändern</summary>${searchBox('sethome')}</details>
      </section>
      <section class="card"><h2>🔆 Solaranlage</h2>
        <p class="hint">Pro Dachseite: Leistung in kWp, Neigung der Module (0° = flach, 90° = senkrecht) und Himmelsrichtung. Ungefähre Werte reichen.
          Die Korrektur schlägt die App nach ein paar Momentaufnahmen auf der Seite <a href="#/solar">Solar</a> vor.</p>
        <div id="sides">${sides || '<p class="muted small">Noch keine Dachseite eingetragen.</p>'}</div>
        <button class="btn secondary block" data-act="addside">＋ Dachseite hinzufügen</button>
        <label class="field" style="margin-top:14px"><span>Verluste der Anlage (%)</span>
          <input type="number" inputmode="numeric" min="0" max="50" step="1" id="loss" value="${S.pv.loss}"></label>
        <p class="hint">Wechselrichter, Kabel, Verschmutzung. 14 % ist ein üblicher Wert. Liefert deine Anlage regelmäßig mehr oder weniger als vorhergesagt, kannst du ihn hier anpassen.</p>
      </section>
      <section class="card"><h2>💾 Sicherung</h2>
        <p class="hint" style="margin-top:0">Speichert Heimatort, Orte, Solaranlage, Aufnahmen und Erträge als Datei, z. B. in iCloud Drive. Damit kannst du alles auf einem neuen Gerät wieder einlesen.</p>
        <p class="small" style="margin:0 0 10px">${bak.at ? `Letzte Sicherung: <b>${standText(bak.at)}</b>${bak.changed ? ' – seitdem geändert' : ' – alles gesichert ✓'}` : 'Noch keine Sicherung gemacht.'}</p>
        <div class="btns">
          <button class="btn" data-act="backup">Sicherung speichern</button>
          <label class="btn secondary">Sicherung einlesen<input type="file" accept=".json,application/json" id="restore" hidden></label>
        </div>
      </section>
      <section class="card small"><h2>ℹ️ Über die App</h2>
        <p style="margin:0 0 6px">Sonnenfenster ${APP_VERSION} – private Wetter- und Solar-App. Alle Einstellungen bleiben auf diesem Gerät.</p>
        <p class="muted" style="margin:0">Datenquellen: Wetter, Ensembles, Einstrahlung und Ortssuche von <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> (CC BY 4.0) mit Modellen u. a. vom Deutschen Wetterdienst (ICON) und ECMWF;
        Warnungen und Radarwerte vom <a href="https://www.dwd.de" target="_blank" rel="noopener">Deutschen Wetterdienst</a> über <a href="https://brightsky.dev" target="_blank" rel="noopener">Bright Sky</a>;
        Radar vom DWD; Karte und Postleitzahlen © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>-Mitwirkende.</p>
      </section>`,
    after: () => {
      wireSearch('sethome', (p) => {
        if (S.home && !confirm(`Heimatort auf „${p.name}“ ändern?`)) return;
        S.home = { ...p, id: 'home' }; persist(); render(true); refresh(S.home);
      });
      const sidesEl = document.getElementById('sides');
      sidesEl.addEventListener('change', (ev) => {
        const card = ev.target.closest('[data-side]');
        const f = ev.target.dataset.f;
        if (!card || !f) return;
        const side = S.pv.sides.find((x) => x.id === card.dataset.side);
        if (!side) return;
        const txt = ev.target.value.trim();
        // Leeres oder ungültiges Feld: alten Wert zurückholen, statt still 0 zu speichern
        if (!txt || (f !== 'name' && !Number.isFinite(Number(txt.replace(',', '.'))))) { ev.target.value = side[f]; toast('Leeres Feld – alter Wert bleibt'); return; }
        side[f] = f === 'name' ? txt : Number(txt.replace(',', '.'));
        persist();
        const now = S.pv.sides.find((x) => x.id === card.dataset.side); // nach dem Speichern auf erlaubte Werte begrenzt
        if (f !== 'azimuth') ev.target.value = now[f];
        card.querySelector('summary b').textContent = now.name;
        card.querySelector('summary span').textContent = sideInfo(now);
        toast('Gespeichert');
      });
      document.getElementById('loss').addEventListener('change', (ev) => {
        if (!ev.target.value.trim()) { ev.target.value = S.pv.loss; toast('Leeres Feld – alter Wert bleibt'); return; }
        S.pv.loss = Number(ev.target.value); persist(); ev.target.value = S.pv.loss; toast('Gespeichert');
      });
      document.getElementById('restore').addEventListener('change', async (ev) => {
        const file = ev.target.files[0];
        ev.target.value = '';
        if (!file) return;
        try {
          const next = store.parseBackup(await file.text());
          const what = `Heimatort: ${next.home ? next.home.name : '–'}, ${next.places.length} weitere Orte, ${next.pv.sides.length} Dachseiten, ${next.pv.snaps.length} Aufnahmen, ${next.pv.days.filter((x) => x.m !== null).length} Tageserträge`;
          if (!confirm(`Sicherung einlesen?\n\n${what}\n\nDie jetzigen Einstellungen werden dabei ersetzt.`)) return;
          S = next; persist(); toast('Sicherung eingelesen'); location.hash = '#/';
        } catch (e) { alert(e.message); }
      });
    },
  };
}

// ---------------------------------------------------------------- Ortssuche

function searchBox(key) {
  return `<label class="field" style="margin:0"><span>Ort oder Postleitzahl</span>
    <input type="search" id="q-${key}" placeholder="z. B. Musterstadt" autocomplete="off" enterkeyhint="search"></label>
    <ul class="list" id="r-${key}"></ul>`;
}

function wireSearch(key, onPick) {
  const input = document.getElementById('q-' + key), out = document.getElementById('r-' + key);
  if (!input) return;
  let timer = null, results = [], seq = 0;
  const run = async () => {
    const q = input.value.trim();
    if (q.length < 2) { out.innerHTML = ''; return; }
    const my = ++seq;
    if (/^\d+$/.test(q) && q.length !== 5) { out.innerHTML = '<li class="muted small">Deutsche Postleitzahlen haben 5 Ziffern.</li>'; return; }
    out.innerHTML = '<li class="muted small">Suche …</li>';
    try {
      results = await api.searchPlaces(q);
      if (my !== seq) return;
      out.innerHTML = results.length
        ? results.map((r, i) => `<li><button class="grow" data-i="${i}"><b>${esc(r.name)}</b><span>${esc(r.info)}</span></button></li>`).join('')
        : `<li class="muted small">${/^\d+$/.test(q) ? 'Diese Postleitzahl gibt es in Deutschland nicht. Versuch es mit dem Ortsnamen.' : 'Nichts gefunden. Anders schreiben oder Postleitzahl versuchen.'}</li>`;
    } catch (e) {
      if (my === seq) out.innerHTML = `<li class="muted small">Suche nicht möglich: ${esc(e.message)}</li>`;
    }
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 350); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(timer); run(); } });
  out.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-i]');
    if (b) onPick(results[Number(b.dataset.i)]);
  });
}

// ---------------------------------------------------------------- Allgemeines

// Speichern. Verweigert das Gerät das, bleibt der Stand wenigstens in der laufenden App erhalten,
// und ein Hinweis oben bleibt stehen, bis das Speichern wieder klappt.
let saveFailed = false;
function persist() {
  const ok = store.save(S);
  S = ok ? store.load() : store.normalize(S);
  if (ok !== !saveFailed) {
    saveFailed = !ok;
    let w = document.getElementById('savewarn');
    if (saveFailed && !w) {
      w = document.createElement('div');
      w.id = 'savewarn'; w.setAttribute('role', 'alert');
      w.innerHTML = '<p>⚠️ <b>Deine Änderungen werden nicht gespeichert.</b> Der Speicher des Geräts ist voll oder gesperrt. Nach dem Schließen der App wären sie weg.</p><button class="btn" data-act="backup">Sicherung speichern</button>';
      document.body.prepend(w);
    } else if (!saveFailed && w) w.remove();
  }
  return ok;
}

let toastTimer = null;
function toast(msg) {
  if (saveFailed) msg = '⚠️ Nicht dauerhaft gespeichert';
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), Math.max(1800, msg.length * 65));
}

async function saveBackup() {
  const text = store.backupText(S), key = store.backupKey(S);
  const name = 'sonnenfenster-sicherung-' + new Date().toISOString().slice(0, 10) + '.json';
  const file = new File([text], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Sonnenfenster-Sicherung' }); backupDone(key); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  backupDone(key);
}

function backupDone(key) {
  S.backup = { at: Date.now(), key, snooze: 0 };
  persist(); render(true);
  toast('Sicherung erstellt');
}

// Ruhiger Hinweis auf der Solar-Seite, wenn neue Einträge lange nicht gesichert wurden
function backupHint() {
  const b = store.backupState(S);
  if (!b.due) return '';
  return `<section class="card remind"><p><b>💾 Sicherung machen?</b> ${b.at ? `Die letzte ist vom ${new Date(b.at).toLocaleDateString('de-DE')}, seitdem hast du etwas geändert.` : 'Es gibt noch keine.'}
      Anlage, Aufnahmen und Erträge liegen nur auf diesem Gerät.</p>
    <div class="btns"><button class="btn" data-act="backup">Jetzt sichern</button><button class="btn secondary" data-act="snooze">Später</button></div></section>`;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'refresh') {
    const p = location.hash.startsWith('#/solar') ? S.home : currentPlace();
    refresh(p, true);
  } else if (act === 'pick') {
    S.current = b.dataset.id; persist(); location.hash = '#/';
  } else if (act === 'delplace') {
    const p = S.places.find((x) => x.id === b.dataset.id);
    if (p && confirm(`„${p.name}“ aus der Liste entfernen?`)) {
      S.places = S.places.filter((x) => x.id !== p.id);
      if (S.current === p.id) S.current = 'home';
      persist(); render(true);
    }
  } else if (act === 'addside') {
    openSide = 's' + Date.now().toString(36);
    S.pv.sides.push({ id: openSide, name: 'Dachseite ' + (S.pv.sides.length + 1), kwp: 5, tilt: 30, azimuth: 180 });
    persist(); render(true);
    toast('Dachseite hinzugefügt – Werte bitte anpassen');
  } else if (act === 'delside') {
    const s = S.pv.sides.find((x) => x.id === b.dataset.id);
    if (s && confirm(`Dachseite „${s.name}“ löschen?`)) { S.pv.sides = S.pv.sides.filter((x) => x.id !== s.id); persist(); render(true); }
  } else if (act === 'compass') {
    const s = S.pv.sides.find((x) => x.id === b.dataset.id);
    if (!s) return;
    openCompass(s.name, (deg) => {
      const side = S.pv.sides.find((x) => x.id === s.id);
      if (!side) return;
      side.azimuth = deg;
      persist(); render(true);
      toast(`Richtung übernommen: ${deg}° (${dirName(deg)})`);
    });
  } else if (act === 'snap') {
    startSnapshot();
  } else if (act === 'applycorr') {
    applyCorrections();
  } else if (act === 'delsnap') {
    const sn = (S.pv.snaps || []).find((x) => String(x.at) === b.dataset.at);
    if (sn && confirm(`Aufnahme vom ${snapTime(sn)} löschen?`)) { S.pv.snaps = S.pv.snaps.filter((x) => x !== sn); persist(); render(true); }
  } else if (act === 'alldays') {
    ui.allDays = !ui.allDays; render(true);
  } else if (act === 'allpv') {
    ui.allPv = !ui.allPv; render(true);
  } else if (act === 'allyields') {
    ui.allYields = !ui.allYields; render(true);
  } else if (act === 'pvday') {
    ui.pvDay = b.dataset.id; render(true);
    const again = app.querySelector(`[data-act="pvday"][data-id="${ui.pvDay}"]`);
    if (again) again.focus({ preventScroll: true });
  } else if (act === 'goday') {
    location.replace('#/tag/' + b.dataset.d); // ohne neuen Verlaufseintrag: „Zurück“ führt zur Übersicht
  } else if (act === 'yield') {
    startYield();
  } else if (act === 'delyield') {
    const x = S.pv.days.find((y) => y.d === b.dataset.d);
    if (x && confirm(`Ertrag vom ${dateShort(x.d)} (${fmt(x.m, 1)} kWh) löschen?`)) { S.pv.days = setYield(S.pv.days, x.d, null); persist(); render(true); }
  } else if (act === 'snooze') {
    S.backup.snooze = Date.now() + 14 * 864e5; persist(); render(true);
  } else if (act === 'backup') {
    saveBackup();
  }
});

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, arg] = h.split('/');
  return { name: name || 'wetter', arg };
}

function render(force = false) {
  const r = route();
  const tab = { tag: 'wetter' }[r.name] || r.name;
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  // Radar nicht bei jedem Neuzeichnen neu aufbauen (Karte bleibt stehen)
  if (r.name === 'radar' && document.getElementById('map') && cleanup) return;
  const same = shown === location.hash;
  // Von selbst (neue Daten, Rückkehr in die App) nie etwas wegzeichnen, das gerade eingetippt wird
  if (!force && same && (r.name === 'einstellungen' || [...app.querySelectorAll('input')].some((i) => i === document.activeElement || i.value))) return;
  if (cleanup) { cleanup(); cleanup = null; }
  const pos = same ? viewPosition() : null;
  shown = location.hash;

  let v;
  if (!S.home && r.name !== 'einstellungen') v = viewWelcome();
  else if (r.name === 'tag') v = viewDay(r.arg);
  else if (r.name === 'solar') v = viewSolar();
  else if (r.name === 'radar') v = viewRadar();
  else if (r.name === 'orte') v = viewPlaces();
  else if (r.name === 'einstellungen') v = viewSettings();
  else v = viewStart();
  app.innerHTML = v.html;
  if (v.after) v.after();
  if (pos) restorePosition(pos);
}

// Beim Neuzeichnen derselben Seite: Scrollstelle und aufgeklappte Abschnitte behalten
let shown = null;
const detailsKey = (d) => d.id || d.dataset.keep || d.querySelector('summary').textContent.trim();
function viewPosition() {
  return { y: window.scrollY, open: [...app.querySelectorAll('details[open]')].map(detailsKey) };
}
function restorePosition(pos) {
  app.querySelectorAll('details').forEach((d) => { if (pos.open.includes(detailsKey(d))) d.open = true; });
  window.scrollTo(0, pos.y);
}

// Von einem Tag zurück zur Übersicht: an die alte Stelle. Beim Blättern zwischen Tagen: Höhe behalten.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
let startY = 0;
window.addEventListener('scroll', () => { if (shown === '#/' || shown === '') startY = window.scrollY; }, { passive: true });

function onRoute() {
  const fromDay = (shown || '').startsWith('#/tag/'), y = window.scrollY, back = startY;
  render(true);
  const to = route().name;
  window.scrollTo(0, fromDay && to === 'wetter' ? back : fromDay && to === 'tag' ? y : 0);
  loadForRoute();
}

// Tipp auf den Reiter der Seite, auf der man schon ist: nach oben
document.getElementById('tabs').addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (a && (a.getAttribute('href') === location.hash || (a.dataset.tab === 'wetter' && !location.hash))) window.scrollTo({ top: 0, behavior: 'smooth' });
});

// Fenster am PC und mit iPad-Tastatur mit Esc schließen
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const c = document.querySelector('.overlay [data-cp="cancel"], .overlay [data-sn="cancel"], .overlay [data-yd="cancel"]');
  if (c) c.click();
});

// Zurück in der App oder wieder online: an derselben Stelle weitermachen, nur Daten auffrischen
function onReturn() {
  render();
  loadForRoute();
}

function loadForRoute() {
  const r = route();
  if (!S.home) return;
  if (r.name === 'solar') refresh(S.home);
  else if (r.name === 'wetter' || r.name === 'tag') refresh(currentPlace());
}

window.addEventListener('hashchange', onRoute);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onReturn(); });
window.addEventListener('online', onReturn);

// Diagramme an neue Breite anpassen (z. B. iPad drehen)
let rsz = null;
window.addEventListener('resize', () => { clearTimeout(rsz); rsz = setTimeout(() => { if (route().name !== 'radar') render(); }, 250); });

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

onRoute();

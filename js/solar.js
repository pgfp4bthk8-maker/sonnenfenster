// Solarprognose: aus der Einstrahlung auf die schräge Modulfläche (W/m²) wird der Ertrag (kWh).
//
// Rechnung pro Stunde und Dachseite:
//   Ertrag = kWp × Einstrahlung / 1000 × (1 − Verluste) × Temperaturfaktor × Schwachlichtfaktor × Korrektur
// - kWp ist die Leistung der Module bei 1000 W/m² (Normbedingungen).
// - Verluste: Wechselrichter, Kabel, Verschmutzung (Vorgabe 14 %, in den Einstellungen änderbar).
// - Temperaturfaktor: Warme Module liefern weniger (−0,37 % je °C über 25 °C Modultemperatur).
//   Die Modultemperatur wird aus Lufttemperatur und Einstrahlung geschätzt. Den Gewinn kalter Module
//   gibt es nur bei kräftigem Licht (bei trübem Licht überwiegen die Schwachlichtverluste).
// - Schwachlichtfaktor: Module und Wechselrichter arbeiten bei wenig Licht schlechter
//   (≈ −7 % bei 100 W/m², −9 % bei 50 W/m²).
// - Korrektur: je Dachseite, aus dem Abgleich mit der echten Anlage (Momentaufnahmen), Vorgabe 100 %.
// Open-Meteo liefert pro Stunde den Mittelwert der Stunde davor (Wert um 13:00 = 12–13 Uhr).
//
// Streulicht: Open-Meteo nimmt an, dass Streulicht von allen Seiten des Himmels gleich hell kommt.
// Dann bekäme eine Nordseite fast so viel wie eine Südseite. Tatsächlich ist der Himmel rund um die
// Sonne heller. anisoGti() verteilt deshalb das Streulicht nach dem Modell von Hay und Davies um:
// der Anteil „rund um die Sonne“ fällt wie direktes Sonnenlicht ein, nur der Rest gleichmäßig.

import { members, quantile } from './wx.js';

const GAMMA = -0.0037;
const ALBEDO = 0.2; // Rückstrahlung des Bodens, wie bei Open-Meteo

function lowLight(gti) {
  return gti >= 1000 ? 1 : Math.max(0.5, 1 + 0.03 * Math.log(gti / 1000));
}

export function pvKwh(gti, airTemp, kwp, lossPct) {
  if (!gti || gti <= 0) return 0;
  const cell = (Number.isFinite(airTemp) ? airTemp : 15) + gti * 0.03125;
  let tf = 1 + GAMMA * (cell - 25);
  if (tf > 1) tf = 1 + (tf - 1) * Math.min(1, gti / 400);
  tf = Math.min(1.12, Math.max(0.7, tf));
  const kw = kwp * gti / 1000 * (1 - lossPct / 100) * tf * lowLight(gti);
  return kw < kwp * 0.005 ? 0 : kw; // Wechselrichter läuft bei ganz wenig Leistung nicht an
}

const dayOfYear = (iso) => (Date.parse(iso.slice(0, 10)) - Date.parse(iso.slice(0, 4) + '-01-01')) / 864e5 + 1;

// Einstrahlung auf die schräge Fläche mit Streulicht nach Hay-Davies (aus Open-Meteos Werten).
// gti: Open-Meteo (Streulicht gleichmäßig), ghi: waagerecht gesamt, dhi: waagerecht Streulicht,
// dir: waagerecht direkt, dni: direkt senkrecht zur Sonne – alles W/m², Mittel der Stunde.
export function anisoGti(gti, ghi, dhi, dir, dni, tilt, doy) {
  if (!(gti > 0)) return 0;
  if (![ghi, dhi, dir, dni].every(Number.isFinite)) return gti;
  const cb = Math.cos((tilt * Math.PI) / 180);
  const iso = (1 + cb) / 2;
  const ground = ALBEDO * ghi * (1 - cb) / 2;
  const beam = Math.max(0, gti - dhi * iso - ground);        // direktes Licht auf der Fläche
  const rb = dir > 5 ? Math.min(5, beam / dir) : 0;           // schräg / waagerecht für direktes Licht
  const e0 = 1361 * (1 + 0.033 * Math.cos((2 * Math.PI * doy) / 365));
  const ai = Math.min(1, Math.max(0, dni / e0));              // Anteil des Streulichts „rund um die Sonne“
  return Math.max(0, beam + dhi * ai * rb + dhi * (1 - ai) * iso + ground);
}

const r3 = (v) => Math.round(v * 1000) / 1000;
// Stunde gehört zum Tag ihres Beginns (Wert um 00:00 = 23–24 Uhr des Vortags)
const dayOf = (iso) => (iso.slice(11, 13) === '00' ? new Date(Date.parse(iso.slice(0, 10) + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10) : iso.slice(0, 10));

/**
 * sides: Dachseiten aus den Einstellungen
 * det:   Antworten der normalen Prognose je Dachseite (gleiche Reihenfolge)
 * ens:   Antworten der Ensemble-Prognose je Dachseite (oder null, wenn nicht geladen)
 */
export function computeSolar(sides, det, ens, lossPct) {
  const times = det[0].hourly.time;
  const temp = det[0].hourly.temperature_2m;
  // Umgerechnete Einstrahlung je Dachseite und Stunde, dazu das Verhältnis zu Open-Meteos Wert
  // (damit werden auch die Ensemble-Läufe umgerechnet, die die Bestandteile nicht mitliefern).
  const ratio = sides.map(() => ({}));
  const gEff = sides.map((s, k) => {
    const h = det[k].hourly;
    return h.global_tilted_irradiance.map((g, i) => {
      const v = anisoGti(g, h.shortwave_radiation && h.shortwave_radiation[i], h.diffuse_radiation && h.diffuse_radiation[i],
        h.direct_radiation && h.direct_radiation[i], h.direct_normal_irradiance && h.direct_normal_irradiance[i], s.tilt, dayOfYear(times[i]));
      ratio[k][times[i]] = g > 0 ? Math.min(2, v / g) : 1;
      return v;
    });
  });
  const corr = (s) => (Number.isFinite(s.corr) ? s.corr : 100) / 100;
  const perSide = sides.map((s, k) => {
    const raw = gEff[k].map((g, i) => r3(pvKwh(g, temp[i], s.kwp, lossPct)));
    return { id: s.id, name: s.name, kwp: s.kwp, corr: corr(s) * 100, raw, kwh: raw.map((v) => r3(v * corr(s))) };
  });
  const total = times.map((_, i) => r3(perSide.reduce((a, s) => a + s.kwh[i], 0)));

  const days = {};
  times.forEach((t, i) => {
    const d = dayOf(t);
    days[d] = days[d] || { date: d, kwh: 0, sides: sides.map(() => 0) };
    days[d].kwh += total[i];
    perSide.forEach((s, k) => { days[d].sides[k] += s.kwh[i]; });
  });

  // Spanne aus dem Ensemble: jeder Lauf über alle Dachseiten summiert
  let band = null;
  if (ens && ens.every(Boolean)) {
    const et = ens[0].hourly.time;
    const tempAt = {};
    times.forEach((t, i) => { tempAt[t] = temp[i]; });
    const runs = ens.map((j) => members(j.hourly, 'global_tilted_irradiance'));
    const nRuns = Math.min(...runs.map((r) => r.length));
    const runTotals = [];
    for (let m = 0; m < nRuns; m++) {
      runTotals.push(et.map((t, i) => sides.reduce((a, s, k) =>
        a + pvKwh(runs[k][m][i] * (ratio[k][t] ?? 1), tempAt[t], s.kwp, lossPct) * corr(s), 0)));
    }
    const lo = [], hi = [];
    et.forEach((t, i) => {
      const col = runTotals.map((r) => r[i]).sort((a, b) => a - b);
      lo.push(r3(quantile(col, 0.1))); hi.push(r3(quantile(col, 0.9)));
    });
    band = { times: et, lo, hi };
    // Tagessummen je Lauf -> Spanne pro Tag
    const dayRuns = {};
    runTotals.forEach((r, m) => {
      et.forEach((t, i) => {
        const d = dayOf(t);
        dayRuns[d] = dayRuns[d] || new Array(nRuns).fill(0);
        dayRuns[d][m] += r[i];
      });
    });
    Object.keys(dayRuns).forEach((d) => {
      if (!days[d]) return;
      const col = dayRuns[d].slice().sort((a, b) => a - b);
      // nur volle Tage auswerten (Ensemble endet evtl. mitten im Tag)
      const hours = et.filter((t) => dayOf(t) === d).length;
      if (hours < 20) return;
      days[d].lo = Math.min(quantile(col, 0.1), days[d].kwh);
      days[d].hi = Math.max(quantile(col, 0.9), days[d].kwh);
    });
  }

  const dayList = Object.values(days)
    .filter((d) => times.filter((t) => dayOf(t) === d.date).length >= 20)
    .map((d) => ({ ...d, kwh: r3(d.kwh), sides: d.sides.map(r3), lo: d.lo === undefined ? null : r3(d.lo), hi: d.hi === undefined ? null : r3(d.hi) }));

  return {
    times, total, band, days: dayList,
    offset: det[0].utc_offset_seconds || 0,
    // raw: erwarteter Ertrag je Stunde ohne Korrektur – für die Momentaufnahmen
    sides: perSide.map((s) => ({ id: s.id, name: s.name, kwp: s.kwp, corr: s.corr, raw: s.raw })),
    kwp: sides.reduce((a, s) => a + s.kwp, 0),
  };
}

// Beste zusammenhängende Stunden eines Tages (z. B. für Waschmaschine, Spülmaschine, E-Auto).
// fromIso: erst ab dieser Ortszeit suchen (für heute: jetzt).
export function bestWindow(solar, date, hours = 3, fromIso = '') {
  const idx = [];
  solar.times.forEach((t, i) => { if (dayOf(t) === date && t > fromIso) idx.push(i); });
  let best = null;
  for (let a = 0; a + hours <= idx.length; a++) {
    let sum = 0;
    for (let k = 0; k < hours; k++) sum += solar.total[idx[a + k]];
    if (!best || sum > best.kwh) best = { kwh: sum, start: idx[a], end: idx[a + hours - 1] };
  }
  if (!best || best.kwh < 0.3) return null;
  const startHour = (Number(solar.times[best.start].slice(11, 13)) + 23) % 24; // Wert um 12:00 = 11–12 Uhr
  const endHour = Number(solar.times[best.end].slice(11, 13)) || 24;
  return { from: startHour, to: endHour, kwh: best.kwh, avgKw: best.kwh / hours };
}

// Erwartete Leistung (kW) je Dachseite genau jetzt, ohne Korrektur.
// Die Stundenwerte gelten für die Stunde davor; ihre Mitte liegt eine halbe Stunde früher.
// Zwischen zwei Stundenmitten wird geradlinig gemittelt.
export function sideKwAt(solar, nowIso) {
  if (!solar || !solar.sides.every((s) => Array.isArray(s.raw))) return null;
  const ms = (t) => Date.parse(t.slice(0, 16) + 'Z');
  const now = ms(nowIso);
  const mid = solar.times.map((t) => ms(t) - 18e5);
  const i = mid.findIndex((x) => x > now);
  if (i <= 0) return null;
  const w = (now - mid[i - 1]) / (mid[i] - mid[i - 1]);
  return solar.sides.map((s) => s.raw[i - 1] * (1 - w) + s.raw[i] * w);
}

export const SNAP_MIN = 3;   // ab so vielen Aufnahmen gibt es einen Vorschlag
export const SNAP_GOOD = 5;  // ab so vielen ist er einigermaßen sicher

const median = (a) => {
  const b = a.slice().sort((x, y) => x - y), n = b.length;
  return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null;
};

// Erwartete Watt einer Dachseite aus einer Aufnahme, passend zur heute eingetragenen Anlage.
// - Leistung (kWp) oder Verluste geändert: Beides geht als einfacher Faktor ein, also umrechnen.
// - Neigung oder Richtung spürbar geändert: Lässt sich nicht umrechnen (das Wetter von damals fehlt) -> null.
//   Kleine Abweichungen, etwa durch erneutes Messen mit dem Kompass, spielen keine Rolle.
export function snapForecast(sn, side, lossPct) {
  const f = sn.f[side.id];
  if (!Number.isFinite(f)) return null;
  const c = sn.c && sn.c[side.id];
  if (!c) return f;
  const turn = Math.abs(((side.azimuth - c[2] + 540) % 360) - 180);
  if (Math.abs(side.tilt - c[1]) > 3 || (turn > 5 && Math.max(side.tilt, c[1]) > 3)) return null;
  if (!(c[0] > 0)) return null;
  const l0 = Number.isFinite(sn.loss) ? sn.loss : lossPct;
  return f * (side.kwp / c[0]) * ((100 - lossPct) / (100 - l0));
}

/**
 * Korrekturvorschlag je Dachseite aus den Momentaufnahmen.
 * Jede Aufnahme: m = gemessene Watt je Seite, f = erwartete Watt je Seite (ohne Korrektur).
 * Zwei Teile, damit Wetterfehler sich herausrechnen:
 * - relativ: wie jede Seite im Vergleich zu den anderen Seiten derselben Aufnahme abschneidet
 *   (ist die Wetterprognose daneben, trifft das alle Seiten gleich)
 * - gesamt: wie die ganze Anlage im Mittel (Median) zur Prognose steht
 */
export function suggestCorrections(snaps, sides, lossPct) {
  const rel = {};
  sides.forEach((s) => { rel[s.id] = []; });
  const level = [];
  (snaps || []).forEach((sn) => {
    const exp = {};
    sides.forEach((s) => { exp[s.id] = snapForecast(sn, s, lossPct); });
    const ok = sides.map((s) => s.id).filter((id) => Number.isFinite(sn.m[id]) && exp[id] !== null && exp[id] >= 30);
    if (!ok.length) return;
    const M = ok.reduce((a, id) => a + sn.m[id], 0), F = ok.reduce((a, id) => a + exp[id], 0);
    if (M <= 0) return; // Anlage aus oder Schnee: keine brauchbare Aufnahme
    const R = M / F;
    level.push(R);
    ok.forEach((id) => rel[id].push(sn.m[id] / exp[id] / R));
  });
  const lv = median(level);
  return {
    used: level.length,
    level: lv,
    sides: sides.map((s) => {
      const r = median(rel[s.id]);
      const pct = r === null || lv === null ? null : Math.round(Math.min(150, Math.max(10, r * lv * 100)) / 5) * 5;
      return { id: s.id, name: s.name, n: rel[s.id].length, pct, cur: Number.isFinite(s.corr) ? s.corr : 100 };
    }),
  };
}

export function solarKey(settings) {
  return JSON.stringify([settings.pv.sides, settings.pv.loss, settings.home && [settings.home.lat, settings.home.lon]]);
}

export { dayOf };

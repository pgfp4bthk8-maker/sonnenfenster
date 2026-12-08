// Solarprognose: aus der Einstrahlung auf die schräge Modulfläche (W/m²) wird der Ertrag (kWh).
//
// Rechnung pro Stunde und Dachseite:
//   Ertrag = kWp × Einstrahlung / 1000 × (1 − Verluste) × Temperaturfaktor
// - kWp ist die Leistung der Module bei 1000 W/m² (Normbedingungen).
// - Verluste: Wechselrichter, Kabel, Verschmutzung (Vorgabe 14 %, in den Einstellungen änderbar).
// - Temperaturfaktor: Warme Module liefern weniger (−0,37 % je °C über 25 °C Modultemperatur).
//   Die Modultemperatur wird aus Lufttemperatur und Einstrahlung geschätzt.
// Open-Meteo liefert pro Stunde den Mittelwert der Stunde davor (Wert um 13:00 = 12–13 Uhr).

import { members, quantile } from './wx.js';

const GAMMA = -0.0037;

export function pvKwh(gti, airTemp, kwp, lossPct) {
  if (!gti || gti <= 0) return 0;
  const cell = (Number.isFinite(airTemp) ? airTemp : 15) + gti * 0.03125;
  const tf = Math.min(1.12, Math.max(0.7, 1 + GAMMA * (cell - 25)));
  return kwp * gti / 1000 * (1 - lossPct / 100) * tf;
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
  const perSide = sides.map((s, k) => ({
    id: s.id, name: s.name, kwp: s.kwp,
    kwh: det[k].hourly.global_tilted_irradiance.map((g, i) => r3(pvKwh(g, temp[i], s.kwp, lossPct))),
  }));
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
      runTotals.push(et.map((t, i) => sides.reduce((a, s, k) => a + pvKwh(runs[k][m][i], tempAt[t], s.kwp, lossPct), 0)));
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
    sides: perSide.map((s) => ({ id: s.id, name: s.name, kwp: s.kwp })),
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

export function solarKey(settings) {
  return JSON.stringify([settings.pv.sides, settings.pv.loss, settings.home && [settings.home.lat, settings.home.lon]]);
}

export { dayOf };

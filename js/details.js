// „Heute im Detail“: Kacheln mit einem Wert und seiner Bedeutung in Worten. Antippen öffnet Verlauf und Erklärung.

import { fmt, deg, hhmm, hour, windDir, addDays, dayShort, standText } from './wx.js';
import { uvLevel, aqiLevel, pollenOf, dewText, visText, windText, moon, POLLEN_KEYS } from './scales.js';
import { timeChart } from './charts.js';
import { openSheet } from './sheet.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ms = (t) => Date.parse(t.slice(0, 16) + 'Z');
const nb = '\u00a0';
const scale = (x) => `<span class="scale5 l${x.level}" aria-hidden="true"><i style="left:${(x.pos * 100).toFixed(0)}%"></i></span>`;

// Alle Werte für die Kacheln; was eine alte Prognose nicht enthält, fehlt einfach
function values(d, nowIso) {
  const f = d.forecast, h = f.hourly, dl = f.daily, c = f.current || {}, today = nowIso.slice(0, 10);
  const i = h.time.findIndex((t) => t.slice(0, 13) === nowIso.slice(0, 13)), k = dl.time.indexOf(today);
  if (i < 0 || k < 0) return null;
  const at = (key, n = i) => (h[key] && Number.isFinite(h[key][n]) ? h[key][n] : null);
  // Aktuelle Werte nur aus der laufenden Stunde nehmen, sonst gilt die Prognose für jetzt (Gerät war länger offline)
  const live = c.time && Math.abs(ms(nowIso) - ms(c.time)) < 90 * 60e3;
  const cur = (key) => (live && Number.isFinite(c[key]) ? c[key] : at(key));
  return { f, h, dl, i, k, at, cur, today, nowIso, air: d.air, ens: d.ens };
}

const span = (min) => `${Math.floor(min / 60)}${nb}h ${String(Math.round(min % 60)).padStart(2, '0')}${nb}min`;
const dayLen = (dl, n) => (n >= 0 && dl.sunset[n] ? (ms(dl.sunset[n]) - ms(dl.sunrise[n])) / 60e3 : null);

// Sonnenbogen: Lage zwischen Auf- und Untergang
function sunArc(v) {
  const a = ms(v.dl.sunrise[v.k]), b = ms(v.dl.sunset[v.k]), p = (ms(v.nowIso) - a) / (b - a), up = p >= 0 && p <= 1;
  const x = 10 + 100 * Math.max(0, Math.min(1, p)), y = 42 - 36 * Math.sin(Math.PI * Math.max(0, Math.min(1, p)));
  return `<svg class="arc" viewBox="0 0 120 50" aria-hidden="true"><path d="M10,42 Q60,-30 110,42" class="way"/><line x1="0" x2="120" y1="42" y2="42"/>
    ${up ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6"/>` : ''}</svg>`;
}

function tileList(v) {
  const out = [];
  const add = (id, label, value, text, extra = '') => out.push({ id, label, value, text, extra });
  const t = v.cur('temperature_2m'), fl = v.cur('apparent_temperature');
  if (fl !== null && t !== null) {
    const x = Math.round(fl) - Math.round(t);
    add('feels', 'Gefühlt', deg(fl), x <= -2 ? 'Wind und Feuchte kühlen' : x >= 2 ? 'Wärmer durch Sonne oder Schwüle' : 'Wie gemessen');
  }
  const uvs = v.h.uv_index ? v.h.time.map((x, n) => (x.slice(0, 10) === v.today && n >= v.i ? v.h.uv_index[n] || 0 : 0)) : null;
  if (uvs) {
    const now = v.at('uv_index'), mx = Math.max(...uvs), l = uvLevel(now ?? 0), m = uvLevel(mx);
    add('uv', 'UV-Index', `${fmt(now ?? 0)} <small>${l.text}</small>`, mx >= 0.5 && Math.round(mx) > Math.round(now ?? 0) ? `heute noch bis ${fmt(mx)}, ${m.text}` : Math.round(mx) <= 2 ? 'kein Schutz nötig' : 'Sonnenschutz nötig', scale(l));
  }
  const w = v.cur('wind_speed_10m'), g = v.cur('wind_gusts_10m'), wd = v.cur('wind_direction_10m');
  if (w !== null) {
    add('wind', 'Wind', `${fmt(w)} <small>km/h</small>`, `${windText(w).text}${g !== null ? `, Böen ${fmt(g)}` : ''}`,
      wd !== null ? `<span class="wdir" role="img" aria-label="aus ${windDir(wd)}"><svg viewBox="0 0 24 24" style="transform:rotate(${Math.round(wd + 180)}deg)"><path d="M12 3 L18 20 L12 16 L6 20 Z"/></svg>${windDir(wd)}</span>` : '');
  }
  if (v.air && v.air.aqi !== null) { const l = aqiLevel(v.air.aqi); add('air', 'Luft', `${fmt(v.air.aqi)} <small>${l.text}</small>`, 'Europäischer Index', scale(l)); }
  const pol = pollenOf(v.air, v.today);
  if (pol.length) {
    const on = pol.filter((p) => p.level > 0);
    add('pollen', 'Pollen', on.length ? `<small class="big">${on[0].name}</small>` : '<small class="big">keine</small>', on.length ? `${on[0].text}${on.length > 1 ? `, auch ${on.slice(1).map((p) => p.name).join(', ')}` : ''}` : 'derzeit kein Pollenflug');
  }
  const rh = v.cur('relative_humidity_2m'), dew = v.at('dew_point_2m');
  if (rh !== null) add('humid', 'Luftfeuchte', `${fmt(rh)} <small>%</small>`, dew !== null ? dewText(dew) : '');
  const p = v.at('pressure_msl'), p3 = v.at('pressure_msl', v.i - 3);
  if (p !== null) {
    const x = p3 === null ? 0 : p - p3;
    add('press', 'Luftdruck', `${fmt(p)} <small>hPa</small>`, p3 === null ? '' : x >= 3 ? '⬆︎ steigt schnell' : x >= 1 ? '↗︎ steigt' : x <= -3 ? '⬇︎ fällt schnell' : x <= -1 ? '↘︎ fällt' : '→ gleichbleibend');
  }
  const vis = v.at('visibility');
  if (vis !== null) add('vis', 'Sicht', vis >= 1000 ? `${fmt(vis / 1000, vis < 9950 ? 1 : 0)} <small>km</small>` : `${fmt(Math.round(vis / 50) * 50)} <small>m</small>`, visText(vis));
  const len = dayLen(v.dl, v.k), before = dayLen(v.dl, v.k - 1);
  if (len > 0 && len < 1440) {
    const x = before !== null && before > 0 ? Math.round(len - before) : null;
    add('sun', 'Sonne', `<small class="big">${hhmm(v.dl.sunrise[v.k])} – ${hhmm(v.dl.sunset[v.k])}</small>`, `${span(len)}${x ? `, ${Math.abs(x)} min ${x > 0 ? 'länger' : 'kürzer'} als gestern` : ''}`, sunArc(v));
  }
  const m = moon(Date.now());
  add('moon', 'Mond', `<span class="micon" aria-hidden="true">${m.icon}</span> <small>${fmt(m.lit * 100)}${nb}%</small>`, m.text);
  return out;
}

export function detailsCard(d, nowIso) {
  const v = values(d, nowIso);
  if (!v) return '';
  const s = d.station, old = s && Date.now() - s.at > 3 * 3600e3;
  return `<section class="card"><h2>Jetzt im Detail</h2>
    <div class="tiles">${tileList(v).map((t) => `<button class="tile t-${t.id}" data-act="detail" data-id="${t.id}">
      <span class="lbl">${t.label}</span><span class="val">${t.value}</span>${t.extra}<span class="txt">${t.text}</span></button>`).join('')}</div>
    ${s && !old ? `<p class="small muted" style="margin:10px 0 0">Gemessen ${standText(s.at)} an der Station ${esc(s.name)} (${fmt(s.dist)}${nb}km entfernt, ${fmt(s.height)}${nb}m hoch): <b>${fmt(s.temp, 1)}${nb}°C</b>${Number.isFinite(s.wind) ? `, Wind ${fmt(s.wind)}${nb}km/h` : ''}.</p>` : ''}
  </section>`;
}

// ---- Fenster zu einer Kachel ----

// Verlauf der nächsten 24 Stunden
function series(v, key, map = (x) => x) {
  const x = [], y = [], t = [];
  for (let n = v.i; n <= v.i + 24 && n < v.h.time.length; n++) { x.push(n - v.i); y.push(v.at(key, n) === null ? null : map(v.at(key, n))); t.push(v.h.time[n]); }
  const ticks = x.filter((n) => hour(t[n]) % 6 === 0).map((n) => ({ x: n, label: hour(t[n]) + '' }));
  return { x, y, t, ticks };
}
function chart(box, v, key, o, map) {
  const el = box.querySelector('.chart');
  if (!el) return;
  const s = series(v, key, map);
  if (!s.y.some((y) => y !== null)) { el.remove(); return; }
  const lo = o.loKey && series(v, o.loKey).y, hi = o.hiKey && series(v, o.hiKey).y;
  timeChart(el, { x: s.x, y: s.y, lo, hi, xMin: 0, xMax: 24, xTicks: s.ticks, type: 'line', height: 150, ...o,
    tip: (n) => `${n === 0 ? 'Jetzt' : hour(s.t[n]) + ' Uhr'}: <b>${o.say(s.y[n])}</b>${hi && Number.isFinite(hi[n]) ? `<br>Böen ${fmt(hi[n])} km/h` : ''}` });
}
const plot = '<p class="chart-cap">Die nächsten 24 Stunden</p><div class="chart"></div>';
const text = (t) => `<p class="sheet-text">${t}</p>`;
const table = (rows) => `<table class="sides">${rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('')}</table>`;

export function openDetail(id, d, nowIso) {
  const v = values(d, nowIso);
  if (!v) return;
  if (id === 'feels') {
    openSheet('Gefühlte Temperatur', plot + text('So warm oder kalt fühlt es sich auf der Haut an. Wind lässt es kälter wirken, Sonne und feuchte Luft wärmer.'),
      (b) => chart(b, v, 'apparent_temperature', { color: 'var(--c-temp)', minSpan: 4, fmt: (x) => fmt(x) + '°', say: deg, label: 'Gefühlte Temperatur' }));
  } else if (id === 'uv') {
    const now = uvLevel(v.at('uv_index') ?? 0);
    const mx = Math.max(0, ...series(v, 'uv_index').y.filter((x) => x !== null)), l = uvLevel(mx);
    openSheet('UV-Index', plot + text(`Jetzt <b>${now.text}</b>, in den nächsten 24 Stunden höchstens <b>${fmt(mx)} (${l.text})</b>. ${l.hint}`)
      + table([['0 bis 2', 'niedrig'], ['3 bis 5', 'mittel'], ['6 bis 7', 'hoch'], ['8 bis 10', 'sehr hoch'], ['ab 11', 'extrem']]) + text('<span class="muted small">Stufen nach dem Bundesamt für Strahlenschutz.</span>'),
    (b) => chart(b, v, 'uv_index', { type: 'area', color: 'var(--c-sun)', zero: true, minSpan: 3, say: (x) => `${fmt(x)} (${uvLevel(x).text})`, label: 'UV-Index' }));
  } else if (id === 'wind') {
    const w = v.cur('wind_speed_10m'), b0 = windText(w);
    openSheet('Wind', plot + text(`Jetzt Windstärke <b>${b0.bft}</b> (${b0.text}). Linie: mittlerer Wind in km/h, helles Band: bis zu den Böen.`),
      (b) => chart(b, v, 'wind_speed_10m', { loKey: 'wind_speed_10m', hiKey: 'wind_gusts_10m', color: 'var(--c-wind)', band: 'var(--c-wind-band)', zero: true, minSpan: 20, say: (x) => `${fmt(x)} km/h`, label: 'Wind' }));
  } else if (id === 'air') {
    const a = v.air.parts || {}, l = aqiLevel(v.air.aqi);
    const row = (n, x) => (Number.isFinite(x) ? [[n, `${fmt(x)} µg/m³`]] : []);
    openSheet('Luftqualität', text(`Der europäische Luftqualitätsindex liegt bei <b>${fmt(v.air.aqi)} (${l.text})</b>. Entscheidend ist immer der Stoff mit dem schlechtesten Wert.`)
      + table([...row('Feinstaub PM2,5', a.pm2_5), ...row('Feinstaub PM10', a.pm10), ...row('Stickstoffdioxid', a.nitrogen_dioxide), ...row('Ozon', a.ozone)])
      + text('<span class="muted small">0–20 gut, bis 40 ordentlich, bis 60 mäßig, bis 80 schlecht, bis 100 sehr schlecht. Berechnet vom europäischen Dienst Copernicus für Felder von rund 11 km, nicht an deiner Straße gemessen.</span>'));
  } else if (id === 'pollen') {
    const days = [0, 1, 2, 3].map((n) => addDays(v.today, n)).filter((x) => pollenOf(v.air, x).length);
    const rows = POLLEN_KEYS.map((key) => {
      const cells = days.map((x) => pollenOf(v.air, x).find((p) => p.key === key));
      const p = cells.find(Boolean);
      return p ? `<tr><td>${p.name}</td>${cells.map((c) => `<td class="${c && c.level >= 2 ? 'hi' : ''}">${c ? (c.level ? c.text : '–') : '–'}</td>`).join('')}</tr>` : '';
    }).join('');
    openSheet('Pollenflug', `<table class="sides"><thead><tr><th></th>${days.map((x) => `<th>${dayShort(x, v.today)}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`
      + text('<span class="muted small">Vorhersage des europäischen Dienstes Copernicus, Stufen von MeteoSchweiz. Hasel und Roggen sind nicht dabei.</span>'));
  } else if (id === 'humid') {
    const dew = v.at('dew_point_2m');
    openSheet('Luftfeuchte', plot + text(`${dew !== null ? `Der Taupunkt liegt bei <b>${deg(dew)}</b>: ${dewText(dew)}. Ab etwa 16° empfinden es die meisten als schwül. ` : ''}Im Winter ist die Luft draußen trotz hoher Prozentwerte trocken. Lüften senkt dann die Feuchte im Haus.`),
      (b) => chart(b, v, 'relative_humidity_2m', { color: 'var(--c-rain)', minSpan: 20, fmt: (x) => fmt(x) + '%', say: (x) => `${fmt(x)} %`, label: 'Luftfeuchte' }));
  } else if (id === 'press') {
    openSheet('Luftdruck', plot + text('Fällt der Druck schnell, zieht oft Wind und Regen auf. Steigt er, beruhigt sich das Wetter meistens. Angegeben ist der auf Meereshöhe umgerechnete Wert.'),
      (b) => chart(b, v, 'pressure_msl', { color: 'var(--c-wind)', minSpan: 8, say: (x) => `${fmt(x)} hPa`, label: 'Luftdruck' }));
  } else if (id === 'vis') {
    openSheet('Sichtweite', plot + text('Unter einem Kilometer spricht man von Nebel. Die Werte stammen aus dem Wettermodell; örtlicher Nebel in Tälern fehlt darin oft.'),
      (b) => chart(b, v, 'visibility', { type: 'area', color: 'var(--c-wind)', zero: true, minSpan: 5, say: (x) => `${fmt(x, 1)} km`, label: 'Sichtweite in km' }, (x) => x / 1000));
  } else if (id === 'sun') {
    const rows = [0, 1, 2, 3, 4, 5, 6].map((n) => v.k + n).filter((n) => v.dl.sunrise[n]).map((n) => `<tr><td>${dayShort(v.dl.time[n], v.today)}</td><td>${hhmm(v.dl.sunrise[n])}</td><td>${hhmm(v.dl.sunset[n])}</td><td>${span(dayLen(v.dl, n))}</td></tr>`).join('');
    openSheet('Sonne', `<table class="sides"><thead><tr><th></th><th>Aufgang</th><th>Untergang</th><th>Tageslänge</th></tr></thead><tbody>${rows}</tbody></table>`);
  } else if (id === 'moon') {
    const m = moon(Date.now()), day = (t) => new Date(t).toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    openSheet('Mond', `<p class="moonbig" aria-hidden="true">${m.icon}</p>` + text(`<b>${m.text.charAt(0).toUpperCase() + m.text.slice(1)}</b>, zu ${fmt(m.lit * 100)}${nb}% beleuchtet.`)
      + table([['Nächster Vollmond', m.full ? day(m.full) : '–'], ['Nächster Neumond', m.fresh ? day(m.fresh) : '–']]));
  }
}

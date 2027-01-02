// Der Wetterbericht in Worten („Auf einen Blick“): zwei bis drei kurze Sätze und höchstens drei Tipps.
// Reine Rechnung ohne Anzeige: brief(f, { nowIso, radar, normal, air, alerts }) -> { lines: [Text], tips: [{ icon, text }] }
// Zeiten sind Ortszeit als Text. Niederschlag und Sonne gelten immer für die Stunde DAVOR.

import { addDays, hour, deg, mm, fmt } from './wx.js';
import { uvLevel, pollenOf, aqiLevel } from './scales.js';

const ms = (t) => Date.parse(t.slice(0, 16) + 'Z'); // Ortszeit, als wäre sie UTC – nur zum Rechnen
const H = 3600e3;

// Stundenliste ab jetzt: { t, h: Ende der Stunde, temp, feels, rain, prob, snow, code, gust, sun (Anteil 0–1), cloud, day, uv }
export function hoursFrom(f, nowIso, radar) {
  const q = f.hourly, now = ms(nowIso), out = [];
  const at = (k, i) => (q[k] && Number.isFinite(q[k][i]) ? q[k][i] : null);
  q.time.forEach((t, i) => {
    if (ms(t) <= now || !Number.isFinite(q.temperature_2m[i])) return;
    out.push({
      t, h: hour(t) || 24, date: (hour(t) ? t : addDays(t, -1)).slice(0, 10), // 00:00 gehört zum Vortag
      temp: q.temperature_2m[i], feels: at('apparent_temperature', i), rain: at('precipitation', i) || 0, prob: at('precipitation_probability', i),
      snow: at('snowfall', i) || 0, code: at('weather_code', i), gust: at('wind_gusts_10m', i), cloud: at('cloud_cover', i), uv: at('uv_index', i),
      sun: at('sunshine_duration', i) === null ? null : Math.min(1, at('sunshine_duration', i) / 3600), day: !!(q.is_day && q.is_day[i]),
    });
  });
  // Für die nächsten zwei Stunden weiß das Radar mehr als das Modell
  if (radar && radar.to && radar.to.length) {
    const off = (f.utc_offset_seconds || 0) * 1000, end = radar.to[radar.to.length - 1] + off;
    out.forEach((x) => {
      const z = ms(x.t), a = Math.max(now, z - H);
      if (z > end || radar.to[0] + off - 5 * 60e3 > a) return;
      const part = radar.to.map((t, i) => ({ t: t + off, mm: radar.mm[i] })).filter((r) => r.t > a && r.t <= z);
      if (!part.length || part.some((r) => !Number.isFinite(r.mm))) return;
      x.rain = part.reduce((n, r) => n + r.mm, 0);
      x.prob = x.rain >= 0.2 ? 100 : 0;
      if (x.rain < 0.05) x.snow = 0;
    });
  }
  return out;
}

export function partOfDay(h) {
  if (h >= 5 && h < 10) return 'am Morgen';
  if (h >= 10 && h < 12) return 'am Vormittag';
  if (h >= 12 && h < 14) return 'mittags';
  if (h >= 14 && h < 18) return 'am Nachmittag';
  if (h >= 18 && h < 22) return 'am Abend';
  return 'in der Nacht';
}

const avg = (a) => (a.length ? a.reduce((n, v) => n + v, 0) / a.length : null);
const clock = (h) => (((h % 24) + 24) % 24);

// Himmel am Tag in Worten
function skyDay(list) {
  const lit = list.filter((x) => x.day);
  const use = lit.length ? lit : list;
  if (!use.length) return '';
  if (use.filter((x) => x.code === 45 || x.code === 48).length > use.length / 2) return 'oft neblig';
  const sun = avg(use.map((x) => x.sun).filter((v) => v !== null)), cloud = avg(use.map((x) => x.cloud).filter((v) => v !== null));
  if (sun === null) return cloud === null ? '' : cloud < 30 ? 'viel Sonne' : cloud < 75 ? 'Sonne und Wolken' : 'viele Wolken';
  if (sun >= 0.7) return 'viel Sonne';
  if (sun >= 0.35) return 'Sonne und Wolken im Wechsel';
  if (sun >= 0.1) return 'viele Wolken, ab und zu Sonne';
  return 'trüb';
}
function skyNight(list) {
  const cloud = avg(list.map((x) => x.cloud).filter((v) => v !== null));
  if (list.filter((x) => x.code === 45 || x.code === 48).length > list.length / 2) return 'neblig';
  return cloud === null ? '' : cloud < 30 ? 'klar' : cloud < 75 ? 'wolkig' : 'bedeckt';
}

const isWet = (x) => (x.rain >= 0.2 && (x.prob === null || x.prob >= 35)) || x.rain >= 0.5;

// Zusammenhängende Regenzeiten; eine trockene Stunde dazwischen zählt als Pause
export function wetBlocks(list) {
  const out = [];
  list.forEach((x, i) => {
    if (!isWet(x)) return;
    const b = out[out.length - 1];
    if (b && i - b.z <= 2) { b.z = i; b.list = list.slice(b.a, i + 1); } else out.push({ a: i, z: i, list: [x] });
  });
  return out.map((b) => ({ ...b, mm: b.list.reduce((n, x) => n + x.rain, 0), from: b.list[0].h - 1, to: b.list[b.list.length - 1].h }));
}

function kindOf(list) {
  const wet = list.filter((x) => x.rain > 0), rain = wet.reduce((n, x) => n + x.rain, 0), snow = wet.reduce((n, x) => n + x.snow / 0.7, 0);
  if (wet.some((x) => x.code >= 95)) return 'Gewitter und Regen';
  if (wet.some((x) => [56, 57, 66, 67].includes(x.code))) return 'Gefrierender Regen';
  const s = rain > 0 ? snow / rain : 0;
  return s > 0.8 ? 'Schnee' : s > 0.2 ? 'Schneeregen' : 'Regen';
}

// Ein Satz zum Niederschlag. live: Die Liste beginnt jetzt (nicht erst morgen).
function rainText(list, live) {
  if (!list.length) return '';
  const blocks = wetBlocks(list);
  if (!blocks.length) {
    const bit = list.reduce((n, x) => n + x.rain, 0) >= 0.2 || list.some((x) => x.prob >= 30);
    return bit ? 'Meist trocken, höchstens ein kurzer Schauer.' : 'Es bleibt trocken.';
  }
  const sum = blocks.reduce((n, b) => n + b.mm, 0), what = kindOf(list), cm = list.reduce((n, x) => n + x.snow, 0);
  const amount = what === 'Schnee' && cm >= 0.5 ? `etwa ${fmt(cm, cm < 2 ? 1 : 0)}\u00a0cm` : `etwa ${mm(sum)}\u00a0mm`;
  const wetHours = list.filter(isWet).length;
  if (wetHours >= list.length * 0.8 && list.length > 3) return `${what} fast die ganze Zeit, ${amount}.`;
  if (blocks.length > 2) return `Immer wieder ${what}, zusammen ${amount}.`;
  const last = list.length - 1;
  const one = (b) => (b.a === 0 && live ? `bis ${clock(b.to)} Uhr` : b.z === last ? `ab ${clock(b.from)} Uhr` : `von ${clock(b.from)} bis ${clock(b.to)} Uhr`);
  return `${what} ${blocks.map(one).join(' und ')}, ${amount}.`;
}

// Beste drei Stunden draußen am Tag `date`: trocken, hell, angenehm warm, wenig Wind. null, wenn kaum ein Unterschied besteht.
export function bestOutside(list, date) {
  const d = list.filter((x) => x.date === date && x.day && x.h > 8 && x.h <= 21);
  if (d.length < 5) return null;
  const score = (x) => {
    const t = x.feels ?? x.temp;
    return -Math.min(3, x.rain * 2) - (x.prob || 0) / 100 + (x.sun || 0) * 1.5 - Math.max(0, 18 - t) * 0.12 - Math.max(0, t - 26) * 0.25 - Math.max(0, (x.gust || 0) - 35) * 0.04 - Math.max(0, (x.uv || 0) - 5) * 0.4;
  };
  const s = d.map(score);
  let best = null;
  for (let i = 0; i + 3 <= d.length; i++) {
    const v = (s[i] + s[i + 1] + s[i + 2]) / 3;
    if (!best || v > best.v + 1e-9) best = { v, i };
  }
  const w = d.slice(best.i, best.i + 3);
  if (best.v - avg(s) < 0.35 || w.some((x) => x.rain >= 0.3)) return null;
  return { from: w[0].h - 1, to: w[2].h, temp: Math.max(...w.map((x) => x.temp)), dry: w.every((x) => x.rain < 0.1), sun: avg(w.map((x) => x.sun || 0)) };
}

export function brief(f, o) {
  const nowIso = o.nowIso, today = nowIso.slice(0, 10), tomorrow = addDays(today, 1), h = hour(nowIso), dl = f.daily;
  const all = hoursFrom(f, nowIso, o.radar);
  const i = dl.time.indexOf(today), j = dl.time.indexOf(tomorrow);
  if (all.length < 6 || i < 0) return null;
  const evening = h >= 18;
  const rest = all.filter((x) => x.date === today), next = all.filter((x) => x.date === tomorrow);
  const lines = [];

  if (!evening) {
    const light = rest.filter((x) => x.day), sky = skyDay(rest);
    const peak = Math.max(...rest.map((x) => x.temp), f.current ? f.current.temperature_2m : -99);
    lines.push(h < 14 && light.length
      ? `Heute ${sky}${sky ? ', ' : ''}bis ${deg(Math.max(peak, h < 11 ? dl.temperature_2m_max[i] : -99))}.`
      : `Bis zum Abend ${sky || 'wenig Änderung'}, um ${deg(avg(rest.slice(0, 4).map((x) => x.temp)))}.`);
    lines.push(rainText(rest, true));
  } else {
    const night = all.filter((x) => ms(x.t) <= ms(tomorrow + 'T07:00'));
    const low = Math.min(...night.map((x) => x.temp)), ns = skyNight(night);
    lines.push(`Heute Nacht ${ns}${ns ? ', ' : ''}Tiefstwert ${deg(low)}. ${rainText(night, true)}`);
    const d = next.filter((x) => x.h > 7), sky = skyDay(d);
    if (d.length && j >= 0) lines.push(`Morgen ${sky}${sky ? ', ' : ''}bis ${deg(dl.temperature_2m_max[j])}. ${rainText(d, false)}`);
  }

  // Einordnung: gegenüber dem Vortag, sonst gegenüber dem Üblichen
  const k = evening ? j : i, ref = k > 0 ? dl.temperature_2m_max[k - 1] : null, tmax = k >= 0 ? dl.temperature_2m_max[k] : null;
  if (Number.isFinite(tmax)) {
    const d1 = Number.isFinite(ref) && dl.time[k - 1] === addDays(dl.time[k], -1) ? Math.round(tmax) - Math.round(ref) : 0;
    const d2 = o.normal ? Math.round(tmax - o.normal.max) : 0;
    if (Math.abs(d1) >= 4) lines.push(`Das sind ${Math.abs(d1)}° ${d1 > 0 ? 'mehr' : 'weniger'} als ${evening ? 'heute' : 'gestern'}.`);
    else if (Math.abs(d2) >= 4) lines.push(`Rund ${Math.abs(d2)}° ${d2 > 0 ? 'wärmer' : 'kälter'} als um diese Zeit üblich.`);
  }

  return { lines: lines.filter(Boolean), tips: tips(all, { ...o, today, tomorrow, evening, said: lines.join(' ') }) };
}

function tips(all, o) {
  const day = all.slice(0, 24), out = [];
  if (!day.length) return out;
  // Was der Wetterdienst schon amtlich warnt, steht oben auf der Seite
  const warned = (o.alerts || []).filter((a) => !a.expires || Date.parse(a.expires) > Date.now()).map((a) => `${a.event_de || ''} ${a.headline_de || ''}`.toUpperCase()).join(' ');
  const has = (...w) => w.some((x) => warned.includes(x));
  const when = (x) => `${x.date === o.today || (x.date === o.tomorrow && o.evening && x.h <= 6) ? '' : 'morgen '}${partOfDay(x.h - 1)}`;
  const maxBy = (list, k) => list.reduce((a, x) => ((x[k] ?? -1e9) > (a[k] ?? -1e9) ? x : a));

  const ice = day.find((x) => [56, 57, 66, 67].includes(x.code) && x.rain > 0);
  if (ice && !has('GLÄTTE', 'GLATTEIS')) out.push({ icon: '🧊', text: `Gefahr von Glatteis ${when(ice)}` });
  const storm = day.filter((x) => x.code >= 95);
  if (storm.length && !has('GEWITTER') && !o.said.includes('Gewitter')) out.push({ icon: '⛈️', text: `Gewitter möglich ${when(storm[0])}` });
  const g = maxBy(day, 'gust');
  if (g.gust >= 50 && !has('BÖEN', 'STURM', 'ORKAN')) out.push({ icon: '💨', text: `${g.gust >= 75 ? 'Sturmböen' : g.gust >= 62 ? 'Stürmische Böen' : 'Kräftige Böen'} bis ${fmt(Math.round(g.gust / 5) * 5)}\u00a0km/h ${when(g)}` });
  const snow = day.reduce((n, x) => n + x.snow, 0);
  if (snow >= 1 && !has('SCHNEEFALL') && !o.said.includes('Schnee')) out.push({ icon: '❄️', text: `Etwa ${fmt(snow)}\u00a0cm Neuschnee in 24 Stunden` });
  const cold = day.reduce((a, x) => (x.temp < a.temp ? x : a));
  const month = Number(o.nowIso.slice(5, 7));
  if (cold.temp <= 0 && !has('FROST')) {
    out.push(month >= 4 && month <= 10 ? { icon: '🌱', text: `Frost ${when(cold)} (${deg(cold.temp)}): empfindliche Pflanzen schützen` }
      : { icon: '🚗', text: `Frost ${when(cold)} (${deg(cold.temp)}): Scheiben können zufrieren` });
  }
  const hot = maxBy(day, 'temp');
  if (hot.temp >= 30 && !has('HITZE')) out.push({ icon: '🥵', text: `Heiß ${when(hot)}, bis ${deg(hot.temp)}: viel trinken, Mittagssonne meiden` });
  const uv = maxBy(day, 'uv');
  if (uv.uv >= 2.5 && !has('UV')) {
    const strong = day.filter((x) => x.uv >= 2.5 && x.date === uv.date), lv = uvLevel(uv.uv);
    out.push({ icon: '🧴', text: `Sonnenschutz ${uv.date === o.today ? '' : 'morgen '}von ${strong[0].h} bis ${strong[strong.length - 1].h} Uhr: UV-Index ${fmt(uv.uv)} (${lv.text})` });
  }
  const pol = pollenOf(o.air, o.evening ? o.tomorrow : o.today).filter((p) => p.level >= 2);
  if (pol.length) out.push({ icon: '🤧', text: `${pol[0].name}pollen ${o.evening ? 'morgen ' : ''}${pol[0].text}${pol.length > 1 ? `, auch ${pol.slice(1).map((p) => p.name).join(', ')}` : ''}` });
  const aq = o.air && o.air.aqi;
  if (aq > 60) out.push({ icon: '😷', text: `Luftqualität gerade ${aqiLevel(aq).text}` });

  const date = o.evening || !bestOutside(all, o.today) ? o.tomorrow : o.today;
  const w = (o.evening || date === o.today) && bestOutside(all, date);
  const list = out.slice(0, w ? 2 : 3);
  if (w) {
    const why = [w.sun >= 0.5 ? 'sonnig' : w.sun >= 0.2 ? 'etwas Sonne' : '', w.dry ? 'trocken' : 'weitgehend trocken', `bis ${deg(w.temp)}`].filter(Boolean).join(', ');
    list.push({ icon: '🚶', text: `${date === o.today ? 'Am besten raus' : 'Morgen am besten raus'} von ${w.from} bis ${w.to} Uhr: ${why}` });
  }
  return list;
}

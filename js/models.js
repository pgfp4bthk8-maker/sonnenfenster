// Wetterdienste im Vergleich: Was sagen die anderen für diesen Tag, und wer lag zuletzt richtig?

import { MODELS, fetchModels, fetchSkill } from './api.js';
import { getCache, setCache } from './store.js';
import { fmt, deg, mm } from './wx.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nameOf = (id) => MODELS.find((m) => m.id === id).name;

// Zusatzdaten eines Ortes, die seltener geladen werden als die Prognose. Gelten nur, solange der Ort derselbe ist (eigener Standort!).
export async function kept(kind, p, maxAge, load) {
  const id = `${kind}-${p.id}`, c = getCache(id);
  if (c && Date.now() - c.at < maxAge && Math.abs(c.lat - p.lat) < 0.1 && Math.abs(c.lon - p.lon) < 0.1) return c.data;
  const data = await load(p);
  setCache(id, { at: Date.now(), lat: p.lat, lon: p.lon, data });
  return data;
}

// Ein Satz dazu, wie einig sich die Dienste sind
export function agreement(list) {
  if (list.length < 2) return '';
  const t = list.map((x) => x.max), r = list.filter((x) => x.rain !== null).map((x) => x.rain);
  const dt = Math.max(...t) - Math.min(...t), wet = r.filter((x) => x >= 1).length;
  const temp = dt <= 2 ? 'Bei der Temperatur sind sich die Dienste einig' : dt <= 4.5 ? 'Bei der Temperatur liegen sie etwas auseinander' : 'Bei der Temperatur gehen sie weit auseinander';
  const rain = !r.length ? '' : wet === 0 ? 'keiner erwartet nennenswerten Niederschlag' : wet === r.length ? 'alle erwarten Niederschlag' : `${wet} von ${r.length} erwarten Niederschlag`;
  return `${temp}${rain ? `, ${rain}` : ''}.`;
}

export async function mountModels(el, p, date) {
  if (!el || el.dataset.state === 'busy' || el.dataset.state === 'done') return;
  el.dataset.state = 'busy';
  el.innerHTML = '<p class="small muted" style="margin:0">Wird geladen …</p>';
  const skillLoad = kept('treffer', p, 20 * 3600e3, fetchSkill).catch(() => null);
  let all;
  try { all = await kept('modelle', p, 2 * 3600e3, fetchModels); } catch (e) {
    el.dataset.state = '';
    el.innerHTML = '<p class="small muted" style="margin:0">Der Vergleich konnte nicht geladen werden. Bitte später noch einmal aufklappen.</p>';
    return;
  }
  const list = all[date] || [];
  if (!list.length) { el.dataset.state = 'done'; el.innerHTML = '<p class="small muted" style="margin:0">Für diesen Tag gibt es noch keinen Vergleich.</p>'; return; }
  const land = (id) => MODELS.find((m) => m.id === id).land;
  el.innerHTML = `<p class="best" style="margin:0 0 8px">${agreement(list)}</p>
    <table class="sides"><thead><tr><th>Dienst</th><th>Temperatur</th><th>Niederschlag</th><th>Sonne</th></tr></thead><tbody>
    ${list.map((x) => `<tr><td>${esc(nameOf(x.id))}<br><small class="muted">${land(x.id)}</small></td><td>${deg(x.min)} bis ${deg(x.max)}</td><td>${x.rain === null ? '–' : mm(x.rain) + ' mm'}</td><td>${x.sun === null ? '–' : fmt(x.sun / 3600, 1) + ' h'}</td></tr>`).join('')}
    </tbody></table>
    <div class="skill"></div>`;
  el.dataset.state = 'done';
  const s = await skillLoad, box = el.querySelector('.skill');
  if (!s || !box) return;
  const errs = s.models.map((m) => m.err), worst = Math.max(...errs), close = worst - Math.min(...errs) < 0.3;
  box.innerHTML = `<h3>Wer lag zuletzt richtig?</h3>
    <p class="small muted" style="margin:0 0 8px">Mittlere Abweichung der Temperatur, wenn man am Vortag nachgesehen hat. Verglichen mit den Messungen der Station ${esc(s.station)}, letzte ${s.days} Tage. Ein fester Unterschied zwischen Ort und Station, etwa durch die Höhe, ist herausgerechnet. ${close ? '<b>Zurzeit liegen alle fast gleichauf.</b>' : 'Kürzer ist besser.'}</p>
    ${s.models.map((m) => `<div class="skillrow"><span>${esc(nameOf(m.id))}</span><span class="bar"><i style="left:0;width:${(m.err / worst * 100).toFixed(0)}%"></i></span><b>${fmt(m.err, 1)}°</b></div>`).join('')}`;
}

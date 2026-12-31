// Tagesvergleich: Prognose und echter Ertrag je Tag.
// Eintrag in den Einstellungen (pv.days):
//   { d: 'JJJJ-MM-TT', f, lo, hi: Prognose und Spanne in kWh (oder null), t: Ortszeit, zu der sie galt,
//     m: gemessener Ertrag in kWh (oder null, solange nichts eingetragen ist) }
//
// Welche Prognose zählt? Abends kennt das Wettermodell den Tag schon fast – damit zu vergleichen wäre
// geschönt. Gemerkt wird deshalb die letzte Prognose VOR 8 Uhr des Tages (auch vom Vorabend).
// Wurde die App davor nicht geöffnet, zählt die erste Prognose des Tages.

import { addDays, dateShort, dayShort, fmt } from './wx.js';

const FIX_HOUR = 'T08:00';   // ab hier bleibt die Prognose des Tages stehen
const LATE_HOUR = 'T10:00';  // danach entstandene Prognosen zählen nicht in der Gesamtwertung
const AHEAD = 3;             // so viele Tage im Voraus merken (falls die App einmal nicht geöffnet wird)

const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);

export const isLate = (x) => !x.t || x.t > x.d + LATE_HOUR;

// Neue Prognose vermerken. Liefert die ergänzte Liste oder null, wenn sich nichts geändert hat.
export function noteForecast(days, solar, nowIso) {
  const today = nowIso.slice(0, 10);
  const list = (days || []).slice();
  let changed = false;
  for (let k = 0; k <= AHEAD; k++) {
    const d = addDays(today, k);
    const s = solar.days.find((x) => x.date === d);
    if (!s) continue;
    const i = list.findIndex((x) => x.d === d);
    const old = i >= 0 ? list[i] : null;
    if (old && old.f !== null && nowIso >= d + FIX_HOUR) continue;
    // Tag schon eingetragen, aber damals ohne Prognose: nicht nachträglich schönen
    if (old && old.m !== null) continue;
    const next = { d, f: r2(s.kwh), lo: r2(s.lo), hi: r2(s.hi), t: nowIso.slice(0, 16), m: null };
    if (i >= 0) list[i] = next; else list.push(next);
    changed = true;
  }
  return changed ? list.sort((a, b) => a.d.localeCompare(b.d)) : null;
}

// Ertrag eintragen oder (kwh = null) wieder entfernen
export function setYield(days, date, kwh) {
  const list = (days || []).slice();
  const i = list.findIndex((x) => x.d === date);
  if (i >= 0) list[i] = { ...list[i], m: kwh };
  else if (kwh !== null) list.push({ d: date, f: null, lo: null, hi: null, t: '', m: kwh });
  return list.filter((x) => x.m !== null || x.f !== null).sort((a, b) => a.d.localeCompare(b.d));
}

// Die letzten n Tage mit eingetragenem Ertrag, neueste zuerst, dazu die Summen der vergleichbaren Tage
export function yieldStats(days, n = 14) {
  const list = (days || []).filter((x) => x.m !== null).slice(-n).reverse();
  const cmp = list.filter((x) => x.f !== null && !isLate(x));
  const f = cmp.reduce((a, x) => a + x.f, 0), m = cmp.reduce((a, x) => a + x.m, 0);
  return { list, n: cmp.length, f, m, pct: f >= 1 ? (m / f - 1) * 100 : null };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Eingabefenster für den Tagesertrag.
 * o: { days, today, todayDone: Sonne schon untergegangen?, sunset: 'HH:MM', kwp, onSave(date, kwh) }
 */
export function openYield(o) {
  const dates = [];
  for (let k = o.todayDone ? 0 : 1; dates.length < 7; k++) dates.push(addDays(o.today, -k));
  const entry = (d) => (o.days || []).find((x) => x.d === d);
  const name = (d) => (d === addDays(o.today, -1) ? 'Gestern' : dayShort(d, o.today));
  // Vorauswahl: neuester Tag, für den noch nichts eingetragen ist
  const first = dates.find((d) => !entry(d) || entry(d).m === null) || dates[0];

  const box = document.createElement('div');
  box.className = 'overlay';
  box.innerHTML = `<form class="sheet" role="dialog" aria-modal="true" aria-labelledby="yd-title" novalidate>
      <h2 id="yd-title">📊 Ertrag eintragen</h2>
      <p class="hint">Trag ein, was deine Anlage an dem Tag insgesamt erzeugt hat. Die Zahl steht in der App deines Wechselrichters, meist als „Tagesertrag“.</p>
      <label class="field"><span>Tag</span><select id="yd-date">${dates.map((d) => `<option value="${d}" ${d === first ? 'selected' : ''}>${esc(name(d))}, ${dateShort(d)}${entry(d) && entry(d).m !== null ? ' ✓' : ''}</option>`).join('')}</select></label>
      <label class="field"><span>Ertrag in kWh</span><input type="text" inputmode="decimal" autocomplete="off" id="yd-kwh" placeholder="z. B. 11,8"></label>
      <p class="cp-state small warn" id="yd-err" role="alert"></p>
      <div class="btns">
        <button type="button" class="btn secondary" data-yd="cancel">Abbrechen</button>
        <button type="submit" class="btn">Speichern</button>
      </div>
      ${o.todayDone ? '' : `<p class="hint small" style="margin:10px 0 0">Den heutigen Tag kannst du nach Sonnenuntergang${o.sunset ? ` (${esc(o.sunset)} Uhr)` : ''} eintragen, vorher ist er noch nicht fertig.</p>`}
    </form>`;
  document.body.appendChild(box);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  const sel = box.querySelector('#yd-date'), inp = box.querySelector('#yd-kwh'), err = box.querySelector('#yd-err');
  const fill = () => { const e = entry(sel.value); inp.value = e && e.m !== null ? String(e.m).replace('.', ',') : ''; err.textContent = ''; };
  sel.addEventListener('change', fill);
  fill();

  function close() {
    document.body.style.overflow = prevOverflow;
    window.removeEventListener('hashchange', close);
    box.remove();
  }
  window.addEventListener('hashchange', close);
  box.addEventListener('click', (e) => { if (e.target === box || e.target.closest('[data-yd="cancel"]')) close(); });
  box.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const txt = inp.value.trim().replace(/\s/g, '').replace(',', '.');
    const n = Number(txt);
    if (!txt || !Number.isFinite(n) || n < 0) { err.textContent = 'Bitte eine Zahl eintragen, z. B. 11,8.'; return; }
    // Mehr als 12 kWh je kWp schafft keine Anlage an einem Tag – meist wurden Wh statt kWh abgelesen
    if (n > Math.max(5, o.kwp * 12)) { err.textContent = `${fmt(n)} kWh ist zu viel für deine Anlage. Steht der Wert vielleicht in Wh? Dann durch 1000 teilen.`; return; }
    const date = sel.value;
    close();
    o.onSave(date, Math.round(n * 100) / 100);
  });
}

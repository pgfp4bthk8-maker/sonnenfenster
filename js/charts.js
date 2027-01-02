// Kleine SVG-Diagramme ohne Bibliothek: Linie, Fläche (mit Spanne) und Balken über der Zeit.
// Antippen oder mit dem Finger darüberfahren zeigt den Wert (Fadenkreuz + Hinweis).

const NS = 'http://www.w3.org/2000/svg';

function niceTicks(min, max, count = 4) {
  if (min === max) { max = min + 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || 10 * mag;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1000) / 1000);
  return ticks;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * el: Container (div.chart)
 * o: {
 *   x: [Zahlen]       – Position auf der Zeitachse (z. B. Stunde 0–24)
 *   y: [Zahlen|null]  – Werte
 *   lo, hi: [..]      – optional Spanne (Band)
 *   type: 'line' | 'area' | 'bar'
 *   color, band       – CSS-Farben (Variablen)
 *   xMin, xMax, xTicks: [{x, label}]
 *   zero: true        – y-Achse beginnt bei 0
 *   unit, fmt(v)      – Achsen- und Hinweistext
 *   tip(i)            – Text des Hinweises für Punkt i
 *   nowX              – senkrechte Linie für „jetzt“
 *   peakLabel: true   – höchsten Wert direkt beschriften
 *   height
 * }
 */
export function timeChart(el, o) {
  const W = Math.max(260, el.clientWidth || 320);
  const H = o.height || 150;
  const pad = { l: 34, r: 8, t: 14, b: 20 };
  const vals = o.y.filter((v) => v !== null && Number.isFinite(v));
  const all = vals.concat((o.hi || []).filter(Number.isFinite), (o.lo || []).filter(Number.isFinite));
  let yMin = all.length ? Math.min(...all) : 0, yMax = all.length ? Math.max(...all) : 1;
  if (o.zero) yMin = Math.min(0, yMin);
  if (o.minSpan && yMax - yMin < o.minSpan) yMax = yMin + o.minSpan;
  const ticks = niceTicks(yMin, yMax, 3);
  yMin = ticks[0]; yMax = ticks[ticks.length - 1];
  const xMin = o.xMin ?? Math.min(...o.x), xMax = o.xMax ?? Math.max(...o.x);
  const X = (x) => pad.l + (x - xMin) / (xMax - xMin || 1) * (W - pad.l - pad.r);
  const Y = (y) => pad.t + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b);
  const fmt = o.fmt || ((v) => String(Math.round(v)));

  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.label || 'Diagramm')}">`;
  s += '<g class="grid axis">';
  ticks.forEach((t) => {
    s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(t)}" y2="${Y(t)}"/>`;
    s += `<text x="${pad.l - 6}" y="${Y(t) + 4}" text-anchor="end">${esc(fmt(t))}</text>`;
  });
  (o.xTicks || []).forEach((t) => {
    s += `<text x="${X(t.x)}" y="${H - 4}" text-anchor="middle">${esc(t.label)}</text>`;
  });
  s += '</g>';

  if (o.lo && o.hi) {
    const pts = [];
    o.x.forEach((x, i) => { if (Number.isFinite(o.hi[i])) pts.push(`${X(x)},${Y(o.hi[i])}`); });
    for (let i = o.x.length - 1; i >= 0; i--) if (Number.isFinite(o.lo[i])) pts.push(`${X(o.x[i])},${Y(o.lo[i])}`);
    if (pts.length > 2) s += `<polygon points="${pts.join(' ')}" fill="${o.band || 'rgba(127,127,127,.2)'}"/>`;
  }

  if (o.type === 'bar') {
    const slot = (W - pad.l - pad.r) / (o.slots || o.x.length);
    const bw = Math.max(2, slot - 2); // 2px Abstand zwischen Balken
    o.x.forEach((x, i) => {
      const v = o.y[i];
      if (!v || v <= 0) return;
      const h = Math.max(1.5, Y(yMin) - Y(v));
      const r = Math.min(3, bw / 2, h);
      const x0 = X(x) - bw / 2, y0 = Y(yMin) - h;
      s += `<path d="M${x0},${Y(yMin)} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${Y(yMin)} Z" fill="${o.color}" opacity="${o.opacity ? o.opacity(i) : 1}"/>`;
    });
  } else {
    let d = '', started = false, first = null, last = null;
    o.x.forEach((x, i) => {
      const v = o.y[i];
      if (v === null || !Number.isFinite(v)) { started = false; return; }
      d += (started ? 'L' : 'M') + X(x).toFixed(1) + ',' + Y(v).toFixed(1);
      if (first === null) first = i;
      last = i; started = true;
    });
    if (o.type === 'area' && first !== null) {
      s += `<path d="${d} L${X(o.x[last])},${Y(Math.max(0, yMin))} L${X(o.x[first])},${Y(Math.max(0, yMin))} Z" fill="${o.color}" opacity=".28"/>`;
    }
    s += `<path d="${d}" fill="none" stroke="${o.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  }

  if (o.nowX !== undefined && o.nowX >= xMin && o.nowX <= xMax) {
    s += `<line class="nowline" x1="${X(o.nowX)}" x2="${X(o.nowX)}" y1="${pad.t - 6}" y2="${H - pad.b}"/>`;
    s += `<text class="axis" x="${X(o.nowX) + 3}" y="${pad.t - 4}" style="fill:var(--text-2);font-size:10px">jetzt</text>`;
  }

  if (o.peakLabel && vals.length) {
    let bi = -1;
    o.y.forEach((v, i) => { if (Number.isFinite(v) && (bi < 0 || v > o.y[bi])) bi = i; });
    if (bi >= 0 && o.y[bi] > 0) {
      const lx = Math.min(W - pad.r - 20, Math.max(pad.l + 20, X(o.x[bi])));
      s += `<text class="label" x="${lx}" y="${Y(o.y[bi]) - 5}" text-anchor="middle">${esc(fmt(o.y[bi]))}${o.unit ? ' ' + esc(o.unit) : ''}</text>`;
    }
  }
  s += `<line class="cross hidden" x1="0" x2="0" y1="${pad.t}" y2="${H - pad.b}"/><circle class="dot hidden" r="4.5" fill="${o.color}" stroke="var(--card)" stroke-width="2"/>`;
  s += '</svg><div class="tip hidden"></div>';
  el.innerHTML = s;

  // ---- Hinweis beim Antippen / Darüberfahren ----
  const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), dot = svg.querySelector('.dot'), tip = el.querySelector('.tip');
  const show = (ev) => {
    const rect = svg.getBoundingClientRect();
    const px = (ev.clientX - rect.left) * (W / rect.width);
    let bi = 0, bd = Infinity;
    o.x.forEach((x, i) => { const d = Math.abs(X(x) - px); if (d < bd && o.y[i] !== null) { bd = d; bi = i; } });
    const cx = X(o.x[bi]);
    const v = o.y[bi];
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.classList.remove('hidden');
    if (Number.isFinite(v)) { dot.setAttribute('cx', cx); dot.setAttribute('cy', Y(Math.max(v, yMin))); dot.classList.remove('hidden'); }
    tip.innerHTML = o.tip ? o.tip(bi) : esc(fmt(v));
    tip.classList.remove('hidden');
    const left = cx / W * rect.width;
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(rect.width - half, Math.max(half, left)) + 'px';
    tip.style.top = -(tip.offsetHeight + 2) + 'px';
  };
  const hide = () => { cross.classList.add('hidden'); dot.classList.add('hidden'); tip.classList.add('hidden'); };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
}

// Glatte Kurve durch alle Punkte, die nie über die Werte hinausschwingt (monotone kubische Interpolation)
function smoothPath(p) {
  const n = p.length, m = [], t = [];
  for (let i = 0; i < n - 1; i++) m.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) {
    if (i === 0) t.push(m[0]);
    else if (i === n - 1) t.push(m[n - 2]);
    else t.push(m[i - 1] * m[i] <= 0 ? 0 : 2 * m[i - 1] * m[i] / (m[i - 1] + m[i]));
  }
  let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const dx = (p[i + 1][0] - p[i][0]) / 3;
    d += `C${(p[i][0] + dx).toFixed(1)},${(p[i][1] + t[i] * dx).toFixed(1)} ${(p[i + 1][0] - dx).toFixed(1)},${(p[i + 1][1] - t[i + 1] * dx).toFixed(1)} ${p[i + 1][0].toFixed(1)},${p[i + 1][1].toFixed(1)}`;
  }
  return d;
}

/**
 * Die nächsten 24 Stunden auf einen Blick: Wettersymbole, Temperaturkurve, darunter Niederschlag als Balken.
 * Zwei Felder übereinander mit gemeinsamer Zeitachse, damit jede Größe ihren eigenen Maßstab hat.
 * o: { hours: [{ h: Stunde 0–23, temp, rain: mm in der Stunde DAVOR, prob, icon, night }],
 *      deg(v), mm(v), tip(i), label }
 */
export function dayCurve(el, o) {
  const W = Math.max(260, el.clientWidth || 320), n = o.hours.length;
  const l = 14, r = 14, top = 54, bottom = 128; // Feld der Temperatur
  const X = (i) => l + i / (n - 1) * (W - l - r);
  const temps = o.hours.map((x) => x.temp);
  let lo = Math.min(...temps), hi = Math.max(...temps);
  // Mindestens 6 Grad Höhe, damit ein fast gleichbleibender Tag nicht wie eine Achterbahn aussieht
  if (hi - lo < 6) { const c = (hi + lo) / 2; lo = c - 3; hi = c + 3; }
  const Y = (v) => bottom - (v - lo) / (hi - lo) * (bottom - top);
  const wet = o.hours.some((x, i) => i > 0 && x.rain >= 0.1);
  const rTop = 158, rBottom = wet ? 192 : 0, base = wet ? rBottom : bottom + 14, H = base + 20;
  const rMax = Math.max(2, ...o.hours.map((x) => x.rain || 0));

  let s = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.label)}">`;
  // Nacht leicht hinterlegt
  for (let i = 0; i < n; i++) {
    if (!o.hours[i].night) continue;
    let k = i;
    while (k + 1 < n && o.hours[k + 1].night) k++;
    const a = Math.max(0, X(i - 0.5)), b = Math.min(W, X(k + 0.5));
    s += `<rect class="night" x="${a}" y="0" width="${b - a}" height="${base}" rx="6"/>`;
    i = k;
  }
  s += '<g class="grid axis">';
  if (lo < 0 && hi > 0) s += `<line x1="0" x2="${W}" y1="${Y(0)}" y2="${Y(0)}" stroke-dasharray="4 3"/>`;
  const mid = o.hours.findIndex((x, i) => i > 0 && x.h === 0);
  if (mid > 0) s += `<line x1="${X(mid)}" x2="${X(mid)}" y1="30" y2="${base}"/>`;
  if (wet) s += `<line x1="0" x2="${W}" y1="${rBottom}" y2="${rBottom}"/>`;
  o.hours.forEach((x, i) => {
    if (i % 3) return;
    s += `<text x="${X(i)}" y="${base + 15}" text-anchor="${i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}" ${i === 0 ? `dx="${-l}"` : i === n - 1 ? `dx="${r}"` : ''}>${i === 0 ? 'Jetzt' : x.h + (n - 1 - i < 3 ? ' Uhr' : '')}</text>`;
  });
  s += '</g>';

  const pts = o.hours.map((x, i) => [X(i), Y(x.temp)]), d = smoothPath(pts);
  if (lo < 0 && hi > 0) { // „0°“ an der Seite beschriften, an der die Kurve weiter weg ist
    const left = Math.abs(Y(temps[0]) - Y(0)) > Math.abs(Y(temps[n - 1]) - Y(0));
    s += `<g class="axis"><text x="${left ? 0 : W}" y="${Y(0) + 12}" text-anchor="${left ? 'start' : 'end'}">0°</text></g>`;
  }
  s += `<path d="${d} L${X(n - 1)},${bottom + 8} L${X(0)},${bottom + 8} Z" fill="var(--c-temp)" opacity=".13"/>`;
  s += `<path d="${d}" fill="none" stroke="var(--c-temp)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  o.hours.forEach((x, i) => {
    if (i % 3) return;
    s += `<text class="sym" x="${X(i)}" y="22" text-anchor="middle" aria-hidden="true">${esc(x.icon)}</text>`;
    s += `<circle cx="${X(i)}" cy="${Y(x.temp)}" r="3.5" fill="var(--c-temp)" stroke="var(--card)" stroke-width="1.5"/>`;
    s += `<text class="val" x="${X(i)}" y="${Y(x.temp) - 9}" text-anchor="middle">${esc(o.deg(x.temp))}</text>`;
  });

  if (wet) {
    const bw = Math.max(2, (W - l - r) / (n - 1) - 2);
    let bi = 1;
    o.hours.forEach((x, i) => {
      if (i === 0 || !(x.rain > 0)) return;
      if (x.rain > (o.hours[bi].rain || 0)) bi = i;
      const h = Math.max(1.5, x.rain / rMax * (rBottom - rTop)), rad = Math.min(3, h), x0 = X(i - 0.5) - bw / 2, y0 = rBottom - h;
      s += `<path d="M${x0},${rBottom} V${y0 + rad} Q${x0},${y0} ${x0 + rad},${y0} H${x0 + bw - rad} Q${x0 + bw},${y0} ${x0 + bw},${y0 + rad} V${rBottom} Z" fill="var(--c-rain)" opacity="${0.4 + 0.6 * (x.prob ?? 50) / 100}"/>`;
    });
    const lx = Math.min(W - 24, Math.max(24, X(bi - 0.5)));
    s += `<text class="label" x="${lx}" y="${rBottom - Math.max(1.5, o.hours[bi].rain / rMax * (rBottom - rTop)) - 4}" text-anchor="middle">${esc(o.mm(o.hours[bi].rain))} mm</text>`;
  }
  s += `<line class="cross hidden" y1="30" y2="${base}"/><circle class="dot hidden" r="5" fill="var(--c-temp)" stroke="var(--card)" stroke-width="2"/></svg><div class="tip hidden"></div>`;
  el.innerHTML = s;

  const svg = el.querySelector('svg'), cross = svg.querySelector('.cross'), dot = svg.querySelector('.dot'), tip = el.querySelector('.tip');
  const show = (ev) => {
    const rect = svg.getBoundingClientRect();
    const i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - rect.left) * (W / rect.width) - l) / (W - l - r) * (n - 1))));
    cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i));
    dot.setAttribute('cx', X(i)); dot.setAttribute('cy', Y(o.hours[i].temp));
    tip.innerHTML = o.tip(i);
    [cross, dot, tip].forEach((x) => x.classList.remove('hidden'));
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.min(rect.width - half, Math.max(half, X(i) / W * rect.width)) + 'px';
    tip.style.top = -(tip.offsetHeight + 2) + 'px';
  };
  svg.addEventListener('pointerdown', show);
  svg.addEventListener('pointermove', show);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') [cross, dot, tip].forEach((x) => x.classList.add('hidden')); });
}

// Kompass: misst die Richtung einer Dachseite mit dem Magnetfeldsensor des Handys.
// iPhone (Safari): Ereignis "deviceorientation" mit webkitCompassHeading, vorher einmal um Erlaubnis fragen.
// Android (Chrome): Ereignis "deviceorientationabsolute", Richtung = 360 − alpha.
// Funktioniert nur über https (oder localhost) und nur auf Geräten mit Kompass.

const NAMES = ['Nord', 'Nordnordost', 'Nordost', 'Ostnordost', 'Ost', 'Ostsüdost', 'Südost', 'Südsüdost',
  'Süd', 'Südsüdwest', 'Südwest', 'Westsüdwest', 'West', 'Westnordwest', 'Nordwest', 'Nordnordwest'];

// Name der nächstgelegenen der 16 Himmelsrichtungen (0° = Nord, 90° = Ost …)
export function dirName(deg) {
  return NAMES[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function dial() {
  const ticks = [];
  for (let a = 0; a < 360; a += 10) {
    const long = a % 30 === 0;
    ticks.push(`<line x1="0" y1="-96" x2="0" y2="${long ? -84 : -90}" transform="rotate(${a})" stroke-width="${long ? 2 : 1}"/>`);
  }
  const letters = [['N', 0], ['O', 90], ['S', 180], ['W', 270]]
    .map(([t, a]) => `<text transform="rotate(${a}) translate(0 -68) rotate(${-a})" ${t === 'N' ? 'class="north"' : ''}>${t}</text>`).join('');
  return `<svg viewBox="-110 -110 220 220" class="dial" aria-hidden="true">
    <circle r="100" class="ring"/>
    <g class="rose">${ticks.join('')}${letters}</g>
    <path d="M0 -108 L-9 -92 L9 -92 Z" class="mark"/>
    <line x1="0" y1="-60" x2="0" y2="40" class="axis"/>
  </svg>`;
}

/**
 * Öffnet die Messung als Fenster über der Seite.
 * Muss direkt aus einem Fingertipp aufgerufen werden (sonst fragt das iPhone nicht um Erlaubnis).
 * onPick(grad) bekommt die gemessene Richtung als ganze Zahl 0–359.
 */
export function openCompass(sideName, onPick) {
  const box = document.createElement('div');
  box.className = 'overlay';
  box.innerHTML = `<div class="sheet compass" role="dialog" aria-modal="true" aria-labelledby="cp-title">
      <h2 id="cp-title">🧭 Richtung messen${sideName ? ': ' + esc(sideName) : ''}</h2>
      <p class="hint">Stell dich vor diese Dachseite, mit dem Rücken zum Haus. Halte das iPhone <b>flach</b> vor dir, die Oberkante zeigt vom Haus weg – dorthin, wohin das Dach abfällt.</p>
      ${dial()}
      <div class="cp-value" aria-live="polite"><b id="cp-deg">–</b><span id="cp-name">warte auf Kompass …</span></div>
      <p class="cp-state small" id="cp-state"></p>
      <div class="btns">
        <button class="btn secondary" data-cp="cancel">Abbrechen</button>
        <button class="btn" data-cp="ok" disabled>Übernehmen</button>
      </div>
      <p class="hint small" style="margin:10px 0 0">Metall in der Nähe (Regenrinne, Auto, Garagentor) lenkt den Kompass ab – ein paar Schritte Abstand helfen. 10° mehr oder weniger ändern den Ertrag kaum.</p>
    </div>`;
  document.body.appendChild(box);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const $ = (id) => box.querySelector('#' + id);
  const rose = box.querySelector('.rose');
  const okBtn = box.querySelector('[data-cp="ok"]');
  const state = $('cp-state');

  // Geglättete Richtung als Einheitsvektor (damit 359° → 1° nicht durch 180° springt)
  let sx = 0, sy = 0, have = false, heading = null, flat = true, acc = null, lastAt = 0;

  function update(h, beta, gamma, accuracy) {
    if (h == null || !Number.isFinite(h)) return;
    const r = (h * Math.PI) / 180;
    if (!have) { sx = Math.sin(r); sy = Math.cos(r); have = true; } else { sx += (Math.sin(r) - sx) * 0.2; sy += (Math.cos(r) - sy) * 0.2; }
    heading = (Math.round((Math.atan2(sx, sy) * 180) / Math.PI) + 360) % 360;
    flat = !(Math.abs(beta || 0) > 35 || Math.abs(gamma || 0) > 35);
    acc = Number.isFinite(accuracy) ? accuracy : null;
    lastAt = Date.now();
  }

  function onIos(e) {
    if (typeof e.webkitCompassHeading === 'number') update(e.webkitCompassHeading, e.beta, e.gamma, e.webkitCompassAccuracy);
    else if (e.absolute && e.alpha != null) update(360 - e.alpha, e.beta, e.gamma, null);
  }
  function onAbs(e) { if (e.alpha != null) update(360 - e.alpha, e.beta, e.gamma, null); }

  let listening = false;
  function listen() {
    if (listening) return;
    listening = true;
    window.addEventListener('deviceorientationabsolute', onAbs);
    window.addEventListener('deviceorientation', onIos);
  }

  // Anzeige höchstens einmal pro Bildschirmbild auffrischen
  const started = Date.now();
  let raf = 0, failed = '';
  function paint() {
    raf = requestAnimationFrame(paint);
    if (failed) return;
    if (heading == null) {
      if (Date.now() - started > 4000) {
        state.textContent = window.isSecureContext
          ? 'Dieses Gerät liefert keine Kompassdaten. Bitte auf dem iPhone öffnen.'
          : 'Der Kompass geht nur über eine sichere Verbindung (https).';
        state.className = 'cp-state small warn';
      }
      return;
    }
    rose.style.transform = `rotate(${-heading}deg)`;
    $('cp-deg').textContent = heading + '°';
    $('cp-name').textContent = dirName(heading);
    okBtn.disabled = false;
    let msg = '', warn = false;
    if (Date.now() - lastAt > 3000) { msg = 'Keine neuen Messwerte – iPhone kurz bewegen.'; warn = true; }
    else if (!flat) { msg = 'iPhone flacher halten.'; warn = true; }
    else if (acc != null && (acc < 0 || acc > 20)) { msg = 'Kompass ungenau – iPhone ein paarmal in Form einer liegenden Acht bewegen.'; warn = true; }
    else msg = acc != null ? `Messung gut (± ${Math.round(acc)}°). Kurz ruhig halten, dann übernehmen.` : 'Kurz ruhig halten, dann übernehmen.';
    state.textContent = msg;
    state.className = 'cp-state small' + (warn ? ' warn' : '');
  }
  raf = requestAnimationFrame(paint);

  function close() {
    cancelAnimationFrame(raf);
    window.removeEventListener('deviceorientationabsolute', onAbs);
    window.removeEventListener('deviceorientation', onIos);
    window.removeEventListener('hashchange', close);
    document.body.style.overflow = prevOverflow;
    box.remove();
  }
  window.addEventListener('hashchange', close);

  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cp]');
    if (e.target === box || (b && b.dataset.cp === 'cancel')) close();
    else if (b && b.dataset.cp === 'ok' && heading != null) { const h = heading; close(); onPick(h); }
  });

  // iPhone: Erlaubnis muss im selben Fingertipp angefragt werden – deshalb hier sofort, ohne await davor.
  const DOE = window.DeviceOrientationEvent;
  if (DOE && typeof DOE.requestPermission === 'function') {
    DOE.requestPermission().then((res) => {
      if (res === 'granted') listen();
      else {
        failed = 'denied';
        state.textContent = 'Zugriff auf den Kompass wurde nicht erlaubt. App ganz schließen, neu öffnen und beim Nachfragen „Erlauben“ tippen.';
        state.className = 'cp-state small warn';
      }
    }).catch(() => {
      failed = 'error';
      state.textContent = 'Der Kompass konnte nicht gestartet werden.';
      state.className = 'cp-state small warn';
    });
  } else {
    listen();
  }
  return close;
}

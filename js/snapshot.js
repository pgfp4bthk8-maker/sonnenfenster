// Momentaufnahme: Der Nutzer liest in der App seines Wechselrichters ab, was jede Dachseite gerade
// liefert, und trägt es hier ein. Aus mehreren Aufnahmen berechnet solar.js einen Korrekturfaktor je Seite.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const watt = (kw) => (kw >= 1 ? (Math.round(kw * 100) / 100).toLocaleString('de-DE') + ' kW' : Math.round(kw * 1000) + ' W');

/**
 * sides: [{ id, name, kw }] – kw = erwartete Leistung gerade jetzt (ohne Korrektur)
 * timeText: z. B. "13:40"
 * onSave({ sideId: Watt }) wird beim Speichern aufgerufen.
 */
export function openSnapshot(sides, timeText, onSave) {
  const box = document.createElement('div');
  box.className = 'overlay';
  box.innerHTML = `<form class="sheet snap" role="dialog" aria-modal="true" aria-labelledby="sn-title" novalidate>
      <h2 id="sn-title">📏 Momentaufnahme, ${esc(timeText)} Uhr</h2>
      <p class="hint">Öffne die App deines Wechselrichters und trag ein, was jede Dachseite <b>gerade jetzt</b> liefert. Liefert eine Seite nichts, trag 0 ein.</p>
      <label class="field unit"><span>Einheit wie in der Wechselrichter-App</span>
        <select id="sn-unit"><option value="1">Watt (W)</option><option value="1000">Kilowatt (kW)</option></select></label>
      ${sides.map((s, i) => `<label class="field"><span>${esc(s.name)} <small class="muted">– Prognose gerade: ${watt(s.kw)}</small></span>
        <input type="text" inputmode="decimal" autocomplete="off" data-i="${i}" placeholder="z. B. 350"></label>`).join('')}
      <p class="cp-state small warn" id="sn-err"></p>
      <div class="btns">
        <button type="button" class="btn secondary" data-sn="cancel">Abbrechen</button>
        <button type="submit" class="btn">Speichern</button>
      </div>
      <p class="hint small" style="margin:10px 0 0">Am besten mittags und an verschiedenen Tagen, wenn der Himmel gleichmäßig ist (ganz bedeckt oder ganz sonnig). Bei Schnee auf den Modulen lieber keine Aufnahme machen.</p>
    </form>`;
  document.body.appendChild(box);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  const form = box.querySelector('form');
  const unitSel = box.querySelector('#sn-unit');
  unitSel.addEventListener('change', () => {
    box.querySelectorAll('input[data-i]').forEach((el) => { el.placeholder = unitSel.value === '1' ? 'z. B. 350' : 'z. B. 0,35'; });
  });

  function close() {
    document.body.style.overflow = prevOverflow;
    window.removeEventListener('hashchange', close);
    box.remove();
  }
  window.addEventListener('hashchange', close);
  box.addEventListener('click', (e) => {
    if (e.target === box || e.target.closest('[data-sn="cancel"]')) close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const factor = Number(unitSel.value);
    const out = {};
    let missing = false, bad = false;
    box.querySelectorAll('input[data-i]').forEach((el) => {
      const txt = el.value.trim().replace(/\s/g, '').replace(',', '.');
      if (!txt) { missing = true; return; }
      const n = Number(txt);
      if (!Number.isFinite(n) || n < 0) { bad = true; return; }
      out[sides[Number(el.dataset.i)].id] = Math.round(n * factor);
    });
    const err = box.querySelector('#sn-err');
    if (missing) { err.textContent = 'Bitte für jede Dachseite einen Wert eintragen (0, wenn sie nichts liefert).'; return; }
    if (bad) { err.textContent = 'Bitte nur Zahlen eintragen, z. B. 350 oder 0,35.'; return; }
    if (Object.values(out).every((v) => v === 0)) { err.textContent = 'Alle Werte sind 0 – dann liefert die Anlage gerade nichts, die Aufnahme taugt nicht zum Vergleich.'; return; }
    close();
    onSave(out);
  });
  setTimeout(() => { const first = box.querySelector('input[data-i]'); if (first) first.focus(); }, 50);
}

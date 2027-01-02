// Fenster, das von unten über die Seite kommt. Schließen: Knopf, Tipp daneben, Esc oder nach unten ziehen.

export function openSheet(title, html, after) {
  closeSheet();
  const back = document.activeElement;
  const o = document.createElement('div');
  o.className = 'overlay'; o.id = 'sheet';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" tabindex="-1">
    <div class="grip" aria-hidden="true"></div>
    <div class="sheet-head"><h2 id="sheet-title">${title}</h2><button class="iconbtn" data-sh="cancel" aria-label="Schließen">✕</button></div>
    ${html}</div>`;
  const box = o.querySelector('.sheet');
  const close = () => { o.remove(); document.body.classList.remove('locked'); if (back && back.isConnected) back.focus({ preventScroll: true }); };
  o.close = close;
  o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-sh="cancel"]')) close(); });
  let y0 = null, dy = 0;
  box.addEventListener('touchstart', (e) => { y0 = box.scrollTop <= 0 && !e.target.closest('.chart') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  box.addEventListener('touchmove', (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); box.style.transform = dy > 6 ? `translateY(${dy}px)` : ''; }, { passive: true });
  box.addEventListener('touchend', () => { if (y0 !== null && dy > 90) close(); else box.style.transform = ''; y0 = null; });
  document.body.appendChild(o);
  document.body.classList.add('locked'); // Seite dahinter nicht mitscrollen
  box.focus({ preventScroll: true });
  if (after) after(box);
}

export function closeSheet() {
  const o = document.getElementById('sheet');
  if (o) o.close();
}

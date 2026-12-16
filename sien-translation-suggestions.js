// A WebView's native datalist popup lives outside the iframe's scroll area.
// Keep suggestions in the form's layout and the input inside the visible area.
export function installSuggestions(root, getWords) {
  const host = root.host;
  const byId = id => root.getElementById(id);
  let active = '', frame = 0;
  function close() {
    if (!active) return;
    const menu = byId(active + 'Options');
    if (menu) { menu.hidden = true; menu.replaceChildren(); }
    byId(active + 'Toggle')?.setAttribute('aria-expanded','false');
    active = '';
  }
  function reveal() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const field = byId(active) || root.activeElement;
      if (!field?.matches('input,textarea,select') || field.closest('dialog') || !field.getClientRects().length) return;
      const bounds = host.getBoundingClientRect(), rect = field.getBoundingClientRect();
      const view = window.visualViewport;
      const top = Math.max(bounds.top, view?.offsetTop || 0) + 10;
      const bottom = Math.min(bounds.bottom, view ? view.offsetTop + view.height : innerHeight) - 10;
      const list = active && byId(active + 'Options');
      const end = list && !list.hidden ? list.getBoundingClientRect().bottom : rect.bottom;
      // For very short landscape viewports keep the field itself visible first.
      if (rect.top < top || end > bottom)
        host.scrollTop += rect.top < top ? rect.top - top : Math.min(end - bottom, rect.top - top);
    });
  }
  function show(id, query = '') {
    close();
    const menu = byId(id + 'Options');
    const filter = query.normalize('NFC').trim().toLowerCase();
    const matches = getWords().filter(w => w.toLowerCase().includes(filter)).slice(-100);
    if (!matches.length) return;
    active = id;
    for (const word of matches) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = word;
      button.lang = 'ja';
      button.onclick = () => {
        const field = byId(id);
        close();
        field.value = word;
        field.dispatchEvent(new Event('input', {bubbles:true}));
        if (matchMedia('(hover: hover)').matches) field.focus({preventScroll:true});
      };
      menu.append(button);
    }
    menu.hidden = false;
    byId(id + 'Toggle').setAttribute('aria-expanded','true');
    reveal();
  }
  function outside(event) {
    if (active && event.target.id !== active && !event.target.closest('#'+active+'Toggle,#'+active+'Options')) close();
  }
  root.addEventListener('pointerdown',outside);
  root.addEventListener('focusin',event => { outside(event); reveal(); });
  root.addEventListener('click',event => {
    const toggle = event.target.closest('[data-suggest]');
    if (!toggle) return;
    const id = toggle.dataset.suggest;
    if (active === id) close();
    else show(id);
  });
  root.addEventListener('input',event => {
    if (event.target.id === active && active) show(active,event.target.value);
  });
  root.addEventListener('keydown',event => {
    if (event.isComposing) return;
    const id = event.target.id;
    if (event.key === 'Escape' && active) {
      event.stopPropagation();
      event.preventDefault();
      const field = byId(active);
      close();
      field.focus({preventScroll:true});
    } else if (event.key === 'ArrowDown' && (id === 'jp' || id === 'word')) {
      event.preventDefault();
      if (active !== id) show(id,event.target.value);
      byId(id+'Options').firstElementChild?.focus();
    } else if (event.target.closest('.termOptions') && ['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(event.key)) {
      event.preventDefault();
      const next = ['ArrowDown','ArrowRight'].includes(event.key) ? event.target.nextElementSibling : event.target.previousElementSibling;
      (next || byId(active)).focus();
    }
  });
  window.addEventListener('resize',reveal);
  window.visualViewport?.addEventListener('resize',reveal);
  window.addEventListener('blur',close);
  return close;
}

// THROWAWAY (2.8 step 3): the user picks the navigator background, then this file goes.
const KEY = 'nepos.devNavBg';
const LIGHT = { White: 'var(--bg-raised)', Grey: '#eceef1', Blue: '#e8f1fb' };
const DARK = { White: 'var(--bg-raised)', Grey: '#1c1f23', Blue: '#14202d' };

const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark';

export function initDevNavBg() {
  const pane = document.getElementById('panel-nav');
  if (!pane || document.getElementById('dev-nav-bg')) return;
  /** @type {string} */
  let pick = 'White';
  try { pick = localStorage.getItem(KEY) || 'White'; } catch { /* none */ }
  const box = document.createElement('div');
  box.id = 'dev-nav-bg';
  box.style.cssText = 'position:fixed;left:8px;bottom:30px;z-index:50;display:flex;gap:2px;padding:3px;border:1px solid var(--border);border-radius:6px;background:var(--bg-panel);font-size:11px;opacity:.9';
  const apply = () => {
    const map = /** @type {Record<string,string>} */ (isDark() ? DARK : LIGHT);
    pane.style.setProperty('--nav-pane-bg', map[pick] ?? map.White);
    for (const b of box.querySelectorAll('button')) {
      const on = b.textContent === pick;
      b.style.fontWeight = on ? '700' : '400';
      b.style.outline = on ? '2px solid var(--accent)' : 'none';
    }
  };
  for (const name of Object.keys(LIGHT)) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name;
    b.style.cssText = 'padding:2px 6px;border:1px solid var(--border);border-radius:4px;background:var(--bg);color:var(--text);cursor:pointer;font-size:11px';
    b.addEventListener('click', () => { pick = name; try { localStorage.setItem(KEY, pick); } catch { /* none */ } apply(); });
    box.appendChild(b);
  }
  document.body.appendChild(box);
  new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  apply();
}

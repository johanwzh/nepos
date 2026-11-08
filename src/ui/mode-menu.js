// The two-step transport mode menu (line header spec §2): modes, then the chosen mode's
// submodes with "not specified" first.
import { offeredModes } from '../core/modes.js';
import { modeLabel, submodeLabel } from '../i18n/modes.js';
import { modeIconSvg } from './mode-icons.js';
import { t } from '../i18n/strings.js';

/** @type {(() => void) | null} */
let closeOpen = null;

/**
 * @param {HTMLElement} anchor
 * @param {{ mode: string, submode: string, lang: 'no' | 'en', onPick: (mode: string, submode: string) => void,
 *           submodes?: string[], noneLabel?: string }} opts
 *   submodes: offer only these submodes of `mode`, with no list of modes (a table set's, whose mode is its line's);
 *   noneLabel: what the first, empty choice says instead of "not specified"
 */
export function openModeMenu(anchor, { mode, submode, lang, onPick, submodes, noneLabel }) {
  closeOpen?.();
  const menu = document.createElement('div');
  menu.className = 'mode-menu';
  const modes = document.createElement('div');
  modes.className = 'mode-col';
  const subs = document.createElement('div');
  subs.className = 'mode-col mode-subs';
  const fixed = !!submodes; // one mode: only its submodes are shown
  if (fixed) menu.append(subs); else menu.append(modes, subs);
  subs.classList.toggle('mode-subs-only', fixed);
  const offered = fixed ? [{ mode, submodes: /** @type {string[]} */ (submodes) }] : offeredModes(mode, submode); // the Nordic profile (and the line's own setting)

  /** @param {string} m */
  const showSubs = (m) => {
    for (const el of modes.querySelectorAll('.mode-item')) el.classList.toggle('active', /** @type {HTMLElement} */ (el).dataset.mode === m);
    subs.innerHTML = '';
    const entry = offered.find((x) => x.mode === m);
    for (const s of ['', ...(entry?.submodes ?? [])]) {
      const row = document.createElement('div');
      row.className = `mode-sub${m === mode && s === submode ? ' current' : ''}`;
      row.dataset.sub = s;
      row.innerHTML = `${modeIconSvg(m, s)} `;
      row.append(s ? submodeLabel(s, lang) : (noneLabel ?? t('submodeNone')));
      row.addEventListener('click', () => { close(); onPick(m, s); });
      subs.appendChild(row);
    }
  };
  for (const { mode: m } of offered.filter((x) => x.mode !== 'other')) {
    const row = document.createElement('div');
    row.className = 'mode-item';
    row.dataset.mode = m;
    row.innerHTML = `${modeIconSvg(m)} `;
    row.append(modeLabel(m, lang));
    row.addEventListener('mouseenter', () => showSubs(m));
    row.addEventListener('click', () => showSubs(m));
    modes.appendChild(row);
  }

  // Escape closes the menu only: inside a dialog, the browser would close that too unless the key is cancelled
  const onKey = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close(); } };
  const onDown = (/** @type {MouseEvent} */ e) => { if (!menu.contains(/** @type {Node} */ (e.target)) && e.target !== anchor) close(); };
  // A menu in a dialog goes with it: the keyboard can close the dialog without a click outside the menu
  const dialog = anchor.closest('dialog');
  function close() {
    menu.remove();
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('mousedown', onDown, true);
    dialog?.removeEventListener('close', close);
    closeOpen = null;
  }
  dialog?.addEventListener('close', close);
  closeOpen = close;
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('mousedown', onDown, true);
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${r.left}px`;
  menu.style.top = `${r.bottom + 4}px`;
  // In a modal dialog the menu must be inside it: what sits outside is behind it and cannot be clicked
  (anchor.closest('dialog') ?? document.body).appendChild(menu);
  if (mode) showSubs(mode);
}

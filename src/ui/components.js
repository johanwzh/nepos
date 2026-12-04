// The component inventory (2.8 part J), starting with the unsaved dot. Spec §10.
import { t } from '../i18n/strings.js';
import { inkOn } from '../core/colour.js';
import { modeIconSvg } from './mode-icons.js';
import { BRANDING_ICON, ORG_ICON, CAL_GLYPH } from './kind-icons.js';
import { lineRowsInOrder } from './project-items.js';

/** The one sign of unsaved content: a solid dot in Nepos blue, put right after the name (CSS: .n-unsaved). */
export function unsavedDot() {
  const tip = t('unsavedTip').replace(/"/g, '&quot;');
  return `<span class="n-unsaved" title="${tip}"></span>`;
}

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A name with the dot right after it when unsaved (HTML). @param {string} name @param {boolean} unsaved */
export function nameWithDot(name, unsaved) {
  return `${esc(name)}${unsaved ? unsavedDot() : ''}`;
}

/** "Unsaved changes" with the dot in front (HTML): the footers and the status strip. */
export function unsavedState() {
  return `${unsavedDot()}${esc(t('unsaved'))}`;
}

// ─── Item chips (2.8.1, spec §10) ───────────────────────────────────────────
// How a thing looks wherever it appears outside its own editor: the shape and the icon say what kind it is, the colour
// and the text say which one. Two sizes: 'sm' (timetable cells) and 'md'. A click opens the item in the Editor, except
// where the chip is a value inside something being edited (link: false).

/**
 * @typedef {'line' | 'calendar' | 'vehicle' | 'label' | 'network' | 'branding' | 'org'} ChipKind
 * @typedef {{ id?: string, name?: string, label?: string, code?: string, shortCode?: string, colour?: string,
 *             mode?: string, submode?: string, bad?: boolean, title?: string }} ChipItem
 *   line: id = file code, label = the public code (or the navigator's label), name, mode; calendar: id, name;
 *   vehicle: name, shortCode, colour; label: name, colour; network: id, code, colour, bad; branding / org: id, name
 *   (a resource's id as the Lists use it: 'b:…', 'o:…'). Only `id` is needed to open the item.
 */

/** Kinds drawn in the item's own colour, with readable text on it. */
const COLOURED = new Set(['vehicle', 'label', 'network']);

/**
 * The chip as HTML (for cells built as strings). Wire clicks with `data-ic` / `data-id`, or use itemChip().
 * @param {ChipKind} kind @param {ChipItem} item @param {{ size?: 'sm' | 'md', removable?: boolean, link?: boolean }} [opts]
 */
export function itemChipHtml(kind, item, { size = 'md', removable = false, link = true } = {}) {
  const tag = link ? 'button type="button"' : 'span';
  const colour = COLOURED.has(kind) && /^#[0-9a-f]{6}$/i.test(item.colour ?? '') ? /** @type {string} */ (item.colour) : COLOURED.has(kind) ? '#888888' : '';
  const style = colour ? ` style="background:${colour};color:${inkOn(colour)}"` : '';
  const name = item.name || item.label || item.code || '';
  let inner = '';
  if (kind === 'line') {
    const label = item.label || name;
    inner = `<span class="ic-icon">${modeIconSvg(item.mode ?? '', item.submode ?? '')}</span><span class="ic-t">${esc(label)}</span>${item.name && item.name !== label ? `<span class="ic-sub">${esc(item.name)}</span>` : ''}`;
  } else if (kind === 'calendar') inner = `<span class="ic-icon">${CAL_GLYPH}</span><span class="ic-t">${esc(name)}</span>`;
  else if (kind === 'vehicle') inner = `<span class="ic-t">${esc(item.shortCode || name)}</span>`;
  else if (kind === 'label') inner = `<span class="ic-t">${esc(name)}</span>`;
  else if (kind === 'network') inner = `<span class="ic-t">${item.bad ? '⚠ ' : ''}${esc(item.code || name)}</span>`;
  else if (kind === 'branding') inner = `<span class="ic-icon">${BRANDING_ICON}</span><span class="ic-t">${esc(name)}</span>`;
  else inner = `<span class="ic-icon">${ORG_ICON}</span><span class="ic-t">${esc(name)}</span>`;
  const x = removable ? `<span class="ic-x" role="button" title="${esc(t('removeCalendar'))}">×</span>` : '';
  return `<${tag} class="ic ic-${kind} ic-${size}${item.bad ? ' ic-bad' : ''}" data-ic="${kind}" data-id="${esc(item.id ?? '')}" title="${esc(item.title || name)}"${style}>${inner}${x}</${link ? 'button' : 'span'}>`;
}

/**
 * The chip as an element. link: a click opens the item in the Editor; removable: a × that calls onRemove.
 * @param {ChipKind} kind @param {ChipItem} item @param {{ size?: 'sm' | 'md', removable?: boolean, link?: boolean, onRemove?: () => void }} [opts]
 */
export function itemChip(kind, item, opts = {}) {
  const box = document.createElement('div');
  box.innerHTML = itemChipHtml(kind, item, opts);
  const chip = /** @type {HTMLElement} */ (box.firstElementChild);
  if (opts.link !== false && item.id != null) chip.addEventListener('click', (e) => {
    if (/** @type {HTMLElement} */ (e.target).closest('.ic-x')) return;
    void openChip(kind, item.id ?? '');
  });
  chip.querySelector('.ic-x')?.addEventListener('click', (e) => { e.stopPropagation(); opts.onRemove?.(); });
  return chip;
}

/** Open the item a chip stands for in the Editor. @param {string} kind @param {string} id */
export async function openChip(kind, id) {
  const { openItem } = await import('./project-items.js');
  openItem(/** @type {any} */ ({ kind, id }));
}

/**
 * "Used by" (2.8.1): a heading with the count, then one line chip per row, stacked, in the navigator's line order.
 * @param {string[]} codes the lines' file codes @param {{ title?: string }} [opts] a heading of its own (the network page)
 */
export function usedByList(codes, { title } = {}) {
  const set = new Set(codes);
  const lines = lineRowsInOrder().filter((r) => set.has(r.code));
  const box = document.createElement('div');
  box.className = 'used-by';
  const h = document.createElement('div');
  h.className = 're-note used-by-h';
  h.textContent = title ?? t('usedByTitle', lines.length);
  box.appendChild(h);
  if (!lines.length) {
    const none = document.createElement('p');
    none.className = 'n2-hint';
    none.textContent = t('usedByNone');
    box.appendChild(none);
  }
  for (const r of lines) {
    const row = document.createElement('div');
    row.className = 'used-by-row';
    row.appendChild(itemChip('line', { id: r.code, label: r.label, name: r.name, mode: r.mode, submode: r.submode }));
    box.appendChild(row);
  }
  return box;
}

/**
 * The colour field (2.8.1): the item's own chip as a preview (it shows the label as it will look, with readable text),
 * a click opens the colour picker behind it, and the ready colours follow as swatches.
 * @param {{ kind: 'vehicle' | 'label' | 'network', id: string, colour: string, item: (colour: string) => ChipItem, swatches: readonly string[], onChange: (colour: string) => void }} o
 * @returns {{ el: HTMLElement, input: HTMLInputElement, refresh: () => void }}
 */
export function colourField({ kind, id, colour, item, swatches, onChange }) {
  const el = document.createElement('span');
  el.className = 're-colours';
  const input = document.createElement('input');
  input.type = 'color';
  input.id = id;
  input.className = 're-colour';
  input.value = colour;
  const wrap = document.createElement('label');
  wrap.className = 'colour-preview';
  const refresh = () => {
    wrap.querySelector('.ic')?.remove();
    const box = document.createElement('div');
    box.innerHTML = itemChipHtml(kind, item(input.value), { link: false });
    wrap.prepend(/** @type {Node} */ (box.firstElementChild));
  };
  const set = (/** @type {string} */ c) => { input.value = c; refresh(); onChange(c); };
  input.addEventListener('input', () => set(input.value));
  wrap.appendChild(input);
  el.appendChild(wrap);
  for (const c of swatches) {
    const sw = document.createElement('button');
    sw.className = 're-swatch';
    sw.style.background = c;
    sw.title = c;
    sw.addEventListener('click', (e) => { e.preventDefault(); set(c); });
    el.appendChild(sw);
  }
  refresh();
  return { el, input, refresh };
}

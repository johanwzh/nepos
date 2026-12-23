// The price matrix of a fare product on one table set (backlog 125, design §4), shared by the fare's page and the editor's fares
// view. Cell (row R, column C) is the price from C to R: the lower triangle is the table's direction; with a square mate
// (the reversed inbound table) the upper triangle is the way back, optionally mirrored. The renderer does not own the
// prices: onPrice gets the change and returns the new product, which the cells then show.
import { cellOf, pairKey, derivedPrice, setPrice } from '../core/fares.js';
import { t } from '../i18n/strings.js';

/** @typedef {import('../core/fares.js').FareProduct} FareProduct */
/** @typedef {import('../core/fares.js').MatrixStop} MatrixStop */

/** @param {string} tag @param {string} cls @param {string} [text] */
const el = (tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };

/** A price as shown: whole when whole, else two decimals. @param {number} n */
const showPrice = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
/**
 * A price as people write it: "45", "45,5", "45 kr", "kr 45", "45,-", "1 200" (a space, also a no-break one), "1.200" (a point and three digits is
 * a thousand, user 2026-12-23), "1.200,50". An empty text is no price (clears it); anything else that is not a number is not a price.
 * @param {string} s @returns {{ ok: true, value: number | null } | { ok: false }}
 */
export function parsePrice(s) {
  let x = s.replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  if (x === '') return { ok: true, value: null };
  x = x.replace(/^(?:kr\.?|nok)\s*/i, '').replace(/\s*(?:kr\.?|nok|[,.]-|-)$/i, '').trim();
  if (/^\d{1,3}(?: \d{3})+(?:[,.]\d+)?$/.test(x)) x = x.replace(/ /g, '');
  else if (/^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/.test(x)) x = x.replace(/\./g, '');
  if (!/^\d+(?:[.,]\d+)?$/.test(x)) return { ok: false };
  return { ok: true, value: Number(x.replace(',', '.')) };
}

/**
 * @param {HTMLElement} host
 * @param {{ product: FareProduct, stops: MatrixStop[], mateStops?: MatrixStop[] | null, mirror?: boolean, editable?: boolean,
 *   peekPercent?: number | null, onPrice?: (from: string, to: string, value: number | null, mirrorPair: { from: string, to: string } | null) => FareProduct | void }} o
 */
export function renderMatrix(host, { product, stops, mateStops = null, mirror = true, editable = true, peekPercent = null, onPrice }) {
  host.innerHTML = '';
  let prod = product;
  const n = stops.length;
  const square = !!mateStops && mateStops.length === n;
  const table = /** @type {HTMLTableElement} */ (el('table', 'fm'));
  const head = table.createTHead().insertRow();
  head.appendChild(el('th', 'fm-corner'));
  stops.forEach((s) => head.appendChild(el('th', 'fm-col', s.name || s.stopId)));
  /** @type {{ input: HTMLInputElement | null, td: HTMLElement, from: string, to: string, kind: string, mirrorOf: { from: string, to: string } | null, mirrorPair: { from: string, to: string } | null }[]} */
  const cells = [];
  /** @type {(HTMLInputElement | null)[][]} */
  const grid = [];
  const body = table.createTBody();
  for (let r = 0; r < n; r++) {
    const tr = body.insertRow();
    tr.appendChild(el('th', 'fm-row', stops[r].name || stops[r].stopId));
    grid[r] = [];
    for (let c = 0; c < n; c++) {
      const td = /** @type {HTMLElement} */ (tr.insertCell());
      let { kind, from, to } = cellOf(stops, r, c);
      /** @type {{ from: string, to: string } | null} */ let mirrorPair = null, mirrorOf = null;
      if (kind === 'upper') {
        if (!square || !mateStops) { td.className = 'fm-off'; grid[r][c] = null; continue; }
        from = mateStops[n - 1 - c].stopId; to = mateStops[n - 1 - r].stopId;
        if (mirror) mirrorOf = { from: stops[r].stopId, to: stops[c].stopId }; // shows the lower cell's price (r<c: from r to c)
      } else if (kind === 'lower' && square && mateStops && mirror) mirrorPair = { from: mateStops[n - 1 - r].stopId, to: mateStops[n - 1 - c].stopId };
      if (kind === 'diag') { td.className = 'fm-diag'; grid[r][c] = null; continue; }
      if (kind === 'same') { td.className = c > r && !square ? 'fm-off' : 'fm-diag'; td.textContent = c > r && !square ? '' : '×'; grid[r][c] = null; continue; }
      const ro = !editable || mirrorOf != null || peekPercent != null;
      const input = /** @type {HTMLInputElement} */ (el('input', 'fm-in'));
      input.inputMode = 'decimal'; input.autocomplete = 'off'; input.readOnly = ro;
      input.dataset.r = String(r); input.dataset.c = String(c);
      if (mirrorOf) td.classList.add('fm-mirror');
      if (peekPercent != null) td.classList.add('fm-peek');
      td.appendChild(input);
      grid[r][c] = input;
      cells.push({ input, td, from, to, kind, mirrorOf, mirrorPair });
    }
  }

  /** The price now in a cell. @param {typeof cells[number]} cell */
  const priceOf = (cell) => prod.prices[cell.mirrorOf ? pairKey(cell.mirrorOf.from, cell.mirrorOf.to) : pairKey(cell.from, cell.to)];

  /** Show the prices of `prod` in the cells. */
  const paint = () => {
    for (const cell of cells) {
      const v = priceOf(cell);
      const shown = v == null ? '' : peekPercent != null ? String(derivedPrice(v, peekPercent)) : showPrice(v);
      if (cell.input && document.activeElement !== cell.input) cell.input.value = shown;
      cell.td.classList.toggle('fm-missing', v == null && peekPercent == null);
    }
  };

  /** A typed text that is a price goes in; one that is not leaves the old price, shows it, and marks the cell. @param {typeof cells[number]} cell @param {string} text */
  const enter = (cell, text) => {
    const input = cell.input;
    const r = parsePrice(text);
    if (input) { input.classList.toggle('fm-bad', !r.ok); input.title = r.ok ? '' : t('fareBadPrice'); }
    if (r.ok) { commit(cell, r.value); return; }
    const v = priceOf(cell);
    if (input) input.value = v == null ? '' : showPrice(v);
  };

  /** @param {{ from: string, to: string, mirrorPair: { from: string, to: string } | null }} cell @param {number | null} value */
  const commit = (cell, value) => {
    if (!onPrice) return;
    const next = onPrice(cell.from, cell.to, value, cell.mirrorPair);
    if (next) prod = next;
    paint();
  };

  /** @param {number} r @param {number} c @param {number} dr @param {number} dc */
  const move = (r, c, dr, dc) => {
    for (let rr = r + dr, cc = c + dc; rr >= 0 && rr < n && cc >= 0 && cc < n; rr += dr, cc += dc) {
      const target = grid[rr][cc];
      if (target && !target.readOnly) { target.focus(); target.select(); return; }
    }
  };

  for (const cell of cells) {
    const input = cell.input;
    if (!input || input.readOnly) continue;
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      const r = Number(input.dataset.r), c = Number(input.dataset.c);
      if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); move(r, c, 1, 0); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(r, c, -1, 0); }
      else if (e.key === 'ArrowLeft' && input.selectionStart === 0) { e.preventDefault(); move(r, c, 0, -1); }
      else if (e.key === 'ArrowRight' && input.selectionEnd === input.value.length) { e.preventDefault(); move(r, c, 0, 1); }
    });
    input.addEventListener('change', () => { enter(cell, input.value); });
    input.addEventListener('input', () => { input.classList.remove('fm-bad'); input.title = ''; });
    input.addEventListener('blur', paint);
    input.addEventListener('paste', (e) => {
      const text = e.clipboardData?.getData('text') ?? '';
      if (!/[\t\n]/.test(text.trim())) return; // a single value pastes as usual
      e.preventDefault();
      const r0 = Number(input.dataset.r), c0 = Number(input.dataset.c);
      text.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((line, i) => line.split('\t').forEach((v, j) => {
        const target = grid[r0 + i]?.[c0 + j];
        const hit = target && !target.readOnly ? cells.find((x) => x.input === target) : null;
        if (hit) enter(hit, v);
      }));
    });
  }
  paint();
  host.appendChild(table);
}

/** Put one price into every pair that has none (a flat fare in one go). @param {FareProduct} product @param {{ from: string, to: string }[]} pairs @param {number} value */
export function fillEmpty(product, pairs, value) {
  let p = product;
  for (const { from, to } of pairs) if (p.prices[pairKey(from, to)] == null) p = setPrice(p, from, to, value);
  return p;
}

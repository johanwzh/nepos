// The zone part of a fare product on the Fares page: where the zones come from (Entur's stop register), which authority and
// zones the product uses, the price per number of zones, and the table sets it is shown on. Replaces the matrices.
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { quayInfo } from './quays.js';
import { refreshFareZones } from './fare-zones.js';
import { derivedPrice } from '../core/fares.js';
import { currentFares } from './fare-drafts.js';
import { parsePrice } from './fare-matrix.js';

/** @typedef {import('../core/fares.js').FareProduct} FareProduct */

/** @param {string} tag @param {string} cls @param {string} [text] */
const el = (tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };

/** "AKT:Authority:AKT_ID" as "AKT · AKT_ID". @param {string} ref */
export const authorityLabel = (ref) => { const p = ref.split(':'); return p.length >= 3 ? `${p[0]} · ${p.slice(2).join(':')}` : ref; };

/** The authority a new zone product starts with: the one whose zones hold most of the project's quays, else the first. @returns {string} */
export function defaultAuthority() {
  const zones = app.fareZones?.zones ?? [];
  const authorityOf = new Map(zones.map((z) => [z.id, z.authority]));
  /** @type {Map<string, number>} */
  const count = new Map();
  for (const info of quayInfo.values()) for (const z of info?.fareZoneIds ?? []) {
    const a = authorityOf.get(z);
    if (a) count.set(a, (count.get(a) ?? 0) + 1);
  }
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return best ?? zones.find((z) => z.authority)?.authority ?? '';
}

/**
 * @param {HTMLElement} host emptied and filled
 * @param {FareProduct} p
 * @param {{ edit: (fn: (p: FareProduct) => FareProduct, redraw?: boolean) => void, tables: { lineName: string, set: any }[], peekPercent: number | null }} o
 */
export function renderZoneSection(host, p, { edit, tables, peekPercent }) {
  host.innerHTML = '';
  const zones = app.fareZones?.zones ?? [];
  const lang = app.settings.lang === 'en' ? 'en-GB' : 'nb-NO';

  // 1. Where the zones come from
  const status = el('div', 'fr-zone-status');
  const text = app.fareZonesStatus === 'loading' ? t('fareZonesLoading') : app.fareZonesStatus === 'failed' && !app.fareZones ? t('fareZonesFailed')
    : app.fareZones ? t('fareZonesFetched', new Date(app.fareZones.fetchedAt).toLocaleDateString(lang)) : '';
  status.appendChild(el('span', app.fareZonesStatus === 'failed' ? 'fr-hint-text bad' : 'fr-hint-text', text));
  if (app.fareZonesStatus === 'failed' && app.fareZones) status.appendChild(el('span', 'fr-hint-text bad', ` ${t('fareZonesFailed')}`));
  const refresh = el('button', 'pop-btn fr-zone-refresh', t('fareZonesRefresh'));
  refresh.addEventListener('click', () => { void refreshFareZones(); });
  status.appendChild(refresh);
  host.appendChild(status);

  // 2. The authority: one per product
  const authorities = [...new Set(zones.map((z) => z.authority).filter(Boolean))].sort();
  const authority = p.zoneAuthority || defaultAuthority();
  if (authority && !authorities.includes(authority)) authorities.push(authority);
  const row = el('div', 'fr-row');
  row.appendChild(el('span', 'fr-label', t('fareZoneAuthority')));
  const sel = /** @type {HTMLSelectElement} */ (el('select', 'fr-zone-authority'));
  for (const a of authorities) sel.appendChild(Object.assign(document.createElement('option'), { value: a, textContent: authorityLabel(a) }));
  sel.value = authority;
  sel.addEventListener('change', () => {
    if ((p.zones ?? []).length && !confirm(t('fareZonesAuthorityChange'))) { sel.value = authority; return; }
    edit((q) => ({ ...q, zoneAuthority: sel.value, zones: [] }));
  });
  const cell = el('span', 'fr-cell');
  cell.appendChild(sel);
  row.appendChild(cell);
  host.appendChild(row);

  // 3. The zones of that authority
  const mine = zones.filter((z) => z.authority === authority).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  const picked = new Set((p.zones ?? []).map((z) => z.id));
  host.appendChild(el('div', 'fr-sub', `${t('fareZonesLabel')} · ${(p.zones ?? []).length}/${mine.length}`));
  const list = el('div', 'fr-zone-list');
  /** @param {{ id: string, name: string }[]} next */
  const setZones = (next) => edit((q) => ({ ...q, zoneAuthority: authority, zones: next }));
  const all = el('label', 'fr-check fr-zone-all');
  const allBox = /** @type {HTMLInputElement} */ (el('input', ''));
  allBox.type = 'checkbox'; allBox.checked = mine.length > 0 && mine.every((z) => picked.has(z.id));
  allBox.addEventListener('change', () => setZones(allBox.checked ? mine.map((z) => ({ id: z.id, name: z.name })) : []));
  all.append(allBox, document.createTextNode(` ${t('fareZonesAll')}`));
  list.appendChild(all);
  for (const z of mine) {
    const lab = el('label', 'fr-check');
    const cb = /** @type {HTMLInputElement} */ (el('input', ''));
    cb.type = 'checkbox'; cb.checked = picked.has(z.id); cb.value = z.id;
    cb.addEventListener('change', () => setZones(mine.filter((m) => (m.id === z.id ? cb.checked : picked.has(m.id))).map((m) => ({ id: m.id, name: m.name }))));
    lab.append(cb, document.createTextNode(` ${z.name || z.id}`));
    list.appendChild(lab);
  }
  // Zones kept on the product that the register no longer lists
  for (const z of p.zones ?? []) if (!mine.some((m) => m.id === z.id)) {
    const lab = el('label', 'fr-check n2-missing');
    const cb = /** @type {HTMLInputElement} */ (el('input', ''));
    cb.type = 'checkbox'; cb.checked = true;
    cb.addEventListener('change', () => setZones((p.zones ?? []).filter((x) => x.id !== z.id)));
    lab.append(cb, document.createTextNode(` ⚠ ${z.name || z.id}`));
    list.appendChild(lab);
  }
  host.appendChild(list);

  // 4. The price per number of zones: a small table, the base category's price per step (the discounted price in the same cells while an eye is held)
  const steps = p.zoneSteps ?? [];
  const f = currentFares();
  host.appendChild(el('div', 'fr-sub', t('fareZonePrices')));
  const table = el('table', 'fr-zone-steps');
  const head = el('tr', 'fr-zone-head');
  head.append(el('th', '', t('fareZonesLabel')), el('th', '', f.categories.find((c) => c.id === p.baseCategoryId)?.name || t('fareBaseLabel')));
  head.appendChild(el('th', '', ''));
  table.appendChild(head);
  steps.forEach((price, i) => {
    const n = i + 1, last = i === steps.length - 1;
    const tr = el('tr', 'fr-zone-step');
    tr.appendChild(el('td', 'fr-zone-name', last && steps.length > 1 ? t('fareZoneStepPlus', n) : t('fareZoneStep', n)));
    const td = el('td', '');
    const input = /** @type {HTMLInputElement} */ (el('input', `fr-step-price${price == null ? ' fm-missing' : ''}`));
    input.setAttribute('inputmode', 'decimal');
    input.dataset.step = String(n);
    // While an eye is held, the discounted price shows in place of the base price (read-only), as in the matrix
    input.value = price == null ? '' : String(peekPercent == null ? price : derivedPrice(price, peekPercent));
    if (peekPercent != null) { input.readOnly = true; input.classList.add('fm-peek'); }
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('input', () => {
      const r = parsePrice(input.value); // the same reading as the matrix: "1.200" = 1200, "45 kr" = 45
      input.classList.toggle('fm-bad', !r.ok);
      input.title = r.ok ? '' : t('fareBadPrice');
      if (!r.ok) return; // not a price: the step keeps the price it had
      const value = r.value == null ? null : Math.round(r.value * 100) / 100;
      input.classList.toggle('fm-missing', value == null);
      edit((q) => ({ ...q, zoneSteps: (q.zoneSteps ?? []).map((x, k) => (k === i ? value : x)) }), false);
    });
    td.appendChild(input);
    tr.appendChild(td);
    const rt = el('td', 'fr-zone-x');
    if (last) {
      const rm = el('button', 'cal-chip-x fr-rm', '×');
      rm.title = t('fareRemoveRow');
      rm.addEventListener('click', () => edit((q) => ({ ...q, zoneSteps: (q.zoneSteps ?? []).slice(0, -1) })));
      rt.appendChild(rm);
    }
    tr.appendChild(rt);
    table.appendChild(tr);
  });
  host.appendChild(table);
  const add = el('button', 'pop-btn fr-zone-add', `+ ${t('fareZoneAddStep')}`);
  add.addEventListener('click', () => edit((q) => ({ ...q, zoneSteps: [...(q.zoneSteps ?? []), null] })));
  host.appendChild(add);

  // 5. Where it is shown in the timetable (the ticket itself is valid in its zones on every trip)
  host.appendChild(el('div', 'fr-sub', t('fareZoneShownIn')));
  host.appendChild(el('p', 'fr-note', t('fareZoneApplyHint')));
  if (tables.length) {
    const ul = el('ul', 'fr-zone-applied');
    for (const l of tables) ul.appendChild(el('li', '', `${l.lineName} · ${l.set.name || t('tableSetUnnamed')}`));
    host.appendChild(ul);
  }
}

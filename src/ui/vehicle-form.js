// The vehicle editor's body in the Resources group (the Editor, backlog 108 + 123, design 2026-11-09 §3): the data source, the vehicle's
// own fields, a train's elements, a compound train's trains. resources-page.js hands over what it owns (the drafts,
// the row helper, the redraw), so this file only builds the fields.
import { t, getLang } from '../i18n/strings.js';
import { NORDIC_MODES } from '../core/modes.js';
import { modeLabel } from '../i18n/modes.js';
import { newElement } from '../project/vehicles-store.js';
import {
  FUEL_TYPES, SHORT_CODE_MAX, TRAIN_MODES, ROAD_MODES, ELEMENTS_MAX, COMPOUND_MAX, PEN_ELEMENT_PREFIX,
  registryPrefix, isTrainNow, vehicleProblems, elementProblems, trainTotals, vehicleExportId,
} from '../core/vehicles.js';

/**
 * @typedef {{ main: HTMLElement, id: string, cur: () => any, valid: () => boolean, drafts: () => Map<string, any>,
 *   touched: (main: HTMLElement, valid: boolean) => void, row: (main: HTMLElement, label: string, field: HTMLElement) => void,
 *   el: (tag: string, cls: string, text?: string) => HTMLElement, redraw: () => void, colourRow: () => void,
 *   codespace: string, vehicles: any[] }} Ctx
 */

/** A typed number: empty is none, a comma is a decimal point; anything else stays as typed so the check can refuse it. @param {string} text */
export const typedNumber = (text) => { const x = text.trim().replace(',', '.'); return x === '' ? null : Number(x); };
/** What is typed after a register prefix. @param {string} ref */
const typedRef = (ref) => String(ref ?? '').replace(/^(CVT|NMR):(Train|VehicleType):/, '');

/** @param {Ctx} c @param {string} key @param {any} value */
const setField = (c, key, value) => { c.drafts().set(c.id, { ...c.cur(), [key]: value }); };

/** A switch (a checkbox drawn as one). @param {Ctx} c @param {string} domId @param {boolean} checked @param {(on: boolean) => void} onChange */
function makeSwitch(c, domId, checked, onChange) {
  const sw = /** @type {HTMLInputElement} */ (c.el('input', 're-switch'));
  sw.type = 'checkbox';
  sw.id = domId;
  sw.checked = checked;
  sw.addEventListener('change', () => onChange(sw.checked));
  return sw;
}

/** The data source: own data, CVT or NMR. @param {Ctx} c */
export function sourceField(c) {
  const cur = c.cur();
  const box = c.el('span', 're-radios');
  for (const [value, label] of /** @type {[string, string][]} */ ([['project', 'vehSourceProject'], ['cvt', 'vehSourceCvt'], ['nmr', 'vehSourceNmr']])) {
    const lab = c.el('label', 're-radio');
    const r = /** @type {HTMLInputElement} */ (c.el('input', ''));
    r.type = 'radio'; r.name = 're-source'; r.value = value; r.id = `re-source-${value}`; r.checked = cur.source === value;
    r.addEventListener('change', () => {
      if (!r.checked) return;
      const d = { ...c.cur(), source: value };
      const typed = typedRef(d.vehicleTypeRef);
      if (value !== 'project' && typed) d.vehicleTypeRef = registryPrefix(value, isTrainNow(d)) + typed;
      c.drafts().set(c.id, d);
      c.redraw();
    });
    lab.append(r, document.createTextNode(' ' + t(label)));
    box.appendChild(lab);
  }
  c.row(c.main, t('vehSource'), box);
}

/** The reference into a register: the fixed prefix, then what is typed. @param {Ctx} c */
function registryRefField(c) {
  const input = /** @type {HTMLInputElement} */ (c.el('input', 're-alias'));
  input.id = 're-vehicleTypeRef';
  const prefix = registryPrefix(c.cur().source, isTrainNow(c.cur()));
  input.value = typedRef(c.cur().vehicleTypeRef);
  input.autocomplete = 'off';
  input.spellcheck = false;
  const check = () => input.classList.toggle('invalid', !!vehicleProblems(c.cur()).vehicleTypeRef);
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('input', () => {
    const typed = input.value.trim();
    setField(c, 'vehicleTypeRef', typed ? prefix + typed : '');
    check();
    c.touched(c.main, c.valid());
  });
  check();
  const field = c.el('span', 're-alias-field');
  field.append(c.el('span', 're-alias-prefix', prefix), input);
  c.row(c.main, t('vehRef'), field);
}

/** The fields of a vehicle or train that has its own data, after the mode row. @param {Ctx} c */
function ownFields(c) {
  const { main } = c;
  const train = isTrainNow(c.cur());
  const mark = () => {
    const p = vehicleProblems(c.cur());
    for (const k of ['shortCode', 'seats', 'standing', 'wheelchairPlaces', 'length', 'width', 'height', 'weight', 'boardingHeight', 'draught']) main.querySelector(`#re-${k}`)?.classList.toggle('invalid', !!p[k]);
    const total = main.querySelector('#re-total');
    if (total) total.textContent = String(totalCap(c.cur()));
  };
  /** @param {string} key @param {string} label @param {string} [note] */
  const num = (key, label, note = '') => {
    const input = /** @type {HTMLInputElement} */ (c.el('input', 're-in'));
    input.id = `re-${key}`;
    const v = c.cur()[key];
    input.value = v == null ? '' : String(v);
    input.autocomplete = 'off';
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('input', () => { setField(c, key, typedNumber(input.value)); mark(); c.touched(main, c.valid()); });
    if (note) { const box = c.el('span', 're-field'); box.append(input, c.el('span', 're-hint', note)); c.row(main, label, box); } else c.row(main, label, input);
  };
  /** @param {string} key @param {string} label */
  const flag = (key, label) => c.row(main, label, makeSwitch(c, `re-${key}`, !!c.cur()[key], (on) => { setField(c, key, on); c.touched(main, c.valid()); }));
  const fuel = /** @type {HTMLSelectElement} */ (c.el('select', 're-in'));
  fuel.id = 're-fuelType';
  for (const [value, shown] of [['', '—'], ...FUEL_TYPES.map((x) => [x, t(`fuel_${x}`)])]) { const o = document.createElement('option'); o.value = value; o.textContent = shown; fuel.appendChild(o); }
  fuel.value = c.cur().fuelType ?? '';
  fuel.addEventListener('change', () => { setField(c, 'fuelType', fuel.value); c.touched(main, c.valid()); });
  c.row(main, t('vehFuel'), fuel);
  const mode = c.cur().transportMode;
  if (!train && ROAD_MODES.includes(mode)) {
    const eu = /** @type {HTMLInputElement} */ (c.el('input', 're-in'));
    eu.id = 're-euroClass'; eu.value = c.cur().euroClass ?? ''; eu.autocomplete = 'off';
    eu.addEventListener('keydown', (e) => e.stopPropagation());
    eu.addEventListener('input', () => { setField(c, 'euroClass', eu.value); c.touched(main, c.valid()); });
    c.row(main, t('vehEuroClass'), eu);
  }
  flag('lowFloor', t('vehLowFloor'));
  flag('hasLiftOrRamp', t('vehLiftOrRamp'));
  num('boardingHeight', t('vehBoardingHeight'));
  if (!train) {
    num('seats', t('vehSeating'));
    num('standing', t('vehStanding'));
    num('wheelchairPlaces', t('vehWheelchair'));
    c.row(main, t('vehTotal'), Object.assign(c.el('span', 're-static', String(totalCap(c.cur()))), { id: 're-total' }));
    flag('toilet', t('vehToilet'));
    flag('bistro', t('vehBistro'));
    num('length', t('vehLength'));
  }
  num('width', t('vehWidth'));
  num('height', t('vehHeight'));
  if (!train && mode === 'water') num('draught', t('vehDraught'), t('vehDraughtHint'));
  num('weight', t('vehWeight'), t('vehWeightHint'));
  mark();
}

/** @param {any} v */
const totalCap = (v) => (Number(v.seats) || 0) + (Number(v.standing) || 0);

/**
 * The vehicle form after the name: short code, colour, mode (and Is train), then what the source and kind need.
 * @param {Ctx} c
 */
export function vehicleBody(c) {
  const { main } = c;
  const input = /** @type {HTMLInputElement} */ (c.el('input', 're-in'));
  input.id = 're-shortCode'; input.value = c.cur().shortCode ?? ''; input.autocomplete = 'off'; input.maxLength = SHORT_CODE_MAX + 4;
  input.addEventListener('keydown', (e) => e.stopPropagation());
  input.addEventListener('input', () => { setField(c, 'shortCode', input.value.trim()); input.classList.toggle('invalid', !!vehicleProblems(c.cur()).shortCode); c.touched(main, c.valid()); });
  input.classList.toggle('invalid', !!vehicleProblems(c.cur()).shortCode);
  const box = c.el('span', 're-field');
  box.append(input, c.el('span', 're-hint', t('vehShortCodeNote')));
  c.row(main, t('vehShortCode'), box);
  c.colourRow();
  if (c.cur().vehicleKind === 'compoundTrain') { compoundBody(c); return; }

  // Mode and Is train
  const sel = /** @type {HTMLSelectElement} */ (c.el('select', 're-in'));
  sel.id = 're-transportMode';
  for (const [value, shown] of [['', t('vehModeNone')], ...NORDIC_MODES.map((m) => [m.mode, modeLabel(m.mode, getLang())])]) { const o = document.createElement('option'); o.value = value; o.textContent = shown; sel.appendChild(o); }
  sel.value = c.cur().transportMode ?? '';
  sel.addEventListener('change', () => { setField(c, 'transportMode', sel.value); c.redraw(); });
  const modeBox = c.el('span', 're-field');
  modeBox.appendChild(sel);
  if (TRAIN_MODES.includes(c.cur().transportMode)) {
    const lab = c.el('label', 're-inline');
    lab.append(makeSwitch(c, 're-isTrain', c.cur().isTrain === true, (on) => {
      const d = { ...c.cur(), isTrain: on };
      const typed = typedRef(d.vehicleTypeRef);
      if (d.source !== 'project' && typed) d.vehicleTypeRef = registryPrefix(d.source, isTrainNow(d)) + typed;
      c.drafts().set(c.id, d);
      c.redraw();
    }), document.createTextNode(' ' + t('vehIsTrain')));
    modeBox.appendChild(lab);
  }
  c.row(main, t('vehMode'), modeBox);

  if (c.cur().source !== 'project') {
    registryRefField(c);
    main.appendChild(c.el('div', 're-note', t('vehRegistryNote')));
    return;
  }
  ownFields(c);
  if (isTrainNow(c.cur())) trainElementsField(c);
}

/** The ID row: what the export will call it. @param {Ctx} c @param {string} label */
export function idRow(c, label) {
  const v = c.cur();
  const shown = v.source !== 'project' && v.vehicleKind !== 'compoundTrain' ? '' : v.vehicleTypeId ? vehicleExportId(v, c.codespace) : t('vehTypeIdOnSave');
  if (shown) c.row(c.main, label, c.el('span', 're-static', shown));
}

/** The grid of a train's elements, one column per element. @param {Ctx} c */
function trainElementsField(c) {
  const { main } = c;
  main.appendChild(c.el('div', 're-sub', t('vehElements')));
  const count = /** @type {HTMLInputElement} */ (c.el('input', 're-in'));
  count.id = 're-elCount'; count.type = 'number'; count.min = '1'; count.max = String(ELEMENTS_MAX); count.value = String(c.cur().elements.length);
  count.addEventListener('keydown', (e) => e.stopPropagation());
  count.addEventListener('change', () => {
    const n = Math.max(1, Math.min(ELEMENTS_MAX, Math.floor(Number(count.value)) || 1));
    const els = [...c.cur().elements];
    while (els.length < n) els.push(newElement(els.length + 1));
    setField(c, 'elements', els.slice(0, n));
    c.redraw();
  });
  c.row(main, t('vehElCount'), count);

  const els = /** @type {any[]} */ (c.cur().elements);
  const grid = c.el('div', 're-train');
  grid.style.gridTemplateColumns = `max-content repeat(${els.length}, 76px)`;
  main.appendChild(grid);
  const totals = c.el('div', 're-note');
  main.appendChild(totals);
  const refreshTotals = () => {
    const tt = trainTotals(c.cur());
    const parts = [];
    if (tt.length != null) parts.push(t('vehTotalLength', tt.length));
    if (tt.allOwn && tt.total != null) parts.push(t('vehTotals', tt.seats ?? 0, tt.standing ?? 0, tt.wheelchairPlaces ?? 0));
    totals.textContent = parts.join(' · ');
    els.forEach((_, i) => {
      const cu = c.cur().elements[i];
      const p = elementProblems(cu);
      for (const k of ['seats', 'standing', 'wheelchairPlaces', 'length', 'carNumber']) grid.querySelector(`#re-el-${i}-${k}`)?.classList.toggle('invalid', !!p[k]);
      grid.querySelector(`#re-el-${i}-penRef`)?.classList.toggle('invalid', !!p.penRef);
    });
  };
  /** @param {number} i @param {any} patch */
  const setEl = (i, patch) => setField(c, 'elements', c.cur().elements.map((/** @type {any} */ e, /** @type {number} */ j) => (j === i ? { ...e, ...patch } : e)));
  /** @param {string} label */
  const cell = (label) => grid.appendChild(c.el('div', 're-train-label', label));
  /** A text input in a cell. @param {number} i @param {string} key @param {(text: string) => any} parse @param {boolean} [disabled] */
  const field = (i, key, parse, disabled = false) => {
    const input = /** @type {HTMLInputElement} */ (c.el('input', 're-in'));
    input.id = `re-el-${i}-${key}`; input.autocomplete = 'off';
    const v = c.cur().elements[i][key];
    input.value = disabled || v == null ? '' : String(v);
    input.disabled = disabled;
    input.addEventListener('keydown', (e) => e.stopPropagation());
    input.addEventListener('input', () => { setEl(i, { [key]: parse(input.value) }); refreshTotals(); c.touched(main, c.valid()); });
    return input;
  };
  const rows = /** @type {[string, string][]} */ ([['car', t('vehElCarNumber')], ['data', t('vehElData')], ['passengers', t('vehElPassengers')], ['toilet', t('vehToilet')], ['bistro', t('vehBistro')],
    ['seats', t('vehSeating')], ['standing', t('vehStanding')], ['wheelchairPlaces', t('vehWheelchair')], ['length', t('vehLength')], ['orientation', t('vehElOrientation')]]);
  for (const [key, label] of rows) {
    cell(label);
    els.forEach((_, i) => {
      const e = c.cur().elements[i];
      const pen = e.source === 'pen';
      /** @type {HTMLElement} */
      let node;
      if (key === 'car') {
        node = c.el('div', 're-car');
        node.appendChild(field(i, 'carNumber', (x) => x.trim()));
      } else if (key === 'data') {
        const s = /** @type {HTMLSelectElement} */ (c.el('select', 're-in'));
        s.id = `re-el-${i}-source`;
        for (const [value, shown] of [['own', t('vehElOwn')], ['pen', t('vehElPen')]]) { const o = document.createElement('option'); o.value = value; o.textContent = shown; s.appendChild(o); }
        s.value = e.source;
        s.addEventListener('change', () => { setEl(i, { source: s.value }); c.redraw(); });
        node = s;
      } else if (key === 'orientation') {
        const b = /** @type {HTMLButtonElement} */ (c.el('button', 're-orient', e.orientation === 'backwards' ? '→' : '←'));
        b.type = 'button'; b.id = `re-el-${i}-orientation`;
        b.title = t(e.orientation === 'backwards' ? 'vehElBackwards' : 'vehElForwards');
        b.addEventListener('click', (ev) => { ev.preventDefault(); setEl(i, { orientation: e.orientation === 'backwards' ? 'forwards' : 'backwards' }); c.redraw(); });
        node = b;
      } else if (pen) {
        if (key === 'seats') {
          const x = field(i, 'penRef', (v) => { const typed = v.trim(); return typed ? PEN_ELEMENT_PREFIX + typed : ''; });
          x.value = e.penRef.startsWith(PEN_ELEMENT_PREFIX) ? e.penRef.slice(PEN_ELEMENT_PREFIX.length) : e.penRef;
          x.placeholder = PEN_ELEMENT_PREFIX; x.title = PEN_ELEMENT_PREFIX;
          node = x;
        } else node = c.el('div', '');
      } else if (key === 'passengers' || key === 'toilet' || key === 'bistro') {
        const off = key !== 'passengers' && !e.passengers;
        const sw = makeSwitch(c, `re-el-${i}-${key}`, key === 'passengers' ? e.passengers : e[key] && e.passengers, (on) => { setEl(i, { [key]: on }); if (key === 'passengers') c.redraw(); else c.touched(main, c.valid()); });
        sw.disabled = off;
        node = sw;
      } else {
        const off = key !== 'length' && !e.passengers;
        node = field(i, key, typedNumber, off);
      }
      grid.appendChild(node);
    });
  }
  refreshTotals();
}

/** A compound train: its trains side by side. @param {Ctx} c */
function compoundBody(c) {
  const { main } = c;
  const count = /** @type {HTMLInputElement} */ (c.el('input', 're-in'));
  count.id = 're-ctCount'; count.type = 'number'; count.min = '1'; count.max = String(COMPOUND_MAX); count.value = String(c.cur().trains.length);
  count.addEventListener('keydown', (e) => e.stopPropagation());
  count.addEventListener('change', () => {
    const n = Math.max(1, Math.min(COMPOUND_MAX, Math.floor(Number(count.value)) || 1));
    const trains = [...c.cur().trains];
    while (trains.length < n) trains.push({ vehicleId: '', reversed: false });
    setField(c, 'trains', trains.slice(0, n));
    c.redraw();
  });
  c.row(main, t('compoundCount'), count);
  const trains = /** @type {any[]} */ (c.cur().trains);
  const grid = c.el('div', 're-train');
  grid.style.gridTemplateColumns = `repeat(${trains.length}, 120px)`;
  main.appendChild(grid);
  const pickable = c.vehicles.filter((v) => isTrainNow(v) && v.id !== c.id.slice(2)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'nb'));
  /** @param {number} i @param {any} patch */
  const setTrain = (i, patch) => setField(c, 'trains', c.cur().trains.map((/** @type {any} */ x, /** @type {number} */ j) => (j === i ? { ...x, ...patch } : x)));
  trains.forEach((tr, i) => {
    const colBox = c.el('div', 're-car re-car-wide');
    const s = /** @type {HTMLSelectElement} */ (c.el('select', 're-in'));
    s.id = `re-ct-${i}-train`;
    const first = document.createElement('option'); first.value = ''; first.textContent = t('compoundPick'); s.appendChild(first);
    for (const v of pickable) { const o = document.createElement('option'); o.value = v.id; o.textContent = v.name; s.appendChild(o); }
    s.value = tr.vehicleId;
    s.addEventListener('change', () => { setTrain(i, { vehicleId: s.value }); c.touched(main, c.valid()); });
    colBox.appendChild(s);
    const b = /** @type {HTMLButtonElement} */ (c.el('button', 're-orient', tr.reversed ? '→' : '←'));
    b.type = 'button'; b.id = `re-ct-${i}-orient`;
    b.title = t(tr.reversed ? 'vehElBackwards' : 'vehElForwards');
    b.addEventListener('click', (ev) => { ev.preventDefault(); setTrain(i, { reversed: !tr.reversed }); c.redraw(); });
    const col = c.el('div', 're-ct-col');
    col.append(colBox, b);
    grid.appendChild(col);
  });
}

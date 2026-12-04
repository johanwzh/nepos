// The network as an editor in the Editor (2.8 step 6): the old dialog's fields as a form, the lines that carry the
// network, and a footer with Delete, Discard and Save. A network lives in its lines (#NTV), so saving it rewrites the
// lines that carry it as unsaved line edits; the lines are saved from the Lists or the Editor. The network never puts
// itself on a line: that is done from a line (a new network made from selected lines carries them in `applyTo`).
// Unapplied edits are drafts in app.networkDrafts (the unsaved dot).
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { notifyLinesChanged } from './shell.js';
import { showInEditor, redrawEditor, registerEditor } from './editor-host.js';
import { unsavedState } from './components.js';
import { lineRows } from './line-rows.js';
import { modeIconSvg } from './mode-icons.js';
import { selectRoute } from './route-editor.js';
import { allNetworks, authorityList, linesOfNetwork, saveNetwork, deleteNetwork } from './networks.js';
import { LABEL_COLOURS } from '../project/labels-store.js';

/** @typedef {import('../core/networks.js').Network & { applyTo?: string[], isNew?: boolean }} NetworkDraft */

/** @param {string} tag @param {string} cls @param {string} [text] */
const el = (tag, cls, text = '') => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };

/** A new network, as an unapplied draft shown in the Editor; `applyTo`: the lines it goes on when applied (those that fit). @param {string[]} [applyTo] */
export function newNetworkDraft(applyTo = []) {
  const auths = authorityList();
  const selAuth = [...new Set(lineRows().filter((r) => applyTo.includes(r.code)).map((r) => r.authorityId).filter(Boolean))];
  /** @type {NetworkDraft} */
  const d = { id: crypto.randomUUID(), name: '', code: '', colour: LABEL_COLOURS[allNetworks().size % LABEL_COLOURS.length],
    authorityId: selAuth.length === 1 ? selAuth[0] : auths[0]?.id ?? '', applyTo: [...applyTo], isNew: true };
  app.networkDrafts.set(d.id, d);
  showInEditor('network', d.id);
}

/** What the editor shows: the draft, else the network. @param {string} id @returns {NetworkDraft | null} */
const current = (id) => app.networkDrafts.get(id) ?? allNetworks().get(id) ?? null;

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The editor's content; false when the network is gone. @param {HTMLElement} host */
function renderNetworkEditor(host) {
  const id = app.networkSelected;
  const n = id ? current(id) : null;
  if (!id || !n) { app.networkSelected = null; return false; }
  const exists = allNetworks().has(id);
  const others = [...allNetworks().values(), ...app.groups];
  const wrap = el('div', 're-editor nt-editor');
  const main = el('div', 're-main');
  main.appendChild(el('div', 're-title', `${t('ntNetwork')} · ${n.name || n.code || t('tableSetUnnamed')}`));

  /** @type {Record<string, HTMLInputElement | HTMLSelectElement>} */
  const f = {};
  const row = (/** @type {string} */ label, /** @type {HTMLElement} */ field) => { const r = el('label', 're-row'); r.append(el('span', 're-label', label), field); main.appendChild(r); };
  const input = (/** @type {string} */ key, /** @type {string} */ value) => {
    const i = /** @type {HTMLInputElement} */ (el('input', 're-in'));
    i.id = `nt-${key}`; i.value = value; i.autocomplete = 'off';
    i.addEventListener('keydown', (e) => e.stopPropagation());
    f[key] = i;
    return i;
  };
  row(t('ntName'), input('name', n.name));
  row(t('ntCode'), input('code', n.code));
  const dup = el('div', 'nt-warn', t('ntDuplicate')); dup.id = 'nt-dup'; dup.hidden = true;
  main.appendChild(dup);
  const auths = authorityList();
  const sel = /** @type {HTMLSelectElement} */ (el('select', 're-in'));
  sel.id = 'nt-auth';
  sel.innerHTML = auths.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')
    + (n.authorityId && !auths.some((a) => a.id === n.authorityId) ? `<option value="${esc(n.authorityId)}">⚠ ${esc(n.authorityId)}</option>` : '');
  sel.value = n.authorityId;
  f.auth = sel;
  row(t('ntAuthority'), sel);
  const colour = input('colour', n.colour || '#336699');
  colour.type = 'color';
  row(t('ntColour'), colour);

  // the lines that carry the network (read-only: lines join or leave from the Lists)
  main.appendChild(el('div', 're-note nt-lines-h', t('ntLinesHeading')));
  const list = el('div', 'nt-lines');
  const carriers = exists ? new Set(linesOfNetwork(id)) : new Set();
  const lines = lineRows().filter((r) => carriers.has(r.code));
  if (!lines.length) list.appendChild(el('p', 'n2-hint', t('ntNoLines')));
  for (const r of lines) {
    const b = el('button', 'nt-line');
    b.dataset.code = r.code;
    b.innerHTML = `<span class="lt-mode">${modeIconSvg(r.mode, r.submode)}</span>`;
    b.append(`${r.label}${r.name && r.name !== r.label ? ` · ${r.name}` : ''}`);
    b.addEventListener('click', () => { void selectRoute(r.code).then(() => showInEditor('line')); });
    list.appendChild(b);
  }
  main.appendChild(list);

  // footer: Delete on the left, then the hint, the state, Discard and Apply
  const foot = el('div', 'ce-foot');
  if (exists) {
    const del = /** @type {HTMLButtonElement} */ (el('button', 're-del danger', t('ltDelete')));
    del.id = 'nt-del';
    del.addEventListener('click', () => {
      if (!confirm(t('ntDeleteNetwork', n.name, linesOfNetwork(id).length))) return;
      deleteNetwork(id);
      app.networkDrafts.delete(id);
      app.networkSelected = null;
      showInEditor('line');
      notifyLinesChanged();
    });
    foot.appendChild(del);
  }
  foot.appendChild(el('span', 'n2-hint nt-save-hint', t('ntApplyHint')));
  const state = el('span', 're-state ef-state');
  const discard = /** @type {HTMLButtonElement} */ (el('button', 're-discard ef-discard', t('discardLine')));
  discard.id = 'nt-discard';
  const apply = /** @type {HTMLButtonElement} */ (el('button', 're-save ef-save-btn', t('savedBtn')));
  apply.id = 'nt-save';
  foot.append(el('span', 'ef-spacer'), state, discard, apply);
  main.appendChild(foot);

  const values = () => ({ name: f.name.value.trim(), code: f.code.value.trim(), authorityId: f.auth.value, colour: f.colour.value });
  const sync = () => {
    const v = values();
    const code = v.code.toLowerCase();
    dup.hidden = !(code && others.some((o) => o.id !== id && o.code.trim().toLowerCase() === code));
    const draft = app.networkDrafts.has(id);
    apply.disabled = !draft || !v.name || !v.code || !v.authorityId;
    apply.textContent = t(draft ? 'save' : 'savedBtn');
    discard.disabled = !draft;
    state.innerHTML = draft ? unsavedState() : '';
    apply.classList.toggle('dirty', draft);
  };
  for (const key of ['name', 'code', 'auth', 'colour']) {
    f[key].addEventListener('input', () => {
      app.networkDrafts.set(id, { ...(current(id) ?? n), ...values() });
      sync();
      notifyLinesChanged(); // the navigator and the lists show the dot and the name
    });
  }
  discard.addEventListener('click', () => {
    const isNew = !!app.networkDrafts.get(id)?.isNew;
    app.networkDrafts.delete(id);
    if (isNew) { app.networkSelected = null; showInEditor('line'); } else redrawEditor();
    notifyLinesChanged();
  });
  apply.addEventListener('click', () => {
    const d = current(id) ?? n;
    saveNetwork({ id, name: d.name, code: d.code, authorityId: d.authorityId, colour: d.colour }, d.isNew ? d.applyTo ?? [] : []);
    app.networkDrafts.delete(id);
    redrawEditor();
    notifyLinesChanged();
  });
  sync();
  wrap.append(main);
  host.appendChild(wrap);
  return true;
}

export function initNetworkEditor() {
  registerEditor('network', renderNetworkEditor);
}

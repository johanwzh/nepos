// Networks and groups of lines on the Lines list and in the editor header (backlog 132). A Network is on the line
// (ERN #NTV), so editing one rewrites every line that carries it, as unsaved edits like any batch edit; a group of
// lines is a project file and is saved at once. Chips show the short code; a click opens the one dialog for both.
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { showMessage, runAction } from './shell.js';
import { showInEditor } from './editor-host.js';
import { itemChipHtml } from './components.js';
import { editLines } from './line-batch.js';
import { lineRows } from './line-rows.js';
import { writeGroups } from '../project/groups-store.js';
import { writeNetworks } from '../project/networks-store.js';
import { NETWORKS_FILE } from '../project/layout.js';
import { LABEL_COLOURS } from '../project/labels-store.js';
import { camelPog, chipText, networkIsValid } from '../core/networks.js';
import { GROUPS_UI } from './features.js';

/** @typedef {import('../core/networks.js').Network} Network */
/** @typedef {import('../core/networks.js').Group} Group */

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Every Network there is: the lines' (the saved ones) and those made this session that no line carries yet. @returns {Map<string, Network>} */
export function allNetworks() {
  /** @type {Map<string, Network>} */
  const map = new Map();
  for (const r of lineRows()) if (r.network && !map.has(r.network.id)) map.set(r.network.id, r.network);
  for (const [id, n] of app.networks) if (!map.has(id)) map.set(id, n);
  return map;
}

/** The project that was told its networks file cannot be read. @type {unknown} */
let toldUnreadable = null;

/** The writes of the networks file run one after the other, so the last one wins. @type {Promise<unknown>} */
let writingNetworks = Promise.resolve();

/**
 * Write the networks that are not on a line (made in the editor, taken off their last line, left by a deleted line) to
 * data/networks.json, at once. A file that could not be read is never overwritten; no file is made for an empty list.
 */
function persistNetworks() {
  const fs = app.fs;
  if (!fs) return;
  if (app.networksError) { // the file is left as it is; once per project the user is told the network stays on its lines only
    if (toldUnreadable !== fs) { toldUnreadable = fs; showMessage(t('networksUnreadable')); }
    return;
  }
  const list = [...app.networks.values()];
  writingNetworks = writingNetworks.then(() => runAction(async () => {
    if (!list.length && (await fs.readBytes(NETWORKS_FILE)) === null) return;
    await writeNetworks(fs, list);
  }));
}

/**
 * The lines' Networks are about to leave them (taken off, changed, or the lines deleted): keep each in the project, so the last
 * line to give one up does not make it disappear.
 * @param {string[]} codes
 */
export function keepNetworksOf(codes) {
  const rows = new Map(lineRows().map((r) => [r.code, r]));
  let added = false;
  for (const code of codes) {
    const n = rows.get(code)?.network;
    if (n && !app.networks.has(n.id)) { app.networks.set(n.id, { ...n }); added = true; }
  }
  if (added) persistNetworks();
}

/** The authorities of the project: id and name. @returns {{ id: string, name: string }[]} */
export function authorityList() {
  return app.orgs.filter((c) => c.authority).map((c) => ({ id: /** @type {any} */ (c.authority).id, name: c.name })).sort((a, b) => a.name.localeCompare(b.name, 'nb'));
}

/** @param {string} id */
export const authorityName = (id) => authorityList().find((a) => a.id === id)?.name ?? id;

/** The codes of the lines that carry a Network. @param {string} id */
export const linesOfNetwork = (id) => lineRows().filter((r) => r.network?.id === id).map((r) => r.code);

/** The groups a line is in. @param {string} code */
export const groupsOfLine = (code) => (GROUPS_UI ? app.groups.filter((g) => g.lines.includes(code)) : []);

/**
 * A chip. A Network that is not the line's Authority's is marked, it is not valid for that line (the export check blocks it).
 * @param {'net' | 'grp'} kind @param {Network | Group} x @param {boolean} [bad]
 */
export function chipHtml(kind, x, bad = false) {
  if (kind === 'net') {
    const n = /** @type {Network} */ (x);
    const title = [n.name, authorityName(n.authorityId), bad ? t('ntInvalidHint') : ''].filter(Boolean).join(' · ');
    return itemChipHtml('network', { id: n.id, name: n.name, code: n.code, colour: n.colour, bad, title });
  }
  const colour = /^#[0-9a-fA-F]{6}$/.test(x.colour) ? ` style="--nt:${x.colour}"` : '';
  const title = [x.name, /** @type {Group} */ (x).pog, bad ? t('ntInvalidHint') : ''].filter(Boolean).join(' · ');
  return `<button class="nt-chip ${kind}${bad ? ' bad' : ''}" data-nt="${kind}:${esc(x.id)}"${colour} title="${esc(title)}">${bad ? '⚠ ' : ''}${esc(chipText(x))}</button>`;
}

/** Lines whose own Network is not their Authority's. @param {string[]} [codes] @returns {string[]} */
export function invalidNetworkLines(codes) {
  return lineRows().filter((r) => r.network && (!codes || codes.includes(r.code)) && !networkIsValid(r.network, r.authorityId)).map((r) => r.code);
}

/** Tell the user which of the lines now have a Network that no longer fits. @param {string[]} codes */
export function warnInvalidNetworks(codes) {
  const bad = invalidNetworkLines(codes);
  if (bad.length) showMessage(t('ntNowInvalid', bad.length));
}

/**
 * Put a Network on lines (null: back to the Authority's default). Only lines of the Network's Authority take it.
 * @param {string[]} codes @param {string | null} id @returns {string[]} the codes left out
 */
export function applyNetwork(codes, id) {
  const n = id ? allNetworks().get(id) : null;
  const rows = new Map(lineRows().map((r) => [r.code, r]));
  const ok = codes.filter((c) => !n || networkIsValid(n, rows.get(c)?.authorityId ?? ''));
  keepNetworksOf(ok);
  editLines(ok, (rs) => { rs.network = n ? { ...n } : null; });
  return codes.filter((c) => !ok.includes(c));
}

/**
 * Save a Network: every line that carries it is rewritten (unsaved edits); a new one goes on the lines given that fit.
 * @param {Network} n @param {string[]} [applyTo] @param {boolean} [quiet] no warning about lines that no longer fit (the caller gives it)
 */
export function saveNetwork(n, applyTo = [], quiet = false) {
  const before = allNetworks().get(n.id);
  app.networks.set(n.id, n);
  persistNetworks();
  const carriers = linesOfNetwork(n.id);
  if (carriers.length) reportDamaged(editLines(carriers, (rs) => { rs.network = { ...n }; }));
  if (applyTo.length) {
    const left = applyNetwork([...new Set([...applyTo, ...carriers])], n.id);
    if (left.length) showMessage(t('ntSkipped', left.length));
  } else if (!quiet && before && before.authorityId !== n.authorityId) warnInvalidNetworks(carriers);
}

/** Networks typed in the editor and not applied yet. */
export const unsavedNetworkCount = () => app.networkDrafts.size;

/** Whether a network draft has what a network needs. @param {Network} d */
export const networkDraftReady = (d) => !!(d.name.trim() && d.code.trim() && d.authorityId);

/**
 * Apply one network draft (the editor's Save): a new network goes on the lines it was made for. A draft without a name, a code or an
 * authority stays. @param {string} id @returns {boolean} true when it was applied
 */
export function applyNetworkDraft(id) {
  const d = /** @type {(Network & { applyTo?: string[], isNew?: boolean }) | undefined} */ (app.networkDrafts.get(id));
  if (!d || !networkDraftReady(d)) return false;
  saveNetwork({ id, name: d.name, code: d.code, authorityId: d.authorityId, colour: d.colour }, d.isNew ? d.applyTo ?? [] : []);
  app.networkDrafts.delete(id);
  return true;
}

/** Apply every network draft. Those that cannot be applied stay, with a message. @returns {boolean} true when none is left */
export function saveNetworkDrafts() {
  for (const id of [...app.networkDrafts.keys()]) applyNetworkDraft(id);
  return app.networkDrafts.size === 0;
}

/** Throw away every network draft (the caller has asked). */
export function discardNetworkDrafts() {
  app.networkDrafts.clear();
}

/** Damaged lines are never edited: say which were left as they were. @param {{ skipped: string[] }} result */
function reportDamaged(result) {
  if (result.skipped.length) showMessage(t('batchSkipped', result.skipped.join(', ')));
}

/** Delete a Network: it leaves every line (unsaved edits). @param {string} id */
export function deleteNetwork(id) {
  const carriers = linesOfNetwork(id);
  app.networks.delete(id);
  persistNetworks();
  app.networkDrafts.delete(id); // an unapplied edit of it would bring it back
  if (carriers.length) reportDamaged(editLines(carriers, (rs) => { rs.network = null; }));
}

/** The writes of the groups file run one after the other, so the last one wins. @type {Promise<unknown>} */
let writing = Promise.resolve();

/** @param {Group[]} next */
function setGroups(next) {
  app.groups = next;
  const fs = app.fs;
  if (fs && !app.groupsError) writing = writing.then(() => runAction(() => writeGroups(fs, app.groups)));
}

/** @param {Group} g */
export function saveGroup(g) {
  setGroups(app.groups.some((x) => x.id === g.id) ? app.groups.map((x) => (x.id === g.id ? { ...x, ...g } : x)) : [...app.groups, g]);
}
/** @param {string} id */
export const deleteGroup = (id) => setGroups(app.groups.filter((g) => g.id !== id));
/** @param {string[]} codes @param {string} id */
export const addToGroup = (codes, id) => setGroups(app.groups.map((g) => (g.id === id ? { ...g, lines: [...new Set([...g.lines, ...codes])] } : g)));
/** @param {string[]} codes @param {string} id */
export const removeFromGroup = (codes, id) => setGroups(app.groups.map((g) => (g.id === id ? { ...g, lines: g.lines.filter((c) => !codes.includes(c)) } : g)));
/** Lines that are deleted leave their groups. @param {string[]} codes */
export function dropLinesFromGroups(codes) {
  if (app.groups.some((g) => g.lines.some((c) => codes.includes(c)))) setGroups(app.groups.map((g) => ({ ...g, lines: g.lines.filter((c) => !codes.includes(c)) })));
}

/** @typedef {{ codes?: string[], onDone?: () => void }} DialogOpts */

/** @returns {HTMLDialogElement} */
function dialog() {
  let dlg = /** @type {HTMLDialogElement | null} */ (document.getElementById('nt-dlg'));
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.className = 'n2-dialog nt-dlg';
    dlg.id = 'nt-dlg';
    document.body.appendChild(dlg);
  }
  return dlg;
}

/**
 * The one dialog, for a Network or a group, new or edit: name, short code, Authority or PurposeOfGrouping, colour,
 * colour; Delete on the left, Cancel and OK on the right.
 * @param {'net' | 'grp'} kind @param {string | null} id null = new @param {DialogOpts} [opts]
 */
export function openNetworkOrGroupDialog(kind, id, { codes = [], onDone } = {}) {
  const isNet = kind === 'net';
  const nets = allNetworks();
  const existing = id ? (isNet ? nets.get(id) : app.groups.find((g) => g.id === id)) : null;
  if (id && !existing) return;
  const auths = authorityList();
  const selAuth = [...new Set(lineRows().filter((r) => codes.includes(r.code)).map((r) => r.authorityId).filter(Boolean))];
  const colour = existing?.colour || LABEL_COLOURS[(isNet ? nets.size : app.groups.length) % LABEL_COLOURS.length];
  const authId = isNet ? (/** @type {Network | undefined} */ (existing))?.authorityId ?? (selAuth.length === 1 ? selAuth[0] : auths[0]?.id ?? '') : '';
  const others = [...nets.values(), ...app.groups];
  const dlg = dialog();
  dlg.innerHTML = `<h2>${esc(t(isNet ? 'ntNetwork' : 'ntGroup'))}</h2>
    <label>${esc(t('ntName'))}<input id="nt-name" value="${esc(existing?.name ?? '')}" autocomplete="off"></label>
    <label>${esc(t('ntCode'))}<input id="nt-code" value="${esc(existing?.code ?? '')}" autocomplete="off"></label>
    <div class="nt-warn" id="nt-dup" hidden>${esc(t('ntDuplicate'))}</div>
    ${isNet
    ? `<label>${esc(t('ntAuthority'))}<select id="nt-auth">${auths.map((a) => `<option value="${esc(a.id)}"${a.id === authId ? ' selected' : ''}>${esc(a.name)}</option>`).join('')}${authId && !auths.some((a) => a.id === authId) ? `<option value="${esc(authId)}" selected>⚠ ${esc(authId)}</option>` : ''}</select></label>`
    : `<label>${esc(t('ntPog'))}<input id="nt-pog" value="${esc(/** @type {Group | undefined} */ (existing)?.pog ?? '')}" autocomplete="off" placeholder="${esc(t('ntPogPh'))}"></label><div class="nt-hint" id="nt-pog-as"></div>`}
    <div class="nt-look"><label>${esc(t('ntColour'))}<input type="color" id="nt-colour" value="${esc(colour)}"></label>
    </div>
    <div class="n2-actions nt-actions">${existing ? `<button class="pop-btn danger" id="nt-del">${esc(t('ltDelete'))}</button>` : ''}<span class="nt-gap"></span>
      <button class="pop-btn" id="nt-cancel">${esc(t('cancel'))}</button><button class="pop-btn primary" id="nt-ok">${esc(t('ok'))}</button></div>`;
  const f = (/** @type {string} */ i) => /** @type {HTMLInputElement & HTMLSelectElement} */ (dlg.querySelector('#' + i));
  const sync = () => {
    const code = f('nt-code').value.trim().toLowerCase();
    const dup = !!code && others.some((o) => o.id !== existing?.id && o.code.trim().toLowerCase() === code);
    /** @type {HTMLElement} */ (dlg.querySelector('#nt-dup')).hidden = !dup;
    f('nt-ok').disabled = !f('nt-name').value.trim() || !f('nt-code').value.trim() || (isNet && !f('nt-auth').value);
    if (!isNet) /** @type {HTMLElement} */ (dlg.querySelector('#nt-pog-as')).textContent = f('nt-pog').value.trim() ? `→ ${camelPog(f('nt-pog').value)}` : '';
  };
  for (const i of ['nt-name', 'nt-code', isNet ? 'nt-auth' : 'nt-pog']) f(i).addEventListener('input', sync);
  for (const i of ['nt-name', 'nt-code', ...(isNet ? [] : ['nt-pog'])]) f(i).addEventListener('keydown', (e) => e.stopPropagation());
  f('nt-cancel').addEventListener('click', () => dlg.close());
  f('nt-ok').addEventListener('click', () => {
    const base = { id: existing?.id ?? crypto.randomUUID(), name: f('nt-name').value.trim(), code: f('nt-code').value.trim(), colour: f('nt-colour').value };
    dlg.close();
    if (isNet) saveNetwork({ ...base, authorityId: f('nt-auth').value }, existing ? [] : codes);
    else {
      saveGroup({ lines: existing ? [] : [...codes], .../** @type {Group | {}} */ (existing ?? {}), ...base, pog: camelPog(f('nt-pog').value) });
    }
    onDone?.();
  });
  f('nt-del')?.addEventListener('click', () => {
    const n = isNet ? linesOfNetwork(/** @type {string} */ (id)).length : /** @type {Group} */ (existing).lines.length;
    if (!confirm(t(isNet ? 'ntDeleteNetwork' : 'ntDeleteGroup', existing?.name ?? '', n))) return;
    dlg.close();
    if (isNet) deleteNetwork(/** @type {string} */ (id)); else deleteGroup(/** @type {string} */ (id));
    onDone?.();
  });
  sync();
  dlg.showModal();
  f('nt-name').focus();
}

/** Open the dialog for the chip that was clicked, if the click was on one. @param {Event} e @param {() => void} [onDone] @returns {boolean} */
export function chipClick(e, onDone) {
  const net = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.ic-network'));
  if (net) { e.stopPropagation(); showInEditor('network', net.dataset.id ?? ''); return true; }
  const chip = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('.nt-chip'));
  if (!chip) return false;
  e.stopPropagation();
  const [kind, id] = /** @type {string} */ (chip.dataset.nt).split(/:(.*)/s);
  if (kind === 'net') showInEditor('network', id); // a group still has its dialog
  else openNetworkOrGroupDialog('grp', id, { onDone });
  return true;
}


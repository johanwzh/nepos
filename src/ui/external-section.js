// External datasets (backlog 163, spec §6), behind the EXTERNAL flag. Two places:
//  - Project settings → "Incorporate external datasets": adding and managing the project's zips (switch, the zip's own status, Remove).
//    Everything there is saved at once.
//  - The Export page's "External datasets": what the delivery makes of each dataset together with the project's lines, read only,
//    and the merge of an organisation that Nepos and a dataset both hold with different information (part 2).
import { app } from './state.js';
import { $, runAction, showMessage, failureText } from './shell.js';
import { t } from '../i18n/strings.js';
import { EXTERNAL } from './features.js';
import { loadExternal, readExternalSettings, setExternalExported, setExternalMerge, addExternal, removeExternal, backupExternal, hasExternal } from '../project/external-store.js';

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Today as YYYY-MM-DD, local. */
export const todayLocal = () => { const d = new Date(); const p = (/** @type {number} */ n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
/** @param {string} iso YYYY-MM-DD, or a dateTime */
const dmy = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

let reading = false;
/** @type {(() => void) | null} */
let changedHandler = null;
/** Picks made in a merge block before it was merged: not saved until the button is pressed. dataset ␀ id ␀ field → 'nepos' | 'dataset' */
const drafts = new Map();
/** Fields the button found without a pick, per dataset: shown beside it. @type {Map<string, string[]>} */
const pickFirst = new Map();
/** Merged blocks the user has opened. @type {Set<string>} */
const openMerged = new Set();
/** The project the three above belong to: another project starts with none of them. @type {import('../project/fs.js').ProjectFs | null} */
let stateFs = null;
function ownState() {
  if (stateFs === app.fs) return;
  stateFs = app.fs;
  drafts.clear();
  pickFirst.clear();
  openMerged.clear();
}
/** A zip was added, replaced or removed: what was picked or opened for the old one is not for the new. @param {string} name */
function forget(name) {
  for (const k of [...drafts.keys()]) if (k.startsWith(`${name}\u0000`)) drafts.delete(k);
  pickFirst.delete(name);
  openMerged.delete(name);
}
/** Saved picks go one after the other, each from what the one before saved. @type {Promise<void>} */
let saving = Promise.resolve();

/**
 * Something that changes what the export page checks happened here (a zip added, removed, switched, a merge made): the Export
 * page registers what to do about it.
 * @param {() => void} fn
 */
export function onExternalChanged(fn) { changedHandler = fn; }
const changed = () => { changedHandler?.(); };

/** Read data/external/ again and show it. Only with the flag on and a project open. */
export async function refreshExternal() {
  const fs = app.fs, meta = app.meta;
  if (!EXTERNAL || !fs || !meta) { app.external = []; app.externalFs = null; renderAll(); return; }
  reading = true;
  renderAll();
  try {
    const list = await loadExternal(fs, meta.codespace, todayLocal());
    const settings = list.length ? await readExternalSettings(fs) : { unreadable: false };
    if (app.fs !== fs) return;
    app.external = list;
    app.externalFs = fs;
    app.externalSettingsProblem = settings.unreadable;
  } catch (e) {
    app.external = [];
    showMessage(failureText(e));
  } finally {
    reading = false;
    renderAll();
  }
}

/** The datasets of the open project, as last read. */
const mine = () => (app.externalFs === app.fs ? app.external : []);

/** @param {import('../core/netex/external.js').ExternalIssue} i */
function issueRow(i) {
  return `<div class="n2-issue ${i.level}"><span class="n2-issue-ico">${i.level === 'error' ? '✖' : '⚠'}</span><span class="n2-issue-text">${esc(t(`chk:${i.code}`, i.detail ?? ''))}</span></div>`;
}

/** @param {{ exported: boolean }} e */
const exportedText = (e) => t(e.exported ? 'extExported' : 'extNotExported');

// ── Project settings ──

/** @param {import('../project/external-store.js').ExternalEntry} e @returns {[string, string, string]} */
function ownStatus(e) {
  const issues = e.dataset?.issues ?? [];
  return issues.some((i) => i.level === 'error') ? ['bad', '✖', t('extFix')] : issues.length ? ['warn', '⚠', t('extReadNotes')] : ['ok', '✔', t('extReadOk')];
}

/** The group in Project settings: the help, and each zip with its switch, its own status and Remove. */
export function renderExternalSettings() {
  const group = document.getElementById('settings-external');
  const box = document.getElementById('ext-manage');
  if (!group || !box) return;
  const help = document.getElementById('ext-settings-help');
  if (help) help.textContent = t('extSettingsHelp', app.meta?.codespace ?? '');
  const list = mine();
  if (!list.length) { box.innerHTML = reading ? `<p class="ext-reading">${esc(t('extReading'))}</p>` : ''; return; }
  const problem = app.externalSettingsProblem ? `<div class="n2-issue warning"><span class="n2-issue-ico">⚠</span><span class="n2-issue-text">${esc(t('extSettingsUnreadable'))}</span></div>` : '';
  box.innerHTML = problem + list.map((e) => {
    const s = ownStatus(e);
    return `<div class="ext-row" data-ext="${esc(e.name)}">
      <div class="ext-head">
        <button class="lv-switch" role="switch" aria-checked="${e.exported}" data-ext-switch="${esc(e.name)}" title="${esc(exportedText(e))}"></button>
        <span class="ext-state">${esc(exportedText(e))}</span>
        <span class="ext-title"><b class="ext-name">${esc(e.name)}</b><span class="ext-status ${s[0]}">${s[1]} ${esc(s[2])}</span></span>
        <button class="pop-btn ext-remove" data-ext-remove="${esc(e.name)}">${esc(t('extRemove'))}</button>
      </div>
      ${(e.dataset?.issues ?? []).map(issueRow).join('')}
    </div>`;
  }).join('');
}

// ── The Export page ──

/** @param {string} el */
const roleName = (el) => t(el === 'Authority' ? 'roleAuthority' : 'roleOperator');

/**
 * One side of a limit row: its dates, or "no limit".
 * @param {import('../core/netex/org-merge.js').MergeRow['limit']} limit @param {'nepos' | 'dataset' | 'result'} side @param {string | null} raw
 */
function limitText(limit, side, raw) {
  const l = limit?.[side];
  if (l && (l.from || l.to)) return esc([l.from ? t('extFrom', dmy(l.from)) : '', l.to ? t('extTo', dmy(l.to)) : ''].filter(Boolean).join(', '));
  return raw ? esc(raw) : esc(t('extNoLimit'));
}

/**
 * One organisation's table: the fields that differ, what each side has, and what the merged record will have.
 * @param {string} dataset @param {import('../core/netex/external-merge.js').InBoth} org
 */
function orgTable(dataset, org) {
  const dash = (/** @type {string | null} */ v) => (v === null || v === '' ? '–' : esc(v));
  const rows = org.rows.map((r) => {
    if (r.kind === 'limit') return `<tr><td>${esc(r.field)}</td><td>${limitText(r.limit, 'nepos', r.nepos)}</td><td>${limitText(r.limit, 'dataset', r.dataset)}</td><td class="ext-new">${limitText(r.limit, 'result', null)}</td></tr>`;
    if (r.kind === 'filled') return `<tr><td>${esc(r.field)}</td><td>${dash(r.nepos)}</td><td>${dash(r.dataset)}</td><td class="ext-new">${dash(r.result)}</td></tr>`;
    // before the merge: what the user picked just now, else what an earlier merge saved (a new clash asks for the new field only)
    const pick = org.merged ? r.pick : (drafts.get(`${dataset}\u0000${org.id}\u0000${r.field}`) ?? r.pick ?? null);
    const name = esc(`pick|${dataset}|${org.id}|${r.field}`);
    const radio = (/** @type {'nepos' | 'dataset'} */ side, /** @type {string | null} */ value) => `<label><input type="radio" name="${name}" value="${side}" data-pick-ds="${esc(dataset)}" data-pick-id="${esc(org.id)}" data-pick-field="${esc(r.field)}"${pick === side ? ' checked' : ''}> ${dash(value)}</label>`;
    const result = pick === 'nepos' ? dash(r.nepos) : pick === 'dataset' ? dash(r.dataset) : '';
    return `<tr><td>${esc(r.field)}</td><td>${radio('nepos', r.nepos)}</td><td>${radio('dataset', r.dataset)}</td>${pick ? `<td class="ext-new">${result}</td>` : `<td class="ext-pick">${esc(t('extPickOne'))}</td>`}</tr>`;
  }).join('');
  return `<p class="ext-org"><b>${esc(roleName(org.el))} ${esc(org.name)}</b> (${esc(org.id)})</p>
    <table class="ext-table"><thead><tr><th>${esc(t('extField'))}</th><th>${esc(t('extColNepos'))}</th><th>${esc(t('extColDataset'))}</th><th>${esc(t('extColResult'))}</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** The merge block of one dataset: its organisations that are in both, with different information. @param {string} name @param {import('../core/netex/external-merge.js').InBoth[]} orgs */
function mergeBlock(name, orgs) {
  if (!orgs.length) return '';
  const all = orgs.every((o) => o.merged);
  const open = !all || openMerged.has(name);
  const summary = all
    ? `<span class="ext-ok">✔</span> ${esc(t('extMerged', orgs.map((o) => `${roleName(o.el)} ${o.name}`).join(', ')))}`
    : `<span class="ext-bad">✖</span> ${esc(t('extMergeIntro'))}`;
  const missing = pickFirst.get(name);
  const action = all ? '' : `<div class="ext-merge-actions"><button class="pop-btn primary ext-merge-btn" data-ext-merge="${esc(name)}">${esc(t('extMergeBtn'))}</button>${missing ? ` <span class="ext-pickfirst">${esc(t('extPickFirst', missing.join(', ')))}</span>` : ''}</div>`;
  return `<details class="ext-merge" data-ext-merge-ds="${esc(name)}"${open ? ' open' : ''}><summary>${summary}</summary>${orgs.map((o) => orgTable(name, o)).join('')}${action}</details>`;
}

/**
 * The status of one dataset on the Export page: its own errors, else the check together with the project's lines.
 * @param {import('../project/external-store.js').ExternalEntry} e
 * @param {typeof app.externalCheck} check
 * @returns {[string, string, string]}
 */
function checkedStatus(e, check) {
  if (!e.exported) return ['', '', t('extNotExported')];
  const own = e.dataset?.issues ?? [];
  if (own.some((i) => i.level === 'error')) return ['bad', '✖', t('extFix')];
  const notes = ['warn', '⚠', t('extNotes')];
  if (!check || check.state === 'checking') return ['', '', t('extChecking')];
  if (check.state === 'lines-first') return ['warn', '⚠', t('extLinesFirst')];
  if (check.state === 'failed') return ['bad', '✖', t('extFix')];
  if (check.state === 'own-errors') return own.length ? /** @type {[string, string, string]} */ (notes) : ['ok', '✔', t('extReady')];
  const found = check.issues.filter((i) => i.dataset === e.name);
  const errors = found.filter((i) => i.level === 'error');
  if (errors.length && errors.every((i) => i.code === 'ext-merge')) return ['bad', '✖', t('extMergeStatus')];
  if (errors.length) return ['bad', '✖', t('extFix')];
  return own.length || found.length ? /** @type {[string, string, string]} */ (notes) : ['ok', '✔', t('extReady')];
}

/** The Export page's section: read only. */
export function renderExternal() {
  const box = document.getElementById('ext-datasets');
  if (!box) return;
  ownState();
  const list = mine();
  box.hidden = !EXTERNAL || !app.meta || !list.length;
  if (box.hidden) return;
  const check = app.externalCheck && app.externalCheck.fs === app.fs ? app.externalCheck : null;
  const problem = app.externalSettingsProblem ? `<div class="n2-issue warning"><span class="n2-issue-ico">⚠</span><span class="n2-issue-text">${esc(t('extSettingsUnreadable'))}</span></div>` : '';
  $('ext-list').innerHTML = problem + list.map((e) => {
    const d = e.dataset;
    const s = checkedStatus(e, check);
    const v = d?.version ? d.version.split(':')[0] : '';
    const version = v ? (v === '1.15' ? t('extUpgrade', v) : t('extVersion', v)) : '';
    const period = d?.period ? `${dmy(d.period.from)} – ${dmy(d.period.to)}` : '';
    const lines = d?.lines ?? [];
    // The zip's own notes, and what the delivery found; the merge has its block
    const seen = new Set();
    const issues = e.exported ? [...(d?.issues ?? []), ...(check?.issues ?? []).filter((i) => i.dataset === e.name)].filter((i) => {
      const key = `${i.level}|${i.code}|${i.detail ?? ''}`;
      if (i.code === 'ext-merge' || seen.has(key)) return false;
      seen.add(key);
      return true;
    }) : [];
    const failed = check?.state === 'failed' && e.exported && check.message ? `<div class="n2-issue error"><span class="n2-issue-ico">✖</span><span class="n2-issue-text">${esc(check.message)}</span></div>` : '';
    const merge = e.exported && check?.state === 'done' ? mergeBlock(e.name, check.inBoth.filter((x) => x.dataset === e.name)) : '';
    return `<div class="ext-row" data-ext="${esc(e.name)}">
      <div class="ext-head">
        <b class="ext-name">${esc(e.name)}</b>
        <span class="ext-status ${s[0]}">${s[1] ? `${s[1]} ` : ''}${esc(s[2])}</span>
        <span class="ext-meta">${esc([version, period].filter(Boolean).join('   '))}</span>
      </div>
      ${lines.length ? `<details class="ext-lines"><summary>${esc(t('extLines', lines.length))}</summary>${lines.map((l) => `<div class="ext-line">${esc(l.publicCode)} ${esc(l.name)}</div>`).join('')}</details>` : ''}
      ${issues.map(issueRow).join('')}${failed}
      ${merge}
    </div>`;
  }).join('');
}

function renderAll() {
  renderExternal();
  renderExternalSettings();
}

/** @param {string} name */
const entryOf = (name) => mine().find((e) => e.name === name);

/** The merge picks of a dataset, in memory. @param {string} name @param {Record<string, Record<string, string>>} merge */
function setMergeInMemory(name, merge) {
  app.external = app.external.map((e) => (e.name === name && e.dataset ? { ...e, dataset: { ...e.dataset, merge: { ...(e.dataset.merge ?? {}), ...merge } } } : e));
}

/** The button of a merge block: all organisations of the dataset that are in both, merged in one go once every clash has its pick. @param {string} name */
async function mergeDataset(name) {
  const fs = app.fs;
  const check = app.externalCheck;
  ownState();
  if (!fs || !check || check.fs !== fs) return;
  const orgs = check.inBoth.filter((o) => o.dataset === name && !o.merged);
  /** @type {Record<string, Record<string, string>>} */
  const merge = {};
  /** @type {string[]} */
  const missing = [];
  for (const o of orgs) {
    /** @type {Record<string, string>} */
    const picks = {};
    for (const r of o.rows) {
      if (r.kind !== 'clash') continue;
      const p = drafts.get(`${name}\u0000${o.id}\u0000${r.field}`) ?? r.pick;
      if (p) picks[r.field] = p; else missing.push(r.field);
    }
    merge[o.id] = picks;
  }
  if (missing.length) { pickFirst.set(name, [...new Set(missing)]); renderExternal(); return; }
  pickFirst.delete(name);
  const ok = await runAction(async () => { await setExternalMerge(fs, name, merge); });
  if (!ok || app.fs !== fs) return;
  forget(name);
  setMergeInMemory(name, merge);
  renderAll();
  changed();
}

/** A pick in the table: before the merge it waits in memory, after it it is saved at once. @param {HTMLInputElement} input */
async function pick(input) {
  const fs = app.fs;
  ownState();
  const name = input.dataset.pickDs ?? '', id = input.dataset.pickId ?? '', field = input.dataset.pickField ?? '';
  const side = input.value === 'nepos' || input.value === 'dataset' ? input.value : null;
  if (!fs || !side) return;
  const org = app.externalCheck?.inBoth.find((o) => o.dataset === name && o.id === id);
  if (org?.merged) {
    const run = async () => {
      if (app.fs !== fs) return;
      const merge = { [id]: { ...(entryOf(name)?.dataset?.merge?.[id] ?? {}), [field]: side } };
      const ok = await runAction(async () => { await setExternalMerge(fs, name, merge); });
      if (!ok || app.fs !== fs) return;
      setMergeInMemory(name, merge);
      renderAll();
      changed();
    };
    saving = saving.then(run, run);
    await saving;
    return;
  }
  drafts.set(`${name}\u0000${id}\u0000${field}`, side);
  pickFirst.delete(name);
  renderExternal();
}

export function initExternalSection() {
  const list = document.getElementById('ext-list');
  const manage = document.getElementById('ext-manage');
  const file = /** @type {HTMLInputElement | null} */ (document.getElementById('ext-file'));
  if (!list || !manage || !file) return;
  manage.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const sw = /** @type {HTMLElement | null} */ (target.closest('[data-ext-switch]'));
    const rm = /** @type {HTMLElement | null} */ (target.closest('[data-ext-remove]'));
    const fs = app.fs;
    if (!fs) return;
    if (sw) {
      const name = sw.dataset.extSwitch ?? '';
      const entry = entryOf(name);
      if (!entry) return;
      const next = !entry.exported;
      void runAction(async () => {
        await setExternalExported(fs, name, next);
        if (app.fs !== fs) return;
        app.external = app.external.map((e) => (e.name === name ? { ...e, exported: next } : e));
        renderAll();
        changed();
      });
    } else if (rm) {
      const name = rm.dataset.extRemove ?? '';
      if (!confirm(t('extRemoveQ', name))) return;
      void runAction(async () => { await removeExternal(fs, name); forget(name); await refreshExternal(); changed(); });
    }
  });
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    const fs = app.fs;
    file.value = '';
    if (!f || !fs) return;
    void runAction(async () => {
      const name = f.name.split(/[\\/]/).pop() ?? f.name;
      // ask the folder, not the list: the list may not have been read yet when Project settings was opened
      const exists = await hasExternal(fs, name);
      if (exists && !confirm(t('extReplaceQ', name))) return;
      let bytes;
      try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { showMessage(t('extAddFailed', name)); return; }
      if (exists) await backupExternal(fs, name);
      await addExternal(fs, name, bytes);
      forget(name);
      await refreshExternal();
      changed();
    });
  });
  list.addEventListener('click', (ev) => {
    const btn = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-ext-merge]'));
    if (btn) void mergeDataset(btn.dataset.extMerge ?? '');
  });
  list.addEventListener('change', (ev) => {
    const input = /** @type {HTMLInputElement} */ (ev.target);
    if (input.matches?.('input[data-pick-field]')) void pick(input);
  });
  // `toggle` does not bubble: a merged block the user opened stays open when the page is drawn again
  list.addEventListener('toggle', (ev) => {
    const d = /** @type {HTMLDetailsElement} */ (ev.target);
    const name = d.dataset?.extMergeDs;
    if (!name || !d.classList.contains('ext-merge')) return;
    if (d.open) openMerged.add(name); else openMerged.delete(name);
  }, true);
}

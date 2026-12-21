// The "External datasets" section of the Export page (backlog 163, spec §6): the project's zips of NeTEx from other tools,
// each with an Exported / Not exported switch, its status, and Add / Remove. Behind the EXTERNAL flag.
import { app } from './state.js';
import { $, runAction, showMessage, failureText } from './shell.js';
import { t } from '../i18n/strings.js';
import { EXTERNAL } from './features.js';
import { loadExternal, readExternalSettings, setExternalExported, addExternal, removeExternal, backupExternal } from '../project/external-store.js';

/** @param {string} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Today as YYYY-MM-DD, local. */
export const todayLocal = () => { const d = new Date(); const p = (/** @type {number} */ n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
/** @param {string} iso YYYY-MM-DD */
const dmy = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;

let reading = false;

/** Read data/external/ again and show it. Only with the flag on and a project open. */
export async function refreshExternal() {
  const fs = app.fs, meta = app.meta;
  if (!EXTERNAL || !fs || !meta) { app.external = []; app.externalFs = null; renderExternal(); return; }
  reading = true;
  renderExternal();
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
    renderExternal();
  }
}

/** @param {import('../core/netex/external.js').ExternalIssue} i */
function issueRow(i) {
  return `<div class="n2-issue ${i.level}"><span class="n2-issue-ico">${i.level === 'error' ? '✖' : '⚠'}</span><span class="n2-issue-text">${esc(t(`chk:${i.code}`, i.detail ?? ''))}</span></div>`;
}

export function renderExternal() {
  const box = document.getElementById('ext-datasets');
  if (!box) return;
  box.hidden = !EXTERNAL || !app.meta;
  if (box.hidden) return;
  const list = $('ext-list');
  const mine = app.externalFs === app.fs ? app.external : [];
  if (!mine.length) { list.innerHTML = reading ? `<p class="exp-desc">${esc(t('extReading'))}</p>` : ''; return; }
  const problem = app.externalSettingsProblem ? `<div class="n2-issue warning"><span class="n2-issue-ico">⚠</span><span class="n2-issue-text">${esc(t('extSettingsUnreadable'))}</span></div>` : '';
  list.innerHTML = problem + mine.map((e) => {
    const d = e.dataset;
    const issues = d?.issues ?? [];
    const bad = issues.some((i) => i.level === 'error');
    const status = bad ? ['bad', '✖', t('extFix')] : issues.length ? ['warn', '⚠', t('extNotes')] : ['ok', '✔', t('extReady')];
    const v = d?.version ? d.version.split(':')[0] : '';
    const version = v ? (v === '1.15' ? t('extUpgrade', v) : t('extVersion', v)) : '';
    const period = d?.period ? `${dmy(d.period.from)} – ${dmy(d.period.to)}` : '';
    const lines = d?.lines ?? [];
    return `<div class="ext-row" data-ext="${esc(e.name)}">
      <div class="ext-head">
        <button class="lv-switch" role="switch" aria-checked="${e.exported}" data-ext-switch="${esc(e.name)}" title="${esc(t(e.exported ? 'extExported' : 'extNotExported'))}"></button>
        <span class="ext-state">${esc(t(e.exported ? 'extExported' : 'extNotExported'))}</span>
        <b class="ext-name">${esc(e.name)}</b>
        <span class="ext-status ${status[0]}">${status[1]} ${esc(status[2])}</span>
        <span class="ext-meta">${esc([version, period].filter(Boolean).join('   '))}</span>
        <button class="pop-btn ext-remove" data-ext-remove="${esc(e.name)}">${esc(t('extRemove'))}</button>
      </div>
      ${lines.length ? `<details class="ext-lines"><summary>${esc(t('extLines', lines.length))}</summary>${lines.map((l) => `<div class="ext-line">${esc(l.publicCode)} ${esc(l.name)}</div>`).join('')}</details>` : ''}
      ${issues.map(issueRow).join('')}
    </div>`;
  }).join('');
}

export function initExternalSection() {
  const list = document.getElementById('ext-list');
  const file = /** @type {HTMLInputElement | null} */ (document.getElementById('ext-file'));
  if (!list || !file) return;
  list.addEventListener('click', (ev) => {
    const target = /** @type {HTMLElement} */ (ev.target);
    const sw = /** @type {HTMLElement | null} */ (target.closest('[data-ext-switch]'));
    const rm = /** @type {HTMLElement | null} */ (target.closest('[data-ext-remove]'));
    const fs = app.fs;
    if (!fs) return;
    if (sw) {
      const name = sw.dataset.extSwitch ?? '';
      const entry = app.external.find((e) => e.name === name);
      if (!entry) return;
      const next = !entry.exported;
      void runAction(async () => {
        await setExternalExported(fs, name, next);
        if (app.fs !== fs) return;
        app.external = app.external.map((e) => (e.name === name ? { ...e, exported: next } : e));
        renderExternal();
      });
    } else if (rm) {
      const name = rm.dataset.extRemove ?? '';
      if (!confirm(t('extRemoveQ', name))) return;
      void runAction(async () => { await removeExternal(fs, name); await refreshExternal(); });
    }
  });
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    const fs = app.fs;
    file.value = '';
    if (!f || !fs) return;
    void runAction(async () => {
      const name = f.name.split(/[\\/]/).pop() ?? f.name;
      const exists = app.external.some((e) => e.name === name);
      if (exists && !confirm(t('extReplaceQ', name))) return;
      let bytes;
      try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { showMessage(t('extAddFailed', name)); return; }
      if (exists) await backupExternal(fs, name);
      await addExternal(fs, name, bytes);
      await refreshExternal();
    });
  });
}

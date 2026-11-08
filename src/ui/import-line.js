// One line of an import batch: what will be imported, read-only — the line's fields with the organisations and network
// they map to, its table sets, and what to fix or look at. The Line transformer (arranging the table sets) takes this
// place: the batch opens a line only through openImportLine() in import-page.js, which draws it with renderImportLine().
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { modeIconSvg } from './mode-icons.js';
import { modeLabel, submodeLabel } from '../i18n/modes.js';
import { isSettled } from '../core/import/tree.js';
import { columnCounts, setCalendars, setInstances } from '../core/import/lines.js';
import { lineNetwork } from '../core/import/orgs.js';
import { brandingFor, networkFor } from './import-state.js';
import { setName } from '../core/import/plan.js';

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * @typedef {{ id: string, check: { draft: import('../core/import/lines.js').LineDraft, issues: import('../core/import/issues.js').Issue[], status: string },
 *   issueText: (i: import('../core/import/issues.js').Issue) => string, orgFor: (incomingId: string) => { name: string } | null,
 *   leftOut: boolean }} LineViewContext
 */

/** @param {HTMLElement} host @param {LineViewContext} ctx */
export function renderImportLine(host, ctx) {
  const { draft, issues, status } = ctx.check;
  const line = draft.line;
  const lang = app.settings.lang === 'en' ? 'en' : 'no';
  const org = (/** @type {string} */ id) => (!id ? '—' : ctx.orgFor(id) ? `${esc(ctx.orgFor(id)?.name)} <small>${esc(id)}</small>`
    : `<span class="imp-missing">⚠ ${esc(t('impOrgNone'))}</span> <small>${esc(id)}</small>`);
  const net = networkFor(draft);
  const incomingNet = lineNetwork(draft.ld);
  const brand = line.branding ? brandingFor(draft) : null;
  const facts = /** @type {[string, string][]} */ ([
    [t('impName'), esc(line.name)],
    [t('impPublicCode'), esc(line.publicCode) || '—'],
    [t('impPrivateCode'), esc(line.privateCode) || '—'],
    [t('impMode'), esc([modeLabel(line.mode, lang), line.submode ? submodeLabel(line.submode, lang) : ''].filter(Boolean).join(' · '))],
    [t('roleAuthority'), org(incomingNet?.authority ?? '')],
    [t('roleOperator'), org(line.operator)],
    [t('impNetwork'), incomingNet ? `${esc(incomingNet.name)} → ${esc(net?.match ? t('impNetworkMatch', net.match.name) : t('impNetworkNew'))}` : '—'],
    ...(line.branding ? /** @type {[string, string][]} */ ([[t('brandingLabel'), brand ? esc(brand.name) : `<span class="imp-missing">⚠ ${esc(line.branding)}</span>`]]) : []),
  ]);
  const sets = draft.tree.sets.map((set) => {
    const cals = setCalendars(draft, set).map((c) => c.name || t('impCalUnnamed')).join(' + ');
    const counts = isSettled(draft.tree, set) ? columnCounts(draft, set) : null;
    const cols = counts ? esc(t('impSetColumns', counts['as-is'], counts.merge)) : `<span class="imp-missing">${esc(t('impSetFork'))}</span>`;
    return `<tr><td><b>${esc(setName(set, ctx.orgFor))}</b></td><td>${esc(cals)}</td><td>${set.pids.length}</td><td>${setInstances(draft, set).length}</td><td>${cols}</td></tr>`;
  }).join('');
  const issueList = issues.length
    ? `<ul class="imp-issues">${issues.map((i, n) => `<li class="imp-${i.level}" data-issue="${n}"><span class="imp-dot imp-${i.level}" aria-hidden="true"></span>${esc(ctx.issueText(i))}</li>`).join('')}</ul>`
    : `<p>${esc(t('impLineAllGood'))}</p>`;
  host.innerHTML = `<div class="imp-line">
    <div class="imp-line-head"><span class="lt-mode">${modeIconSvg(line.mode, line.submode)}</span><b>${esc(line.publicCode)}</b><span>${esc(line.name)}</span>
      <span class="imp-status"><span class="imp-dot imp-${ctx.leftOut ? 'out' : esc(status)}" aria-hidden="true"></span>${esc(ctx.leftOut ? t('impLeftOut') : t(`impLineStatus_${status}`))}</span></div>
    <p class="imp-hint">${esc(t('impLineSummary'))}</p>
    <h3>${esc(t('impLineSection'))}</h3>
    <dl class="imp-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
    <h3>${esc(t('impSetsSection'))}</h3>
    <table class="imp-sets"><thead><tr><th>${esc(t('impSetName'))}</th><th>${esc(t('impSetCalendars'))}</th><th>${esc(t('impSetPatterns'))}</th><th>${esc(t('impColTrips'))}</th><th>${esc(t('impSetCols'))}</th></tr></thead>
      <tbody>${sets}</tbody></table>
    <h3>${esc(t('impCheckSection'))}</h3>
    ${issueList}
  </div>`;
}

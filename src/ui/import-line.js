// The Line transformer (import design §4.5): one line of an import batch, top to bottom — the line's fields with the
// organisations and network they map to; its table sets, arranged by dragging blocks of stops (import-board.js); how its
// trips become columns (Transform, with the columns each choice gives per table set); and a read-only Check of the rest
// as it will land, with what to do. It arranges, it does not edit times. The batch opens a line only through
// openImportLine() in import-page.js, which draws it with renderImportLine().
import { app } from './state.js';
import { t } from '../i18n/strings.js';
import { modeIconSvg } from './mode-icons.js';
import { modeLabel, submodeLabel } from '../i18n/modes.js';
import { columnCounts } from '../core/import/lines.js';
import { lineFacts } from '../core/import/facts.js';
import { lineNetwork } from '../core/import/orgs.js';
import { brandingFor, networkFor } from './import-state.js';
import { setName } from '../core/import/plan.js';
import { quayInfo } from './quays.js';
import { renderBoard } from './import-board.js';

/** @typedef {import('../core/import/lines.js').LineDraft} LineDraft */
/** @typedef {import('../core/import/lines.js').Transform} Transform */
/** @typedef {import('../core/import/tree.js').TreeSet} TreeSet */
/** @typedef {import('../core/import/issues.js').Issue} Issue */

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * @typedef {{ id: string, check: { draft: LineDraft, issues: Issue[], status: string },
 *   issueText: (i: Issue) => string, orgFor: (incomingId: string) => { name: string } | null, leftOut: boolean, rebuilt: boolean,
 *   transform: Transform, setTransform: (transform: Transform) => void, ignoreTripNo: boolean, setIgnoreTripNo: (on: boolean) => void,
 *   offersJoin: boolean, changed: () => void, redraw: () => void, pickSubmode?: (anchor: HTMLElement) => void, submodePicked?: boolean }} LineViewContext
 *   rebuilt: the user's arranging was lost (a saved calendar changed elsewhere); transform and ignoreTripNo: the line's choice
 *   (Optimise table; the batch's setting unless the line has its own); offersJoin: the trips have day codes to join; changed: the
 *   user arranged its table sets; redraw: only the view changed; pickSubmode: opens the choice of the line's submode (its mode's own),
 *   offered when the line needs one or the user picked one (submodePicked), so a pick can be changed
 */

/** @type {readonly Transform[]} */
const TRANSFORMS = ['as-is', 'merge', 'join'];

/** Per draft: a stop key's call (quay and the dataset's name). @type {WeakMap<LineDraft, Map<string, { quay: string, name: string, ssp: string }>>} */
const callsByKey = new WeakMap();
/** Per draft: each set's column counts, and the layout they were counted for. @type {WeakMap<LineDraft, Map<number, { sig: string, counts: ReturnType<typeof columnCounts> }>>} */
const countMemo = new WeakMap();
/** The submode is in the key: a taxi line's links depend on it (a water taxi is a ferry). @type {WeakMap<LineDraft, { key: string, facts: import('../core/import/facts.js').LineFacts }>} */
const factsMemo = new WeakMap();

/** A stop key's name: Nepos's stop data, else the dataset's. @param {LineDraft} draft @param {string} key */
function stopName(draft, key) {
  let map = callsByKey.get(draft);
  if (!map) {
    map = new Map();
    for (const tr of draft.trips) for (const c of tr.calls) if (!map.has(c.key)) map.set(c.key, { quay: c.quay, name: c.name, ssp: c.ssp });
    callsByKey.set(draft, map);
  }
  const c = map.get(key);
  const name = (c?.quay && quayInfo.get(c.quay)?.stopPlaceName) || c?.name || c?.quay || c?.ssp || key;
  return key.endsWith('#1') ? name : `${name} ${t('impBoardAgain')}`;
}

/** A set's column counts, counted again only when its trips or rows change. @param {LineDraft} draft @param {TreeSet} set @param {boolean} ignoreTripNo */
function countsOf(draft, set, ignoreTripNo) {
  let memo = countMemo.get(draft);
  if (!memo) countMemo.set(draft, (memo = new Map()));
  // the layout itself: stacking a fork keeps its blocks in the same order
  const sig = `${set.pids.join()}|${JSON.stringify(set.layout)}|${ignoreTripNo}`;
  const hit = memo.get(set.id);
  if (hit?.sig === sig) return hit.counts;
  const counts = columnCounts(draft, set, { ignoreTripNo });
  memo.set(set.id, { sig, counts });
  return counts;
}

/** @param {LineDraft} draft */
function factsOf(draft) {
  const key = `${draft.line.mode}|${draft.line.submode}`;
  let hit = factsMemo.get(draft);
  if (hit?.key !== key) factsMemo.set(draft, (hit = { key, facts: lineFacts(draft) }));
  return hit.facts;
}

/** @param {HTMLElement} host @param {LineViewContext} ctx */
export function renderImportLine(host, ctx) {
  const { draft, issues, status } = ctx.check;
  const line = draft.line;
  const keep = { top: host.scrollTop, left: host.scrollLeft };
  // Compact, to scroll less (import design §18.2): the line's facts and the checks side by side at the top, then the
  // Optimise table choices, and the rest of the page is the table sets.
  host.innerHTML = `<div class="imp-line imp-tf">
    <div class="imp-tf-sec imp-tf-top">
      <div class="imp-tf-info">
        <div class="imp-line-head"><span class="lt-mode">${modeIconSvg(line.mode, line.submode)}</span><b>${esc(line.publicCode)}</b><span>${esc(line.name)}</span>
          <span class="imp-status"><span class="imp-dot imp-${ctx.leftOut ? 'out' : esc(status)}" aria-hidden="true"></span>${esc(ctx.leftOut ? t('impLeftOut') : t(`impLineStatus_${status}`))}</span></div>
        <p class="imp-hint">${esc(t('impLineSummary'))}</p>
        ${ctx.rebuilt ? `<p class="imp-rebuilt">${esc(t('impRebuilt'))}</p>` : ''}
        <h3>${esc(t('impLineSection'))}</h3>
        ${lineSection(ctx)}
      </div>
      <div class="imp-tf-checks">
        <h3>${esc(t('impCheckSection'))}</h3>
        ${checkSection(ctx, issues)}
      </div>
    </div>
    <div class="imp-tf-sec imp-tf-opts">
      <h3>${esc(t('impTfSection'))}</h3>
      ${transformSection(ctx)}
      <h3>${esc(t('impSetsSection'))}</h3>
      <p class="imp-hint imp-board-hint">${esc(t('impBoardHint'))}</p>
    </div>
    <div class="imp-board-host"></div>
  </div>`;
  const setIssue = (/** @type {TreeSet} */ set) => {
    const n = issues.findIndex((i) => i.set === set.id && (i.code === 'fork' || i.code === 'stop-order' || i.code === 'order-check'));
    return n < 0 ? null : n;
  };
  renderBoard(/** @type {HTMLElement} */ (host.querySelector('.imp-board-host')), {
    draft, setName: (set) => setName(set, ctx.orgFor), stopName: (key) => stopName(draft, key), issueOf: setIssue, changed: ctx.changed, redraw: ctx.redraw,
  });
  host.querySelector('.imp-tf-choice')?.addEventListener('change', (e) => {
    const v = /** @type {HTMLInputElement} */ (e.target).value;
    if (TRANSFORMS.includes(/** @type {Transform} */ (v))) ctx.setTransform(/** @type {Transform} */ (v));
  });
  host.querySelector('.imp-submode-btn')?.addEventListener('click', (e) => ctx.pickSubmode?.(/** @type {HTMLElement} */ (e.currentTarget)));
  host.querySelector('.imp-tf-ignore')?.addEventListener('change', (e) => ctx.setIgnoreTripNo(/** @type {HTMLInputElement} */ (e.target).checked));
  host.scrollTop = keep.top;
  host.scrollLeft = keep.left;
}

/** The line's fields as they will be imported, with the organisations and network they map to. @param {LineViewContext} ctx */
function lineSection(ctx) {
  const { draft } = ctx.check;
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
    [t('impMode'), esc([modeLabel(line.mode, lang), line.submode ? submodeLabel(line.submode, lang) : ''].filter(Boolean).join(' · ')) + submodeButton(ctx)],
    [t('roleAuthority'), org(incomingNet?.authority ?? '')],
    [t('roleOperator'), org(line.operator)],
    [t('impNetwork'), incomingNet ? `${esc(incomingNet.name)} → ${esc(net?.match ? t('impNetworkMatch', net.match.name) : t('impNetworkNew'))}` : '—'],
    ...(line.branding ? /** @type {[string, string][]} */ ([[t('brandingLabel'), brand ? esc(brand.name) : `<span class="imp-missing">⚠ ${esc(line.branding)}</span>`]]) : []),
  ]);
  return `<dl class="imp-facts">${facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
}

/** The button that picks the line's submode: red while the line has none (or a wrong one), a plain change once the user picked one. @param {LineViewContext} ctx */
function submodeButton(ctx) {
  if (!ctx.pickSubmode) return '';
  const needs = ctx.check.issues.some((i) => i.code === 'no-submode' || i.code === 'bad-submode' || i.code === 'submode-refused');
  if (!needs && !ctx.submodePicked) return '';
  return ` <button class="pop-btn imp-submode-btn${needs ? ' imp-missing' : ''}">${needs ? '⚠ ' : ''}${esc(t(needs ? 'impPickSubmode' : 'impChangeSubmode'))}</button>`;
}

/** The choice of Optimise table and the columns it gives per table set. @param {LineViewContext} ctx */
function transformSection(ctx) {
  const { draft } = ctx.check;
  // Join day codes needs day codes from the dataset (DaysOfWeek); without them each trip's code comes from its dates
  const offered = TRANSFORMS.filter((tf) => tf !== 'join' || ctx.offersJoin);
  const chosen = offered.includes(ctx.transform) ? ctx.transform : 'merge';
  const choice = offered.map((tf) => `<label class="imp-tf-opt" title="${esc(t(`impTfHint_${tf}`))}"><input type="radio" name="imp-tf" value="${tf}"${tf === chosen ? ' checked' : ''}>`
    + `<b>${esc(t(`impTf_${tf}`))}</b></label>`).join('');
  /** @type {string[]} */
  const notes = [];
  const rows = draft.tree.sets.map((set) => {
    const name = `<td>${esc(setName(set, ctx.orgFor))}</td>`;
    const counts = countsOf(draft, set, ctx.ignoreTripNo);
    if (!counts) return `<tr>${name}<td colspan="${offered.length}" class="imp-red">${esc(t('impTfFork'))}</td></tr>`;
    if (!ctx.ignoreTripNo && counts.merge === counts['as-is'] && counts.numbers < counts.merge) notes.push(t('impTfNumbers', setName(set, ctx.orgFor), counts.numbers));
    return `<tr>${name}${offered.map((tf) => `<td${tf === chosen ? ' class="on"' : ''}>${counts[tf]}</td>`).join('')}</tr>`;
  }).join('');
  return `<div class="imp-tf-row"><div class="imp-tf-pick">
    <div class="imp-tf-choice" role="radiogroup" aria-label="${esc(t('impTfSection'))}">${choice}</div>
    <label class="n2-check" title="${esc(t('impSetIgnoreHint'))}"><input type="checkbox" class="imp-tf-ignore"${ctx.ignoreTripNo ? ' checked' : ''}> <b>${esc(t('impSetIgnore'))}</b></label>
    </div>
    <table class="imp-tf-table"><thead><tr><th>${esc(t('impSetName'))}</th>${offered.map((tf) => `<th>${esc(t(`impTf_${tf}`))}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody></table></div>
    ${notes.length ? `<div class="imp-tf-note">${notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}`;
}

/** What to fix or look at, and the rest of the line as it will land. @param {LineViewContext} ctx @param {Issue[]} issues */
function checkSection(ctx, issues) {
  const f = factsOf(ctx.check.draft);
  const issueList = issues.length
    ? `<ul class="imp-issues">${issues.map((i, n) => `<li class="imp-${i.level}" data-issue="${n}"><span class="imp-dot imp-${i.level}" aria-hidden="true"></span>${esc(ctx.issueText(i))}</li>`).join('')}</ul>`
    : `<p>${esc(t('impLineAllGood'))}</p>`;
  const signs = f.signs.length
    ? `<ul class="imp-chk-list">${f.signs.map((s) => `<li${s.viaWord ? ' class="imp-amber"' : ''}><span class="imp-chk-what">${s.viaWord ? '⚠ ' : ''}«${esc(s.text)}»${s.vias.length ? ` <small>${esc(t('impChkVias', s.vias.join(', ')))}</small>` : ''}${s.rewrittenFrom ? ` <small>${esc(t('impChkWas', s.rewrittenFrom))}</small>` : ''}</span>`
      + `<span class="imp-chk-n">${esc(t('impBoardTrips', s.trips))}</span></li>`).join('')}</ul>`
      + (f.signs.some((s) => s.viaWord) ? `<p class="imp-amber imp-chk-do">⚠ ${esc(t('impChkVia'))}</p>` : '')
    : `<p>${esc(t('impChkNoSigns'))}</p>`;
  const notices = f.notices.length || f.unplaced.length
    ? `<ul class="imp-chk-list">${f.notices.map((n) => `<li><span class="imp-chk-what">«${esc(n.text)}»</span><span class="imp-chk-n">${esc(t('impChkOn', n.trips, n.stops))}</span></li>`).join('')}`
      + `${f.unplaced.map((n) => `<li class="imp-amber"><span class="imp-chk-what">⚠ «${esc(n.text)}»</span><span class="imp-chk-n"><small>${esc(n.object)}</small></span></li>`).join('')}</ul>`
      + (f.unplaced.length ? `<p class="imp-amber imp-chk-do">⚠ ${esc(t('impChkUnplaced'))}</p>` : '')
    : `<p>${esc(t('impChkNoNotices'))}</p>`;
  const nb = f.numbers;
  const links = f.links;
  const linkText = !links.pairs ? `<p>${esc(t('impChkLinksNone'))}</p>`
    : `<p>${esc(t('impChkLinksText', links.imported, links.pairs))}</p>${links.missing ? `<p class="imp-amber">${esc(t('impChkLinksMissing', links.missing))}</p>` : ''}`;
  return `<div class="imp-check">
    <div class="imp-chk-sec imp-chk-issues"><h4>${esc(t('impChkIssues'))}</h4>${issueList}</div>
    <div class="imp-chk-sec"><h4>${esc(t('impChkSigns'))}</h4>${signs}</div>
    <div class="imp-chk-sec"><h4>${esc(t('impChkNotices'))}</h4>${notices}</div>
    <div class="imp-chk-sec"><h4>${esc(t('impChkNumbers'))}</h4><p>${esc(t('impChkNumbersText', nb.numbered, nb.trips, nb.first, nb.last))}</p></div>
    <div class="imp-chk-sec"><h4>${esc(t('impChkLinks'))}</h4>${linkText}</div>
  </div>`;
}

// Ruting (routing editor, 2026-10-31, the user's drawing; the page rebuilt 2026-12-21, backlog 165): an editor of its own in
// place of the timetable. Top: the line's table sets and the view switch. Left: the info, layered by what is selected (table
// set → pattern → pattern + leg), the selected journey pattern's stops, and Information (the tip and the legend). Centre: a
// map with its legs and stop names, the table set's other patterns faint, and the action bar at its bottom. Bottom: one
// thumbnail per pattern, framed red / orange / green. The user is in control: opening routes nothing (unless automatic routing
// is on); Route makes a proposal, Keep writes data/links/<line>.json, Reject drops it. While the view is open the rest of the
// app is locked (power tools); the view switch and Esc are the ways out. Vehicle groups (backlog 92, 93,
// 107; design 2026-11-03 §10): each thumbnail has its vehicles beside it; a leg says why it goes round or has no route
// for the vehicle, with the way in OpenStreetMap; the route without limits is drawn red; U-turns are marked.
import { app } from './state.js';
import { itemChipHtml } from './components.js';
import { fillViewSwitch } from './view-switch.js';
import { t } from '../i18n/strings.js';
import { onRefresh, refreshAll, runAction, persistSettings } from './shell.js';
import { AUTO_ICON } from './kind-icons.js';
import { onToolChange, setTool, setLeaveGuard, setToolAvailable, setToolEsc, activeTool } from './power-tools.js';
import { createMapView } from './map-view.js';
import { quayInfo, onQuaysLoaded } from './quays.js';
import { lineState } from './line-info.js';
import { isRoutedLine, profileFor, wayOf } from '../routing/profiles.js';
import { rulesFor } from '../routing/rules.js';
import { decodePolyline } from '../routing/geometry.js';
import { pathOf, turnMarks, arrowPoints } from '../routing/route-marks.js';
import { createRoutingSession } from '../routing/session.js';
import { createRoutingClient } from '../routing/client.js';
import { createTileSource } from '../routing/tile-source.js';
import { emptyLineLinks, writeLineLinks } from '../project/links-store.js';
import { DEFAULT_SETTINGS } from '../project/settings.js';
import { styleUrlFor } from '../core/map-style.js';
import { patternThumb } from '../core/pattern-thumb.js';
import { pruneLineLinks } from '../core/route-patterns.js';
import { hasRoute, endGaps, FAR_WARN_M } from '../core/link-state.js';
import { fit, KINDS } from '../core/vehicle-limits.js';

/** @typedef {[number, number]} LonLat */
/** @typedef {ReturnType<typeof createRoutingSession>} Session */
/** @typedef {(ctx: { code: string, rs: any, setId: number, onProgress: (done: number, total: number) => void }) => Session} SessionFactory */
/** @typedef {import('../core/route-patterns.js').Pattern} Pattern */
/** @typedef {import('../core/link-state.js').SavedLink} SavedLink */

/** The real session: the table set's patterns, the router worker, the project's tile cache. @type {SessionFactory} */
function defaultSession({ code, rs, setId, onProgress }) {
  // the line's network (routing for all modes): its worker and its tile set
  const profile = profileFor(rs?.mode ?? '', rs?.submode ?? '') ?? 'bus';
  return createRoutingSession({ code, rs, setId, onProgress, calendars: app.calendars, lineLinks: app.lineLinks.get(code) ?? emptyLineLinks(code), quayInfo, vehicles: app.vehicles ?? [],
    router: createRoutingClient(undefined, profile),
    tiles: createTileSource({ fs: /** @type {any} */ (app.fs), baseUrl: app.settings.routingTilesUrl || DEFAULT_SETTINGS.routingTilesUrl, set: rulesFor(profile).set }) });
}

/** @type {SessionFactory} */
let makeSession = defaultSession;
/** @type {Session | null} */
let session = null;
let code = '';
/** @type {any} */
let rs = null;
let setId = 0;
/** @type {string | null} */
let selPattern = null;
/** @type {string | null} */
let selLeg = null;
/** @type {number | null} the selected waypoint of the selected leg */
let selWp = null;
let busy = false;
/** How many queued changes of this session are not done yet: the page is busy until the last one is. */
let tasks = 0;
/** What a busy view is waiting for: the map data downloaded so far ('' while it routes). */
let progress = '';
let error = '';
/** The last write of the links file failed: what was kept in this view is not in the file (review F-16). */
let unsaved = false;
let fitFor = '';
/** The pattern's turn marks and arrows, computed again only when its geometry changes (backlog 164). @type {{ key: string, turns: import('../routing/route-marks.js').TurnMark[], arrows: import('../routing/route-marks.js').ArrowPoint[] }} */
let marks = { key: '', turns: [], arrows: [] };
/** What the map was last given (setData re-tiles thousands of points): the map and the turn marks array it holds. @type {{ v: any, marks: any }} */
let pushed = { v: null, marks: null };
/** Changes run one after the other; each session has its own queue (a closed one may never settle: plan-3 final I1). */
let queue = Promise.resolve();
/** @type {import('./map-view.js').MapView | null} */
let view = null;
/** @type {HTMLElement | null} */
let mapEl = null;

const esc = (/** @type {string} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const km = (/** @type {number} */ m) => {
  const s = (m / 1000).toFixed(1);
  return app.settings.lang === 'en' ? s : s.replace('.', ',');
};
const mins = (/** @type {number} */ s) => Math.round(s / 60);
/** The roads of a leg, each once; OSM's "ref;name" reads "162 Ring 1". @param {string[]} roads */
const roadList = (roads) => [...new Set(roads.map((r) => r.replace(/;/g, ' ')).filter(Boolean))].join(', ');
/** A leg's saved or proposed route that can be drawn: routed, or imported (not yet kept). */
const isLink = (/** @type {any} */ l) => hasRoute(l);
const REASON = /** @type {Record<string, string>} */ ({ none: 'rvNone', unroutable: 'rvUnroutable', moved: 'rvMoved', changed: 'rvChanged',
  reconfirm: 'rvReconfirm', unchecked: 'rvUnchecked', imported: 'rvImported' });

/** A size or limit as the UI writes it: one decimal, two where needed, the language's decimal mark. @param {number} n */
const num = (n) => {
  const s = Number.isInteger(Math.round(n * 100) / 10) ? n.toFixed(1) : n.toFixed(2);
  return app.settings.lang === 'en' ? s : s.replace('.', ',');
};
/** @param {import('../core/vehicle-limits.js').LimitAt} l */
const withUnit = (l) => `${num(l.value)} ${l.kind === 'weight' ? 't' : 'm'}`;
/** The key of the link a pattern's leg uses now: a variant or the pair (design §7). @param {any} st @param {string} pair */
const savedKey = (st, pair) => st.legs[st.pattern.keys.indexOf(pair)]?.key ?? pair;
/** "TB (4.0 m) is taller than the 3.7 m clearance on Matrandvegen". @param {any} st @param {import('../core/vehicle-limits.js').LimitAt} l */
function overText(st, l) {
  const size = /** @type {number} */ (st.pattern.group?.[l.kind] ?? 0);
  return t(`rvOver_${l.kind}`, (st.pattern.vehicles ?? []).join(', ') || '—', `${num(size)} ${l.kind === 'weight' ? 't' : 'm'}`, withUnit(l), l.road || t('rvNoName'));
}
/** "0.4 m to spare under the 3.7 m clearance on Matrandvegen". @param {any} st @param {import('../core/vehicle-limits.js').LimitAt} l */
function closeText(st, l) {
  const size = /** @type {number} */ (st.pattern.group?.[l.kind] ?? 0);
  return l.kind === 'weight' ? t('rvClose_weight', withUnit(l), l.road || t('rvNoName')) : t(`rvClose_${l.kind}`, num(l.value - size), withUnit(l), l.road || t('rvNoName'));
}
/** "the 3.7 m clearance on Matrandvegen". @param {import('../core/vehicle-limits.js').LimitAt} l */
const limitText = (l) => t('rvLimit', t(`rvKind_${l.kind}`), withUnit(l), l.road || t('rvNoName'));
/** A line about what blocks a road, with the way in OpenStreetMap; a click fits the map to it. @param {import('../core/vehicle-limits.js').LimitAt} l @param {string} text */
const blockerLine = (l, text) => {
  // numbers only: a saved link file from someone else may hold anything (review 59, F-2)
  const [x, y] = [Number(l.at?.[0]), Number(l.at?.[1])], way = typeof l.way === 'number' && Number.isFinite(l.way) ? l.way : null;
  return `<div class="rv-around"${Number.isFinite(x) && Number.isFinite(y) ? ` data-at="${x},${y}"` : ''}>${esc(text)}${way == null ? '' : ` <a href="https://www.openstreetmap.org/way/${way}" target="_blank" rel="noopener">${esc(t('rvOsm'))}</a>`}</div>`;
};
/** @param {{ road: string, where: string }} u */
const uturnText = (u) => t(`rvUturn_${u.where}`, u.road || t('rvNoName'));

/** @param {any} e */
function message(e) {
  const m = String(e?.message ?? e);
  if (m === 'routing-offline') return t('rtOffline');
  if (m === 'routing-no-set') return t('rtNoSet');
  if (m === 'routing-bad-tile') return t('rtBadTile');
  if (m === 'routing-new-map') return t('rtNewMap');
  if (m === 'routing-crashed') return t('rtCrashed');
  return t('rtFailed', m);
}

const states = () => session?.states() ?? [];
const current = () => states().find((s) => s.pattern.id === selPattern) ?? null;

/** The route a leg has now: the proposal's, else the saved link. @param {any} st @param {string} key @returns {SavedLink | { state: string, error?: string } | undefined} */
function legNow(st, key) {
  return st.proposal?.legs.get(key) ?? session?.file().links[savedKey(st, key)];
}

/** A leg's line on the map: routed, or straight between its stops. @param {Pattern} p @param {number} i @param {any} l */
function coordsOf(p, i, l) {
  if (isLink(l)) return /** @type {LonLat[]} */ (decodePolyline(l.polyline, l.precision ?? 6));
  const a = p.stops[i].quay, b = p.stops[i + 1].quay;
  return a && b ? /** @type {LonLat[]} */ ([[a.lon, a.lat], [b.lon, b.lat]]) : [];
}

/** The waypoints of a leg: set in the proposal, else saved. @param {any} st @param {string} key @returns {LonLat[]} */
const viaOf = (st, key) => st.proposal?.via.get(key) ?? /** @type {any} */ (session?.file().links[savedKey(st, key)])?.via ?? [];

/** How far each end of a leg's line is from its stop, in metres (the proposal's line, else the saved one). @param {any} st @param {number} i @returns {{ from: number, to: number } | null} */
function legGap(st, i) {
  const k = st.pattern.keys[i], l = k ? legNow(st, k) : null;
  return isLink(l) ? endGaps(savedKey(st, /** @type {string} */ (k)), /** @type {any} */ (l), quayInfo) : null;
}
/** Which end of the leg is the far one (0: its first stop, 1: its last). @param {any} st @param {number} i */
function stopGapAt(st, i) {
  const g = legGap(st, i);
  return g && g.to > g.from ? 1 : 0;
}
/** What the open line runs on, as the texts say it: road, track, ferry route or cable (user 2026-12-25). */
const way = () => t('rtWay', wayOf(rs?.mode ?? '', rs?.submode ?? ''));
/** "Stop 12 m from the road" with the metres of the larger end. @param {any} st @param {number} i */
function farText(st, i) {
  const g = legGap(st, i);
  return g ? t('rtFarSnapM', Math.round(Math.max(g.from, g.to)), way()) : t('rtFarSnap', way());
}
/** How far the route is from stop i: the larger of the leg in and the leg out (review 34). @param {any} st @param {number} i */
function stopGap(st, i) {
  return Math.max(i > 0 ? legGap(st, i - 1)?.to ?? 0 : 0, legGap(st, i)?.from ?? 0);
}

/** Why a leg needs a look ('' when it does not). @param {any} st @param {number} i */
function reason(st, i) {
  const leg = st.legs[i], pair = st.pattern.keys[i];
  const p = pair ? st.proposal?.legs.get(pair) : null;
  if (p && !isLink(p)) {
    if (p.state === 'far-snap') return t('rtFarStop', st.pattern.stops[i + (p.stopAt ?? 0)]?.name ?? '', p.metres, way());
    if (p.state === 'no-route-vehicle') return t('rvNoRouteVehicle', (p.around ?? []).map((/** @type {any} */ l) => overText(st, l)).join('; '));
    return p.error ? message({ message: p.error }) : t(p.state === 'no-road' ? 'rtNoRoad' : 'rtNoRoute');
  }
  if (!p && leg.state === 'far') return t('rtFarStop', st.pattern.stops[i + (stopGapAt(st, i) ?? 0)]?.name ?? '', leg.gap, way());
  if (!p && leg.state === 'over') return (leg.over ?? []).map((/** @type {any} */ l) => overText(st, l)).join('; ');
  if (!p && REASON[leg.state]) return t(REASON[leg.state]);
  const l = /** @type {any} */ (pair ? legNow(st, pair) : null);
  return [...(l?.flags ?? []).map((/** @type {string} */ f) => (f === 'detour' ? t('rtDetour') : farText(st, i))), ...closeOf(st, i).map((c) => closeText(st, c))].join(', ');
}

/** The limits a leg's vehicle is close to: on its proposal, else as its state says. @param {any} st @param {number} i @returns {import('../core/vehicle-limits.js').LimitAt[]} */
function closeOf(st, i) {
  const p = st.pattern.keys[i] ? st.proposal?.legs.get(st.pattern.keys[i]) : null;
  return p && isLink(p) ? fit(p.limits, st.pattern.group ?? {}).close : st.legs[i].close ?? [];
}

/** Where along a line a point lies (segment index + fraction), to keep the waypoints in driving order. @param {LonLat[]} line @param {LonLat} p */
function along(line, p) {
  let best = Infinity, at = 0;
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1], [bx, by] = line[i];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const f = len ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len)) : 0;
    const d = (ax + f * dx - p[0]) ** 2 + (ay + f * dy - p[1]) ** 2;
    if (d < best) { best = d; at = i - 1 + f; }
  }
  return at;
}

/** Run a change after the ones before it, then draw. @param {(s: Session) => Promise<void>} fn */
function enqueue(fn) {
  const s = session;
  if (!s) return Promise.resolve();
  busy = true;
  tasks++;
  render();
  queue = queue.then(() => (session === s ? fn(s) : undefined)).catch((e) => { if (session === s) error = message(e); })
    .then(() => { if (session === s) { if (--tasks <= 0) { tasks = 0; busy = false; progress = ''; } render(); restartIfStale(); } });
  return queue;
}

/** NSR answered after this session was made: its patterns were made without those answers. Cleared when acted on, so it cannot loop. */
let staleAnswers = false;
/**
 * Start the session again when NSR's answers arrived after it was made and some pattern is red only for that ("a stop has no NSR
 * position"), once nothing is proposed, running or unsaved (review 35: a routed line looked unrouted until Routing was reopened).
 */
function restartIfStale() {
  if (!staleAnswers || !isOpen || !session || busy || unsaved || session.pending().length) return;
  staleAnswers = false;
  if (session.states().some((st) => st.legs.some((l) => l.state === 'unroutable'))) void start(setId);
}

/** What a links file says, without the accept times. @param {any} f */
const contentOf = (f) => JSON.stringify([f.links, f.snaps, Object.entries(f.patterns ?? {}).map(([k, p]) => [k, { .../** @type {any} */ (p), acceptedAt: 0 }])]);

/** The last write of the links file: a new session waits for it, so it starts from what was saved (final review 3). */
let writing = Promise.resolve();

/**
 * Write the file accept / keep / update all returned — only for the session still open: a result that comes in after
 * the user left (and was asked) is not saved. @param {Session} s @param {import('../project/links-store.js').LineLinks} data
 */
async function write(s, data) {
  const fs = app.fs, c = code;
  if (!fs || session !== s) return;
  const w = runAction(() => writeLineLinks(fs, c, data)).then((ok) => {
    if (ok) app.lineLinks = new Map(app.lineLinks).set(c, data);
    if (session === s) unsaved = !ok; // a failed write stays marked until a write goes through
  });
  writing = w.catch(() => {});
  await w;
}

// ─── Selection ──────────────────────────────────────────────────────────────

/** @param {string | null} id */
function selectPattern(id) {
  if (id === selPattern) return;
  if (selPattern && session?.proposal(selPattern)) {
    if (!confirm(t('rvSwitch'))) return;
    session.discard(selPattern);
  }
  selPattern = id; selLeg = null; selWp = null;
  render();
}

/** @param {string | null} key */
function selectLeg(key) { selLeg = key; selWp = null; render(); }

/** @param {number} id */
function selectSet(id) {
  if (id === setId) return;
  if ((unsaved && !confirm(t('rvLeaveUnsaved'))) || (!unsaved && session?.pending().length && !confirm(t('rvSwitch')))) return;
  start(id);
}

/** New waypoints for the selected leg. @param {string} key @param {LonLat[]} via */
function setVia(key, via) {
  const id = selPattern;
  if (!id) return;
  enqueue(async (s) => {
    await s.setWaypoints(id, key, via);
    // automatic routing: the new waypoints are routed and kept at once; no proposal is left open, whatever happens
    if (!app.settings.autoRoute) return;
    try {
      if (!s.proposal(id)?.legs.has(key)) await s.route(id, key);
      if (!isLink(s.proposal(id)?.legs.get(key))) { s.discard(id); error = t('rtNoRoute'); return; }
      await write(s, await s.accept(id));
    } catch (e) { s.discard(id); throw e; }
  });
}

/** A click on a leg: select it; on the selected leg, add a waypoint. @param {string} key @param {LonLat} at */
function onLeg(key, at) {
  const st = current();
  if (!st || busy) return;
  const i = st.pattern.keys.indexOf(key);
  if (i < 0) return;
  if (selLeg !== key) { selectLeg(key); return; }
  const line = coordsOf(st.pattern, i, legNow(st, key)), via = [...viaOf(st, key)];
  const pos = along(line, at);
  const n = via.filter((v) => along(line, v) < pos).length;
  via.splice(n, 0, at);
  selWp = n;
  setVia(key, via);
}

// ─── Drawing ────────────────────────────────────────────────────────────────

function theme() { return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'; }

function ensureMap() {
  const el = /** @type {HTMLElement | null} */ (document.getElementById('rv-map'));
  if (!el) return null;
  if (!view || mapEl !== el) {
    view = createMapView(el, { style: styleUrlFor(app.settings, theme()), dark: theme() === 'dark' });
    mapEl = el;
    view.onLinkClick((key, at) => { if (session) onLeg(key, at); });
  }
  return view;
}

function drawMap() {
  const v = ensureMap();
  if (!v) return;
  v.resize();
  const st = current();
  /** @type {import('./map-view.js').MapLink[]} */
  const links = [];
  const mine = new Set(st?.pattern.keys ?? []);
  const seen = new Set();
  /** the selected pattern's legs in stop order, for the turn marks and arrows @type {LonLat[][]} */
  const legLines = [];
  for (const o of states()) {
    if (o === st) continue;
    o.pattern.keys.forEach((k, i) => {
      if (!k || mine.has(k) || seen.has(k)) return;
      seen.add(k);
      links.push({ key: k, coords: coordsOf(o.pattern, i, legNow(o, k)), state: 'faint' });
    });
  }
  if (st) {
    st.pattern.keys.forEach((k, i) => {
      const key = k ?? `#${i}`;
      const l = k ? legNow(st, k) : undefined;
      const prop = k ? st.proposal?.legs.get(k) : undefined;
      // The comparison: the saved (or replaced) route dashed under the proposal
      const oldKey = k ? st.proposal?.old.get(k) ?? (prop ? savedKey(st, k) : null) : null;
      const old = oldKey ? session?.file().links[oldKey] : undefined;
      if (old && prop && isLink(old) && old !== prop) links.push({ key: `old:${key}`, coords: /** @type {LonLat[]} */ (decodePolyline(old.polyline, old.precision ?? 6)), state: 'old' });
      const legState = st.legs[i].state;
      // the route it would have taken without limits, red, under the proposal (92)
      const free = /** @type {any} */ (prop)?.free;
      if (free) links.push({ key: `free:${key}`, coords: free, state: 'free' });
      const ok = isLink(l) && (prop || ['routed', 'moved', 'reconfirm', 'unchecked', 'over', 'imported'].includes(legState));
      /** @type {import('./map-view.js').MapLink['state']} */
      const state = key === selLeg ? 'selected' : !ok ? 'failed' : !prop && legState === 'over' ? 'free' : !prop && legState !== 'routed' ? 'stale'
        : /** @type {any} */ (l).flags?.length || closeOf(st, i).length ? 'flagged' : /** @type {any} */ (l).via?.length ? 'via' : 'routed';
      const coords = coordsOf(st.pattern, i, ok ? l : undefined);
      links.push({ key, coords, state });
      legLines.push(coords);
    });
  }
  v.setLinks(links);
  // turn marks and direction arrows on the whole pattern, only when its geometry changed (drawMap runs on every click)
  const markKey = st ? `${st.pattern.id}|${legLines.map((c) => c.flat().join(',')).join(';')}` : '';
  if (marks.key !== markKey) {
    const path = pathOf(legLines);
    marks = st ? { key: markKey, turns: turnMarks(path), arrows: arrowPoints(path) } : { key: '', turns: [], arrows: [] };
  }
  if (pushed.v !== v || pushed.marks !== marks.turns) { v.setTurnMarks(marks.turns); v.setArrows(marks.arrows); pushed = { v, marks: marks.turns }; }
  v.setStopLabels((st?.pattern.stops ?? []).flatMap((s, i) => {
    if (!s.quay) return [];
    const gap = st ? Math.round(stopGap(st, i)) : 0;
    return [{ lon: s.quay.lon, lat: s.quay.lat, name: s.name, n: i + 1, ...(gap > FAR_WARN_M ? { far: t('rtFarSnapM', gap, way()) } : {}) }];
  }));
  const via = st && selLeg ? viaOf(st, selLeg) : [];
  /** @type {{ at: LonLat, road: string, where: string }[]} the U-turns of the pattern's legs (107) */
  const turns = st ? st.pattern.keys.flatMap((k) => { const l = /** @type {any} */ (k ? legNow(st, k) : null); return isLink(l) ? l.uturns ?? [] : []; }) : [];
  v.setMarkers([...via.map(([lon, lat], i) => ({
    lon, lat, html: '', cls: `rt-wp${i === selWp ? ' on' : ''}`, size: 14, z: 900, draggable: true,
    onClick: () => { selWp = i; drawMap(); },
    onContext: () => { const next = [...via]; next.splice(i, 1); selWp = null; if (selLeg) setVia(selLeg, next); },
    onDragEnd: (/** @type {LonLat} */ p) => { const next = [...via]; next[i] = p; selWp = i; if (selLeg) setVia(selLeg, next); },
  })), ...turns.map((u) => ({ lon: u.at[0], lat: u.at[1], html: '↶', cls: 'rv-uturn', size: 18, z: 800, tooltip: esc(uturnText(u)) }))]);
  const fitKey = `${setId}|${selPattern ?? ''}`;
  if (fitFor !== fitKey) {
    const pts = (st ? links.filter((l) => l.state !== 'faint') : links).flatMap((l) => l.coords);
    if (pts.length) { fitFor = fitKey; v.whenReady(() => v.fit(pts, { padding: 40, maxZoom: 15 })); }
  }
}

/** A vehicle as the timetable shows it: its short code on its colour. @param {string} name */
function vehicleChip(name) {
  const v = app.vehicles?.find((x) => x.name === name);
  return itemChipHtml('vehicle', { name, shortCode: v?.shortCode, colour: v?.colour }, { size: 'sm', link: false }).replace('class="ic ', 'class="g-lb-chip ic ');
}

/** The pattern's thumbnail, its trips' vehicles beside it (user 2026-11-03: several may share one). @param {any} st */
function thumb(st) {
  const legs = st.pattern.keys.map((/** @type {string | null} */ k, /** @type {number} */ i) => coordsOf(st.pattern, i, k ? legNow(st, k) : undefined));
  const first = st.pattern.stops[0]?.name ?? '', last = st.pattern.stops.at(-1)?.name ?? '';
  const vehs = /** @type {string[]} */ (st.pattern.vehicles ?? []);
  const chips = vehs.length ? `<div class="rv-vehs">${vehs.slice(0, 4).map(vehicleChip).join('')}${vehs.length > 4 ? `<span class="rv-more" title="${esc(vehs.join(', '))}">+${vehs.length - 4}</span>` : ''}</div>` : '';
  const auto = app.settings.autoRoute && st.pattern.keys.some(Boolean) ? `<span class="rv-auto" title="${esc(t('rvAuto'))}">${AUTO_ICON}</span>` : '';
  return `<div class="rv-tw"><button type="button" class="rv-thumb rv-${st.state}${st.pattern.id === selPattern ? ' on' : ''}${st.proposal ? ' rv-pending' : ''}" data-id="${esc(st.pattern.id)}" title="${esc(`${first} – ${last}`)}">${auto}`
    + `<svg viewBox="0 0 90 56" aria-hidden="true"><path d="${patternThumb(legs, 90, 56)}"/></svg><span>${esc(t('rvStops', st.pattern.stops.length))} · ${esc(t('rvRuns', st.pattern.runs ?? 0))}</span></button>${chips}</div>`;
}

/**
 * Km and seconds of the pattern's legs, by a choice of link per leg. A route taken from a dataset (imported) has a
 * distance but no driving time: then the time is unknown (`s` null) rather than a sum that leaves those legs out.
 * @param {any} st @param {(k: string) => any} pick @returns {{ m: number, s: number | null }}
 */
function totals(st, pick) {
  let m = 0, /** @type {number | null} */ s = 0;
  for (const k of st.pattern.keys) {
    const l = k ? pick(k) : null;
    if (!isLink(l)) continue;
    m += l.distanceM;
    s = s == null || l.seconds == null ? null : s + l.seconds;
  }
  return { m, s };
}

/** "x km, y min", or "x km" when the time is unknown. @param {string} kmText @param {number | null | undefined} s */
const legText = (kmText, s) => (s == null ? t('rtLegKm', kmText) : t('rtLeg', kmText, mins(s)));
/** The pattern's length and time, or its length alone when the time is unknown. @param {string} kmText @param {number | null} s */
const patternText = (kmText, s) => (s == null ? t('rvPatternKmOnly', kmText) : t('rvPatternKm', kmText, mins(s)));

/**
 * The links no trip of the line uses: kept (not exported) until the user removes them, so fixing a typo in the timetable
 * brings the same link back (user 2026-10-31).
 */
function unused() {
  const file = session?.file();
  if (!file || !rs) return 0;
  const next = pruneLineLinks(rs, file, app.vehicles ?? []);
  return next ? Object.keys(file.links).length - Object.keys(next.links).length : 0;
}

function info() {
  const all = states();
  const st = current();
  if (!st) {
    const n = (/** @type {string} */ s) => all.filter((x) => x.state === s).length;
    const keys = new Set(all.flatMap((x) => x.legs.map((/** @type {any} */ l) => l.key).filter(Boolean)));
    const m = [...keys].reduce((sum, k) => { const l = session?.file().links[/** @type {string} */ (k)]; return sum + (isLink(l) ? /** @type {any} */ (l).distanceM : 0); }, 0);
    return `<div class="rv-head">${esc(t('rtTitle'))}</div><div>${esc(t('rvSetSummary', all.length, n('green'), n('orange'), n('red')))}</div>`
      + `<div>${esc(t('rvLegsKm', keys.size, km(m)))}</div>`
      + (unused() ? `<div class="rv-unused-note">${esc(t('rvUnused', unused()))} <button type="button" class="pop-btn rv-unused"${busy ? ' disabled' : ''}>${esc(t('rvRemoveUnused'))}</button></div>` : '');
  }
  const p = st.pattern;
  const now = totals(st, (k) => legNow(st, k));
  let html = `<div class="rv-head">${esc(p.stops[0]?.name)} – ${esc(p.stops.at(-1)?.name)}</div><div>${esc(t('rvStops', p.stops.length))}</div>`
    + `<div>${esc(patternText(km(now.m), now.s))}</div>`;
  if (p.vehicles?.length) {
    const sizes = KINDS.filter((k) => p.group?.[k] != null).map((k) => t(`rvSz_${k}`, num(/** @type {number} */ (p.group[k]))));
    html += `<div>${esc(sizes.length ? t('rvVehicles', p.vehicles.join(', '), sizes.join(', ')) : p.vehicles.join(', '))}</div>`;
  }
  const check = st.legs.map((_, i) => i).filter((i) => reason(st, i));
  if (check.length) {
    html += `<div class="rv-sub">${esc(t('rvToCheck'))}</div><ul class="rv-check">${check.map((i) =>
      `<li data-key="${esc(p.keys[i] ?? '')}" class="rv-${st.state === 'red' && (!isLink(legNow(st, p.keys[i] ?? '')) || st.legs[i].state === 'over' || st.legs[i].state === 'far') ? 'failed' : 'flagged'}">${esc(p.stops[i].name)} – ${esc(p.stops[i + 1].name)}: ${esc(reason(st, i))}</li>`).join('')}</ul>`;
  }
  if (st.proposal) {
    // The comparison: before → after, per leg and for the pattern
    const before = (/** @type {string} */ k) => session?.file().links[st.proposal?.old.get(k) ?? savedKey(st, k)];
    const was = totals(st, before);
    const rows = [...st.proposal.legs.entries()].filter(([, l]) => isLink(l)).map(([k, l]) => {
      const i = p.keys.indexOf(k), b = /** @type {any} */ (before(k));
      const a = /** @type {SavedLink} */ (l);
      // a time only where it is known (an imported route has none)
      const kmPart = `${isLink(b) ? `${km(b.distanceM)} → ` : ''}${km(a.distanceM)} km`;
      const minPart = a.seconds == null ? '' : `, ${isLink(b) && b.seconds != null ? `${mins(b.seconds)} → ` : ''}${mins(a.seconds)} min`;
      return `<li>${esc(p.stops[i]?.name)} – ${esc(p.stops[i + 1]?.name)}: ${esc(kmPart + minPart)}</li>`;
    });
    html += `<div class="rv-proposal"><div>${esc(t('rvProposal'))}</div><div class="rv-sub">${esc(t('rvCompare'))}</div><ul>${rows.join('')}</ul>`
      + `<div>${esc(patternText(`${was.m ? `${km(was.m)} → ` : ''}${km(now.m)}`, now.s))}</div></div>`;
  }
  if (selLeg) {
    const i = p.keys.indexOf(selLeg);
    const l = /** @type {any} */ (legNow(st, selLeg));
    const snaps = session?.file().snaps ?? {};
    const a = /** @type {any} */ (snaps[p.stops[i]?.quay?.quayId ?? '']), z = /** @type {any} */ (snaps[p.stops[i + 1]?.quay?.quayId ?? '']);
    const via = viaOf(st, selLeg);
    const viaPending = via.length && !st.proposal?.legs.has(selLeg) && JSON.stringify(via) !== JSON.stringify(l?.via ?? []);
    html += `<div class="rv-leg-info"><b>${esc(p.stops[i]?.name)} – ${esc(p.stops[i + 1]?.name)}</b>`;
    if (isLink(l)) {
      html += `<div>${esc(legText(km(l.distanceM), l.seconds))}${l.ferryM ? `, ${esc(t('rtFerry', km(l.ferryM)))}` : ''}</div>`
        + `<div>${esc(roadList(l.roads ?? []))}</div>${a && z ? `<div>${esc(t('rtSnaps', Math.round(a.off ?? 0), Math.round(z.off ?? 0)))}</div>` : ''}`;
    }
    if (via.length) html += `<div>${esc(t('rvWaypoints', via.length))}</div>`;
    if (viaPending) html += `<div class="rv-note">${esc(t('rvViaHint'))}</div>`;
    html += legVehicleInfo(st, i, l);
    // what blocks the road (92): over, no route for this vehicle, goes round (proposal), went round (saved)
    const prop = /** @type {any} */ (st.proposal?.legs.get(selLeg));
    /** @type {string[]} */
    let blockers = [];
    if (prop?.state === 'no-route-vehicle') blockers = (prop.around ?? []).map((/** @type {any} */ b) => blockerLine(b, t('rvNoRouteVehicle', overText(st, b))));
    else if (isLink(prop) && prop.around?.length) blockers = prop.around.map((/** @type {any} */ b) => blockerLine(b, t('rvGoesRound', overText(st, b), km(prop.distanceM - (prop.freeM ?? 0)), mins((prop.seconds ?? 0) - (prop.freeS ?? 0)))));
    else if (!prop && st.legs[i].state === 'over') blockers = (st.legs[i].over ?? []).map((/** @type {any} */ b) => blockerLine(b, overText(st, b)));
    else if (!prop && isLink(l) && l.around?.length) blockers = l.around.map((/** @type {any} */ b) => blockerLine(b, t('rvWentRound', limitText(b))));
    html += blockers.join('');
    const why = st.legs[i].state === 'over' && !prop ? '' : reason(st, i);
    if (why && !(prop?.state === 'no-route-vehicle')) html += `<div class="rv-why">${esc(why)}</div>`;
    html += '</div>';
  }
  return html;
}

/**
 * A leg's lowest limits, its U-turns, who else uses its route and the map data it was routed on (design §10).
 * @param {any} st @param {number} i @param {any} l the leg's route now
 */
function legVehicleInfo(st, i, l) {
  if (!isLink(l)) return '';
  let html = '';
  const lows = KINDS.filter((k) => l.limits?.[k]).map((k) => t('rvLowItem', t(`rvKind_${k}`), withUnit(l.limits[k]), l.limits[k].road || t('rvNoName')));
  if (lows.length) html += `<div>${esc(t('rvLowest', lows.join(', ')))}</div>`;
  for (const u of l.uturns ?? []) html += `<div>${esc(uturnText(u))}</div>`;
  const pair = st.pattern.keys[i], key = savedKey(st, pair);
  // who else uses the route: only where the line has vehicle groups (a line without sizes shows as in 2.6.0)
  if (!st.proposal?.legs.has(pair) && states().some((o) => o.pattern.groupKey)) {
    const others = states().filter((o) => o.pattern.id !== st.pattern.id && o.legs.some((/** @type {any} */ lg, /** @type {number} */ j) => o.pattern.keys[j] === pair && lg.key === key
      && !['over', 'none', 'unroutable', 'changed'].includes(lg.state)));
    const who = others.flatMap((o) => (o.pattern.vehicles?.length ? o.pattern.vehicles : [t('rvNoVehicleTrips')]));
    if (who.length) html += `<div>${esc(t('rvShared', [...new Set(who)].join(', ')))}</div>`;
  }
  if (l.tiles?.dataDate) html += `<div class="rv-note">${esc(t('rvMapDate', l.tiles.dataDate))}</div>`;
  return html;
}

/**
 * The action bar at the bottom centre of the map (backlog 165): the spinner and progress while it works; with automatic
 * routing one button back to manual; else Route, or Keep and Reject once there is a proposal. Nothing without a pattern.
 */
function goBar() {
  const b = (/** @type {string} */ cls, /** @type {string} */ key, primary = false) => `<button type="button" class="pop-btn${primary ? ' primary' : ''} ${cls}">${esc(t(key))}</button>`;
  if (busy) return `<div class="rv-busy"><span class="rv-spin" aria-hidden="true"></span>${esc(progress || t('rvWorking'))}</div>`;
  if (app.settings.autoRoute) return `<button type="button" class="pop-btn rv-manual" title="${esc(t('rvManualTip'))}">${esc(t('rvManual'))}</button>`;
  const st = current();
  if (!st || !st.pattern.keys.some(Boolean)) return '';
  if (st.proposal?.legs.size) return b('rv-accept', 'rvAccept', true) + b('rv-reject', 'rvReject');
  // waypoints placed before Route make a proposal with no legs yet: Reject drops them
  return b('rv-route', 'rvRoute', true) + (st.proposal ? b('rv-reject', 'rvReject') : '');
}

/**
 * The table set's rows, each with the pattern's call it is (null: passed) — so the stops are as recognisable as in the
 * timetable (user 2026-10-31). A dwell's arrival row is left out (the call is one stop). Null when the rows do not hold
 * the pattern (then its own stops are listed). @param {Pattern} p @returns {{ name: string, call: number | null }[] | null}
 */
function rowsOf(p) {
  const per = (rs?.periods ?? []).find((/** @type {any} */ x) => x.setId === setId);
  const grid = per ? rs.grids?.[`${per.id}:${setId}`] : null;
  if (!grid) return null;
  let i = 0;
  const rows = grid.stops.filter((/** @type {any} */ r) => !r.isDwellArr).map((/** @type {any} */ r) => {
    const call = i < p.stops.length && String(r.stopId ?? '') === p.stops[i].stopId ? i++ : null;
    return { name: String(r.name ?? ''), call };
  });
  return i === p.stops.length ? rows : null;
}

function stopList() {
  const st = current();
  if (!st) return `<div class="rv-pick">${esc(t('rvPick'))}</div>`;
  const p = st.pattern;
  const rows = rowsOf(p) ?? p.stops.map((s, i) => ({ name: s.name, call: /** @type {number | null} */ (i) }));
  /** The leg the rows below a call belong to (-1 before the first call). */
  let leg = -1;
  const bad = (/** @type {number} */ i) => st.legs[i].state !== 'routed' && !(p.keys[i] && isLink(st.proposal?.legs.get(/** @type {string} */ (p.keys[i]))));
  return `<ol>${rows.map((r) => {
    if (r.call === null) {
      const inLeg = leg >= 0 && leg < p.keys.length;
      return `<li class="rv-st rv-pass${inLeg ? ` rv-in${bad(leg) ? ' rv-bad' : ''}` : ''}">| ${esc(r.name)}</li>`;
    }
    const i = r.call;
    leg = i;
    const gap = Math.round(stopGap(st, i));
    let li = `<li class="rv-st${p.stops[i].quay ? '' : ' rv-nopos'}${gap > FAR_WARN_M ? ' rv-farstop' : ''}"><b class="rv-n">${i + 1}</b>${esc(r.name)}${gap > FAR_WARN_M ? ` <span class="rv-farm">${esc(t('rtFarSnapM', gap, way()))}</span>` : ''}</li>`;
    if (i < p.keys.length) {
      const k = p.keys[i];
      li += `<li class="rv-gap${bad(i) ? ' rv-bad' : ''}${k && k === selLeg ? ' on' : ''}"${k ? ` data-key="${esc(k)}"` : ''}></li>`;
    }
    return li;
  }).join('')}</ol>`;
}

function render() {
  const root = document.getElementById('route-view');
  if (!root || !session) return;
  const sets = (rs?.tableSets ?? []).map((/** @type {any} */ s) => `<button type="button" class="rv-set${s.id === setId ? ' on' : ''}" data-set="${s.id}">${esc(s.name || t('tableSetUnnamed'))}</button>`).join('');
  /** @type {HTMLElement} */ (root.querySelector('.rv-sets')).innerHTML = sets;
  fillViewSwitch(/** @type {HTMLElement} */ (root.querySelector('.vs-host')));
  /** @type {HTMLElement} */ (root.querySelector('.rv-stops')).innerHTML = stopList();
  /** @type {HTMLElement} */ (root.querySelector('.rv-info')).innerHTML = info() + (error ? `<div class="rv-error">${esc(error)}</div>` : '')
    + (unsaved ? `<div class="rv-error rv-unsaved">${esc(t('rvNotSaved'))} <button class="rv-resave">${esc(t('rvSaveAgain'))}</button></div>` : '');
  /** @type {HTMLElement} */ (root.querySelector('.rv-go')).innerHTML = goBar();
  /** @type {HTMLElement} */ (root.querySelector('.rv-strip')).innerHTML = states().map(thumb).join('');
  drawMap();
}

// ─── Opening and closing ────────────────────────────────────────────────────

function build() {
  const root = /** @type {HTMLElement} */ (document.getElementById('route-view'));
  // The legend (user 2026-10-31): the map's colours and dashes, built once so it stays open or closed as the user left it
  const lg = /** @type {[string, string][]} */ ([['routed', 'rvLgRouted'], ['via', 'rvLgVia'], ['flagged', 'rvLgCheck'], ['failed', 'rvLgNone'],
    ['free', 'rvLgFree'], ['uturn', 'rvLgUturn'], ['arrow', 'rvLgArrow'], ['back', 'rvLgBack'], ['sharp', 'rvLgSharp'], ['old', 'rvLgOld'], ['selected', 'rvLgSelected'], ['faint', 'rvLgOther']]);
  const legend = `<details class="rv-legend"><summary>${esc(t('rvLegend'))}</summary><div class="rv-hint">${esc(t('rvHint'))}</div><ul>${lg.map(([c, k]) => `<li><i class="rv-lg rv-lg-${c}"></i>${esc(t(k))}</li>`).join('')}</ul></details>`;
  root.innerHTML = `<div class="rv-top"><span class="rv-title">${esc(t('rtTitle'))}</span><div class="rv-sets"></div><span class="vs-sep"></span><div class="vs-host"></div></div>`
    + `<div class="rv-body"><div class="rv-left"><div class="rv-info"></div><div class="rv-stops"></div>${legend}</div><div class="rv-mapwrap"><div id="rv-map"></div><div class="rv-go"></div>`
    + `<div class="rv-attr">${esc(t('rtAttribution'))}</div></div></div>`
    + '<div class="rv-strip"></div>';
  // one named handler: #route-view lasts, so a new function at each opening would pile up (adding the same function again does nothing)
  root.addEventListener('click', onRootClick);
}

/** @param {MouseEvent} e */
function onRootClick(e) {
  const el = /** @type {HTMLElement} */ (e.target);
  const id = selPattern;
  if (el.closest('.rv-around') && !el.closest('a')) {
    // fit the map to what blocks the road (my call, design §10)
    const [lon, lat] = String(/** @type {HTMLElement} */ (el.closest('.rv-around')).dataset.at).split(',').map(Number);
    view?.fit([[lon, lat], [lon, lat]], { padding: 80, maxZoom: 16 });
  }
  // While it routes or saves, the selection stays (final review 3: no switch from under a write, no hidden proposal)
  else if (busy && el.closest('.rv-set, .rv-thumb, .rv-gap, .rv-check li, .rv-go, .rv-unused')) return;
  else if (el.closest('.rv-manual')) { app.settings.autoRoute = false; runAction(persistSettings); render(); }
  else if (el.closest('.rv-unused')) {
    if (confirm(t('rvRemoveUnusedQ', unused()))) enqueue(async (s) => write(s, s.removeUnused()));
  }
  else if (el.closest('.rv-resave')) enqueue(async (s) => write(s, s.file()));
  else if (el.closest('.rv-set')) selectSet(Number(/** @type {HTMLElement} */ (el.closest('.rv-set')).dataset.set));
  else if (el.closest('.rv-thumb')) selectPattern(/** @type {HTMLElement} */ (el.closest('.rv-thumb')).dataset.id ?? null);
  else if (el.closest('.rv-gap[data-key]')) selectLeg(/** @type {HTMLElement} */ (el.closest('.rv-gap')).dataset.key ?? null);
  else if (el.closest('.rv-check li[data-key]')) selectLeg(/** @type {HTMLElement} */ (el.closest('li')).dataset.key || null);
  else if (busy || !id) return;
  else if (el.closest('.rv-route')) { const leg = selLeg ?? undefined; enqueue((s) => s.route(id, leg)); }
  else if (el.closest('.rv-accept')) enqueue(async (s) => write(s, await s.accept(id)));
  // Reject: the proposal goes, nothing is written, the saved route stays as it was (user 2026-12-21)
  else if (el.closest('.rv-reject')) { session?.discard(id); render(); }
}

let starts = 0;
/** A session on table set `id`, once the last write has landed. @param {number} id */
async function start(id) {
  session?.close();
  session = null;
  const n = ++starts;
  await writing;
  if (n !== starts || !isOpen) return;
  setId = id;
  selPattern = null; selLeg = null; selWp = null; error = ''; unsaved = false; busy = false; tasks = 0; fitFor = '';
  marks = { key: '', turns: [], arrows: [] };
  queue = Promise.resolve();
  session = makeSession({ code, rs, setId, onProgress: (done, total) => { progress = done < total ? t('rvFetching', done, total) : t('rvRoutingNow'); render(); } });
  const s = session;
  render();
  // the automatic check (design §8): limits along saved routes, written at once when it found any
  // automatic routing (backlog 165): then every pattern that is not green is routed and kept, written only when something changed
  enqueue(async () => {
    await s.open();
    const f = await s.checkLimits?.();
    if (f) await write(s, f);
    if (app.settings.autoRoute) {
      // what a failed update had kept before it failed is written too; the same result routed again (a new accept time) is no change
      const before = contentOf(s.file());
      /** @type {import('../project/links-store.js').LineLinks | null} */
      let after = null;
      try { after = await s.updateAll(); } finally { after = after ?? s.file(); if (contentOf(after) !== before) await write(s, after); }
    }
  });
}

let isOpen = false;

function open() {
  rs = app.activeRoute ? lineState(app.activeRoute) : null;
  if (!rs || !app.activeRoute) { setTool(''); return; }
  code = app.activeRoute;
  isOpen = true;
  document.body.classList.add('route-on');
  build();
  start(rs.activeSet);
}

function close() {
  isOpen = false;
  unsaved = false;
  session?.close();
  session = null;
  document.body.classList.remove('route-on');
  const root = document.getElementById('route-view');
  if (root) root.replaceChildren();
  // the map keeps itself alive until it is taken down (a window listener, a WebGL context): one per opening was left behind (review 58, F-9)
  try { view?.destroy(); } catch { /* the page is going away */ }
  view = null; mapEl = null;
  refreshAll();
}

/** Esc steps back: the leg, then the pattern; with nothing selected the view closes. */
function stepBack() {
  if (selLeg) { selectLeg(null); return true; }
  if (selPattern) { selectPattern(null); return true; }
  return false;
}

/** @param {{ createSession?: SessionFactory }} [opts] a test can hand in its own session */
export function initRouteView({ createSession } = {}) {
  makeSession = createSession ?? defaultSession;
  if (isOpen) close();
  // Leaving with a proposal, or while it routes or saves, asks first
  setLeaveGuard('route', () => !session || (!busy && !unsaved && !session.pending().length) || confirm(t(unsaved ? 'rvLeaveUnsaved' : 'rvLeave')));
  setToolEsc('route', stepBack);
  const available = () => setToolAvailable('route', isRoutedLine(app.routeState), t('ptRouteNoRoad'));
  available();
  if (wired) return;
  wired = true;
  onRefresh(available);
  onQuaysLoaded(() => { staleAnswers = true; restartIfStale(); });
  // reloading the page with a proposal open, or while it routes or saves, asks first (review 58, F-15)
  window.addEventListener('beforeunload', (e) => {
    if (isOpen && session && (session.pending().length || busy || unsaved)) { e.preventDefault(); e.returnValue = ''; }
  });
  onToolChange((name) => {
    if (name === 'route' && !isOpen) open();
    else if (name !== 'route' && isOpen) close();
  });
  // Delete or Backspace removes the selected waypoint (only while one is selected)
  document.addEventListener('keydown', (e) => {
    if (activeTool() !== 'route' || selWp == null || !selLeg || (e.key !== 'Delete' && e.key !== 'Backspace')) return;
    const st = current();
    if (!st) return;
    e.preventDefault(); e.stopPropagation();
    const via = [...viaOf(st, selLeg)];
    via.splice(selWp, 1);
    selWp = null;
    setVia(selLeg, via);
  }, true);
}
let wired = false;

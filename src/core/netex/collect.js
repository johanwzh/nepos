// NeTEx data collection, ported from Nepos 1.5.7 (that file is not in this repository).
// Pure: takes the parsed routes and stop database as input instead of reading app state.
import { journeyIndex } from './hub-interchanges.js';
import { journeyStops, routeHasTrips } from './journeys.js';
import { expandRoute } from '../blocks.js';
import { unionDays, tripDays, isoDate } from '../calendars.js';
import { findRole, exportOrgId, netexOrgId } from '../orgs.js';
import { destSegments, destKey } from '../destinations.js';
import { uuid5 } from '../uuid5.js';
import { profileFor } from '../../routing/profiles.js';
import { isExportable } from '../link-state.js';
import { linkForTrip, groupOfKey } from '../vehicle-links.js';
import { networkIsValid } from '../networks.js';
import { tripVehicleRef, normalizeVehicle } from '../vehicles.js';

/**
 * Collect everything the NeTEx files need from the parsed routes. Stops are identified by their
 * stop ID in the route file (an NSR Quay ID); rows without one are left out. ServiceLinks come from each line's own
 * links (data/links/<code>.json, 2.6): a JourneyPattern gets them only when every pair of it has an exportable link.
 * @param {{ codespace: string, routes: { code: string, rs: any }[],
 *           orgs?: import('../orgs.js').Company[], orgMode?: 'codespace' | 'nog',
 *           brandings?: import('../../project/brandings-store.js').Branding[],
 *           calendars?: import('../calendars.js').Calendar[],
 *           links?: Map<string, import('../../project/links-store.js').LineLinks>, quayInfo?: Map<string, any>, vehicles?: any[], groups?: import('../networks.js').Group[] }} input
 *   vehicles: a trip's vehicle group picks its links (backlog 93); groups: the project's GroupOfLines to write (backlog 132)
 */
export function collectNeTExData({ codespace, routes: inputRoutes, orgs: orgList = [], orgMode = 'codespace', brandings: brandingList = [], calendars: calendarList = [], links = undefined, quayInfo = new Map(), vehicles = [], groups: groupList = [] }) {
    const cs = codespace || '1869';

    // Routes without a trip (two or more calls, running on some day) have nothing to export: no line file at all (review 27)
    // A block's trips are ordinary trips here (power tools spec 2026-10-24), after the real columns
    const routes = inputRoutes.map((r) => ({ ...r, rs: expandRoute(r.rs) })).filter(({ rs }) => rs && rs.periods?.length && routeHasTrips(rs, calendarList.length ? calendarList : undefined)); // a project with no calendar at all is stopped by the check (no-calendar): its trips' days are not asked for

    // Brandings used by the exported lines (line header spec §6)
    const brandings = new Map();
    for (const { rs } of routes) {
        const b = brandingList.find((x) => x.id === rs.brandingId);
        if (b) brandings.set(b.id, b);
    }

    /**
     * How one #SEK organisation is written for a role (organisations spec §6). An ID that is not in
     * the project copy with that role falls back to the route file, as before.
     * @param {{ orgId: string, name?: string }} s
     * @param {'Authority' | 'Operator'} role
     */
    function orgFor(s, role) {
        const hit = findRole(orgList, s.orgId);
        if (hit && hit.role === role.toLowerCase()) {
            const id = exportOrgId(hit.entry, hit.role, orgMode, cs);
            return { id, networkKey: id, name: hit.company.name, company: hit.company, entry: hit.entry };
        }
        return { id: netexOrgId(s.orgId, role, cs), networkKey: String(s.orgId), name: s.name || `Org ${s.orgId}`, company: null, entry: null };
    }
    const orgs = new Map(); // `${role}:${id}` → orgFor(...) + role, in order of first use
    for (const { rs } of routes) {
        for (const s of rs.sek||[]) {
            for (const role of /** @type {('Authority' | 'Operator')[]} */ (['Authority', 'Operator'])) {
                if (!(role === 'Authority' ? s.isAuthority : s.isOperator)) continue;
                const out = orgFor(s, role);
                if (!orgs.has(`${role}:${out.id}`)) orgs.set(`${role}:${out.id}`, { ...out, role });
            }
        }
    }
    /** A table set's own operator is an operator of the delivery like the line's, once one of its trips refers to it. @param {string} orgId */
    const addSetOperator = (orgId) => {
        const out = orgFor({ orgId }, 'Operator');
        if (!orgs.has(`Operator:${out.id}`)) orgs.set(`Operator:${out.id}`, { ...out, role: 'Operator' });
    };

    // The custom Networks the exported lines carry (backlog 132): a line whose Authority is not the Network's falls back to
    // its Authority's own Network (the export check blocks that case first). Written by name.
    /** @type {Map<string, { network: import('../networks.js').Network, authorityOut: string }>} */
    const networks = new Map();
    for (const { rs } of routes) {
        const first = (rs.sek || []).find((/** @type {any} */ s) => s.isAuthority);
        if (!rs.network || !first || !networkIsValid(rs.network, String(first.orgId))) continue;
        if (!networks.has(rs.network.id)) networks.set(rs.network.id, { network: rs.network, authorityOut: orgFor(first, 'Authority').id });
    }
    // Groups with at least one exported line, their members in the order of the export
    const exportedCodes = new Set(routes.map((r) => r.code));
    const groups = groupList.map((g) => ({ ...g, lines: g.lines.filter((c) => exportedCodes.has(c)) })).filter((g) => g.lines.length && g.name.trim());

    // Used stops, destination displays, and each exported trip's operating days: the period's
    // calendars ∩ the column's day code (timetable structure spec §5).
    const usedStops = new Map();  // stopId → {id, name} (name from the first row that uses it)
    /** @type {Map<string, { id: string, text: string, viaIds: string[] }>} destKey → one DestinationDisplay */
    const destDisps = new Map();
    /** A destination's DestinationDisplay ID; its vias are displays of their own. @param {import('../destinations.js').Dest} d @returns {string} */
    const destDispId = (d) => {
        const key = destKey(d);
        const known = destDisps.get(key);
        if (known) return known.id;
        const viaIds = d.vias.map((v) => destDispId({ text: v, vias: [] }));
        const id = `${cs}:DestinationDisplay:${uuid5(`dd|${key}`)}`;
        destDisps.set(key, { id, text: d.text, viaIds });
        return id;
    };
    const operDays  = new Map();  // YYYYMMDD → {ntxId, date: YYYY-MM-DD}
    const colDays   = new Map();  // column object → its operating days (YYYYMMDD, sorted)

    for (const { rs } of routes) {
        for (const per of rs.periods||[]) {
            const grid = rs.grids[`${per.id}:${per.setId}`]||{stops:[],cols:[]};
            const periodDays = unionDays(calendarList.filter((c) => per.calendarIds.includes(c.id)));
            const setOperator = (rs.tableSets||[]).find((/** @type {any} */ s) => s.id === per.setId)?.operator;
            // From the same definition of a trip that genLineXml uses (journeys.js).
            for (const col of grid.cols||[]) {
                const calls = journeyStops(grid, col);
                if (calls.length < 2) continue;
                for (const call of calls) if (!usedStops.has(call.stopId)) usedStops.set(call.stopId, { id: call.stopId, name: call.name });
                for (const seg of destSegments(grid, col)) if (seg.state === 'ok') destDispId(seg.dest);
                const days = tripDays(periodDays, col); // the day code, then the trip's own dates
                colDays.set(col, days);
                if (setOperator && days.length) addSetOperator(setOperator); // a trip that runs on no day is not written
                for (const d of days) if (!operDays.has(d)) operDays.set(d, { ntxId: `${cs}:OperatingDay:${isoDate(d)}`, date: isoDate(d) });
            }
        }
    }
    const allDays = [...operDays.keys()].sort();
    const overallFrom = allDays[0] ?? '', overallTo = allDays[allDays.length - 1] ?? '';

    /** @type {Map<string, { id: string, key: string, saved: import('../link-state.js').SavedLink, fromId: string, toId: string }>} the ServiceLinks the line files use */
    const usedLinks = new Map();
    /**
     * The ServiceLink IDs of a pattern's consecutive pairs, or null when any pair has no exportable link (then the
     * pattern is written with its points only, never half its links). Registers the links for the shared file. Links
     * belong to the line: two lines with the same pair have a ServiceLink each, keyed `code|key`. A trip's vehicle group
     * picks the link of each pair (a variant, design 2026-11-03 §7).
     * @param {any} rs @param {{ stopId: string }[]} stopList @param {string} code the line's code @param {string} [vehicle] the trip's vehicle
     */
    function linkRefsFor(rs, stopList, code, vehicle = '') {
        const profile = profileFor(rs?.mode ?? '', rs?.submode ?? '');
        const own = links?.get(code)?.links;
        if (!own || !profile || stopList.length < 2) return null;
        const found = [];
        for (let i = 1; i < stopList.length; i++) {
            const pair = `${stopList[i - 1].stopId}|${stopList[i].stopId}|${profile}`;
            const { key: chosen, link } = linkForTrip(pair, vehicle, own, { vehicles, lineMode: String(rs?.mode ?? '') });
            const key = chosen ?? pair, saved = link ?? undefined;
            if (!saved || !isExportable(key, saved, quayInfo)) return null;
            found.push({ id: `${cs}:ServiceLink:${uuid5(`${code}|${key}`)}`, key: `${code}|${key}`, saved, fromId: stopList[i - 1].stopId, toId: stopList[i].stopId });
        }
        for (const l of found) if (!usedLinks.has(l.key)) usedLinks.set(l.key, l);
        return found.map((l) => l.id);
    }
    /**
     * The variants a trip's legs use, one group key per leg ('' for the plain link), or '' when every leg is plain: trips
     * whose links differ need patterns of their own. @param {any} rs @param {{ stopId: string }[]} stopList @param {string} code @param {string} vehicle
     */
    function linkVariantsFor(rs, stopList, code, vehicle) {
        const profile = profileFor(rs?.mode ?? '', rs?.submode ?? '');
        const own = links?.get(code)?.links;
        if (!own || profile !== 'bus' || !vehicle) return '';
        const groups = stopList.slice(1).map((s, i) => groupOfKey(linkForTrip(`${stopList[i].stopId}|${s.stopId}|bus`, vehicle, own, { vehicles, lineMode: String(rs?.mode ?? '') }).key ?? ''));
        return groups.some(Boolean) ? groups.join(',') : '';
    }
    const allVehicles = vehicles.filter(Boolean).map(normalizeVehicle);
    /** @type {Set<string>} */
    const usedVehicleIds = new Set();
    // Every ServiceJourney the line files will write, so Knutepunkt links can refer to another line's trips
    const journeys = journeyIndex(cs, routes, colDays);
    return { cs, routes, networks, groups, orgs, orgFor, orgMode, brandings, usedStops, destDisps, destDispId, operDays, colDays, overallFrom, overallTo, usedLinks, linkRefsFor, linkVariantsFor, journeys,
        /** The trip's vehicle reference (design 108+123 §5), remembering the vehicle as used. @param {string} name */
        vehicleRefFor: (name) => {
            const v = allVehicles.find((x) => x.name === name);
            const r = v ? tripVehicleRef(v, cs) : null;
            if (r && v) usedVehicleIds.add(v.id);
            return r;
        },
        usedVehicleIds, // filled while the line files are written (they are written before the shared file)
        vehicles: allVehicles };
}

// A made-up line whose patterns branch like a busy town line: the shapes of the first line in pattern-lines.json (made-up
// stop IDs), six outbound patterns that fork between shared stops (three of them end at a school) and four inbound.
// Each outbound pattern has four trips at the same times: two the same in everything (Merge identical makes them one
// column), one on Saturdays (Join day codes joins it too) and one with its own trip number (always kept apart). Each
// inbound pattern has two trips the same except their trip numbers, so Merge identical joins nothing there.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sharedXml, lineXml } from './netex.js';
import { buildZip } from '../../../src/core/zip.js';

// a path from __dirname: in the jsdom environment import.meta.url is not a file URL
const fx = JSON.parse(readFileSync(join(__dirname, 'pattern-lines.json'), 'utf8'));
/** @type {{ id: string, dir: string, trips: number, stops: string[] }[]} */
const PATTERNS = fx.lines[0].patterns;

/** The quay of each block of the hand drawing (first stop): A, B (the school), C, D. @type {Record<string, string>} */
export const DRAWING = fx.drawing;

const num = (/** @type {string} */ quay) => quay.slice('NSR:Quay:'.length);
const SSP = (/** @type {string} */ quay) => `TST:ScheduledStopPoint:${num(quay)}`;
/** A stop's name: "Stopp 9060". @param {string} quay */
export const stopName = (quay) => `Stopp ${num(quay)}`;
const hhmm = (/** @type {number} */ m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:00`;

const quays = [...new Set(PATTERNS.flatMap((p) => p.stops))];
// Drawn routes for the first three stop pairs of the first pattern only: the rest have none
const linked = PATTERNS[0].stops.slice(0, 4);
const linkId = (/** @type {number} */ i) => `TST:ServiceLink:${num(linked[i])}-${num(linked[i + 1])}`;
const pos = (/** @type {string} */ quay) => [10 + Number(num(quay)) / 10000, 59 + Number(num(quay)) / 10000];

export const BRANCHES_SHARED = sharedXml({
  stops: quays.map((q) => ({ id: SSP(q), name: stopName(q), quay: q })),
  dayTypes: [{ id: 'TST:DayType:wd', days: 'Weekdays' }, { id: 'TST:DayType:sat', days: 'Saturday' }],
  periods: [{ id: 'TST:OperatingPeriod:1', from: '2026-01-05', to: '2026-02-01' }],
  dayAssignments: [{ dayType: 'TST:DayType:wd', period: 'TST:OperatingPeriod:1' }, { dayType: 'TST:DayType:sat', period: 'TST:OperatingPeriod:1' }],
  operators: [{ id: 'TST:Operator:1', name: 'Eksempel Buss' }], authorities: [{ id: 'TST:Authority:1', name: 'Eksempel fylke' }],
  networks: [{ id: 'TST:Network:1', name: 'Eksempelnettet', authority: 'TST:Authority:1' }],
  links: [0, 1, 2].map((i) => ({ id: linkId(i), from: SSP(linked[i]), to: SSP(linked[i + 1]), distance: 500, coords: [pos(linked[i]), pos(linked[i + 1])] })),
});

/** @type {import('./netex.js').TTrip[]} */
const trips = [];
PATTERNS.forEach((p, pi) => {
  const base = 6 * 60 + pi * 7;
  const times = p.stops.map((_, j) => (j === p.stops.length - 1 ? /** @type {[string, null]} */ ([hhmm(base + j), null]) : hhmm(base + j)));
  const pattern = `TST:JourneyPattern:${p.id}`;
  const trip = (/** @type {string} */ k, /** @type {string} */ tripNo, /** @type {string} */ day) => trips.push({ id: `TST:ServiceJourney:${p.id}-${k}`, pattern, tripNo, dayTypes: [`TST:DayType:${day}`], times });
  if (p.dir === 'outbound') {
    trip('a', `${101 + pi}`, 'wd');
    trip('b', `${101 + pi}`, 'wd');
    trip('c', `${101 + pi}`, 'sat');
    trip('d', `${201 + pi}`, 'wd');
  } else {
    trip('a', `${301 + pi}`, 'wd');
    trip('e', `${401 + pi}`, 'wd');
  }
});

export const BRANCHES_LINE = lineXml({
  line: { id: 'TST:Line:7', name: 'Nordby – Sørhavn', publicCode: '7', privateCode: '9007', operator: 'TST:Operator:1', network: 'TST:Network:1' },
  routes: [{ id: 'TST:Route:out', direction: 'outbound' }, { id: 'TST:Route:in', direction: 'inbound' }],
  patterns: PATTERNS.map((p, pi) => ({
    id: `TST:JourneyPattern:${p.id}`, route: p.dir === 'outbound' ? 'TST:Route:out' : 'TST:Route:in', points: p.stops.map(SSP),
    ...(pi === 0 ? { links: [0, 1, 2].map(linkId) } : {}),
  })),
  trips,
});

/** The dataset's files, name → text. */
export const BRANCHES_FILES = { '_TST_shared_data.xml': BRANCHES_SHARED, 'TST_TST-Line-7_Nordby-Sorhavn.xml': BRANCHES_LINE };

/** The dataset as a zip (stored, not deflated). */
export function branchesZip() {
  const enc = new TextEncoder();
  return buildZip(Object.entries(BRANCHES_FILES).map(([name, text]) => ({ name, data: enc.encode(text) })));
}

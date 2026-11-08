// A table set's own submode and operator in the export: each ServiceJourney of such a set carries its own
// TransportMode + TransportSubmode and/or OperatorRef, in the order the NeTEx XSD gives (PrivateCode, TransportMode,
// TransportSubmode, … JourneyPatternRef, VehicleTypeRef, OperatorRef, trainNumbers, passingTimes).
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../../src/core/ern/parse.js';
import { buildNeTExFiles } from '../../../src/core/netex/export.js';
import { registerCompanies, projectCopy } from '../../fixtures/orgs.js';

const OP2 = 'NOG:Operator:ddddddddd4'; // Fjord AS in the register fixture
const LINE_OP = 'NOG:Operator:bbbbbbbbbb2';
const uid = (/** @type {number} */ n) => `5f0c2e1a-1111-4aaa-8bbb-${String(n).padStart(12, '0')}`;

/** The project copy with Fjord AS added as an operator, aliases empty (the export gives them the codespace). */
const orgs = () => [...projectCopy(), { ...registerCompanies()[2], authority: null, operator: { .../** @type {any} */ (registerCompanies()[2].operator), alias: '' } }];

/**
 * A line of `mode`/`submode` with one table set per entry of `sets` (the whole #TRA record) and one trip in each,
 * named by `uid(10 + i)`. @param {string[]} sets @param {{ mode?: string, submode?: string, tripNo?: boolean }} [o]
 */
function ern(sets, { mode = 'bus', submode = 'localBus', tripNo = false } = {}) {
  const out = ['#LEV;T;TST', '#RUT;-1;1;Linje;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', `#SEK;${LINE_OP};B;0;1;0;0`, `#TRM;${mode};${submode}`, '#DST;1;B;'];
  sets.forEach((tra, i) => {
    out.push(tra, `#UID;${uid(i + 1)}`, '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', `#UID;${uid(10 + i)}`);
    if (tripNo) out.push('#TTL;-1;0;;10;Turnummer;0', `#TTC;0;;10;${100 + i};128`);
    out.push('#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', `#TRC;0;0${7 + i}00;0;0;0;0;0`, '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', `#TRC;0;0${7 + i}10;0;0;0;0;0`, '#DSK;0;0;;1');
  });
  return out.join('\r\n') + '\r\n';
}

/** @param {string} text @param {{ vehicle?: string, orgMode?: 'codespace' | 'nog' }} [o] */
function build(text, { vehicle = '', orgMode = 'codespace' } = {}) {
  const rs = parseERN(text);
  if (vehicle) for (const g of Object.values(rs.grids)) /** @type {any} */ (g).cols[0].vehicle = vehicle;
  const files = buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: 'r1', rs }], orgs: orgs(), orgMode, brandings: [],
    calendars: [{ id: 'h1', name: 'V', ranges: [['20260101', '20260630']] }], vehicles: vehicle ? [{ name: vehicle, vehicleTypeRef: 'TST:VehicleType:1' }] : [], timestamp: 'x' });
  return { shared: files[0].xml, line: files[1].xml };
}

/** One ServiceJourney's XML, by the trip's index in `ern`. @param {string} line @param {number} i */
function journey(line, i) {
  const at = line.indexOf(`<ServiceJourney id="TST:ServiceJourney:${uid(10 + i)}"`);
  expect(at).toBeGreaterThan(-1);
  return line.slice(at, line.indexOf('</ServiceJourney>', at));
}

describe("a table set's own submode in the export", () => {
  it('writes TransportMode and TransportSubmode on each ServiceJourney of the set, and only there', () => {
    const { line } = build(ern(['#TRA;Rute', '#TRA;Skole;;;;;;;;schoolBus']));
    expect(journey(line, 1)).toMatch(/<TransportMode>bus<\/TransportMode>\s*<TransportSubmode>\s*<BusSubmode>schoolBus<\/BusSubmode>\s*<\/TransportSubmode>\s*<JourneyPatternRef /);
    expect(journey(line, 0)).not.toContain('TransportMode');
    expect(journey(line, 0)).not.toContain('Submode');
  });

  it('names the submode element after the line\'s mode', () => {
    const { line } = build(ern(['#TRA;Rute', '#TRA;Natt;;;;;;;;nightRail'], { mode: 'rail', submode: 'regionalRail' }));
    expect(journey(line, 1)).toContain('<TransportMode>rail</TransportMode>');
    expect(journey(line, 1)).toContain('<RailSubmode>nightRail</RailSubmode>');
  });

  it('writes nothing for a set whose submode is the line\'s', () => {
    const { line } = build(ern(['#TRA;Rute;;;;;;;;localBus']));
    expect(journey(line, 0)).not.toContain('TransportMode');
  });
});

describe("a table set's own operator in the export", () => {
  it('writes OperatorRef on each ServiceJourney of the set, and the operator in the shared data', () => {
    const { shared, line } = build(ern(['#TRA;Rute', `#TRA;Fjord;;;;;;;;;${OP2}`]));
    expect(journey(line, 1)).toMatch(/<JourneyPatternRef [^>]*\/>\s*<OperatorRef ref="TST:Operator:ddddddddd4"\/>\s*<passingTimes>/);
    expect(journey(line, 0)).not.toContain('OperatorRef');
    expect(shared).toContain('<Operator id="TST:Operator:ddddddddd4" version="1">');
    expect(shared).toContain('<Name>Fjord AS</Name>');
    // the line still points to its own operator
    expect(line).toContain('<OperatorRef ref="TST:Operator:bbbbbbbbbb2"/>');
  });

  it('writes the organisation once however many sets use it, and a set with the line\'s operator writes nothing', () => {
    const { shared, line } = build(ern([`#TRA;A;;;;;;;;;${OP2}`, `#TRA;B;;;;;;;;;${OP2}`, `#TRA;C;;;;;;;;;${LINE_OP}`]));
    expect(shared.match(/<Operator id="TST:Operator:ddddddddd4"/g)).toHaveLength(1);
    expect(shared.match(/<Operator id="TST:Operator:bbbbbbbbbb2"/g)).toHaveLength(1);
    expect(journey(line, 0)).toContain('OperatorRef');
    expect(journey(line, 1)).toContain('OperatorRef');
    expect(journey(line, 2)).not.toContain('OperatorRef');
  });

  it('writes the organisation\'s own ID when the project writes NOG references', () => {
    const { line } = build(ern(['#TRA;Rute', `#TRA;Fjord;;;;;;;;;${OP2}`]), { orgMode: 'nog' });
    expect(journey(line, 1)).toContain(`<OperatorRef ref="${OP2}"/>`);
  });
});

describe('both together, with the other trip elements', () => {
  it('keeps the XSD order: PrivateCode, TransportMode, TransportSubmode, JourneyPatternRef, VehicleTypeRef, OperatorRef, trainNumbers, passingTimes', () => {
    const { line } = build(ern(['#TRA;Rute', `#TRA;Natt;;;;;;;;nightRail;${OP2}`], { mode: 'rail', submode: 'regionalRail', tripNo: true }), { vehicle: 'V1' });
    const sj = journey(line, 1);
    const order = ['<PrivateCode>', '<TransportMode>', '<TransportSubmode>', '<JourneyPatternRef ', '<VehicleTypeRef ', '<OperatorRef ', '<trainNumbers>', '<passingTimes>'].map((tag) => sj.indexOf(tag));
    expect(order.every((at) => at > -1)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });
});

describe('an operator nothing refers to', () => {
  it('is not written for a table set with no trips', () => {
    const text = ern(['#TRA;Rute']) + `#TRA;Tom;;;;;;;;;${OP2}\r\n#UID;${uid(8)}\r\n#PER;;;;;;\r\n#KAL;h1\r\n#TAB;0;;;;\r\n`;
    const { shared } = build(text);
    expect(shared).not.toContain('TST:Operator:ddddddddd4');
    expect(shared).toContain('TST:Operator:bbbbbbbbbb2');
  });
});

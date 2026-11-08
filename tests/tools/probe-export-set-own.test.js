// The export probe on a table set's own submode and operator: what the timetable says (the set's submode and
// operator) must be what each ServiceJourney of the set carries in the XML, and nothing else carries them.
import { describe, it, expect } from 'vitest';
import { probeExport } from '../../tools/probe-export/checks.js';
import { buildNeTExFiles } from '../../src/core/netex/export.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { registerCompanies, projectCopy } from '../fixtures/orgs.js';

const FJORD = 'NOG:Operator:ddddddddd4';
const uid = (/** @type {number} */ n) => `5f0c2e1a-1111-4aaa-8bbb-${String(n).padStart(12, '0')}`;
const orgs = () => [...projectCopy(), { ...registerCompanies()[2], authority: null, operator: { .../** @type {any} */ (registerCompanies()[2].operator), alias: '' } }];
const calendars = [{ id: 'h1', name: 'V', ranges: /** @type {[string, string][]} */ ([['20260101', '20260630']]) }];

/** A line with the given mode and one trip in each of the table sets `tras` (whole #TRA records). @param {string} trm @param {string[]} tras */
const lineText = (trm, tras) => [
  '#LEV;T;TST', '#RUT;-1;50;A - B;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', trm, '#DST;1;B;',
  ...tras.flatMap((tra, i) => [
    tra, `#UID;${uid(i + 1)}`, '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', `#UID;${uid(10 + i)}`,
    '#TRL;0;NSR:Quay:1;A;0;-1;-1;-1;0;-1', `#TRC;0;0${7 + i}00;0;0;0;0;0`, '#TRL;1;NSR:Quay:2;B;0;-1;-1;-1;0;-1', `#TRC;0;0${7 + i}10;0;0;0;0;0`, '#DSK;0;0;;1']),
].join('\r\n') + '\r\n';

/** @param {string} text */
const projectOf = (text) => ({ codespace: 'TST', routes: [{ code: '50', text }], calendars, orgs: orgs(), orgMode: /** @type {const} */ ('codespace') });
/** @param {string} text */
const exportOf = (text) => new Map(buildNeTExFiles({ codespace: 'TST', deliveryName: 'T', routes: [{ code: '50', rs: parseERN(text) }], orgs: orgs(), calendars, timestamp: 'x' }).map((f) => [f.name, f.xml]));

/** Local-bus line: its own set, a school-bus set, a set of another operator. */
const BUS = lineText('#TRM;bus;localBus', ['#TRA;Rute', '#TRA;Skole;;;;;;;;schoolBus', `#TRA;Fjord;;;;;;;;;${FJORD}`]);

/** The export of `text` with one replacement inside one trip's ServiceJourney (trip `i`: 0 = the first set). @param {number} i @param {RegExp | string} a @param {string} b @param {string} [text] */
function broken(i, a, b, text = BUS) {
  const files = exportOf(text);
  const name = /** @type {string} */ ([...files.keys()].find((n) => n.includes('-Line-')));
  const xml = /** @type {string} */ (files.get(name));
  const at = xml.indexOf(`<ServiceJourney id="TST:ServiceJourney:${uid(10 + i)}"`);
  const end = xml.indexOf('</ServiceJourney>', at);
  const sj = xml.slice(at, end);
  const out = sj.replace(a, b);
  expect(out).not.toBe(sj);
  files.set(name, xml.slice(0, at) + out + xml.slice(end));
  return files;
}
/** @param {Map<string, string>} files @param {string} [text] the project's line, or '' for the XML alone */
const errorsOf = (files, text = BUS) => probeExport({ files, project: text ? projectOf(text) : undefined }).errors;
const OWN_MODE = /\s*<TransportMode>[\s\S]*?<\/TransportSubmode>/;

describe('the export probe on own submodes and operators', () => {
  it('finds nothing wrong in an export with a school-bus set and a set of another operator', () => {
    expect(errorsOf(exportOf(BUS))).toEqual([]);
    expect(errorsOf(exportOf(BUS), '')).toEqual([]);
  });

  it("works without the project's organisations: then the operator only has to be an operator in the export", () => {
    const project = { codespace: 'TST', routes: [{ code: '50', text: BUS }], calendars };
    expect(probeExport({ files: exportOf(BUS), project }).errors).toEqual([]);
    expect(probeExport({ files: broken(2, /\s*<OperatorRef [^>]*\/>/, ''), project }).errors.some((e) => /operator/i.test(e))).toBe(true);
  });

  it('catches a school-bus trip that lost its mode and submode', () => {
    expect(errorsOf(broken(1, OWN_MODE, '')).some((e) => /schoolBus/.test(e) && /submode/i.test(e))).toBe(true);
  });

  it('catches a submode on a trip of a set that has none', () => {
    const errors = errorsOf(broken(0, '<JourneyPatternRef', '<TransportMode>bus</TransportMode><TransportSubmode><BusSubmode>nightBus</BusSubmode></TransportSubmode><JourneyPatternRef'));
    expect(errors.some((e) => /nightBus/.test(e) && /submode/i.test(e))).toBe(true);
  });

  it("catches another submode than the set's", () => {
    const errors = errorsOf(broken(1, '<BusSubmode>schoolBus</BusSubmode>', '<BusSubmode>nightBus</BusSubmode>'));
    expect(errors.some((e) => /nightBus/.test(e) && /schoolBus/.test(e))).toBe(true);
  });

  it("catches a trip whose mode is not its line's, with and without the project", () => {
    const files = broken(1, '<TransportMode>bus</TransportMode>', '<TransportMode>rail</TransportMode>');
    for (const text of [BUS, '']) expect(errorsOf(files, text).some((e) => /TransportMode/.test(e) && /line/.test(e))).toBe(true);
  });

  it("catches a trip whose submode routes differently from its line's (a water taxi on a road taxi line), also without the project", () => {
    const taxi = lineText('#TRM;taxi;communalTaxi', ['#TRA;Rute', '#TRA;Båt;;;;;;;;waterTaxi']);
    expect(errorsOf(exportOf(taxi), taxi).some((e) => /waterTaxi/.test(e) && /rout/i.test(e))).toBe(true);
    expect(errorsOf(exportOf(taxi), '').some((e) => /waterTaxi/.test(e) && /rout/i.test(e))).toBe(true);
    const fine = lineText('#TRM;taxi;communalTaxi', ['#TRA;Rute', '#TRA;Charter;;;;;;;;charterTaxi']);
    expect(errorsOf(exportOf(fine), fine)).toEqual([]);
  });

  it('catches a trip of the other operator without its OperatorRef, and a reference where none belongs', () => {
    const gone = errorsOf(broken(2, /\s*<OperatorRef [^>]*\/>/, ''));
    expect(gone.some((e) => /operator/i.test(e) && /ddddddddd4/.test(e))).toBe(true);
    const extra = errorsOf(broken(0, '<passingTimes>', '<OperatorRef ref="TST:Operator:ddddddddd4"/><passingTimes>'));
    expect(extra.some((e) => /operator/i.test(e))).toBe(true);
  });

  it("catches another operator than the set's", () => {
    const errors = errorsOf(broken(2, 'TST:Operator:ddddddddd4', 'TST:Operator:bbbbbbbbbb2'));
    expect(errors.some((e) => /operator/i.test(e) && /ddddddddd4/.test(e) && /bbbbbbbbbb2/.test(e))).toBe(true);
  });

  it('catches an OperatorRef that is not an operator, also without the project', () => {
    const files = broken(2, 'TST:Operator:ddddddddd4', 'TST:Authority:aaaaaaaaaa1');
    expect(errorsOf(files, '').some((e) => /OperatorRef/.test(e) && /not an Operator/.test(e))).toBe(true);
  });
});

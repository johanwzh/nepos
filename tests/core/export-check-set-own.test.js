// The export check for a table set's own submode and operator: the submode must be one of the line's mode that routes the
// way the line does, the operator an operator the project and the register know.
import { describe, it, expect } from 'vitest';
import { parseERN } from '../../src/core/ern/parse.js';
import { checkForExport } from '../../src/core/export-check.js';
import { setSubmodeChoices, setSubmodeProblem } from '../../src/core/set-own.js';
import { STRINGS } from '../../src/i18n/strings.js';
import { projectCopy, registerCompanies } from '../fixtures/orgs.js';

const bus = (/** @type {string} */ id, /** @type {string} */ name) => ({ quayId: id, publicCode: 'A', stopPlaceId: 'NSR:StopPlace:1', stopPlaceName: name, mode: 'bus', lat: 0, lon: 0 });
const NSR = new Map([['NSR:Quay:7203', bus('NSR:Quay:7203', 'Jernbanetorget')], ['NSR:Quay:11972', bus('NSR:Quay:11972', 'Oslo bussterminal')]]);
const CAL = 'cccccccc-0000-4000-8000-0000000000c1';
const CALENDARS = [{ id: CAL, name: 'Vinter', ranges: /** @type {[string, string][]} */ ([['20260101', '20260630']]) }];
const ORGS = projectCopy().map((c, n) => ({ ...c,
  authority: c.authority && { ...c.authority, alias: `TST:Authority:${n + 1}` },
  operator: c.operator && { ...c.operator, alias: `TST:Operator:${n + 1}` } }));
const FJORD = 'NOG:Operator:ddddddddd4'; // in the register, not in the project copy

/** A bus line (local bus) with one table set `tra` (the whole record). @param {string} tra @param {string} [trm] */
const route = (tra, trm = '#TRM;bus;localBus') => parseERN([
  '#RUT;-1;50;Jernbanetorget - Oslo bussterminal;;1;', trm,
  '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0',
  '#DST;1;Oslo;',
  tra, '#PER;;;;;;', `#KAL;${CAL}`, '#TAB;0;;;;', '#TUR;0;DX67;0;0;0;0',
  '#TRL;0;NSR:Quay:7203;Jernbanetorget;34;0;-1;-1;34;-1', '#TRC;0;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:11972;Oslo bussterminal;34;0;-1;-1;34;-1', '#TRC;0;0710;0;0;0;0;0',
  '#DSK;0;0;;1',
].join('\r\n') + '\r\n', { lang: 'no' });

/** @param {any} rs @param {object} [extra] */
const check = (rs, extra = {}) => checkForExport({ routes: [{ code: '50', rs, status: 'ok' }], orgs: ORGS, register: registerCompanies(), orgMode: 'codespace', codespace: 'TST', brandings: [], calendars: CALENDARS, orgsProblem: '', quayInfo: NSR, ...extra });
const codes = (/** @type {any[]} */ issues) => issues.map((i) => `${i.level}:${i.code}`);

describe('the export check of a table set\'s own submode', () => {
  it('lets a submode of the line\'s mode through', () => {
    expect(check(route('#TRA;Skole;;;;;;;;schoolBus'))).toEqual([]);
  });

  it('blocks a submode of another mode, saying where', () => {
    const issues = check(route('#TRA;Skole;;;;;;;;regionalRail'));
    expect(codes(issues)).toEqual(['error:set-submode']);
    expect(issues[0]).toMatchObject({ route: '50', detail: 'regionalRail', where: { tableSet: 'Skole', setId: expect.any(Number) } });
  });

  it('blocks a made-up submode', () => {
    expect(codes(check(route('#TRA;Skole;;;;;;;;noSuchBus')))).toEqual(['error:set-submode']);
  });

  it('knows which submodes route alike: a water taxi is a ferry, the other taxis go by road', () => {
    expect(setSubmodeProblem('taxi', 'communalTaxi', 'waterTaxi')).toBe('other-profile');
    expect(setSubmodeProblem('taxi', 'waterTaxi', 'communalTaxi')).toBe('other-profile');
    expect(setSubmodeProblem('taxi', 'communalTaxi', 'charterTaxi')).toBe(null);
    expect(setSubmodeProblem('bus', 'localBus', 'schoolBus')).toBe(null);
    expect(setSubmodeProblem('bus', 'localBus', 'regionalRail')).toBe('not-of-mode');
    expect(setSubmodeProblem('bus', 'localBus', '')).toBe(null);
  });

  it('offers a set the line\'s mode\'s submodes that route alike, and the set\'s own when it is outside the Nordic list', () => {
    expect(setSubmodeChoices('bus', 'localBus')).toContain('schoolBus');
    expect(setSubmodeChoices('bus', 'localBus')).not.toContain('nightRail');
    expect(setSubmodeChoices('taxi', 'communalTaxi')).not.toContain('waterTaxi');
    expect(setSubmodeChoices('taxi', 'waterTaxi')).toEqual(['waterTaxi']);
    expect(setSubmodeChoices('bus', 'localBus', 'postBus')).toContain('postBus');
  });

  it('blocks a set\'s submode that routes differently from the line\'s, as a line with a water taxi on a road one', () => {
    const rs = route('#TRA;Båt;;;;;;;;waterTaxi', '#TRM;taxi;communalTaxi');
    expect(codes(check(rs))).toContain('error:set-submode');
  });

  it('checks nothing when the line has no mode of its own yet beyond the line\'s own errors', () => {
    expect(codes(check(route('#TRA;Skole;;;;;;;;schoolBus', '#TRM;;')))).not.toContain('error:set-submode');
  });
});

describe('the export check of a table set\'s own operator', () => {
  it('lets an operator of the project through', () => {
    expect(check(route('#TRA;Skole;;;;;;;;;NOG:Operator:bbbbbbbbbb2'))).toEqual([]);
  });

  it('blocks an organisation that is not an operator in the register, saying where', () => {
    const issues = check(route('#TRA;Skole;;;;;;;;;NOG:Operator:zzzzzzzzz9'));
    expect(codes(issues)).toEqual(['error:set-operator']);
    expect(issues[0]).toMatchObject({ route: '50', detail: 'NOG:Operator:zzzzzzzzz9', where: { tableSet: 'Skole' } });
  });

  it('blocks an authority given as the operator', () => {
    expect(codes(check(route('#TRA;Skole;;;;;;;;;NOG:Authority:aaaaaaaaaa1')))).toEqual(['error:set-operator']);
  });

  it('blocks an operator the project\'s own list lacks (codespace IDs are written from it), but not with NOG references', () => {
    const rs = () => route(`#TRA;Skole;;;;;;;;;${FJORD}`);
    expect(codes(check(rs()))).toEqual(['error:set-operator']);
    expect(check(rs(), { orgMode: 'nog' })).toEqual([]);
  });

  it('counts the operator as used, so a typed alias that clashes is still found', () => {
    const withFjord = [...ORGS, { ...registerCompanies()[2], authority: null, operator: { .../** @type {any} */ (registerCompanies()[2].operator), alias: 'TST:Operator:2' } }];
    expect(codes(check(route(`#TRA;Skole;;;;;;;;;${FJORD}`), { orgs: withFjord }))).toContain('error:org-alias-duplicate');
  });
});

describe('the texts', () => {
  it('both new codes have a text in both languages, with the value and a way out', () => {
    for (const lang of /** @type {const} */ (['en', 'no'])) {
      for (const code of ['set-submode', 'set-operator']) {
        const text = /** @type {any} */ (STRINGS)[lang][`chk:${code}`];
        expect(typeof text, `${lang} ${code}`).toBe('function');
        expect(text('X')).toContain('X');
      }
    }
  });
});

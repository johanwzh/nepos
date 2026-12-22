// Four places where Nepos read an ERN file differently from what the format says (backlog 167, found by the ERN
// documentation check, Docs 145): a line with no mode, italic and line-above text, a cancelled date with no end date, and
// a maximum wait time above the editor's 60. Files written by Nepos itself read and save exactly as before.
import { describe, it, expect } from 'vitest';
import { sample } from '../../fixtures/sample-project.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';
import { checkForExport } from '../../../src/core/export-check.js';
import { registerCompanies } from '../../fixtures/orgs.js';

const OPTS = { delivery: sample.delivery, orgs: sample.orgs };
/** A file as Nepos 2 writes it: ferry from Bergen to Florø. */
const nepos2 = serializeERN(parseERN(sample.routes[0].text), '10', OPTS);
const save = (/** @type {string} */ text) => serializeERN(parseERN(text), '10', OPTS);
const issues = (/** @type {string} */ text) => checkRouteFile(text).issues.map((i) => `${i.severity}:${i.code}`);
const records = (/** @type {string} */ text, /** @type {string} */ rec) => text.split(/\r?\n/).filter((l) => l.startsWith(`${rec};`));

describe('a line with no mode (167.1)', () => {
  const noMode = nepos2.replace(/#TRM;[^\r\n]*\r\n/, '').replace('#RUT;-1;10;Bergen - Florø;;6;', '#RUT;-1;10;Bergen - Florø;;;');

  it('the fixture is what the test says: no #TRM and no mode code in #RUT', () => {
    expect(records(noMode, '#RUT')).toEqual(['#RUT;-1;10;Bergen - Florø;;;']);
    expect(records(noMode, '#TRM')).toEqual([]);
  });

  it('is read with no mode, not as a ship', () => {
    const rs = parseERN(noMode);
    expect([rs.mode, rs.submode]).toEqual(['', '']);
    expect(rs.transportMode).toBe(0);
  });

  it('a zero in #RUT with no #TRM is no mode too', () => {
    expect(parseERN(noMode.replace('#RUT;-1;10;Bergen - Florø;;;', '#RUT;-1;10;Bergen - Florø;;0;')).mode).toBe('');
  });

  it('the file is fine to open and edit (not damaged, not read-only) and saves as Nepos writes a line with no mode', () => {
    expect(checkRouteFile(noMode).status).toBe('ok');
    expect(records(save(noMode), '#RUT')).toEqual(['#RUT;-1;10;Bergen - Florø;;0;']); // 0: no ERN mode code, as a new line has always been saved
    expect(records(save(noMode), '#TRM')).toEqual([]);
    expect(parseERN(save(noMode)).mode).toBe('');
  });

  it('an explicit zero is fine too', () => {
    const zero = noMode.replace('#RUT;-1;10;Bergen - Florø;;;', '#RUT;-1;10;Bergen - Florø;;0;');
    expect(checkRouteFile(zero).status).toBe('ok');
  });

  it('the export check stops it until a mode is chosen', () => {
    const route = { code: '10', rs: parseERN(noMode), status: 'ok' };
    const out = checkForExport({ routes: [route], orgs: [], register: registerCompanies(), orgMode: 'codespace', codespace: 'TST', brandings: [], calendars: [], orgsProblem: '', quayInfo: new Map() });
    expect(out.map((/** @type {any} */ i) => `${i.level}:${i.code}`)).toContain('error:no-mode');
  });

  it('ordinary files read as before: the #TRM wins, else the ERN code in #RUT', () => {
    expect([parseERN(nepos2).mode, parseERN(nepos2).submode]).toEqual(['water', 'localPassengerFerry']);
    const old = nepos2.replace(/#TRM;[^\r\n]*\r\n/, '').replace('#RUT;-1;10;Bergen - Florø;;6;', '#RUT;-1;10;Bergen - Florø;;13;');
    expect([parseERN(old).mode, parseERN(old).submode]).toEqual(['bus', 'expressBus']);
  });

  it('a mode without an ERN code keeps writing 0 in #RUT, as before', () => {
    const cable = nepos2.replace('#TRM;water;localPassengerFerry', '#TRM;cableway;telecabin').replace('#RUT;-1;10;Bergen - Florø;;6;', '#RUT;-1;10;Bergen - Florø;;0;');
    expect(parseERN(cable).mode).toBe('cableway');
    expect(records(save(cable), '#RUT')).toEqual(['#RUT;-1;10;Bergen - Florø;;0;']);
    expect(checkRouteFile(cable).status).toBe('ok');
  });
});

describe('italic and line-above text on a stop row (167.2)', () => {
  const trl = records(nepos2, '#TRL')[0];
  const styled = (/** @type {number} */ bits) => nepos2.replace(trl, trl.split(';').map((v, i) => (i === 4 ? String(bits) : v)).join(';'));

  it('the fixture row is in the layout ERN 2.0 writes, with typography in field 4', () => {
    expect(trl.split(';')[4]).toMatch(/^(0|2|8|10)$/);
  });

  it('bold and underline are kept, as before', () => {
    expect(checkRouteFile(styled(10)).status).toBe('ok');
    expect(records(save(styled(10)), '#TRL')[0].split(';')[4]).toBe('10');
  });

  it('italic (1) and line above (4) are named to the user as not kept, and the file stays editable', () => {
    for (const bits of [1, 4, 5, 15]) {
      const r = checkRouteFile(styled(bits));
      expect(r.status).toBe('outdated');
      expect(r.issues.map((i) => i.code)).toEqual(['typography-not-kept']);
      expect(r.issues[0].line).toBeGreaterThan(1);
    }
  });

  it('a negative number is read as no style (as the reader does): nothing is dropped, nothing is said (review)', () => {
    expect(checkRouteFile(styled(-1)).status).toBe('ok');
  });

  it('says it once per file, however many rows have them', () => {
    const rows = records(nepos2, '#TRL');
    const all = rows.reduce((text, row) => text.replace(row, row.split(';').map((v, i) => (i === 4 ? '15' : v)).join(';')), nepos2);
    expect(issues(all).filter((c) => c === 'outdated:typography-not-kept')).toHaveLength(1);
  });

  it('a save keeps bold and underline and drops the two styles (what the message says), after which the file is ok', () => {
    const saved = save(styled(15));
    expect(records(saved, '#TRL')[0].split(';')[4]).toBe('10');
    expect(checkRouteFile(saved).status).toBe('ok');
  });

  it("Nepos's older row layout is not touched by this", () => {
    expect(issues(nepos2.replace(trl, '#TRL;0;;Bergen;34;1;-1;-1;0;-1'))).not.toContain('outdated:typography-not-kept');
  });
});

describe('a cancelled date with no end date (167.3)', () => {
  const ins = (/** @type {string} */ rec) => nepos2.replace('#FOT;2;-1;', `${rec}\r\n#FOT;2;-1;`);

  it('is one day: read, checked, saved and read again', () => {
    const text = ins('#INS;0;-1;20270518;');
    const col = Object.values(parseERN(text).grids)[0].cols[0];
    expect(col.cancelled).toEqual([{ from: '20270518', to: '20270518' }]);
    expect(checkRouteFile(text).status).toBe('ok');
    expect(records(save(text), '#INS')).toEqual(['#INS;0;-1;20270518;20270518']);
  });

  it('a zero end date means none, as the date check already says', () => {
    const text = ins('#INS;0;-1;20270518;0');
    expect(Object.values(parseERN(text).grids)[0].cols[0].cancelled).toEqual([{ from: '20270518', to: '20270518' }]);
    expect(checkRouteFile(text).status).toBe('ok');
  });

  it('a range, and a date that is already one day written out, are unchanged', () => {
    expect(checkRouteFile(ins('#INS;0;-1;20270518;20270519')).status).toBe('ok');
    expect(checkRouteFile(ins('#INS;0;-1;20270518;20270518')).status).toBe('ok');
    expect(records(save(ins('#INS;0;-1;20270518;20270519')), '#INS')).toEqual(['#INS;0;-1;20270518;20270519']);
  });

  it('an invalid date is still damaged', () => {
    expect(issues(ins('#INS;0;-1;20270532;'))).toContain('damaged:invalid-date');
  });
});

// 167.4, a maximum wait time above 60 minutes: tests/core/netex/antu-rules.test.js (next to the other wait-time rules).

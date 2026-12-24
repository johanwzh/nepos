// Point 14 of the user's 15 (backlog 153, 2026-12-24): two line files with the same trip IDs stop the export. The message gives both file names, when
// each was last saved, and which name Nepos did not make itself (a copy made by hand or by a sync tool is named otherwise than Nepos's UUID).
import { describe, it, expect } from 'vitest';
import { checkForExport } from '../../src/core/export-check.js';
import { STRINGS, setLang, t } from '../../src/i18n/strings.js';
import { miniErn, gridOf } from '../fixtures/mini-line.js';

const NEPOS = '3f2a8c4e-1b2d-4c3e-9f10-aabbccddeeff', OTHER = '7a1b2c3d-4e5f-4a6b-8c7d-112233445566';
const T1 = Date.parse('2026-12-20T10:15:00'), T2 = Date.parse('2026-12-24T09:05:00');
const mark = (/** @type {string} */ publicCode) => { const { rs } = gridOf(miniErn()); rs.publicCode = publicCode; return rs; };
const check = (/** @type {any[]} */ routes) => checkForExport({ routes, orgs: [], register: null, orgMode: 'codespace', codespace: 'TST', orgsProblem: '', brandings: [], brandingsProblem: '', speedLimits: null,
  calendars: [{ id: 'h1', name: 'V', ranges: /** @type {[string, string][]} */ ([['20260101', '20260630']]) }], quayInfo: new Map() });
const twice = (/** @type {any[]} */ codes, /** @type {(number | null)[]} */ times = [T1, T2]) => check(codes.map((code, i) => ({ code, rs: mark('BUS2'), status: 'ok', savedAt: times[i] })))
  .filter((i) => i.code === 'duplicate-trip-ids');
const detail = (/** @type {any} */ i) => JSON.parse(i.detail);

describe('two line files with the same IDs: the message names the files', () => {
  it('says the line, both file names and when each was last saved; one error, on the later file', () => {
    const found = twice([NEPOS, OTHER]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ level: 'error', route: OTHER });
    expect(detail(found[0])).toEqual({ label: 'BUS2', files: [{ name: NEPOS, savedAt: T1, copy: false }, { name: OTHER, savedAt: T2, copy: false }] });
  });
  it('marks the name Nepos did not make itself as probably the copy', () => {
    const d = detail(twice([NEPOS, 'BUS2 - Copy'])[0]);
    expect(d.files.map((/** @type {any} */ f) => [f.name, f.copy])).toEqual([[NEPOS, false], ['BUS2 - Copy', true]]);
  });
  it('says nothing about a copy when neither name, or both names, are Nepos\'s own', () => {
    for (const names of [['50', '51'], [NEPOS, OTHER]]) expect(detail(twice(names)[0]).files.every((/** @type {any} */ f) => !f.copy)).toBe(true);
  });
  it('a file whose time is not known is named without one', () => {
    const d = detail(twice([NEPOS, OTHER], [null, T2])[0]);
    expect(d.files[0].savedAt).toBe(null);
  });
  it('the line is named by its code, else its name, else the file', () => {
    const named = (/** @type {(rs: any) => void} */ f) => { const rs = mark('BUS2'); f(rs); return rs; };
    const out = check([{ code: NEPOS, rs: named((rs) => { rs.publicCode = ''; rs.privateCode = ''; rs.routeName = 'Alfa - Delta'; }), status: 'ok' }, { code: OTHER, rs: named(() => {}), status: 'ok' }])
      .find((i) => i.code === 'duplicate-trip-ids');
    expect(detail(out).label).toBe('Alfa - Delta'); // the first file's line
  });
});

describe('the message in words', () => {
  const when = (/** @type {number} */ ms) => { const d = new Date(ms); const p = (/** @type {number} */ n) => String(n).padStart(2, '0'); return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`; };
  const issue = () => twice([NEPOS, 'BUS2 - Copy'])[0];
  it('Norwegian: names the line and both files with the time, and says which is probably a copy', () => {
    setLang('no');
    expect(t('chk:duplicate-trip-ids', issue().detail)).toBe(`BUS2 ligger i to filer med samme ID-er, så turene ville blitt levert to ganger. Det avviser Entur. Behold den riktige og slett den andre under Lister: ${NEPOS}.txt (sist lagret ${when(T1)}), BUS2 - Copy.txt (sist lagret ${when(T2)}, trolig en kopi)`);
  });
  it('English', () => {
    setLang('en');
    expect(t('chk:duplicate-trip-ids', issue().detail)).toBe(`BUS2 is in two files with the same IDs, so the trips would be delivered twice. Entur refuses that. Keep the right one and delete the other under Lists: ${NEPOS}.txt (last saved ${when(T1)}), BUS2 - Copy.txt (last saved ${when(T2)}, probably a copy)`);
    setLang('no');
  });
  it('a time that is not known is left out', () => {
    setLang('no');
    expect(t('chk:duplicate-trip-ids', twice([NEPOS, OTHER], [null, null])[0].detail)).toContain(`${NEPOS}.txt, ${OTHER}.txt`);
  });
  it('both languages have the text', () => {
    for (const lang of /** @type {const} */ (['en', 'no'])) expect(typeof (/** @type {any} */ (STRINGS)[lang]['chk:duplicate-trip-ids'])).toBe('function');
  });
});

// Modes and submodes Entur's validator refuses (review 30, backlog 153): not offered, stop the export when a line has one, a warning
// for a table set's own, and told on Import. The lists are Antu's (netex-validator-java ValidateAllowedTransportMode / SubMode).
import { describe, it, expect } from 'vitest';
import { NORDIC_MODES, offeredModes, ANTU_MODES, ANTU_SUBMODES } from '../../src/core/modes.js';
import { STRINGS } from '../../src/i18n/strings.js';
import { CHECK_CODES } from '../../src/core/export-check.js';
import { ern, run } from './netex/review-c-helpers.js';

const antuModes = 'coach bus tram rail metro air taxi water cableway funicular snowAndIce unknown'.split(' ');
const antuSubmodes = ('internationalCoach nationalCoach touristCoach snowCoach localTram cityTram airportLinkBus expressBus localBus nightBus railReplacementBus regionalBus schoolBus '
  + 'sightseeingBus shuttleBus metro highSpeedPassengerService highSpeedVehicleService telecabin funicular international interregionalRail local longDistance nightRail '
  + 'airportLinkRail regionalRail touristRailway helicopterService domesticFlight internationalFlight internationalCarFerry internationalPassengerFerry localCarFerry '
  + 'localPassengerFerry nationalCarFerry sightseeingService charterTaxi communalTaxi waterTaxi unknown').split(' ');

describe("Antu's lists", () => {
  it('are the ones Nepos checks against', () => {
    expect([...ANTU_MODES].sort()).toEqual([...antuModes].sort());
    expect([...ANTU_SUBMODES].sort()).toEqual([...antuSubmodes].sort());
  });
  it('every mode and submode the menu offers is in them (urban railway was not)', () => {
    for (const m of NORDIC_MODES) {
      expect(antuModes, m.mode).toContain(m.mode);
      for (const s of m.submodes) expect(antuSubmodes, `${m.mode} ${s}`).toContain(s);
    }
    expect(NORDIC_MODES.find((m) => m.mode === 'metro')?.submodes).toEqual(['metro']);
  });
  it('the menu for a line that has urban railway still shows it, so the user sees what to change', () => {
    expect(offeredModes('metro', '').find((m) => m.mode === 'metro')?.submodes).toEqual(['metro']);
    expect(offeredModes('metro', 'urbanRailway').find((m) => m.mode === 'metro')?.submodes).toContain('urbanRailway');
  });
});

describe('the export check on a line whose mode or submode Entur refuses', () => {
  const base = ern({ rows: [0, 1], cols: [{ t: ['0700', '0710'] }] });
  const codesOf = (/** @type {(rs: any) => void} */ tweak) => run(base, { tweak }).issues.map((i) => `${i.level}:${i.code}`);
  it('metro with urban railway, and bus with post bus, are errors on the line', () => {
    expect(codesOf((rs) => { rs.mode = 'metro'; rs.submode = 'urbanRailway'; })).toContain('error:submode-refused');
    expect(codesOf((rs) => { rs.mode = 'bus'; rs.submode = 'postBus'; })).toContain('error:submode-refused');
  });
  it('a mode Antu does not list (lift, trolleyBus, ferry) is an error', () => {
    for (const mode of ['lift', 'trolleyBus', 'ferry']) expect(codesOf((rs) => { rs.mode = mode; rs.submode = ''; }), mode).toContain('error:mode-refused');
  });
  it('the modes and submodes Antu lists give nothing', () => {
    for (const [mode, sub] of [['bus', 'localBus'], ['metro', 'metro'], ['water', 'localCarFerry'], ['rail', 'regionalRail'], ['snowAndIce', 'snowCoach']]) {
      expect(codesOf((rs) => { rs.mode = mode; rs.submode = sub; }).filter((c) => /refused/.test(c)), `${mode} ${sub}`).toEqual([]);
    }
  });
  it("a table set's own submode outside the list is a warning (Antu only warns on a ServiceJourney)", () => {
    const c = codesOf((rs) => { rs.mode = 'bus'; rs.submode = 'localBus'; rs.tableSets[0].submode = 'schoolAndPublicServiceBus'; });
    expect(c).toContain('warning:set-submode-refused');
    expect(c).not.toContain('error:set-submode-refused');
    expect(c).not.toContain('error:submode-refused');
  });
  it('the new codes have texts in both languages', () => {
    for (const code of ['mode-refused', 'submode-refused', 'set-submode-refused']) {
      expect(CHECK_CODES).toContain(code);
      for (const lang of ['en', 'no']) expect(/** @type {any} */ (STRINGS)[lang][`chk:${code}`], `${lang} ${code}`).toBeTruthy();
    }
  });
});

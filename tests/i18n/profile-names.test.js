// Analyse's "Routed network" names each routing profile by the string `anProfile_<profile>`. A profile without a string
// showed its raw key on the page (user 2026-12-22: "anProfile_cable"). Every profile profileFor can return needs a name.
import { describe, it, expect } from 'vitest';
import { STRINGS } from '../../src/i18n/strings.js';
import { profileFor } from '../../src/routing/profiles.js';

const MODES = ['bus', 'coach', 'trolleyBus', 'taxi', 'tram', 'rail', 'metro', 'water', 'ferry', 'cableway', 'funicular', 'lift'];
const profiles = [...new Set([...MODES.map((m) => profileFor(m, '')), profileFor('taxi', 'waterTaxi')].filter(Boolean))];

describe('Analyse: the name of every routing profile', () => {
  it('the list covers all six profiles (so a new one fails here, not on the page)', () => {
    expect(profiles.sort()).toEqual(['bus', 'cable', 'ferry', 'metro', 'rail', 'tram']);
  });
  for (const lang of /** @type {const} */ (['no', 'en'])) {
    it(`${lang}: each profile has a real name, never its key`, () => {
      for (const p of profiles) {
        const name = STRINGS[lang][`anProfile_${p}`];
        expect(typeof name, `anProfile_${p}`).toBe('string');
        expect(name, `anProfile_${p}`).toBeTruthy();
        expect(name, `anProfile_${p}`).not.toContain('anProfile_');
      }
    });
  }
});

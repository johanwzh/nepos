// Point 15 A of the user's 15 (backlog 153, 2026-12-25): the texts about a stop far from the road say what the line runs on: road (bus), track (train, tram,
// metro), ferry route (boat), cable (cable car); and that the fault can be in NSR (the stop's position) or in OpenStreetMap (the way).
import { describe, it, expect } from 'vitest';
import { t, setLang } from '../../src/i18n/strings.js';
import { wayOf } from '../../src/routing/profiles.js';

describe('the way a line runs on, by mode', () => {
  it('bus, coach, trolley bus and taxi: road; train, tram, metro: track; boat: ferry route; cable car, funicular, lift: cable', () => {
    expect(['bus', 'coach', 'trolleyBus', 'taxi'].map((m) => wayOf(m, ''))).toEqual(['road', 'road', 'road', 'road']);
    expect(['rail', 'tram', 'metro'].map((m) => wayOf(m, ''))).toEqual(['track', 'track', 'track']);
    expect([wayOf('water', ''), wayOf('ferry', ''), wayOf('taxi', 'waterTaxi')]).toEqual(['fairway', 'fairway', 'fairway']);
    expect(['cableway', 'funicular', 'lift'].map((m) => wayOf(m, ''))).toEqual(['cable', 'cable', 'cable']);
  });
  it('a mode that is not routed (air, other, none) says road, as the router does', () => {
    expect(['air', 'other', ''].map((m) => wayOf(m, ''))).toEqual(['road', 'road', 'road']);
  });
});

describe('the far-stop texts follow the way', () => {
  const far = (/** @type {'road' | 'track' | 'fairway' | 'cable'} */ way) => t('rtFarStop', 'Rådhusbrygge 3', 130, t('rtWay', way));
  it('Norwegian: the final text of the user, with the word of the line', () => {
    setLang('no');
    expect(far('fairway')).toBe('Rådhusbrygge 3 ligger 130 m fra nærmeste farled, så det lages ingen rute. Entur avviser over 100 m. Feilen kan være i NSR (stoppets posisjon) eller i OpenStreetMap (farleden).');
    expect(far('road')).toContain('fra nærmeste vei, så');
    expect(far('road')).toContain('i OpenStreetMap (veien).');
    expect(far('track')).toContain('fra nærmeste spor, så');
    expect(far('track')).toContain('(sporet).');
    expect(far('cable')).toContain('fra nærmeste kabel, så');
    expect(far('cable')).toContain('(kabelen).');
  });
  it('English', () => {
    setLang('en');
    expect(far('fairway')).toBe('Rådhusbrygge 3 is 130 m from the nearest ferry route, so there is no route. Entur refuses over 100 m. The fault can be in NSR (the stop\'s position) or in OpenStreetMap (the ferry route).');
    expect(far('road')).toBe('Rådhusbrygge 3 is 130 m from the nearest road, so there is no route. Entur refuses over 100 m. The fault can be in NSR (the stop\'s position) or in OpenStreetMap (the road).');
    expect(far('track')).toContain('from the nearest track');
    expect(far('cable')).toContain('from the nearest cable');
    setLang('no');
  });
  it('the short texts follow the word too: "Stoppet ligger 35 m fra veien / sporet / farleden / kabelen"', () => {
    setLang('no');
    expect(['road', 'track', 'fairway', 'cable'].map((w) => t('rtFarSnapM', 35, t('rtWay', w)))).toEqual(['Stoppet ligger 35 m fra veien', 'Stoppet ligger 35 m fra sporet', 'Stoppet ligger 35 m fra farleden', 'Stoppet ligger 35 m fra kabelen']);
    expect(t('rtFarSnap', t('rtWay', 'fairway'))).toBe('Stoppet ligger langt fra farleden');
    setLang('en');
    expect(t('rtFarSnapM', 35, t('rtWay', 'fairway'))).toBe('Stop 35 m from the ferry route');
    expect(t('rtFarSnap', t('rtWay', 'track'))).toBe('Stop far from the track');
    setLang('no');
  });
});

import { describe, it, expect } from 'vitest';
import { styleUrlFor, OPENFREEMAP_POSITRON, OPENFREEMAP_DARK, OSM_TILES, ESRI_TILES } from '../../src/core/map-style.js';
const tilesOf = (s) => /** @type {any} */ (s).sources.raster.tiles[0];
const paintOf = (s) => /** @type {any} */ (s).layers[0].paint;

describe('map layers', () => {
  it('default (and old settings without mapLayer): today\'s map', () => {
    expect(styleUrlFor({}, 'light')).toBe(OPENFREEMAP_POSITRON);
    expect(styleUrlFor({ mapLayer: 'vector' }, 'dark')).toBe(OPENFREEMAP_DARK);
  });
  it('OpenStreetMap: bright in light mode, darkened in dark mode', () => {
    expect(tilesOf(styleUrlFor({ mapLayer: 'osm' }, 'light'))).toBe(OSM_TILES);
    expect(paintOf(styleUrlFor({ mapLayer: 'osm' }, 'light'))).toBeUndefined();
    expect(paintOf(styleUrlFor({ mapLayer: 'osm' }, 'dark'))).toMatchObject({ 'raster-brightness-min': 1, 'raster-brightness-max': 0 });
  });
  it('aerial: Esri, the same in both themes', () => {
    expect(tilesOf(styleUrlFor({ mapLayer: 'aerial' }, 'dark'))).toBe(ESRI_TILES);
    expect(ESRI_TILES).toContain('{z}/{y}/{x}');
  });
  it('a custom style URL still wins', () => {
    expect(styleUrlFor({ mapStyleUrl: 'https://x/style.json', mapLayer: 'aerial' }, 'light')).toBe('https://x/style.json');
  });
});

describe('the map credit from a project (review 59, F-3)', () => {
  const credit = (/** @type {any} */ style) => style.sources.raster.attribution;
  it('a custom tile address gets its credit as text: no tag from a project file gets to the page', () => {
    const style = /** @type {any} */ (styleUrlFor({ tileUrl: 'https://t.example/{z}/{x}/{y}.png', tileAttribution: '© <a href="x" onclick="a()" onfocus="b()">Maps</a><img src=x onerror=alert(1)> data' }, 'light'));
    expect(credit(style)).not.toMatch(/[<>]/);
    expect(credit(style)).toContain('Maps');
    expect(credit(style)).toContain('data');
  });
  it('the standard credits keep their link', () => {
    expect(credit(styleUrlFor({ mapLayer: 'osm' }, 'light'))).toContain('<a href="https://www.openstreetmap.org/copyright">');
  });
});

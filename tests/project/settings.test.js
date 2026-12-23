import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText, writeJson } from '../../src/project/fs.js';
import { DEFAULT_SETTINGS, readSettings, writeSettings, readSecrets } from '../../src/project/settings.js';
import { readOrgs, writeOrgs } from '../../src/project/orgs-store.js';
import { backupStamp, uniqueBackupPath } from '../../src/project/layout.js';

describe('settings', () => {
  it('gives the defaults when there is no settings file', async () => {
    expect(await readSettings(createMemoryFs())).toEqual({ settings: { ...DEFAULT_SETTINGS }, recovered: false });
  });

  it('automatic routing (Update all in Ruting) is off unless the user turns it on (routing editor, 2026-10-31)', () => {
    expect(DEFAULT_SETTINGS.autoRoute).toBe(false);
  });

  it('has the published road tiles as the routing tiles address (2.6)', () => {
    expect(DEFAULT_SETTINGS.routingTilesUrl).toBe('https://johanwzh.github.io/nepos-tiles/');
  });

  it('fills in missing keys and keeps unknown ones', async () => {
    const fs = createMemoryFs({ 'private/settings.json': '{"lang":"en","futureThing":42}' });
    const { settings } = await readSettings(fs);
    expect(settings.lang).toBe('en');
    expect(settings.theme).toBe('system');
    expect(settings.futureThing).toBe(42);
  });

  it('falls back to defaults for a corrupt file or invalid values, and says so', async () => {
    expect((await readSettings(createMemoryFs({ 'private/settings.json': '{oops' }))).recovered).toBe(true);
    const r = await readSettings(createMemoryFs({ 'private/settings.json': '{"lang":"de","theme":"blue"}' }));
    expect(r.recovered).toBe(true);
    expect(r.settings.lang).toBe('no');
    expect(r.settings.theme).toBe('system');
  });

  it('writes settings to private/settings.json', async () => {
    const fs = createMemoryFs();
    await writeSettings(fs, { ...DEFAULT_SETTINGS, lang: 'en' });
    expect(JSON.parse(await readText(fs, 'private/settings.json')).lang).toBe('en');
  });

  it('gives an empty secrets object when there is none', async () => {
    expect(await readSecrets(createMemoryFs())).toEqual({ secrets: {}, recovered: false });
  });
});

describe('organisations file', () => {
  it('reads a missing file as an empty list', async () => {
    expect(await readOrgs(createMemoryFs())).toEqual({ orgs: [], error: null });
  });

  it('reports an unreadable file instead of pretending it is empty', async () => {
    expect(await readOrgs(createMemoryFs({ 'data/orgs.json': '[{"id":' }))).toEqual({ orgs: [], error: 'unreadable' });
    expect(await readOrgs(createMemoryFs({ 'data/orgs.json': '{"id":"x"}' }))).toEqual({ orgs: [], error: 'unreadable' });
  });
});

describe('backup names', () => {
  it('stamps local time to the second', () => {
    expect(backupStamp(new Date(2026, 9, 13, 9, 5, 7))).toBe('2026-10-13T090507');
  });

  it('never reuses an existing backup name', async () => {
    const fs = createMemoryFs({ 'data/backups/10.x.txt': 'a', 'data/backups/10.x-2.txt': 'b' });
    expect(await uniqueBackupPath(fs, 'data/backups/10.x', '.txt')).toBe('data/backups/10.x-3.txt');
    expect(await uniqueBackupPath(fs, 'data/backups/20.x', '.txt')).toBe('data/backups/20.x.txt');
  });
});

describe('organisations file entries', () => {
  it('reports entries that are not organisations instead of passing them on', async () => {
    for (const bad of ['[null]', '[5]', '[{"name":"x"}]', '[{"id":7,"name":"x"}]', '[{"id":"RUT:Authority:1"}]']) {
      expect(await readOrgs(createMemoryFs({ 'data/orgs.json': bad }))).toEqual({ orgs: [], error: 'unreadable' });
    }
  });
});

describe('exportAsZip setting', () => {
  it('defaults to a ZIP', async () => {
    const { settings, recovered } = await readSettings(createMemoryFs());
    expect(settings.exportAsZip).toBe(true);
    expect(recovered).toBe(false);
  });

  it('keeps a stored choice and resets a value that is not true or false', async () => {
    const fs = createMemoryFs();
    await writeJson(fs, 'private/settings.json', { exportAsZip: false });
    expect((await readSettings(fs)).settings.exportAsZip).toBe(false);
    await writeJson(fs, 'private/settings.json', { exportAsZip: 'yes' });
    const { settings, recovered } = await readSettings(fs);
    expect(settings.exportAsZip).toBe(true);
    expect(recovered).toBe(true);
  });
});

describe('exportFares setting', () => {
  it('is off by default, keeps a stored choice and resets a value that is not true or false', async () => {
    expect((await readSettings(createMemoryFs())).settings.exportFares).toBe(false);
    const fs = createMemoryFs();
    await writeJson(fs, 'private/settings.json', { exportFares: true });
    expect((await readSettings(fs)).settings.exportFares).toBe(true);
    await writeJson(fs, 'private/settings.json', { exportFares: 'yes' });
    expect((await readSettings(fs)).settings.exportFares).toBe(false);
  });
});

describe('service addresses from a project folder (review 59, F-3)', () => {
  const read = async (/** @type {any} */ stored) => {
    const fs = createMemoryFs();
    await writeJson(fs, 'private/settings.json', stored);
    return readSettings(fs);
  };

  it('keeps https addresses and a local server, whatever the host', async () => {
    const mine = { stopPlacesUrl: 'https://stops.example.org/read', geocoderUrl: 'http://localhost:8080/geocoder', routingTilesUrl: 'http://127.0.0.1:9000/tiles/',
      tileUrl: 'https://tiles.example.org/{z}/{x}/{y}.png', mapStyleUrl: 'https://maps.example.org/style.json' };
    const { settings, recovered } = await read(mine);
    expect(settings).toMatchObject(mine);
    expect(recovered).toBe(false);
  });

  it('puts the standard address back for one that is not https and not a local server, and says the settings were reset', async () => {
    const { settings, recovered } = await read({ stopPlacesUrl: 'http://evil.example/stop-places', geocoderUrl: 'javascript:alert(1)', routingTilesUrl: 'ftp://x.example/', mapStyleUrl: 'data:text/plain,x', tileUrl: 'http://tiles.example/{z}/{x}/{y}.png' });
    expect(settings.stopPlacesUrl).toBe(DEFAULT_SETTINGS.stopPlacesUrl);
    expect(settings.geocoderUrl).toBe(DEFAULT_SETTINGS.geocoderUrl);
    expect(settings.routingTilesUrl).toBe(DEFAULT_SETTINGS.routingTilesUrl);
    expect(settings.mapStyleUrl).toBe('');
    expect(settings.tileUrl).toBe(DEFAULT_SETTINGS.tileUrl);
    expect(recovered).toBe(true);
  });

  it('an address that is not text, or does not parse, is put back too', async () => {
    const { settings } = await read({ stopPlacesUrl: 42, geocoderUrl: 'not a url' });
    expect(settings.stopPlacesUrl).toBe(DEFAULT_SETTINGS.stopPlacesUrl);
    expect(settings.geocoderUrl).toBe(DEFAULT_SETTINGS.geocoderUrl);
  });
});

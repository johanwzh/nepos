import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { createProject } from '../../src/project/create.js';
import { writeRoute, readRoute } from '../../src/project/routes.js';
import { openProject, updateOutdatedRoutes } from '../../src/project/open.js';
import { sample } from '../fixtures/sample-project.js';
import { parseERN } from '../../src/core/ern/parse.js';
import { serializeERN } from '../../src/core/ern/serialize.js';

const now = new Date(2026, 9, 13, 12, 0, 0);
const nepos2Route = serializeERN(parseERN(sample.routes[1].text), '20', { delivery: { name: 'Test', codespace: 'TST' }, orgs: [] });

async function newProject() {
  const fs = createMemoryFs();
  await createProject(fs, { name: 'Test', codespace: 'TST' });
  return fs;
}

describe('speed limits in project.json (review 59, F-2)', () => {
  it('only numbers above zero are kept on opening', async () => {
    const fs = await newProject();
    const meta = JSON.parse(/** @type {string} */ (await readText(fs, 'data/nepos-project.json')));
    await fs.writeBytes('data/nepos-project.json', new TextEncoder().encode(JSON.stringify({ ...meta, speedLimits: { bus: '"><img src=x>', tram: 90, ferry: -5, rail: null, metro: 'fast' } })));
    const opened = await openProject(fs);
    expect(opened.ok && opened.meta.speedLimits).toEqual({ tram: 90 });
  });

  it('a project without speed limits is left as it is', async () => {
    const fs = await newProject();
    const opened = await openProject(fs);
    expect(opened.ok && 'speedLimits' in opened.meta).toBe(false);
  });
});

describe('openProject', () => {
  it('opens a project and checks every route', async () => {
    const fs = await newProject();
    await writeRoute(fs, '20', nepos2Route, { now });
    await writeRoute(fs, '10', sample.routes[0].text, { now });
    const opened = await openProject(fs);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.meta).toEqual({ formatVersion: 1, name: 'Test', codespace: 'TST', orgExportMode: 'codespace' });
    expect(opened.routes.map((r) => [r.code, r.status])).toEqual([['10', 'outdated'], ['20', 'ok']]);
    expect(opened.summary).toEqual({ ok: 1, outdated: 1, damaged: 0 });
    expect(opened.migrated).toBe(false);
    expect(opened.orgsError).toBe(null);
  });

  it('says so when the folder is not a Nepos 2 project', async () => {
    expect(await openProject(createMemoryFs({ 'publicationdelivery.json': '{}' }))).toEqual({ ok: false, reason: 'not-nepos-project' });
  });

  it('refuses a broken project file', async () => {
    expect(await openProject(createMemoryFs({ 'data/nepos-project.json': '{nope' }))).toEqual({ ok: false, reason: 'invalid-project-file' });
    expect(await openProject(createMemoryFs({ 'data/nepos-project.json': '{"name":"x"}' }))).toEqual({ ok: false, reason: 'invalid-project-file' });
  });

  it('refuses an invalid codespace', async () => {
    const fs = createMemoryFs({ 'data/nepos-project.json': '{"formatVersion":1,"name":"x","codespace":"1869"}' });
    expect(await openProject(fs)).toEqual({ ok: false, reason: 'invalid-codespace' });
  });

  it('upper-cases a lower-case codespace', async () => {
    const fs = createMemoryFs({ 'data/nepos-project.json': '{"formatVersion":1,"name":"x","codespace":"abc"}' });
    const opened = await openProject(fs);
    expect(opened.ok && opened.meta.codespace).toBe('ABC');
  });

  it('refuses a project from a newer Nepos without writing anything', async () => {
    const fs = createMemoryFs({ 'data/nepos-project.json': '{"formatVersion":99,"name":"x","codespace":"ABC"}' });
    expect(await openProject(fs, { now })).toEqual({ ok: false, reason: 'newer-format', formatVersion: 99 });
    expect(fs.paths()).toEqual(['data/nepos-project.json']);
  });

  it('reports an unreadable organisations file', async () => {
    const fs = await newProject();
    await fs.writeBytes('data/orgs.json', new TextEncoder().encode('[{'));
    const opened = await openProject(fs);
    expect(opened.ok && opened.orgsError).toBe('unreadable');
  });
});

describe('updateOutdatedRoutes', () => {
  it('rewrites outdated routes in the Nepos 2 format, with a backup', async () => {
    const fs = await newProject();
    await writeRoute(fs, '10', sample.routes[0].text, { now });
    const opened = await openProject(fs);
    if (!opened.ok) throw new Error('should open');
    const updated = await updateOutdatedRoutes(fs, opened, { now });
    expect(updated.map((r) => [r.code, r.status])).toEqual([['10', 'ok']]);
    const text = await readRoute(fs, '10');
    expect(text.startsWith('#LEV;Test;TST\r\n')).toBe(true);
    expect(text).not.toContain('creator@example.invalid');
    const backups = (await fs.list('data/backups')).map((e) => e.name);
    expect(backups).toEqual(['10.2026-10-13T120000.txt']);
    expect(await readText(fs, 'data/backups/10.2026-10-13T120000.txt')).toContain('creator@example.invalid');
  });

  it('never touches a damaged route', async () => {
    const fs = await newProject();
    const damaged = sample.routes[0].text.replace('#TRA;Bergen - Florø\r\n', '#TRA;Bergen - Florø\r\n#KOS;4;x;0\r\n');
    await writeRoute(fs, '10', damaged, { now });
    const opened = await openProject(fs);
    if (!opened.ok) throw new Error('should open');
    expect(opened.routes[0].status).toBe('damaged');
    expect(await updateOutdatedRoutes(fs, opened, { now })).toEqual([]);
    expect(await readRoute(fs, '10')).toBe(damaged);
  });
});

describe('openProject with odd route files', () => {
  it('does not crash on a route file with an upper-case .TXT extension', async () => {
    const fs = await newProject();
    await writeRoute(fs, '20', nepos2Route, { now });
    await fs.writeBytes('data/routes/12.TXT', new TextEncoder().encode('#RUT;-1;12;x;;1;\r\n'));
    const opened = await openProject(fs);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.routes.map((r) => r.code)).toEqual(['20']);
  });
});

describe("openProject: a 2.3 project's routed links", () => {
  it('leaves data/shapes.json on disk, never read (the 2.3 routing was removed in 2.6)', async () => {
    const fs = createMemoryFs();
    await createProject(fs, { name: 'T', codespace: 'TST' });
    const bytes = new TextEncoder().encode(JSON.stringify({ version: 1, shapes: { 'NSR:Quay:1|NSR:Quay:2|bus': { polyline: '', distanceM: 1, status: 'OK' } } }));
    await fs.writeBytes('data/shapes.json', bytes);
    const opened = /** @type {any} */ (await openProject(fs));
    expect(opened.ok).toBe(true);
    expect(opened.shapes).toBeUndefined();
    expect(await fs.readBytes('data/shapes.json')).toEqual(bytes);
  });
});

describe('one unreadable file does not stop the project (review 40, backlog 153)', () => {
  /** A project folder where reading one path fails the way a locked or unreadable file does. @param {(path: string) => boolean} bad */
  const withBad = (fs, bad) => ({ ...fs, readBytes: async (/** @type {string} */ p) => { if (bad(p)) throw new DOMException('not allowed to read', 'NotReadableError'); return fs.readBytes(p); } });

  it('a line file that cannot be read is listed as damaged, and the rest opens', async () => {
    const fs = await newProject();
    await writeRoute(fs, '20', nepos2Route, { now });
    await writeRoute(fs, '30', nepos2Route, { now });
    const opened = await openProject(withBad(fs, (p) => p.endsWith('/30.txt')));
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.routes.map((r) => [r.code, r.status])).toEqual([['20', 'ok'], ['30', 'damaged']]);
    expect(opened.routes[1].issues[0].code).toBe('unreadable-file');
  });
});

describe('an empty JSON file is a missing one', () => {
  it('readText gives null for a file with no bytes (a failed first write used to leave one)', async () => {
    const fs = createMemoryFs({ 'data/x.json': '' });
    expect(await readText(fs, 'data/x.json')).toBeNull();
  });
  it('a project with an empty labels file opens with no labels and no error', async () => {
    const fs = await newProject();
    await fs.writeBytes('data/labels.json', new Uint8Array());
    const opened = await openProject(fs);
    expect(opened.ok).toBe(true);
    if (opened.ok) { expect(opened.labels).toEqual([]); expect(opened.labelsError).toBeNull(); }
  });
});

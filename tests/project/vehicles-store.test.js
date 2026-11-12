import { describe, it, expect } from 'vitest';
import { createMemoryFs, readText } from '../../src/project/fs.js';
import { readVehicles, writeVehicles, newVehicle } from '../../src/project/vehicles-store.js';
import { createProject } from '../../src/project/create.js';
import { openProject } from '../../src/project/open.js';

describe('vehicles (user 2026-10-20)', () => {
  it('writes and reads data/vehicles.json', async () => {
    const fs = createMemoryFs();
    const v = { ...newVehicle(), name: 'Buss 7', colour: '#2f6fb5' };
    await writeVehicles(fs, [v]);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/vehicles.json')))).toEqual([v]);
    expect(await readVehicles(fs)).toEqual({ vehicles: [v], error: null });
  });

  it('a project without the file has no vehicles; a broken file is unreadable', async () => {
    const fs = createMemoryFs();
    expect(await readVehicles(fs)).toEqual({ vehicles: [], error: null });
    await fs.writeBytes('data/vehicles.json', new TextEncoder().encode('[{"id":1}]'));
    expect((await readVehicles(fs)).error).toBe('unreadable');
  });

  it('saving what was read keeps a field this Nepos does not know (an older tab must not strip a newer one\'s data)', async () => {
    const fs = createMemoryFs();
    const stored = [{ id: 'v1', name: 'Buss 7', colour: '#2f6fb5', depot: 'Nord', axles: 3 }];
    await fs.writeBytes('data/vehicles.json', new TextEncoder().encode(JSON.stringify(stored)));
    const { vehicles } = await readVehicles(fs);
    await writeVehicles(fs, vehicles);
    const saved = JSON.parse(/** @type {string} */ (await readText(fs, 'data/vehicles.json')));
    expect(saved).toEqual([expect.objectContaining({ id: 'v1', name: 'Buss 7', depot: 'Nord', axles: 3 })]);
  });

  it('a new vehicle has an ID and a colour', () => {
    expect(newVehicle()).toMatchObject({ id: expect.stringMatching(/^[0-9a-f-]{36}$/), name: '', colour: expect.stringMatching(/^#[0-9a-f]{6}$/) });
  });

  it('comes with the project when it opens', async () => {
    const fs = createMemoryFs();
    await createProject(fs, { name: 'T', codespace: 'TST' });
    await writeVehicles(fs, [{ ...newVehicle(), name: 'Buss 7' }]);
    const r = /** @type {any} */ (await openProject(fs));
    expect(r.vehicles.map((/** @type {any} */ x) => x.name)).toEqual(['Buss 7']);
    expect(r.vehiclesError).toBe(null);
  });
});

describe('vehicles: their own data (user 2026-10-20)', () => {
  it('a new vehicle gets a vehicle type ID in the project\'s codespace', () => {
    expect(newVehicle(0, 'TST').vehicleTypeId).toMatch(/^TST:VehicleType:[0-9a-f-]{36}$/);
  });

  it('a vehicle saved before these fields existed reads with empty fields', async () => {
    const fs = createMemoryFs();
    await fs.writeBytes('data/vehicles.json', new TextEncoder().encode('[{"id":"v1","name":"Buss 7","colour":"#2f6fb5"}]'));
    expect((await readVehicles(fs)).vehicles[0]).toMatchObject({ shortCode: '', transportMode: '', lowFloor: false, seats: null });
  });

  it('a vehicle saved as "ferry" reads as "water" and is written as "water" on the next save (backlog 70)', async () => {
    const fs = createMemoryFs();
    await fs.writeBytes('data/vehicles.json', new TextEncoder().encode('[{"id":"v1","name":"Ferje 1","colour":"#2f6fb5","transportMode":"ferry"}]'));
    const { vehicles } = await readVehicles(fs);
    expect(vehicles[0].transportMode).toBe('water');
    await writeVehicles(fs, vehicles);
    expect(JSON.parse(/** @type {string} */ (await readText(fs, 'data/vehicles.json')))[0].transportMode).toBe('water');
  });
});

describe('trains and compound trains (backlog 108 + 123)', () => {
  it('a written train and compound train read back equal', async () => {
    const { newCompoundTrain, newElement } = await import('../../src/project/vehicles-store.js');
    const fs = createMemoryFs();
    const t = /** @type {any} */ ({ ...newVehicle(0, 'TST'), name: 'Type 73', transportMode: 'rail', isTrain: true, elements: [newElement(1), { ...newElement(2), source: 'pen', penRef: 'PEN:TrainElement:X', orientation: 'backwards' }] });
    const c = { ...newCompoundTrain(1, 'TST'), name: '73+73', trains: [{ vehicleId: t.id, reversed: false }, { vehicleId: t.id, reversed: true }] };
    await writeVehicles(fs, [t, c]);
    const back = await readVehicles(fs);
    expect(back).toEqual({ vehicles: [t, c], error: null });
    expect(back.vehicles[0].elements[1]).toMatchObject({ source: 'pen', orientation: 'backwards' });
    expect(newElement(3)).toMatchObject({ carNumber: '3', passengers: true, source: 'own' });
  });
});

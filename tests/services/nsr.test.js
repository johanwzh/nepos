import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { lookupQuays, getStopPlace, getStopPlaces } from '../../src/services/nsr.js';

const recorded = JSON.parse(readFileSync('tests/fixtures/nsr/stop-places-by-quay.json', 'utf8'));
const opts = { baseUrl: 'https://api.entur.io/stop-places/v1/read/', clientName: 'test-nepos' };

/** A fetch that answers with the recorded response and remembers what it was asked. */
function fakeFetch(body = recorded, { ok = true, status = 200 } = {}) {
  /** @type {{ url: string, headers: any }[]} */
  const calls = [];
  const fn = async (/** @type {string} */ url, /** @type {any} */ init) => {
    calls.push({ url, headers: init?.headers });
    return { ok, status, json: async () => body };
  };
  return { fn, calls };
}

describe('lookupQuays', () => {
  it('asks NSR once for a batch and names the client', async () => {
    const { fn, calls } = fakeFetch();
    await lookupQuays(['NSR:Quay:7203', 'NSR:Quay:563', 'NSR:Quay:999999999'], { ...opts, fetch: fn });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.entur.io/stop-places/v1/read/stop-places?count=3&quayIds=NSR:Quay:7203,NSR:Quay:563,NSR:Quay:999999999');
    expect(calls[0].headers['ET-Client-Name']).toBe('test-nepos');
  });

  it('describes each Quay it found, and gives null for the ones NSR does not know', async () => {
    const { fn } = fakeFetch();
    const result = await lookupQuays(['NSR:Quay:7203', 'NSR:Quay:563', 'NSR:Quay:999999999'], { ...opts, fetch: fn });
    expect(result.get('NSR:Quay:7203')).toEqual({
      quayId: 'NSR:Quay:7203', publicCode: 'A', stopPlaceId: 'NSR:StopPlace:4000', stopPlaceName: 'Jernbanetorget',
      mode: 'bus', lat: 59.911425, lon: 10.749736, privateCode: '', fareZoneIds: [],
    });
    expect(result.get('NSR:Quay:563')?.mode).toBe('rail');
    expect(result.get('NSR:Quay:999999999')).toBe(null);
    expect(result.has('NSR:Quay:570')).toBe(false); // other Quays of the same stop place are not reported
  });

  it('splits long lists into batches of 50 and skips what is not an NSR Quay ID', async () => {
    const { fn, calls } = fakeFetch([]);
    const ids = Array.from({ length: 120 }, (_, i) => `NSR:Quay:${1000 + i}`);
    const result = await lookupQuays([...ids, '101', 'NSR:Quay:1000'], { ...opts, fetch: fn });
    expect(calls.map((c) => new URL(c.url).searchParams.get('count'))).toEqual(['50', '50', '20']);
    expect(result.size).toBe(120);
  });

  it('does not call NSR for an empty list', async () => {
    const { fn, calls } = fakeFetch();
    expect((await lookupQuays([], { ...opts, fetch: fn })).size).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('fails loudly on an error response', async () => {
    const { fn } = fakeFetch({}, { ok: false, status: 503 });
    await expect(lookupQuays(['NSR:Quay:7203'], { ...opts, fetch: fn })).rejects.toThrow('503');
  });
});

describe('lookupQuays when NSR fails (review 35)', () => {
  const ids = Array.from({ length: 120 }, (_, i) => `NSR:Quay:${1000 + i}`);
  /** A fetch where the nth call (1-based) fails 'times' times. */
  const flaky = (/** @type {number} */ nth, /** @type {number} */ times, /** @type {any} */ body = []) => {
    let calls = 0, failed = 0;
    return { calls: () => calls, fn: async () => { calls++; if (calls >= nth && failed < times) { failed++; return { ok: false, status: 503, json: async () => ({}) }; } return { ok: true, status: 200, json: async () => body }; } };
  };
  it('the batches that were answered come with the error, and the failed batch is absent (not "unknown to NSR")', async () => {
    const { fn } = flaky(3, 9);
    const err = await lookupQuays(ids, { ...opts, fetch: fn, retryMs: 0 }).then(() => null, (e) => e);
    expect(err.message).toContain('503');
    expect(err.partial.size).toBe(100);
    expect(err.partial.has('NSR:Quay:1100')).toBe(false);
    expect(err.partial.get('NSR:Quay:1000')).toBe(null);
  });
  it('a failed batch is asked again once, after a pause: one hiccup is no failure', async () => {
    const { fn, calls } = flaky(3, 1);
    const result = await lookupQuays(ids, { ...opts, fetch: fn, retryMs: 0 });
    expect(result.size).toBe(120);
    expect(calls()).toBe(4);
  });
  it('an answer that is not a list is an error, not "NSR knows none of these"', async () => {
    const { fn } = fakeFetch({ errors: ['oops'] });
    const err = await lookupQuays(['NSR:Quay:7203'], { ...opts, fetch: fn, retryMs: 0 }).then(() => null, (e) => e);
    expect(err?.message).toBeTruthy();
    expect(err.partial.size).toBe(0);
  });
  it('a fetch that throws (no network) is an error with what was answered before', async () => {
    let n = 0;
    const fn = async () => { if (++n > 1) throw new TypeError('Failed to fetch'); return { ok: true, status: 200, json: async () => [] }; };
    const err = await lookupQuays(ids, { ...opts, fetch: fn, retryMs: 0 }).then(() => null, (e) => e);
    expect(err.message).toContain('Failed to fetch');
    expect(err.partial.size).toBe(50);
  });
});

describe('getStopPlace', () => {
  const place = JSON.parse(readFileSync('tests/fixtures/nsr/stop-place-4000.json', 'utf8'));

  it('gives the stop place with its Quays', async () => {
    const { fn, calls } = fakeFetch(place);
    const result = await getStopPlace('NSR:StopPlace:4000', { ...opts, fetch: fn });
    expect(calls[0].url).toBe('https://api.entur.io/stop-places/v1/read/stop-places/NSR:StopPlace:4000');
    expect(result?.name).toBe('Jernbanetorget');
    expect(result?.mode).toBe('bus');
    expect(result?.description).toBe('foran Oslo S');
    expect(result?.quays.map((q) => `${q.quayId} ${q.publicCode}`)).toEqual(['NSR:Quay:100636 B', 'NSR:Quay:100635 C', 'NSR:Quay:7203 A', 'NSR:Quay:7202 D']);
    expect(result?.quays[2]).toMatchObject({ lat: 59.911425, lon: 10.749736 });
  });

  it('gives what NSR says about the stop place and each Quay: shelter, sign, access, waiting room', async () => {
    const drammen = JSON.parse(readFileSync('tests/fixtures/nsr/stop-place-16804.json', 'utf8'));
    const { fn } = fakeFetch(drammen);
    const result = /** @type {any} */ (await getStopPlace('NSR:StopPlace:16804', { ...opts, fetch: fn }));
    expect(result.type).toBe('BUS_STATION');
    expect(result.waitingRoom).toEqual({ seats: 30, heated: false });
    expect(result.quays[0]).toMatchObject({ publicCode: 'F', shelter: 'enclosed', sign: true, wheelchair: 'yes', stepFree: 'yes', bearing: 23 });
    expect(result.quays[2]).toMatchObject({ publicCode: 'J', shelter: null, sign: false, wheelchair: 'no', stepFree: 'no' });
  });

  it('gives null for a stop place NSR does not know', async () => {
    const { fn } = fakeFetch({ errorCode: 'RESOURCE_NOT_FOUND' }, { ok: false, status: 404 });
    expect(await getStopPlace('NSR:StopPlace:999999999', { ...opts, fetch: fn })).toBe(null);
  });

  it('fails loudly on other errors', async () => {
    const { fn } = fakeFetch({}, { ok: false, status: 500 });
    await expect(getStopPlace('NSR:StopPlace:4000', { ...opts, fetch: fn })).rejects.toThrow('500');
  });
});

describe('getStopPlaces', () => {
  const place = JSON.parse(readFileSync('tests/fixtures/nsr/stop-place-4000.json', 'utf8'));

  it('asks for the stop places by ID in batches of 50', async () => {
    const { fn, calls } = fakeFetch([place]);
    const ids = Array.from({ length: 51 }, (_, i) => `NSR:StopPlace:${i + 1}`);
    const result = await getStopPlaces(ids, { ...opts, fetch: fn });
    expect(calls).toHaveLength(2);
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/stop-places/v1/read/stop-places');
    expect(url.searchParams.get('count')).toBe('50');
    expect(url.searchParams.get('ids')?.split(',')).toHaveLength(50);
    expect(calls[0].headers['ET-Client-Name']).toBe('test-nepos');
    expect(result[0].quays.map((q) => q.publicCode)).toEqual(['B', 'C', 'A', 'D']);
  });

  it('fails loudly on an error response', async () => {
    const { fn } = fakeFetch({}, { ok: false, status: 500 });
    await expect(getStopPlaces(['NSR:StopPlace:1'], { ...opts, fetch: fn })).rejects.toThrow('500');
  });
});

describe('lookupQuays: the Quay\'s private code (user 2026-10-19)', () => {
  it('reads privateCode.value', async () => {
    const body = [{ id: 'NSR:StopPlace:1', name: { value: 'X' }, transportMode: 'bus', quays: { quayRefOrQuay: [{ id: 'NSR:Quay:1', publicCode: 'A', privateCode: { value: '06' } }] } }];
    const { fn } = fakeFetch(body);
    expect((await lookupQuays(['NSR:Quay:1'], { ...opts, fetch: fn })).get('NSR:Quay:1')?.privateCode).toBe('06');
  });
});

describe('getStopPlace: the Quay\'s private code (user 2026-10-19)', () => {
  it('reads privateCode.value for each Quay, so a stop picked in the picker has it too', async () => {
    const body = { id: 'NSR:StopPlace:1', name: { value: 'X' }, transportMode: 'bus', quays: { quayRefOrQuay: [{ id: 'NSR:Quay:1', publicCode: 'A', privateCode: { value: '06' } }, { id: 'NSR:Quay:2', publicCode: 'B' }] } };
    const { fn } = fakeFetch(body);
    const place = await getStopPlace('NSR:StopPlace:1', { ...opts, fetch: fn });
    expect(place?.quays.map((q) => q.privateCode)).toEqual(['06', '']);
  });
});

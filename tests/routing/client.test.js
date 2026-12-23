import { describe, it, expect } from 'vitest';
import { createRoutingClient } from '../../src/routing/client.js';

/** A fake worker that answers in reverse order, so replies must be matched by id. */
function fakeWorker() {
  const queue = [];
  const w = {
    onmessage: null,
    terminated: false,
    postMessage(msg) {
      queue.push(msg);
      if (queue.length === 2) {
        for (const m of queue.reverse()) {
          const data = m.op === 'route' ? { id: m.id, result: { ok: true, n: m.chain.length } } : { id: m.id, result: m.entries.map((e) => e.key) };
          w.onmessage({ data });
        }
        queue.length = 0;
      }
    },
    terminate() { w.terminated = true; },
  };
  return w;
}

describe('routing client', () => {
  it('matches replies to requests by id', async () => {
    const worker = fakeWorker();
    const client = createRoutingClient(() => /** @type {any} */ (worker));
    const [keys, route] = await Promise.all([
      client.addTiles([{ key: 'a', buf: new ArrayBuffer(0) }]),
      client.route([{ lon: 1, lat: 2 }, { lon: 3, lat: 4 }, { lon: 5, lat: 6 }]),
    ]);
    expect(keys).toEqual(['a']);
    expect(route).toEqual({ ok: true, n: 3 });
    expect(client.has('a')).toBe(true);
    client.close();
    expect(worker.terminated).toBe(true);
  });

  it('rejects when the worker reports an error', async () => {
    const w = { onmessage: null, postMessage(m) { w.onmessage({ data: { id: m.id, error: 'boom' } }); }, terminate() {} };
    const client = createRoutingClient(() => /** @type {any} */ (w));
    await expect(client.route([])).rejects.toThrow('boom');
  });

  it('sends the line\'s profile with every message (routing for all modes)', async () => {
    /** @type {any[]} */
    const sent = [];
    const w = { onmessage: null, postMessage(/** @type {any} */ m) { sent.push(m); /** @type {any} */ (w).onmessage({ data: { id: m.id, result: m.op === 'route' ? { ok: true } : [] } }); }, terminate() {} };
    const client = createRoutingClient(() => /** @type {any} */ (w), 'tram');
    await client.addTiles([]);
    await client.route([]);
    expect(sent.map((m) => [m.op, m.profile])).toEqual([['addTiles', 'tram'], ['route', 'tram']]);
  });

  it('review 58 F-11: a worker that crashes rejects what waits (it waited for ever), and later calls reject at once', async () => {
    /** @type {any} */
    const w = { onmessage: null, onerror: null, onmessageerror: null, postMessage() {}, terminate() { w.terminated = true; } };
    const client = createRoutingClient(() => w);
    const waiting = client.route([]);
    const second = client.addTiles([]);
    w.onerror({ message: 'script error' });
    await expect(waiting).rejects.toThrow('routing-crashed');
    await expect(second).rejects.toThrow('routing-crashed');
    await expect(client.route([])).rejects.toThrow('routing-crashed');
    expect(w.terminated).toBe(true);
  });

  it('review 58 F-11: a message the page cannot read counts as a crash too', async () => {
    /** @type {any} */
    const w = { onmessage: null, onerror: null, onmessageerror: null, postMessage() {}, terminate() {} };
    const client = createRoutingClient(() => w);
    const waiting = client.route([]);
    w.onmessageerror({});
    await expect(waiting).rejects.toThrow('routing-crashed');
  });

  it('final I1: after close, a call rejects at once instead of waiting on a dead worker', async () => {
    const client = createRoutingClient(() => /** @type {any} */ (fakeWorker()));
    client.close();
    await expect(client.route([])).rejects.toThrow('routing closed');
    await expect(client.addTiles([])).rejects.toThrow('routing closed');
  });
});

describe('routing client: vehicle options and placing (backlog 92/93)', () => {
  it('passes the route options and the place call to the worker', async () => {
    /** @type {any[]} */
    const sent = [];
    const w = { onmessage: /** @type {any} */ (null), postMessage(/** @type {any} */ m) { sent.push(m); queueMicrotask(() => w.onmessage({ data: { id: m.id, result: { op: m.op } } })); }, terminate() {} };
    const client = createRoutingClient(() => /** @type {any} */ (w));
    await client.route([{ lon: 1, lat: 2 }], { vehicle: { height: 4 }, uturnLength: 8 });
    expect(await client.place([[1, 2], [3, 4]])).toEqual({ op: 'place' });
    expect(sent[0]).toMatchObject({ op: 'route', opts: { vehicle: { height: 4 }, uturnLength: 8 } });
    expect(sent[1]).toMatchObject({ op: 'place', coords: [[1, 2], [3, 4]] });
  });
});

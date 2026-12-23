import { describe, it, expect, vi } from 'vitest';
import { timeLimit, timedFetch } from '../../src/services/http.js';

describe('timeLimit (review 58 F-10: no request waits for ever)', () => {
  it('passes the answer through when it comes in time', async () => {
    expect(await timeLimit(1000, async () => 'ok')).toBe('ok');
  });

  it('rejects with a timeout, and tells the request to stop, when nothing comes', async () => {
    vi.useFakeTimers();
    try {
      /** @type {AbortSignal | undefined} */
      let seen;
      const p = timeLimit(15_000, (signal) => { seen = signal; return new Promise(() => {}); }).then(() => 'answered', (e) => e.message);
      await vi.advanceTimersByTimeAsync(14_999);
      expect(seen?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(await p).toBe('timeout');
      expect(seen?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('timedFetch hands the signal to fetch and gives up on a fetch that never answers', async () => {
    vi.useFakeTimers();
    const real = globalThis.fetch;
    try {
      /** @type {any} */
      let init;
      globalThis.fetch = /** @type {any} */ ((/** @type {any} */ _u, /** @type {any} */ i) => { init = i; return new Promise(() => {}); });
      const p = timedFetch(5000)('https://x.test/a', { headers: { A: '1' } }).then(() => 'answered', (/** @type {Error} */ e) => e.message);
      await vi.advanceTimersByTimeAsync(5001);
      expect(await p).toBe('timeout');
      expect(init.headers).toEqual({ A: '1' });
      expect(init.signal.aborted).toBe(true);
    } finally {
      globalThis.fetch = real;
      vi.useRealTimers();
    }
  });
});

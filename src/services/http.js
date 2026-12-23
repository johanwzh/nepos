// A time limit for every request to a service (review 58, F-10): without one a page that never answers kept Routing
// busy for ever, and the stop lookups waiting.

/**
 * Run a request that gives up after `ms`: `run` gets a signal that is aborted at the limit, and the answer is a rejection
 * with the message `timeout` (also when `run` ignores the signal). The limit covers the whole answer, as the abort cuts a
 * body being read too.
 * @template T
 * @param {number} ms @param {(signal: AbortSignal) => Promise<T>} run @returns {Promise<T>}
 */
export function timeLimit(ms, run) {
  const ctl = new AbortController();
  /** @type {ReturnType<typeof setTimeout>} */
  let timer;
  const limit = /** @type {Promise<never>} */ (new Promise((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error('timeout')); }, ms); }));
  // a request that failed on its own does not leave its timer behind
  return Promise.race([run(ctl.signal), limit]).catch((e) => { clearTimeout(timer); throw e; });
}

/**
 * `fetch` with a time limit: the default of the service adapters (tests hand in their own `fetch`).
 * @param {number} ms @returns {(url: string, init?: any) => Promise<any>}
 */
export function timedFetch(ms) {
  return (url, init) => timeLimit(ms, (signal) => fetch(url, { ...init, signal }));
}

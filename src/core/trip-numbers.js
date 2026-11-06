// Trip numbers per table set (backlog 83, spec work/specs/2026-11-06-trip-numbers-design.md).
// A table set may hold a numbering: a prefix, A digits for the typed (real) number and B digits Nepos generates for
// the trips of a timeband block, an even/odd limit and two duplicate checks. The typed number is stored as typed
// (`col.tripNo`); the effective number is worked out here, so a changed template renumbers consistently.
// Stored on #TRA fields 2–7 (ERN standard). No numbering = trip numbers are free text, as before.

/**
 * @typedef {{ prefix: string, real: number, gen: number, parity: '' | 'even' | 'odd', uniqueSet: boolean, uniqueLine: boolean }} Numbering
 */

export const MAX_PREFIX = 6, MAX_REAL = 8, MAX_GEN = 6;

/** The values from #TRA fields 2–7 (all optional), or null when none is set. @param {(string | undefined)[]} f @returns {Numbering | null} */
export function readNumbering(f) {
  const int = (/** @type {string | undefined} */ v, /** @type {number} */ max) => Math.min(max, Math.max(0, parseInt(v ?? '', 10) || 0));
  const n = {
    prefix: (f[0] ?? '').replace(/[^A-Za-z0-9]/g, '').slice(0, MAX_PREFIX),
    real: int(f[1], MAX_REAL), gen: int(f[2], MAX_GEN),
    parity: /** @type {'' | 'even' | 'odd'} */ (f[3] === 'even' || f[3] === 'odd' ? f[3] : ''),
    uniqueSet: f[4] === '1', uniqueLine: f[5] === '1',
  };
  return isNumbering(n) ? n : null;
}

/** Whether anything is set. @param {Numbering | null | undefined} n */
export const isNumbering = (n) => !!n && !!(n.prefix || n.real || n.gen || n.parity || n.uniqueSet || n.uniqueLine);

/** The #TRA fields 2–7 as written (trailing empty fields left off by the caller). @param {Numbering | null | undefined} n @returns {string[]} */
export function numberingFields(n) {
  if (!isNumbering(n)) return [];
  const x = /** @type {Numbering} */ (n);
  return [x.prefix, x.real ? String(x.real) : '', x.gen ? String(x.gen) : '', x.parity, x.uniqueSet ? '1' : '', x.uniqueLine ? '1' : ''];
}

/** Whether the template turns typed numbers into effective ones. @param {Numbering | null | undefined} n */
const active = (n) => !!n && n.real > 0;
const pad = (/** @type {string | number} */ v, /** @type {number} */ w) => (w > 0 ? String(v).padStart(w, '0') : '');
const baseGen = (/** @type {Numbering} */ n) => (n.gen > 0 && n.parity === 'odd' ? 1 : 0);

/**
 * The typed number split by the template: `a` (the A digits, padded), or why it does not fit.
 * @param {string} raw @param {Numbering} n
 * @returns {{ a: string } | { problem: 'text' | 'overflow' }}
 */
function split(raw, n) {
  let s = raw.trim();
  if (n.prefix && s.startsWith(n.prefix)) s = s.slice(n.prefix.length);
  if (!/^\d+$/.test(s)) return { problem: 'text' };
  if (s.length > n.real) {
    // the full number typed: A digits, then the B digits of a real trip
    if (n.gen > 0 && s.length === n.real + n.gen && s.slice(n.real) === pad(baseGen(n), n.gen)) return { a: s.slice(0, n.real) };
    return { problem: 'overflow' };
  }
  return { a: pad(s, n.real) };
}

/**
 * The trip number as exported: prefix + the A digits padded + the B digits of a real trip. Without a template, or
 * when the number does not fit it, as typed. @param {string} raw @param {Numbering | null | undefined} n
 */
export function effectiveTripNo(raw, n) {
  const s = (raw ?? '').trim();
  if (!s || !active(n)) return s;
  const x = /** @type {Numbering} */ (n);
  const p = split(s, x);
  return 'a' in p ? x.prefix + p.a + pad(baseGen(x), x.gen) : s;
}

/**
 * A typed trip number checked against the template (the grid takes digits only, the prefix is not typed): the value to
 * store (padded to the typed digits), or why it is refused. Free text without a template. @param {string} raw @param {Numbering | null | undefined} n
 * @returns {{ value: string } | { error: 'digits' | 'large' | 'zero' }}
 */
export function tripNoInput(raw, n) {
  const s = (raw ?? '').trim();
  if (!s || !active(n)) return { value: s };
  const x = /** @type {Numbering} */ (n);
  if (!/^\d+$/.test(s)) return { error: 'digits' };
  if (s.length > x.real) return { error: 'large' };
  if (/^0+$/.test(s)) return { error: 'zero' };
  return { value: pad(s, x.real) };
}

/** What the user typed, for editing it again: the digits without the prefix (as stored when typed in the grid). @param {string} raw @param {Numbering | null | undefined} n */
export function typedTripNo(raw, n) {
  const s = (raw ?? '').trim();
  if (!s || !active(n)) return s;
  const p = split(s, /** @type {Numbering} */ (n));
  return 'a' in p ? p.a : s;
}

/** The step between a block's numbers. @param {Numbering} n */
const step = (n) => (n.parity ? 2 : 1);

/**
 * The number of a block's k-th generated trip (k = 1, 2 …): the real number's A digits, then the B digits counted on
 * (wrapping round when the range is full, which the check reports as duplicates). '' when it has none.
 * @param {string} raw the parent's typed number @param {Numbering | null | undefined} n @param {number} k
 */
export function blockTripNo(raw, n, k) {
  if (!active(n) || !(/** @type {Numbering} */ (n)).gen || !(raw ?? '').trim()) return '';
  const x = /** @type {Numbering} */ (n);
  const p = split(raw, x);
  if (!('a' in p)) return '';
  return x.prefix + p.a + pad((baseGen(x) + k * step(x)) % 10 ** x.gen, x.gen);
}

/**
 * Problems with a line's trip numbers, per column (1-based, the real column; a block's trips are said on the parent).
 * @param {any} rs
 * @returns {{ code: 'tripno-overflow' | 'tripno-parity' | 'tripno-duplicate', setId: number, periodId: number, column: number, detail: string }[]}
 */
export function tripNumberProblems(rs) {
  /** @type {any[]} */
  const out = [];
  /** @type {any[]} every numbered column, so the line-wide check does not depend on the table sets' order */
  const entries = [];
  for (const set of rs?.tableSets ?? []) {
    /** @type {Numbering | null | undefined} */
    const n = set.numbering;
    const x = n ?? { prefix: '', real: 0, gen: 0, parity: '', uniqueSet: false, uniqueLine: false };
    for (const per of (rs.periods ?? []).filter((/** @type {any} */ p) => p.setId === set.id)) {
      const grid = rs.grids?.[`${per.id}:${set.id}`];
      (grid?.cols ?? []).forEach((/** @type {any} */ col, /** @type {number} */ ci) => {
        if (col.virt || !(col.tripNo ?? '').trim()) return;
        const at = { setId: set.id, periodId: per.id, column: ci + 1 };
        /** @type {Map<string, string[]>} */
        const said = new Map();
        const say = (/** @type {string} */ code, /** @type {string} */ d) => { const l = said.get(code) ?? []; l.push(d); said.set(code, l); };
        const raw = String(col.tripNo).trim();
        /** @type {string[]} */
        const numbers = [];
        if (active(x)) {
          const p = split(raw, x);
          if (!('a' in p)) say('tripno-overflow', raw);
          else {
            const eff = effectiveTripNo(raw, x);
            numbers.push(eff);
            if (x.parity && x.gen === 0 && Number(eff.slice(-1)) % 2 !== (x.parity === 'even' ? 0 : 1)) say('tripno-parity', eff);
            const b = col.block;
            const trips = b && Number.isInteger(b.every) && b.every > 0 && b.span >= b.every && b.span % b.every === 0 ? b.span / b.every : 0;
            if (trips && x.gen > 0) {
              if (baseGen(x) + trips * step(x) >= 10 ** x.gen) say('tripno-overflow', `${trips} > ${Math.floor((10 ** x.gen - 1 - baseGen(x)) / step(x))}`);
              for (let k = 1; k <= trips; k++) numbers.push(blockTripNo(raw, x, k));
            }
          }
        } else numbers.push(raw);
        entries.push({ x, at, numbers, said, say });
      });
    }
  }
  /** @type {Map<string, number>} line-wide: how many trips have each number */
  const lineCount = new Map();
  for (const e of entries) for (const num of e.numbers) if (num) lineCount.set(num, (lineCount.get(num) ?? 0) + 1);
  /** @type {Map<number, Set<string>>} per table set: numbers seen so far */
  const setSeen = new Map();
  for (const { x, at, numbers, said, say } of entries) {
    const seen = setSeen.get(at.setId) ?? new Set();
    setSeen.set(at.setId, seen);
    for (const num of numbers) {
      if (!num) continue;
      if (x.uniqueSet && seen.has(num)) say('tripno-duplicate', num);
      seen.add(num);
      if (x.uniqueLine && (lineCount.get(num) ?? 0) > 1) say('tripno-duplicate', num);
    }
    for (const [code, ds] of said) out.push({ code, ...at, detail: [...new Set(ds)].slice(0, 3).join(', ') });
  }
  return out;
}

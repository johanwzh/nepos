// A small XML slicer for merging NeTEx text (backlog 163, spec §4 "Cutting"). A tokenizer over the string that knows start
// tags (either quote style, `>` inside quotes), end tags, self-closing tags, comments, CDATA, processing instructions and the
// XML declaration. It builds no DOM and re-serialises nothing: what it returns is offsets into the original text, so an item
// can be cut out and placed verbatim. `normalise` is the one exception: it returns a canonical string for comparing items only.

/**
 * @typedef {{ type: 'start' | 'end' | 'text' | 'comment' | 'cdata' | 'pi' | 'decl', start: number, end: number, name?: string, local?: string,
 *   attrs?: Map<string, string>, selfClosing?: boolean }} Token
 * @typedef {{ name: string, local: string, start: number, end: number, innerStart: number, innerEnd: number, attrs: Map<string, string> }} XmlChild
 */

const ATTR = /\s([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** @param {string} name */
const localOf = (name) => name.slice(name.indexOf(':') + 1);

/**
 * @param {string} text
 * @param {number} [from]
 * @param {number} [to]
 * @returns {Generator<Token>}
 */
function* tokens(text, from = 0, to = text.length) {
  let i = from;
  while (i < to) {
    const lt = text.indexOf('<', i);
    const stop = lt < 0 || lt >= to ? to : lt;
    if (stop > i) yield { type: 'text', start: i, end: stop };
    if (stop >= to) return;
    /** @param {string} open @param {string} close @param {Token['type']} type */
    const skipTo = (open, close, type) => {
      const e = text.indexOf(close, lt + open.length);
      return { type, start: lt, end: e < 0 ? to : e + close.length };
    };
    /** @type {Token} */
    let tok;
    if (text.startsWith('<!--', lt)) tok = skipTo('<!--', '-->', 'comment');
    else if (text.startsWith('<![CDATA[', lt)) tok = skipTo('<![CDATA[', ']]>', 'cdata');
    else if (text.startsWith('<?', lt)) tok = skipTo('<?', '?>', 'pi');
    else if (text.startsWith('<!', lt)) tok = skipTo('<!', '>', 'decl');
    else if (text[lt + 1] === '/') {
      const gt = text.indexOf('>', lt);
      const end = gt < 0 ? to : gt + 1;
      const name = text.slice(lt + 2, end - 1).trim();
      tok = { type: 'end', start: lt, end, name, local: localOf(name) };
    } else {
      let j = lt + 1;
      while (j < to && !/[\s/>]/.test(text[j])) j++;
      const name = text.slice(lt + 1, j);
      let quote = '';
      for (; j < to; j++) {
        const c = text[j];
        if (quote) { if (c === quote) quote = ''; } else if (c === '"' || c === "'") quote = c; else if (c === '>') break;
      }
      const end = Math.min(j + 1, to);
      const attrText = text.slice(lt + 1 + name.length, end - 1);
      /** @type {Map<string, string>} */
      const attrs = new Map();
      for (const a of attrText.matchAll(ATTR)) attrs.set(a[1], a[2] ?? a[3]);
      tok = { type: 'start', start: lt, end, name, local: localOf(name), attrs, selfClosing: text[end - 2] === '/' };
    }
    yield tok;
    i = tok.end;
  }
}

/**
 * The element children between two offsets (the inside of an element, or the whole text).
 * @param {string} text
 * @param {number} [start]
 * @param {number} [end]
 * @returns {XmlChild[]}
 */
export function children(text, start = 0, end = text.length) {
  /** @type {XmlChild[]} */
  const out = [];
  let depth = 0;
  /** @type {Token | null} */
  let open = null;
  for (const t of tokens(text, start, end)) {
    if (t.type === 'start') {
      if (depth === 0) {
        if (t.selfClosing) out.push({ name: t.name ?? '', local: t.local ?? '', start: t.start, end: t.end, innerStart: t.end, innerEnd: t.end, attrs: t.attrs ?? new Map() });
        else open = t;
      }
      if (!t.selfClosing) depth++;
    } else if (t.type === 'end') {
      depth--;
      if (depth === 0 && open) {
        out.push({ name: open.name ?? '', local: open.local ?? '', start: open.start, end: t.end, innerStart: open.end, innerEnd: t.start, attrs: open.attrs ?? new Map() });
        open = null;
      }
      if (depth < 0) depth = 0;
    }
  }
  return out;
}

/** @param {XmlChild[]} list @param {string} local */
const named = (list, local) => list.find((c) => c.local === local) ?? null;

/**
 * @typedef {{ el: XmlChild, validityConditions: XmlChild | null, codespaces: XmlChild | null, frameDefaults: XmlChild | null, frames: XmlChild | null }} CompositeInfo
 */

/**
 * The frames of a delivery: the children of each CompositeFrame's `frames`, or frames directly under `dataObjects`; and the
 * CompositeFrames' own `codespaces`, `FrameDefaults` and `validityConditions`.
 * @param {string} text
 * @returns {{ composites: CompositeInfo[], frames: (XmlChild & { composite: number })[], dataObjects: XmlChild | null }}
 */
export function findFrames(text) {
  const root = named(children(text), 'PublicationDelivery');
  const dataObjects = root ? named(children(text, root.innerStart, root.innerEnd), 'dataObjects') : null;
  /** @type {CompositeInfo[]} */
  const composites = [];
  /** @type {(XmlChild & { composite: number })[]} */
  const frames = [];
  if (!dataObjects) return { composites, frames, dataObjects };
  for (const c of children(text, dataObjects.innerStart, dataObjects.innerEnd)) {
    if (c.local !== 'CompositeFrame') { frames.push({ ...c, composite: -1 }); continue; }
    const kids = children(text, c.innerStart, c.innerEnd);
    const info = { el: c, validityConditions: named(kids, 'validityConditions'), codespaces: named(kids, 'codespaces'), frameDefaults: named(kids, 'FrameDefaults'), frames: named(kids, 'frames') };
    composites.push(info);
    if (info.frames) for (const f of children(text, info.frames.innerStart, info.frames.innerEnd)) frames.push({ ...f, composite: composites.length - 1 });
  }
  return { composites, frames, dataObjects };
}

/** Attributes the comparison ignores: producers number, version and date things differently (spec §4 "Same data"). */
const IGNORED = new Set(['version', 'created', 'changed', 'order']);

/**
 * The canonical string of one element, for deciding whether two items are the same data (spec §4): no namespace prefixes,
 * attributes sorted, `version`/`created`/`changed`/`order` ignored on the element and every descendant, text trimmed,
 * whitespace-only text and comments dropped. Used for comparing only; never written to a file.
 * @param {string} text
 * @param {number} start offset of the element's start tag
 * @param {number} end offset after its end tag
 */
export function normalise(text, start, end) {
  /** @type {{ local: string, attrs: [string, string][], out: string }[]} */
  const stack = [];
  let result = '';
  /** @param {string} s */
  const emit = (s) => { if (stack.length) stack[stack.length - 1].out += s; else result += s; };
  for (const t of tokens(text, start, end)) {
    if (t.type === 'start') {
      /** @type {[string, string][]} */
      const attrs = [...(t.attrs ?? [])].filter(([k]) => k !== 'xmlns' && !k.startsWith('xmlns:') && !IGNORED.has(localOf(k))).map(([k, v]) => /** @type {[string, string]} */ ([localOf(k), v]));
      attrs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
      const head = `<${t.local}${attrs.map(([k, v]) => ` ${k}="${v}"`).join('')}`;
      if (t.selfClosing) emit(`${head}/>`);
      else stack.push({ local: t.local ?? '', attrs, out: `${head}>` });
    } else if (t.type === 'end') {
      const top = stack.pop();
      if (top) emit(`${top.out}</${top.local}>`);
    } else if (t.type === 'text' || t.type === 'cdata') {
      const raw = t.type === 'cdata' ? text.slice(t.start + 9, t.end - 3) : text.slice(t.start, t.end);
      const s = raw.trim();
      if (s) emit(s);
    }
  }
  while (stack.length) { const top = /** @type {any} */ (stack.pop()); emit(`${top.out}</${top.local}>`); }
  return result;
}

/**
 * Every `id` in a range (an item's own and its descendants'), Codespace elements left out.
 * @param {string} text
 * @param {number} start
 * @param {number} end
 * @returns {{ id: string, el: string, version: string | undefined }[]}
 */
export function idsWithin(text, start, end) {
  /** @type {{ id: string, el: string, version: string | undefined }[]} */
  const out = [];
  for (const t of tokens(text, start, end)) {
    if (t.type !== 'start' || t.local === 'Codespace') continue;
    const id = t.attrs?.get('id');
    if (id !== undefined) out.push({ id, el: t.local ?? '', version: t.attrs?.get('version') });
  }
  return out;
}

/**
 * Every `ref` in a range with the element, its version and where its start tag is.
 * @param {string} text
 * @param {number} start
 * @param {number} end
 * @returns {{ ref: string, el: string, version: string | undefined, start: number, end: number }[]}
 */
export function refsWithin(text, start, end) {
  /** @type {{ ref: string, el: string, version: string | undefined, start: number, end: number }[]} */
  const out = [];
  for (const t of tokens(text, start, end)) {
    if (t.type !== 'start') continue;
    const ref = t.attrs?.get('ref');
    if (ref !== undefined) out.push({ ref, el: t.local ?? '', version: t.attrs?.get('version'), start: t.start, end: t.end });
  }
  return out;
}

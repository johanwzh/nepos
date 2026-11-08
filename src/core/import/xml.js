// A small XML reader for NeTEx files: elements, attributes and text into plain objects. The same code runs in the
// browser and in Node (the checker), and it holds a 60 MB line file in a fraction of the memory a DOM needs. Names lose
// their namespace prefix (gml:posList → posList). Not a validating parser: no DTDs, no external entities. Pure.

/** @typedef {{ name: string, attrs: Record<string, string>, kids: XEl[], text: string }} XEl */

const ENTITIES = /** @type {Record<string, string>} */ ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" });

/** @param {string} s */
export function decodeEntities(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

/** @param {string} name */
const local = (name) => { const i = name.indexOf(':'); return i < 0 ? name : name.slice(i + 1); };

const ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/**
 * Parse an XML text. Returns the document element.
 * @param {string} text
 * @returns {XEl}
 */
export function parseXml(text) {
  /** @type {XEl} */
  const root = { name: '#document', attrs: {}, kids: [], text: '' };
  /** @type {XEl[]} */
  const stack = [root];
  let cur = root;
  let pos = 0;
  const n = text.length;
  while (pos < n) {
    const lt = text.indexOf('<', pos);
    if (lt < 0) break;
    if (lt > pos && cur !== root) addText(cur, text.slice(pos, lt));
    const c = text.charCodeAt(lt + 1);
    if (c === 47) { // </name>
      const gt = text.indexOf('>', lt);
      if (gt < 0) throw new Error(`XML: unclosed end tag at ${lt}`);
      const name = local(text.slice(lt + 2, gt).trim());
      if (name !== cur.name) throw new Error(`XML: </${name}> closes <${cur.name}> at ${lt}`);
      stack.pop();
      cur = stack[stack.length - 1];
      pos = gt + 1;
    } else if (c === 33) { // <!-- -->, <![CDATA[ ]]>, <!DOCTYPE>
      if (text.startsWith('<!--', lt)) {
        const end = text.indexOf('-->', lt + 4);
        if (end < 0) throw new Error(`XML: unclosed comment at ${lt}`);
        pos = end + 3;
      } else if (text.startsWith('<![CDATA[', lt)) {
        const end = text.indexOf(']]>', lt + 9);
        if (end < 0) throw new Error(`XML: unclosed CDATA at ${lt}`);
        if (cur !== root) cur.text += text.slice(lt + 9, end);
        pos = end + 3;
      } else {
        const gt = text.indexOf('>', lt);
        if (gt < 0) throw new Error(`XML: unclosed declaration at ${lt}`);
        pos = gt + 1;
      }
    } else if (c === 63) { // <? ?>
      const end = text.indexOf('?>', lt + 2);
      if (end < 0) throw new Error(`XML: unclosed processing instruction at ${lt}`);
      pos = end + 2;
    } else {
      const gt = findTagEnd(text, lt);
      if (gt < 0) throw new Error(`XML: unclosed start tag at ${lt}`);
      const selfClosing = text.charCodeAt(gt - 1) === 47;
      const inner = text.slice(lt + 1, selfClosing ? gt - 1 : gt);
      let sp = 0;
      while (sp < inner.length && !isSpace(inner.charCodeAt(sp))) sp++;
      /** @type {Record<string, string>} */
      const attrs = {};
      if (sp < inner.length) {
        ATTR.lastIndex = sp;
        let m;
        while ((m = ATTR.exec(inner))) {
          const an = m[1];
          if (an === 'xmlns' || an.startsWith('xmlns:')) continue;
          attrs[local(an)] = decodeEntities(m[2] ?? m[3] ?? '');
        }
      }
      /** @type {XEl} */
      const el = { name: local(inner.slice(0, sp)), attrs, kids: [], text: '' };
      cur.kids.push(el);
      if (!selfClosing) { stack.push(el); cur = el; }
      pos = gt + 1;
    }
  }
  if (stack.length > 1) throw new Error(`XML: <${cur.name}> is not closed`);
  const doc = root.kids[0];
  if (!doc) throw new Error('XML: no element');
  return doc;
}

/** @param {number} c */
const isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13;

/** The `>` that ends the start tag at `lt`, skipping quoted attribute values. @param {string} text @param {number} lt */
function findTagEnd(text, lt) {
  const n = text.length;
  let quote = 0;
  for (let i = lt + 1; i < n; i++) {
    const c = text.charCodeAt(i);
    if (quote) { if (c === quote) quote = 0; }
    else if (c === 34 || c === 39) quote = c;
    else if (c === 62) return i;
  }
  return -1;
}

/** @param {XEl} el @param {string} s */
function addText(el, s) {
  // Whitespace between elements is not kept
  for (let i = 0; i < s.length; i++) {
    if (!isSpace(s.charCodeAt(i))) { el.text += decodeEntities(s); return; }
  }
}

/** The first child with this name. @param {XEl | null | undefined} el @param {string} name @returns {XEl | null} */
export function kid(el, name) {
  if (!el) return null;
  for (const k of el.kids) if (k.name === name) return k;
  return null;
}

/** Every child with this name. @param {XEl | null | undefined} el @param {string} name @returns {XEl[]} */
export function kidsNamed(el, name) {
  return el ? el.kids.filter((k) => k.name === name) : [];
}

/** The trimmed text of the first child with this name ('' when none). @param {XEl | null | undefined} el @param {string} name */
export function kidText(el, name) {
  return kid(el, name)?.text.trim() ?? '';
}

/** The `ref` of the first child with this name ('' when none). @param {XEl | null | undefined} el @param {string} name */
export function kidRef(el, name) {
  return kid(el, name)?.attrs.ref ?? '';
}

/**
 * The first element with this name anywhere in the text, parsed on its own (the line list reads only `<Line>`). Null when
 * there is none. The element's end is found by name, so it must not contain another element of the same name.
 * @param {string} text @param {string[]} names local names, tried in order of appearance
 * @returns {XEl | null}
 */
export function firstElement(text, names) {
  let best = -1, bestName = '';
  for (const name of names) {
    const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${name}[\\s/>]`, 'g');
    const m = re.exec(text);
    if (m && (best < 0 || m.index < best)) { best = m.index; bestName = name; }
  }
  if (best < 0) return null;
  const startEnd = findTagEnd(text, best);
  if (startEnd < 0) return null;
  if (text.charCodeAt(startEnd - 1) === 47) return parseXml(copyOf(text.slice(best, startEnd + 1)));
  const close = new RegExp(`</(?:[A-Za-z_][\\w.-]*:)?${bestName}\\s*>`, 'g');
  close.lastIndex = startEnd;
  const m = close.exec(text);
  if (!m) return null;
  return parseXml(copyOf(text.slice(best, m.index + m[0].length)));
}

/**
 * A string that does not share memory with the text it was cut from. A slice keeps its whole parent string alive in
 * JavaScript engines, so a few names cut from each line file would keep every file of a dataset in memory.
 * @param {string} s
 */
export function copyOf(s) {
  return new TextDecoder().decode(new TextEncoder().encode(s));
}

/**
 * countElements on a file's bytes (UTF-8), without decoding them: a line file can be 60 MB, and the line list only
 * needs its trips counted. @param {Uint8Array} bytes @param {string} name an ASCII element name
 */
export function countElementBytes(bytes, name) {
  const want = new TextEncoder().encode(name);
  const n = want.length, end = bytes.length;
  /** @param {number} c */
  const nameChar = (c) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 46 || c === 45;
  let count = 0;
  for (let i = bytes.indexOf(60); i >= 0; i = bytes.indexOf(60, i + 1)) {
    let p = i + 1;
    // an optional namespace prefix: letters, digits, _ . - up to a colon
    let q = p;
    while (q < end && nameChar(bytes[q])) q++;
    if (q < end && bytes[q] === 58 && q > p) p = q + 1;
    if (p + n >= end) continue;
    let k = 0;
    while (k < n && bytes[p + k] === want[k]) k++;
    if (k < n) continue;
    const after = bytes[p + n];
    if (after === 32 || after === 9 || after === 10 || after === 13 || after === 47 || after === 62) count++;
  }
  return count;
}

/** How many start tags with this local name the text holds. @param {string} text @param {string} name */
export function countElements(text, name) {
  const re = new RegExp(`<(?:[A-Za-z_][\\w.-]*:)?${name}[\\s/>]`, 'g');
  let count = 0;
  while (re.exec(text)) count++;
  return count;
}

// "Via" in destination signs (import design §18.1): a sign written "Xxxx via Yyyy" is a destination with via stops, not
// a text with a word in it. Pure.

/**
 * The sign with a "via" in its text turned into a text and its via stops: " via " (any case) splits the text, the part
 * after it is split on "," and " og " / " and ". A sign that already has via stops, or has no " via " between two words,
 * comes back as it is (the same object).
 * @param {import('../destinations.js').Dest | null} sign
 * @returns {import('../destinations.js').Dest | null}
 */
export function rewriteVia(sign) {
  if (!sign || sign.vias.length) return sign;
  const m = /^(.*?\S)\s+via\s+(\S.*)$/iu.exec(sign.text);
  if (!m) return sign;
  const vias = m[2].split(/\s*,\s*|\s+(?:og|and)\s+/iu).map((v) => v.trim()).filter(Boolean);
  return vias.length ? { text: m[1].trim(), vias } : sign;
}

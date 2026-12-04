// Colour helpers shared by the chips (2.8.1): readable text on a user's colour.

/** Relative luminance (WCAG) of #rrggbb, or null for anything else. @param {string} hex */
function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return null;
  const ch = [0, 2, 4].map((i) => parseInt(/** @type {string} */ (m[1]).slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Black or white text, whichever has the higher contrast against the colour; white for an invalid colour. @param {string} hex */
export function inkOn(hex) {
  const l = luminance(hex);
  if (l == null) return '#ffffff';
  return l > 0.179 ? '#000000' : '#ffffff';
}

import { describe, it, expect } from 'vitest';
import { encodeWin1252, decodeWin1252, fileText, lostLetters } from '../../../src/core/ern/win1252.js';

describe('Windows-1252', () => {
  it('encodes Norwegian letters as single bytes', () => {
    expect([...encodeWin1252('æøåÆØÅ')]).toEqual([0xe6, 0xf8, 0xe5, 0xc6, 0xd8, 0xc5]);
  });

  it('encodes the 0x80–0x9F extras instead of writing ?', () => {
    // 1.5.7 wrote '?' for these, losing data on every save.
    expect([...encodeWin1252('–“”€‰')]).toEqual([0x96, 0x93, 0x94, 0x80, 0x89]);
  });

  it('round-trips every character Windows-1252 can hold', () => {
    const text = 'Florø – «Kystruta» “ekspress” €12 ‰ Ærøskøbing';
    expect(decodeWin1252(encodeWin1252(text))).toBe(text);
  });

  it('writes ? for characters outside Windows-1252', () => {
    expect(decodeWin1252(encodeWin1252('a→b'))).toBe('a?b');
  });
});

describe('letters the line file cannot hold (review 1, backlog 153)', () => {
  it('a letter written as base letter + accent becomes the one letter, which the file can hold', () => {
    expect(fileText('A\u030Asen')).toBe('\u00C5sen');
    expect(lostLetters('A\u030Asen')).toEqual([]);
    expect(decodeWin1252(encodeWin1252(fileText('Ba\u030Asmo')))).toBe('B\u00E5smo');
  });
  it('finds the letters outside Windows-1252, each once, with the field and how many', () => {
    const lost = lostLetters('#TRL;0;NSR:Quay:1;\u010C\u00E1hcesuolu;0\r\n#TRL;1;NSR:Quay:2;\u010Cielgi;0\r\n#DST;1;Oslo \u2192 Bergen;');
    expect(lost.map((l) => [l.char, l.count])).toEqual([['\u010C', 2], ['\u2192', 1]]);
    expect(lost[0].field).toBe('\u010C\u00E1hcesuolu');
    expect(lost[1].field).toBe('Oslo \u2192 Bergen');
  });
  it('knows the letters it can hold: \u0161 \u017E \u20AC \u2013 and the Norwegian ones', () => {
    expect(lostLetters('\u0160ibenik \u017D \u20AC12 \u2013 \u00C6\u00D8\u00C5 \u00E6\u00F8\u00E5')).toEqual([]);
  });
  it('a letter in the unused 0x80-0x9F block is lost too, and a letter outside the first plane counts once', () => {
    expect(lostLetters('a\u0081b').map((l) => l.char)).toEqual(['\u0081']);
    expect(lostLetters('Bus \u{1F68C}').map((l) => [l.char, l.count])).toEqual([['\u{1F68C}', 1]]);
  });
  it('a long field is cut around the letter', () => {
    const [l] = lostLetters(`${'a'.repeat(60)}\u010C${'b'.repeat(60)}`);
    expect(l.field.length).toBeLessThan(45); expect(l.field).toContain('\u010C');
  });
});

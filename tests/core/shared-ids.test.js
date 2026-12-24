// Point 14 of the user's 15 (backlog 153): two line files that carry the same trip or table-set IDs (a copied file), found from the files' text, for Lists.
import { describe, it, expect } from 'vitest';
import { uidsOf, filesSharingIds } from '../../src/core/shared-ids.js';

const file = (/** @type {string[]} */ ...ids) => ['#LEV;T;TST', '#RUT;-1;50;Linje;;1;', ...ids.map((id) => `#UID;${id}`), '#TRA;'].join('\r\n') + '\r\n';

describe('the IDs of a line file', () => {
  it('are its #UID records, one per table set and trip', () => {
    expect(uidsOf(file('aaa', 'bbb'))).toEqual(['aaa', 'bbb']);
    expect(uidsOf('#LEV;T;TST\r\n#RUT;-1;50;Linje;;1;\r\n')).toEqual([]);
  });
  it('are read with LF line ends too, and trimmed', () => {
    expect(uidsOf('#UID; aaa \n#UID;bbb\n')).toEqual(['aaa', 'bbb']);
  });
});

describe('files that share IDs', () => {
  it('each names the others it shares at least one ID with', () => {
    const m = filesSharingIds([{ code: 'a', uids: ['1', '2'] }, { code: 'b', uids: ['2', '3'] }, { code: 'c', uids: ['9'] }, { code: 'd', uids: ['2'] }]);
    expect([...m.keys()].sort()).toEqual(['a', 'b', 'd']);
    expect(m.get('a')).toEqual(['b', 'd']);
    expect(m.get('b')).toEqual(['a', 'd']);
    expect(m.get('d')).toEqual(['a', 'b']);
  });
  it('files with no IDs, or all their own, share nothing', () => {
    expect(filesSharingIds([{ code: 'a', uids: [] }, { code: 'b', uids: [] }, { code: 'c', uids: ['1'] }]).size).toBe(0);
  });
  it('an ID twice in one file is not sharing with itself', () => {
    expect(filesSharingIds([{ code: 'a', uids: ['1', '1'] }]).size).toBe(0);
  });
});

// A line file with a mode name (#TRM) but no mode number in #RUT is as healthy as Nepos's own (review 64, backlog 153): it was
// "damaged" because a save fills the number in from the mode. A wrong number is still a difference.
import { describe, it, expect } from 'vitest';
import { sample } from '../../fixtures/sample-project.js';
import { parseERN } from '../../../src/core/ern/parse.js';
import { serializeERN } from '../../../src/core/ern/serialize.js';
import { checkRouteFile } from '../../../src/core/integrity/check.js';

const nepos2 = serializeERN(parseERN(sample.routes[0].text), '10', { delivery: sample.delivery, orgs: sample.orgs });
const rut = /#RUT;-1;10;Bergen - Florø;;(\d*);/.exec(nepos2);

describe('the mode number of #RUT', () => {
  it('the file Nepos writes has a mode number and a #TRM, and is ok', () => {
    expect(nepos2).toMatch(/#TRM;/);
    expect(rut?.[1]).toBeTruthy();
    expect(checkRouteFile(nepos2).status).toBe('ok');
  });
  it('an empty or 0 number, with the #TRM there, is not damaged', () => {
    for (const none of ['', '0']) {
      const text = nepos2.replace(`#RUT;-1;10;Bergen - Florø;;${rut?.[1]};`, `#RUT;-1;10;Bergen - Florø;;${none};`);
      expect(checkRouteFile(text), `number "${none}"`).toEqual({ status: 'ok', issues: [] });
    }
  });
  it('a wrong number is still a difference a save would make', () => {
    const wrong = String(Number(rut?.[1]) + 5);
    const text = nepos2.replace(`#RUT;-1;10;Bergen - Florø;;${rut?.[1]};`, `#RUT;-1;10;Bergen - Florø;;${wrong};`);
    expect(checkRouteFile(text).status).toBe('damaged');
  });
});

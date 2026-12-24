// Point 3 of the user's 15 (backlog 153, number 34): a stop 20 to 100 m from the road in Routing. No ring (it was too like the orange of
// the line): the number dot and the name label are yellow with dark text, and in the stop list the number is yellow too and the metres
// stand on their own line under the name in a readable colour (3.4:1 in dark before, and the end of the text was cut off).
import { describe, it, expect } from 'vitest';
import { declOf, ruleOf } from './css-rules.js';

describe('a stop far from the road (point 3)', () => {
  it('on the map the dot and the label are yellow, with no ring', () => {
    expect(declOf('.rv-stop.rv-far b', 'background')).toBe('#ffeb3b');
    expect(declOf('.rv-stop.rv-far b', 'border-color')).toBe('#111');
    expect(declOf('.rv-stop.rv-far b', 'color')).toBe('#111');
    expect(ruleOf('.rv-stop.rv-far b')).not.toMatch(/box-shadow:\s*0 0 0 3px/);
    expect(declOf('.rv-stop.rv-far span', 'background')).toBe('#ffeb3b');
    expect(declOf('.rv-stop.rv-far span', 'color')).toBe('#111');
  });
  it('in the list the number is yellow too', () => {
    expect(declOf('.rv-farstop .rv-n', 'background')).toBe('#ffeb3b');
    expect(declOf('.rv-farstop .rv-n', 'border-color')).toBe('#111');
    expect(declOf('.rv-farstop .rv-n', 'color')).toBe('#111');
  });
  it('and the metres stand on a line of their own, dark yellow in light and light yellow in dark', () => {
    expect(declOf('.rv-st.rv-farstop', 'flex-wrap')).toBe('wrap');
    expect(declOf('.rv-st .rv-farm', 'flex-basis')).toBe('100%');
    expect(declOf('.rv-st .rv-farm', 'color')).toBe('#6f5800');
    expect(declOf('[data-theme="dark"] .rv-st .rv-farm', 'color')).toBe('#e6d44a');
  });
});

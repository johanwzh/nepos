// The XML slicer (backlog 163, spec §4 "Cutting"): offsets into the original text, never a re-serialisation.
import { describe, it, expect } from 'vitest';
import { children, findFrames, normalise, idsWithin, refsWithin } from '../../../src/core/netex/xml-slice.js';
import { nplanDataset } from '../../fixtures/external/nplan.js';

describe('children', () => {
  it('returns offsets into the text; attributes in either quote style, order and a > inside a value', () => {
    const t = `<r><a version="1" id='X:A:1' note="x>y"><b/></a><c id="X:C:1"/></r>`;
    const [r] = children(t);
    const kids = children(t, r.innerStart, r.innerEnd);
    expect(kids.map((k) => [k.local, t.slice(k.start, k.end)])).toEqual([['a', `<a version="1" id='X:A:1' note="x>y"><b/></a>`], ['c', '<c id="X:C:1"/>']]);
    expect(kids[0].attrs.get('id')).toBe('X:A:1');
    expect(kids[0].attrs.get('note')).toBe('x>y');
    expect(t.slice(kids[0].innerStart, kids[0].innerEnd)).toBe('<b/>');
  });
  it('ignores a comment, CDATA and a processing instruction that contain tags', () => {
    const t = `<?xml version='1.0'?><r><!-- <a id="no"/> --><a id="X:1"><![CDATA[<b id="no"/>]]></a></r>`;
    const [r] = children(t);
    const kids = children(t, r.innerStart, r.innerEnd);
    expect(kids.map((k) => k.local)).toEqual(['a']);
    expect(idsWithin(t, 0, t.length).map((i) => i.id)).toEqual(['X:1']);
  });
  it('does not take a nested element of the same name as a child', () => {
    const t = `<s><Network id="A"><additionalNetworks><Network id="B"/></additionalNetworks></Network></s>`;
    const [s] = children(t);
    const kids = children(t, s.innerStart, s.innerEnd);
    expect(kids.map((k) => k.attrs.get('id'))).toEqual(['A']);
    expect(idsWithin(t, kids[0].start, kids[0].end).map((i) => i.id)).toEqual(['A', 'B']);
  });
  it('drops namespace prefixes in local names', () => {
    const t = `<n:r xmlns:n="u"><n:a n:id="1"/></n:r>`;
    expect(children(t)[0].local).toBe('r');
  });
});

describe('findFrames', () => {
  it('finds the frames of a CompositeFrame and its own parts', () => {
    const d = nplanDataset().files[0].text;
    const f = findFrames(d);
    expect(f.frames.map((x) => x.local)).toEqual(['ResourceFrame', 'ServiceFrame', 'ServiceCalendarFrame']);
    expect(f.composites).toHaveLength(1);
    expect(f.composites[0].codespaces).not.toBeNull();
    expect(f.composites[0].validityConditions).not.toBeNull();
    expect(f.composites[0].frameDefaults).toBeNull();
  });
  it('finds frames directly under dataObjects', () => {
    const f = findFrames(`<PublicationDelivery><dataObjects><ServiceFrame id="A"/><ResourceFrame id="B"></ResourceFrame></dataObjects></PublicationDelivery>`);
    expect(f.frames.map((x) => [x.local, x.composite])).toEqual([['ServiceFrame', -1], ['ResourceFrame', -1]]);
  });
  it('sees FrameDefaults of the CompositeFrame', () => {
    expect(findFrames(nplanDataset({ frameDefaults: '\n      <FrameDefaults><DefaultLocale><TimeZone>Europe/Oslo</TimeZone></DefaultLocale></FrameDefaults>' }).files[0].text).composites[0].frameDefaults).not.toBeNull();
  });
});

describe('normalise', () => {
  const norm = (/** @type {string} */ x) => normalise(x, 0, x.length);
  it("Nplan's and Nepos's OperatingDay are the same data", () => {
    const nplan = `<OperatingDay version="0" id="ABC:OperatingDay:2027-01-01">\n  <CalendarDate>2027-01-01</CalendarDate>\n</OperatingDay>`;
    const nepos = `<OperatingDay id="ABC:OperatingDay:2027-01-01" version="1">\n        <CalendarDate>2027-01-01</CalendarDate>\n      </OperatingDay>`;
    expect(norm(nplan)).toBe(norm(nepos));
    expect(norm(nplan)).toBe('<OperatingDay id="ABC:OperatingDay:2027-01-01"><CalendarDate>2027-01-01</CalendarDate></OperatingDay>');
  });
  it('two PassengerStopAssignments that differ only in order are equal; a different Quay is not', () => {
    const a = `<PassengerStopAssignment order="1" version="1" id="X:P:1"><ScheduledStopPointRef ref="X:S:1" version="1"/><QuayRef ref="NSR:Quay:1"/></PassengerStopAssignment>`;
    const b = `<PassengerStopAssignment id="X:P:1" version="2" order="7">\n<ScheduledStopPointRef version="3" ref="X:S:1"/><!-- c --><QuayRef ref="NSR:Quay:1"/></PassengerStopAssignment>`;
    const c = a.replace('NSR:Quay:1', 'NSR:Quay:2');
    expect(norm(a)).toBe(norm(b));
    expect(norm(a)).not.toBe(norm(c));
  });
  it('ignores prefixes and attribute order, and trims text', () => {
    expect(norm(`<n:A xmlns:n="u" z="1" a="2">  hi </n:A>`)).toBe(norm(`<A a="2" z="1">hi</A>`));
  });
});

describe('refsWithin', () => {
  it('lists refs with their version and tag offsets', () => {
    const t = `<a><R ref="X:1" version="2"/><S ref="X:2"/></a>`;
    const refs = refsWithin(t, 0, t.length);
    expect(refs.map((r) => [r.ref, r.version])).toEqual([['X:1', '2'], ['X:2', undefined]]);
    expect(t.slice(refs[1].start, refs[1].end)).toBe('<S ref="X:2"/>');
  });
});

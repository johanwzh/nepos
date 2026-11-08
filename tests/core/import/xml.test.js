import { describe, it, expect } from 'vitest';
import { parseXml, kid, kidsNamed, kidText, kidRef, firstElement, countElements, countElementBytes, decodeEntities, copyOf } from '../../../src/core/import/xml.js';

describe('the XML reader', () => {
  it('reads elements, attributes and text, without namespace prefixes', () => {
    const doc = parseXml(`<?xml version="1.0" encoding="UTF-8"?>
<!-- a comment -->
<PublicationDelivery xmlns="http://www.netex.org.uk/netex" xmlns:gis="http://www.opengis.net/gml/3.2" version="1.16">
  <Line id="ABC:Line:11" version='2'>
    <Name>Alfa-H&#248;g&#xE5;s &amp; Co</Name>
    <OperatorRef ref="ABC:Operator:82"></OperatorRef>
    <gis:posList count="2">59.2 9.6 59.3 9.7</gis:posList>
    <Empty/>
    <Code><![CDATA[a<b]]></Code>
  </Line>
</PublicationDelivery>`);
    expect(doc.name).toBe('PublicationDelivery');
    expect(doc.attrs).toEqual({ version: '1.16' });
    const line = /** @type {any} */ (kid(doc, 'Line'));
    expect(line.attrs).toEqual({ id: 'ABC:Line:11', version: '2' });
    expect(kidText(line, 'Name')).toBe('Alfa-Høgås & Co');
    expect(kidRef(line, 'OperatorRef')).toBe('ABC:Operator:82');
    expect(kidText(line, 'posList')).toBe('59.2 9.6 59.3 9.7');
    expect(kid(line, 'Empty')?.kids).toEqual([]);
    expect(kidText(line, 'Code')).toBe('a<b');
    expect(kidsNamed(line, 'Name')).toHaveLength(1);
    expect(kidText(line, 'Missing')).toBe('');
  });

  it('keeps a ">" inside an attribute value', () => {
    const doc = parseXml('<a b="x>y" c=\'1/\'><d/></a>');
    expect(doc.attrs).toEqual({ b: 'x>y', c: '1/' });
    expect(doc.kids.map((k) => k.name)).toEqual(['d']);
  });

  it('refuses a broken file', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/closes/);
    expect(() => parseXml('<a><b>')).toThrow(/not closed/);
    expect(() => parseXml('just text')).toThrow(/no element/);
  });

  it('decodes the five entities and character references only', () => {
    expect(decodeEntities('&lt;&gt;&amp;&quot;&apos;&#65;&#x42;&nbsp;')).toBe('<>&"\'AB&nbsp;');
  });

  it('finds the first of some elements without reading the whole text', () => {
    const text = '<X><ServiceFrame><lines><FlexibleLine id="f"><Name>Flex</Name></FlexibleLine></lines></ServiceFrame>'
      + '<Line id="l"><Name>Line</Name></Line><ServiceJourney id="1"/><ServiceJourney id="2"></ServiceJourney><ServiceJourneyPattern/></X>';
    expect(firstElement(text, ['Line', 'FlexibleLine'])?.attrs.id).toBe('f');
    expect(firstElement(text, ['Line'])?.attrs.id).toBe('l');
    expect(firstElement(text, ['Route'])).toBeNull();
    expect(countElements(text, 'ServiceJourney')).toBe(2);
  });

  it('counts elements in the bytes as countElements does in the text, without decoding them', () => {
    const text = '<X><ServiceJourney id="1"/><ServiceJourney\tid="2"></ServiceJourney><ServiceJourneyPattern/><ServiceJourneyRef ref="1"/>'
      + '<n:ServiceJourney id="3">Høgås</n:ServiceJourney><!-- ServiceJourney --><ServiceJourney>x</ServiceJourney><ServiceJourney';
    const bytes = new TextEncoder().encode(text);
    expect(countElementBytes(bytes, 'ServiceJourney')).toBe(countElements(text, 'ServiceJourney'));
    expect(countElementBytes(bytes, 'ServiceJourney')).toBe(4);
    expect(countElementBytes(new Uint8Array(0), 'ServiceJourney')).toBe(0);
  });

  it('copies a cut-out string, so a line header does not keep its whole file in memory', () => {
    expect(copyOf('Høgås & Co')).toBe('Høgås & Co');
  });
});

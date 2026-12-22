// Merging two records of one organisation (backlog 163 part 2, spec §4 "Merging an organisation"): what only one side has is
// filled in, the user picks only where both have a value and they differ. Pure text in, text out; nothing is re-serialised.
import { describe, it, expect } from 'vitest';
import { mergeRecords, FIELD_ORDER, CONTACT_ORDER, LIMITS, recordName } from '../../../src/core/netex/org-merge.js';

/** SJ as Nepos writes it for the SJV project (shared.js orgXml; the Export ID is the dataset's SJV:Authority:SJV). */
const OWN_AUTH = `      <Authority id="SJV:Authority:SJV" version="1">
        <CompanyNumber>990681996</CompanyNumber>
        <Name>SJ</Name>
        <LegalName>SJ AB</LegalName>
        <TradingName>SJ</TradingName>
        <ContactDetails>
          <Url>https://www.sj.se/</Url>
        </ContactDetails>
        <OrganisationType>authority</OrganisationType>
      </Authority>`;
/** The same company in the real dataset (references/SJV-oslo-stockholm-netex-20261221122211.zip): its own ValidBetween and PrivateCode. */
const GUEST_AUTH = `            <Authority version="1" id="SJV:Authority:SJV">
              <ValidBetween>
                <FromDate>2026-12-06T00:00:00</FromDate>
              </ValidBetween>
              <PrivateCode>100</PrivateCode>
              <Name>SJ</Name>
              <LegalName>SJ AB</LegalName>
              <ContactDetails>
                <Url>https://www.sj.se/</Url>
              </ContactDetails>
              <OrganisationType>authority</OrganisationType>
            </Authority>`;
const OWN_OP = OWN_AUTH.replace(/Authority/g, 'Operator').replace('SJV:Operator:SJV', 'SJV:Operator:505').replace('>authority<', '>operator<');
const GUEST_OP = `            <Operator version="1" id="SJV:Operator:505">
              <ValidBetween>
                <FromDate>2026-12-06T00:00:00</FromDate>
              </ValidBetween>
              <Name>SJ</Name>
              <LegalName>SJ AB</LegalName>
              <ContactDetails>
                <Url>https://www.sj.se/</Url>
              </ContactDetails>
              <OrganisationType>operator</OrganisationType>
            </Operator>`;

/** A small record with the given inner lines. @param {string} inner @param {string} [attrs] @param {string} [tag] */
const rec = (inner, attrs = 'id="X:Authority:1" version="1"', tag = 'Authority') => `      <${tag} ${attrs}>\n${inner.split('\n').map((l) => `        ${l}`).join('\n')}\n      </${tag}>`;
/** @param {{ field: string }[]} rows */
const fields = (rows) => rows.map((r) => r.field);

describe('the real case: SJ in Nepos and in the dataset', () => {
  it('the Authority: PrivateCode from the dataset, CompanyNumber and TradingName from Nepos, the dataset\'s ValidBetween left out', () => {
    const r = mergeRecords(OWN_AUTH, GUEST_AUTH, {});
    expect(r.unknown).toBeNull();
    expect(fields(r.rows)).toEqual(['ValidBetween', 'PrivateCode', 'CompanyNumber', 'TradingName']);
    expect(r.rows.map((x) => x.kind)).toEqual(['limit', 'filled', 'filled', 'filled']);
    expect(r.rows[1]).toMatchObject({ nepos: null, dataset: '100', result: '100', pick: null });
    expect(r.rows[2]).toMatchObject({ nepos: '990681996', dataset: null, result: '990681996' });
    expect(r.rows[0]).toMatchObject({ nepos: null, result: null, limit: { nepos: null, dataset: { from: '2026-12-06T00:00:00', to: null }, result: null } });
    expect(r.text).toBe(`<Authority id="SJV:Authority:SJV" version="1">
        <PrivateCode>100</PrivateCode>
        <CompanyNumber>990681996</CompanyNumber>
        <Name>SJ</Name>
        <LegalName>SJ AB</LegalName>
        <TradingName>SJ</TradingName>
        <ContactDetails>
          <Url>https://www.sj.se/</Url>
        </ContactDetails>
        <OrganisationType>authority</OrganisationType>
      </Authority>`);
  });

  it('the Operator on its own: no PrivateCode, no ValidBetween', () => {
    const r = mergeRecords(OWN_OP, GUEST_OP, {});
    expect(fields(r.rows)).toEqual(['ValidBetween', 'CompanyNumber', 'TradingName']);
    expect(r.text).toContain('<CompanyNumber>990681996</CompanyNumber>');
    expect(r.text).not.toContain('ValidBetween');
    expect(r.text?.startsWith('<Operator id="SJV:Operator:505" version="1">')).toBe(true);
  });

  it('the field lists are the XSD\'s: ValidBetween first, PrivateCode before CompanyNumber before Name', () => {
    expect(FIELD_ORDER.slice(0, 2)).toEqual(['validityConditions', 'ValidBetween']);
    expect(FIELD_ORDER.indexOf('PrivateCode')).toBeLessThan(FIELD_ORDER.indexOf('CompanyNumber'));
    expect(FIELD_ORDER.indexOf('CompanyNumber')).toBeLessThan(FIELD_ORDER.indexOf('Name'));
    expect(CONTACT_ORDER).toEqual(['ContactPerson', 'Email', 'Phone', 'Fax', 'Url', 'FurtherDetails', 'ContactRef']);
    expect([...LIMITS]).toEqual(['validityConditions', 'ValidBetween', 'ValidityPeriod']);
  });
});

describe('one side only, and the same on both sides', () => {
  it('only in Nepos: kept, with a row saying the dataset has none', () => {
    const r = mergeRecords(rec('<Name>A</Name>\n<Description>d</Description>'), rec('<Name>A</Name>'), {});
    expect(r.rows).toEqual([{ field: 'Description', nepos: 'd', dataset: null, result: 'd', kind: 'filled', pick: null }]);
    expect(r.text).toContain('<Description>d</Description>');
  });

  it('only in the dataset: filled in', () => {
    const r = mergeRecords(rec('<Name>A</Name>'), rec('<Name>A</Name>\n<ShortName>S</ShortName>'), {});
    expect(r.rows).toEqual([{ field: 'ShortName', nepos: null, dataset: 'S', result: 'S', kind: 'filled', pick: null }]);
    expect(r.text).toBe('<Authority id="X:Authority:1" version="1">\n        <Name>A</Name>\n        <ShortName>S</ShortName>\n      </Authority>');
  });

  it('the same record on both sides: no rows', () => {
    const a = rec('<Name>A</Name>\n<LegalName>A AS</LegalName>');
    const r = mergeRecords(a, rec('<Name>A</Name>\n<LegalName>A AS</LegalName>', 'version="9" id="X:Authority:1"'), {});
    expect(r.rows).toEqual([]);
    expect(r.unknown).toBeNull();
    expect(r.text).toContain('<LegalName>A AS</LegalName>');
  });
});

describe('a clash: both sides have a value and they differ', () => {
  const own = rec('<Name>A</Name>\n<LegalName>SJ AB</LegalName>');
  const guest = rec('<Name>A</Name>\n<LegalName>SJ Aktiebolag</LegalName>');
  it('without a pick: no text, the row waits for a pick', () => {
    const r = mergeRecords(own, guest, {});
    expect(r.text).toBeNull();
    expect(r.rows).toEqual([{ field: 'LegalName', nepos: 'SJ AB', dataset: 'SJ Aktiebolag', result: null, kind: 'clash', pick: null }]);
  });
  it('each pick takes that side\'s value verbatim', () => {
    const n = mergeRecords(own, guest, { LegalName: 'nepos' });
    expect(n.text).toContain('<LegalName>SJ AB</LegalName>');
    expect(n.rows[0]).toMatchObject({ result: 'SJ AB', pick: 'nepos' });
    const d = mergeRecords(own, guest, { LegalName: 'dataset' });
    expect(d.text).toContain('<LegalName>SJ Aktiebolag</LegalName>');
    expect(d.rows[0]).toMatchObject({ result: 'SJ Aktiebolag', pick: 'dataset' });
  });
  it('any other pick value, or a pick for a field that does not clash, is ignored', () => {
    expect(mergeRecords(own, guest, /** @type {any} */ ({ LegalName: 'both' })).text).toBeNull();
    expect(mergeRecords(own, guest, { Name: 'dataset', LegalName: 'nepos' }).rows.map((r) => r.field)).toEqual(['LegalName']);
  });
  it('a clash inside ContactDetails, with another contact field filled in from the dataset', () => {
    const o = rec('<Name>A</Name>\n<ContactDetails>\n  <Phone>111</Phone>\n  <Url>https://a.no/</Url>\n</ContactDetails>');
    const g = rec('<Name>A</Name>\n<ContactDetails>\n  <Email>x@a.no</Email>\n  <Phone>111</Phone>\n  <Url>https://b.no/</Url>\n</ContactDetails>');
    const blocked = mergeRecords(o, g, {});
    expect(blocked.text).toBeNull();
    expect(blocked.rows.map((r) => [r.field, r.kind])).toEqual([['ContactDetails / Email', 'filled'], ['ContactDetails / Url', 'clash']]);
    const r = mergeRecords(o, g, { 'ContactDetails / Url': 'dataset' });
    expect(r.text).toBe(`<Authority id="X:Authority:1" version="1">
        <Name>A</Name>
        <ContactDetails>
          <Email>x@a.no</Email>
          <Phone>111</Phone>
          <Url>https://b.no/</Url>
        </ContactDetails>
      </Authority>`);
  });
  it('a repeated field counts as one field and is compared whole', () => {
    const o = rec('<Name>A</Name>\n<Description>one</Description>\n<Description>two</Description>');
    const g = rec('<Name>A</Name>\n<Description>one</Description>\n<Description>three</Description>');
    const r = mergeRecords(o, g, { Description: 'dataset' });
    expect(r.rows).toEqual([{ field: 'Description', nepos: 'one, two', dataset: 'one, three', result: 'one, three', kind: 'clash', pick: 'dataset' }]);
    expect(r.text).toContain('<Description>one</Description>\n        <Description>three</Description>');
    expect(r.text).not.toContain('two');
  });
});

describe('validity limits are not information to fill in', () => {
  const vb = (/** @type {string} */ inner) => `<ValidBetween>${inner}</ValidBetween>`;
  it('on one side only: left out of the merged record', () => {
    const r = mergeRecords(rec('<Name>A</Name>'), rec(`${vb('<FromDate>2026-12-06T00:00:00</FromDate>')}\n<Name>A</Name>`), {});
    expect(r.text).not.toContain('ValidBetween');
    expect(r.rows).toEqual([expect.objectContaining({ field: 'ValidBetween', kind: 'limit', result: null })]);
  });
  it('on one side only, Nepos\'s: also left out (the merged record is valid for both sides\' trips)', () => {
    const r = mergeRecords(rec(`${vb('<FromDate>2026-12-06T00:00:00</FromDate>')}\n<Name>A</Name>`), rec('<Name>A</Name>'), {});
    expect(r.text).not.toContain('ValidBetween');
  });
  it('on both sides: the widest, the earliest from and the latest to', () => {
    const o = rec(`${vb('<FromDate>2026-12-06T00:00:00</FromDate><ToDate>2027-06-30T00:00:00</ToDate>')}\n<Name>A</Name>`);
    const g = rec(`${vb('<FromDate>2026-12-01T00:00:00</FromDate><ToDate>2027-03-01T00:00:00</ToDate>')}\n<Name>A</Name>`);
    const r = mergeRecords(o, g, {});
    expect(r.text).toContain('<ValidBetween>\n          <FromDate>2026-12-01T00:00:00</FromDate>\n          <ToDate>2027-06-30T00:00:00</ToDate>\n        </ValidBetween>');
    expect(r.rows[0]).toMatchObject({ field: 'ValidBetween', kind: 'limit', limit: { result: { from: '2026-12-01T00:00:00', to: '2027-06-30T00:00:00' } } });
  });
  it('an end that one side leaves open stays open', () => {
    const o = rec(`${vb('<FromDate>2026-12-06T00:00:00</FromDate>')}\n<Name>A</Name>`);
    const g = rec(`${vb('<FromDate>2026-12-01T00:00:00</FromDate><ToDate>2027-03-01T00:00:00</ToDate>')}\n<Name>A</Name>`);
    const r = mergeRecords(o, g, {});
    expect(r.text).toContain('<FromDate>2026-12-01T00:00:00</FromDate>');
    expect(r.text).not.toContain('ToDate');
    expect(r.rows[0]).toMatchObject({ limit: { result: { from: '2026-12-01T00:00:00', to: null } } });
  });
  it('both ends open on the result: left out, since Antu rejects a ValidBetween without dates', () => {
    const o = rec(`${vb('<ToDate>2027-06-30T00:00:00</ToDate>')}\n<Name>A</Name>`);
    const g = rec(`${vb('<FromDate>2026-12-01T00:00:00</FromDate>')}\n<Name>A</Name>`);
    const r = mergeRecords(o, g, {});
    expect(r.text).not.toContain('ValidBetween');
    expect(r.rows[0]).toMatchObject({ kind: 'limit', result: null });
  });
  it('any other pair (validityConditions on both sides, different) is a clash like the rest', () => {
    const o = rec('<validityConditions><AvailabilityCondition id="X:AC:1" version="1"><FromDate>2026-01-01T00:00:00</FromDate></AvailabilityCondition></validityConditions>\n<Name>A</Name>');
    const g = rec('<validityConditions><AvailabilityCondition id="X:AC:1" version="1"><FromDate>2026-02-01T00:00:00</FromDate></AvailabilityCondition></validityConditions>\n<Name>A</Name>');
    const r = mergeRecords(o, g, {});
    expect(r.text).toBeNull();
    expect(r.rows[0]).toMatchObject({ field: 'validityConditions', kind: 'clash' });
  });
});

describe('what the merge cannot judge', () => {
  it('a field outside the lists: unknown, named, no text', () => {
    const r = mergeRecords(rec('<Name>A</Name>'), rec('<Name>A</Name>\n<Zebra>1</Zebra>'), {});
    expect(r.unknown).toBe('Zebra');
    expect(r.text).toBeNull();
    expect(mergeRecords(rec('<Name>A</Name>\n<Zebra>1</Zebra>'), rec('<Name>A</Name>'), {}).unknown).toBe('Zebra');
  });
  it('a contact field outside the list: unknown, with its parent', () => {
    const r = mergeRecords(rec('<ContactDetails><Url>a</Url></ContactDetails>'), rec('<ContactDetails><Url>a</Url><Pigeon>1</Pigeon></ContactDetails>'), {});
    expect(r.unknown).toBe('ContactDetails / Pigeon');
  });
  it('a start-tag attribute that differs (beyond id, version, created, changed, order): unknown, named', () => {
    const r = mergeRecords(rec('<Name>A</Name>', 'id="X:Authority:1" version="1" status="inactive"'), rec('<Name>A</Name>', 'id="X:Authority:1" version="1" status="active"'), {});
    expect(r.unknown).toBe('status');
    expect(r.text).toBeNull();
    expect(mergeRecords(rec('<Name>A</Name>'), rec('<Name>A</Name>', 'id="X:Authority:1" version="2" created="2020-01-01T00:00:00" changed="2020-01-02T00:00:00" order="3"'), {}).unknown).toBeNull();
  });
});

describe('the dataset\'s text as it comes', () => {
  it('a namespace prefix and single quotes: the fields are taken verbatim, matched by their local names', () => {
    // the prefix is declared above the record (the delivery's root), as in a real file
    const g = `<n:Authority version='1' id='X:Authority:1'>\n  <n:Name>A</n:Name>\n  <n:PrivateCode>7</n:PrivateCode>\n</n:Authority>`;
    const r = mergeRecords(rec('<Name>A</Name>'), g, {});
    expect(r.unknown).toBeNull();
    expect(r.rows).toEqual([{ field: 'PrivateCode', nepos: null, dataset: '7', result: '7', kind: 'filled', pick: null }]);
    expect(r.text).toContain('<n:PrivateCode>7</n:PrivateCode>');
    expect(r.text?.startsWith('<Authority id="X:Authority:1" version="1">')).toBe(true);
  });
  it('a value with markup characters is shown as text, the file text stays escaped', () => {
    const r = mergeRecords(rec('<Name>A &amp; B</Name>'), rec('<Name>A &amp; C</Name>'), { Name: 'nepos' });
    expect(r.rows[0]).toMatchObject({ nepos: 'A & B', dataset: 'A & C' });
    expect(r.text).toContain('<Name>A &amp; B</Name>');
  });
  it('the name of a record, for the messages', () => {
    expect(recordName(GUEST_AUTH)).toBe('SJ');
    expect(recordName(rec('<Description>x</Description>'))).toBe('');
  });
});

describe('the rest of the XSD (review of 163 part 2): real Entur records carry these', () => {
  it('CustomerServiceContactDetails is merged like ContactDetails, after OperatorActivities, with its own field names', () => {
    const own = rec('<Name>A</Name>\n<OperatorActivities>passenger</OperatorActivities>\n<CustomerServiceContactDetails>\n  <Url>https://own.example/</Url>\n</CustomerServiceContactDetails>\n<OrganisationType>operator</OrganisationType>', 'id="X:Operator:1" version="1"', 'Operator');
    const guest = rec('<Name>A</Name>\n<CustomerServiceContactDetails>\n  <Email>kundeservice@example.org</Email>\n  <Url>https://guest.example/</Url>\n</CustomerServiceContactDetails>\n<OrganisationType>operator</OrganisationType>', 'id="X:Operator:1" version="1"', 'Operator');
    const r = mergeRecords(own, guest, {});
    expect(r.unknown).toBeNull();
    expect(fields(r.rows)).toEqual(['OperatorActivities', 'CustomerServiceContactDetails / Email', 'CustomerServiceContactDetails / Url']);
    expect(r.rows[1]).toMatchObject({ kind: 'filled', result: 'kundeservice@example.org' });
    expect(r.rows[2]).toMatchObject({ kind: 'clash', pick: null });
    expect(r.text).toBeNull();
    const m = mergeRecords(own, guest, { 'CustomerServiceContactDetails / Url': 'dataset' });
    expect(m.text).toContain('<Email>kundeservice@example.org</Email>');
    expect(m.text).toContain('https://guest.example/');
    expect(m.text).not.toContain('https://own.example/');
    // OrganisationGroup (OrganisationType), then TransportOrganisationGroup (OperatorActivities, CustomerServiceContactDetails)
    expect(m.text.indexOf('OrganisationType')).toBeLessThan(m.text.indexOf('OperatorActivities'));
    expect(m.text.indexOf('OperatorActivities')).toBeLessThan(m.text.indexOf('CustomerServiceContactDetails'));
  });

  it('the fields of TransportOrganisationGroup and AuthorityGroup are known, in the XSD order', () => {
    const own = rec('<Name>A</Name>\n<CountryRef ref="no"/>\n<Address>\n  <Street>S</Street>\n</Address>\n<PrimaryMode>bus</PrimaryMode>\n<BusSubmode>localBus</BusSubmode>\n<OperatorActivities>passenger</OperatorActivities>');
    const guest = rec('<Name>A</Name>\n<OrganisationType>authority</OrganisationType>\n<PrimaryMode>bus</PrimaryMode>\n<ModeOfOperationRef ref="X:ModeOfOperation:1"/>\n<departments>\n  <Department id="X:Department:1" version="1"/>\n</departments>\n<otherModes>\n  <ModeRef ref="rail"/>\n</otherModes>\n<authorityTypes>\n  <TypeOfOrganisationRef ref="X:T:1"/>\n</authorityTypes>');
    const r = mergeRecords(own, guest, {});
    expect(r.unknown).toBeNull();
    expect(r.text).not.toBeNull();
    const at = (/** @type {string} */ s) => /** @type {string} */ (r.text).indexOf(s);
    const order = ['<Name>', '<OrganisationType>', '<CountryRef', '<Address>', '<PrimaryMode>', '<BusSubmode>', '<ModeOfOperationRef', '<OperatorActivities>', '<departments>', '<otherModes>', '<authorityTypes>'];
    for (const s of order) expect(at(s), s).toBeGreaterThan(-1);
    expect(order.map(at)).toEqual([...order.map(at)].sort((a, b) => a - b));
  });

  it('two different submodes make a choice the record cannot hold twice: unknown, named', () => {
    const r = mergeRecords(rec('<Name>A</Name>\n<BusSubmode>localBus</BusSubmode>'), rec('<Name>A</Name>\n<RailSubmode>local</RailSubmode>'), {});
    expect(r.text).toBeNull();
    expect(r.unknown).toBe('RailSubmode');
    // the same submode on both sides is a field like any other
    const same = mergeRecords(rec('<Name>A</Name>\n<BusSubmode>localBus</BusSubmode>'), rec('<Name>A</Name>\n<BusSubmode>localBus</BusSubmode>'), {});
    expect(same.unknown).toBeNull();
    expect(same.text).not.toBeNull();
  });

  it('a prefix the dataset record declares on itself would not be declared in the merged record: unknown', () => {
    const guest = '      <Authority version="1" id="X:Authority:1" xmlns:n="http://www.netex.org.uk/netex">\n        <n:ShortName>FK</n:ShortName>\n      </Authority>';
    const r = mergeRecords(rec('<Name>A</Name>'), guest, {});
    expect(r.text).toBeNull();
    expect(r.unknown).toBe('xmlns:n');
  });
});

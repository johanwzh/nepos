import { describe, it, expect } from 'vitest';
import { matchOrg, attachIncoming, detachIncoming, incomingOrgs, matchNetwork } from '../../../src/core/import/orgs.js';
import { refreshCopy, pruneCopy } from '../../../src/core/orgs.js';
import { readShared, readLine } from '../../../src/core/import/read.js';
import { sharedXml, lineXml } from '../../fixtures/import/netex.js';

const contact = { email: '', phone: '', url: '' };
/** @returns {import('../../../src/core/orgs.js').Company[]} */
const companies = () => [
  { organisationId: '1', companyNumber: '1', name: 'Fylket', legalName: '', tradingName: '', authority: { id: 'NOG:Authority:1', version: '1', contact, alias: 'ABC:Authority:fylket' }, operator: null },
  { organisationId: '2', companyNumber: '2', name: 'Bussen', legalName: '', tradingName: '', authority: null, operator: { id: 'NOG:Operator:2', version: '1', contact, alias: '', incoming: ['TEL:Operator:82'] } },
];

describe('incoming IDs on organisations', () => {
  it('finds a Nepos organisation by an incoming ID, by its own ID or by its alias, with the right role', () => {
    expect(matchOrg(companies(), 'TEL:Operator:82')?.entry.id).toBe('NOG:Operator:2');
    expect(matchOrg(companies(), 'NOG:Operator:2')?.entry.id).toBe('NOG:Operator:2');
    expect(matchOrg(companies(), 'ABC:Authority:fylket')?.entry.id).toBe('NOG:Authority:1');
    expect(matchOrg(companies(), 'TEL:Operator:81')).toBeNull();
  });

  it('adds an incoming ID to one organisation only, and removes it again', () => {
    let list = attachIncoming(companies(), 'NOG:Authority:1', 'TEL:Authority:TFK');
    expect(list[0].authority?.incoming).toEqual(['TEL:Authority:TFK']);
    list = attachIncoming(list, 'NOG:Operator:2', 'TEL:Authority:TFK');
    expect(list[0].authority?.incoming).toEqual([]);
    expect(list[1].operator?.incoming).toEqual(['TEL:Operator:82', 'TEL:Authority:TFK']);
    list = detachIncoming(list, 'NOG:Operator:2', 'TEL:Operator:82');
    expect(list[1].operator?.incoming).toEqual(['TEL:Authority:TFK']);
    expect(companies()[1].operator?.incoming).toEqual(['TEL:Operator:82']); // the input is not changed
  });

  it('keeps incoming IDs through a register refresh, and keeps a role that carries them', () => {
    const reg = companies().map((c) => ({ ...c, operator: c.operator ? { id: c.operator.id, version: '2', contact } : null }));
    expect(refreshCopy(companies(), reg).companies[1].operator?.incoming).toEqual(['TEL:Operator:82']);
    expect(pruneCopy(companies(), new Set()).map((c) => c.name)).toEqual(['Fylket', 'Bussen']);
  });
});

describe('the organisations a batch brings', () => {
  it('lists each incoming operator and authority once, with the lines that use it', () => {
    const shared = readShared([sharedXml({ operators: [{ id: 'O:1', name: 'Buss' }, { id: 'O:2', name: 'Båt' }], authorities: [{ id: 'A:1', name: 'Fylket' }],
      networks: [{ id: 'N:1', name: 'Nett', authority: 'A:1', groups: [{ id: 'G:1', name: 'Gruppe' }] }] })]);
    const line = (/** @type {string} */ id, /** @type {any} */ extra) => readLine(shared, lineXml({ line: { id, operator: 'O:1', network: 'G:1' }, routes: [{ id: 'R' }], patterns: [{ id: 'JP', route: 'R', points: ['S1', 'S2'] }],
      trips: [{ id: `${id}-t`, pattern: 'JP', times: ['07:00:00', '07:10:00'], ...extra }] }), id);
    const list = incomingOrgs([line('L:1', {}), line('L:2', { operator: 'O:2' }), line('L:3', { operator: 'O:9' })]);
    expect(list).toEqual([
      { id: 'A:1', role: 'authority', name: 'Fylket', legalName: '', companyNumber: '', lines: ['L:1', 'L:2', 'L:3'], known: true },
      { id: 'O:1', role: 'operator', name: 'Buss', legalName: 'Buss AS', companyNumber: '', lines: ['L:1', 'L:2', 'L:3'], known: true },
      { id: 'O:2', role: 'operator', name: 'Båt', legalName: 'Båt AS', companyNumber: '', lines: ['L:2'], known: true },
      { id: 'O:9', role: 'operator', name: '', legalName: '', companyNumber: '', lines: ['L:3'], known: false },
    ]);
  });

  it('matches a network to a Nepos network by name', () => {
    const nets = [{ id: 'x', name: 'Farte ', code: 'F', authorityId: 'NOG:Authority:1', colour: '' }];
    expect(matchNetwork({ name: 'farte' }, nets)?.id).toBe('x');
    expect(matchNetwork({ name: 'Annet' }, nets)).toBeNull();
  });
});

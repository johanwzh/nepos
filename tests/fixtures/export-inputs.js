// Export inputs that cover the most of today's output, shared by the golden tests (backlog 163): the delivery built
// from each must stay byte for byte what Nepos wrote before external datasets existed.
import { parseERN } from '../../src/core/ern/parse.js';
import { newProduct, setPrice } from '../../src/core/fares.js';
import { sample, calendars as sampleCalendars, TIMESTAMP } from './sample-project.js';
import { projectCopy } from './orgs.js';

/** The probe test's line: a trip past midnight every hour, a note and an interchange. */
export const probeErn = [
  '#LEV;Test;TST', '#RUT;-1;50;A - C;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0',
  '#DST;1;C;', '#TRA;A - C', '#PER;;;;;;', '#KAL;cal-1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', '#INT;0;60;180', '#TUR;1;6;0;0;0;0',
  '#TRL;0;NSR:Quay:1;A;34;0;-1;-1;34;-1', '#TRC;0;2300;0;0;0;0;0', '#TRC;1;0700;0;0;0;0;0',
  '#TRL;1;NSR:Quay:2;B;34;0;-1;-1;34;-1', '#TRC;0;2340;0;0;1;0;1024', '#TRC;1;0710;0;0;0;0;0',
  '#TRL;2;NSR:Quay:3;C;34;0;-1;-1;34;-1', '#TRC;0;0010;1;0;0;0;0', '#TRC;1;0720;0;0;0;0;0',
  '#FOT;0;1;Stops on signal;nob', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';
/** @type {import('../../src/core/calendars.js').Calendar[]} */
export const probeCalendars = [{ id: 'cal-1', name: 'November', ranges: [['20261102', '20261115']] }];

/** A TST project of one line, as the probe test builds it (the dataset fixture of backlog 163 shares its codespace and days). */
export const probeInput = () => ({ codespace: 'TST', deliveryName: 'Test', routes: [{ code: '50', rs: parseERN(probeErn) }], orgs: [], calendars: probeCalendars, timestamp: '2026-11-01T00:00:00' });

const CATS = [
  { id: 'adult', name: 'Voksen', userType: 'adult', minAge: null, maxAge: null },
  { id: 'child', name: 'Barn', userType: 'child', minAge: 6, maxAge: 17 },
];
const ferryErn = () => ['#LEV;T;TST', '#RUT;-1;1;Linje;;1;', '#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#TRM;water;localCarFerry', '#DST;1;B;',
  '#TRA;Fram;outbound', '#UID;5f0c2e1a-1111-4aaa-8bbb-000000000001', '#TAK;p1', '#PER;;;;;;', '#KAL;h1', '#TAB;0;;;;', '#TUR;0;D;0;0;0;0', '#UID;5f0c2e1a-1111-4aaa-8bbb-000000000010',
  '#TRL;0;NSR:Quay:1;Oanes;0;-1;-1;-1;0;-1', '#TRC;0;0700;0;0;0;0;0', '#TRL;1;NSR:Quay:2;Lauvvik;0;-1;-1;-1;0;-1', '#TRC;0;0800;0;0;0;0;0', '#DSK;0;0;;1',
].join('\r\n') + '\r\n';

/** @returns {Record<string, any>} name → the input of buildNeTExFiles */
export function goldenInputs() {
  const sampleRoutes = sample.routes.map((r) => ({ code: r.code, rs: parseERN(r.text) }));
  let p = { ...newProduct('Enkeltbillett', CATS), id: 'p1', baseCategoryId: 'adult', discounts: [{ id: 'd1', categoryIds: ['child'], percent: 50 }], calendarIds: ['h1'] };
  p = setPrice(p, 'NSR:Quay:1', 'NSR:Quay:2', 50, { mirror: true });
  const nogErn = probeErn.replace('#SEK;NOG:Authority:aaaaaaaaaa1;F;1;0;0;0', '#SEK;NOG:Authority:aaaaaaaaaa1;Eksempel fylkeskommune;1;0;0;0').replace('#SEK;NOG:Operator:bbbbbbbbbb2;B;0;1;0;0', '#SEK;NOG:Operator:bbbbbbbbbb2;Eksempel Buss AS;0;1;0;0');
  return {
    probe: probeInput(),
    sample: { codespace: 'TST', deliveryName: sample.delivery.name, routes: sampleRoutes, orgs: [], calendars: sampleCalendars, timestamp: TIMESTAMP },
    fares: { codespace: 'TST', deliveryName: 'T', routes: [{ code: 'r1', rs: parseERN(ferryErn()) }], orgs: [], brandings: [],
      calendars: [{ id: 'h1', name: 'Vinter', ranges: [['20261201', '20270331']] }], timestamp: '2026-11-01T00:00:00', fares: { categories: CATS, products: [p] } },
    nog: { ...probeInput(), routes: [{ code: '50', rs: parseERN(nogErn) }], orgs: projectCopy(), orgMode: 'nog' },
    codespaceOrgs: { ...probeInput(), routes: [{ code: '50', rs: parseERN(nogErn) }], orgs: projectCopy(), orgMode: 'codespace' },
  };
}

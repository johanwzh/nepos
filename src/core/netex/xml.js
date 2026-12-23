// NeTEx XML helpers, ported from Nepos 1.5.7 (that file is not in this repository).
import { ERN_MODES } from '../ern/modes.js';
import { VERSION } from '../../version.js';

export const NETEX_PROFILE = '1.16:NO-NeTEx-networktimetable:1.6';

// ─── XML / NeTEx helpers ──────────────────────────────────────────────────────
// Characters XML cannot hold (the C0 controls but tab, line feed and carriage return, and U+FFFE/U+FFFF) are left out (review 31): one in a note
// or a name made the whole file unreadable.
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
export function xe(s)  { return (s||'').replace(NOT_XML,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
/**
 * A cell's time for a passing time: HH:MM:00 with the hour at 00–23 (xs:time has no 24:10), and the day offset it means. A time typed as
 * 24:10 or 25:10 is 00:10 and 01:10 on the next day (review 26); the ERN file keeps what was typed.
 * @param {string | undefined} t HHMM @param {number} [dayOffset] @returns {{ time: string, offset: number }}
 */
export function passingTime(t, dayOffset = 0) {
  if (!t || t.length !== 4) return { time: '00:00:00', offset: dayOffset };
  const h = Number(t.slice(0, 2));
  const over = h >= 24 ? Math.floor(h / 24) : 0;
  return { time: `${String(h - over * 24).padStart(2, '0')}:${t.slice(2, 4)}:00`, offset: dayOffset + over };
}
export function hhmm2t(t)  { return (!t||t.length!==4)?'00:00:00':`${t.slice(0,2)}:${t.slice(2,4)}:00`; }
export function yyyymmdd2d(d) { return (!d||d.length!==8)?'':`${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`; }
export function yyyymmdd2ts(d) { const x=yyyymmdd2d(d); return x?`${x}T00:00:00`:''; }

export function dayCodeToDoW(code) {
    const ALL=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
    const M={'1':'Monday','2':'Tuesday','3':'Wednesday','4':'Thursday','5':'Friday','6':'Saturday','7':'Sunday'};
    if (!code||code==='D') return 'Everyday';
    let days;
    if (code.startsWith('DX')) {
        const ex=new Set(code.slice(2).split('').map(c=>M[c]).filter(Boolean));
        days=ALL.filter(d=>!ex.has(d));
    } else if (/^[1-7]+$/.test(code)) {
        days=[...new Set(code.split('').map(c=>M[c]).filter(Boolean))];
        days.sort((a,b)=>ALL.indexOf(a)-ALL.indexOf(b));
    } else return 'Everyday';
    if (days.length===7) return 'Everyday';
    const j=days.join(' ');
    if (j==='Monday Tuesday Wednesday Thursday Friday') return 'Weekdays';
    if (j==='Saturday Sunday') return 'Weekend';
    return j;
}

export function sptToNeTEx(s) { return {ferryPort:'ferryStop',railStation:'railStation',onstreetBus:'onstreetBus'}[s]||'other'; }
export function modeToNeTEx(m) { return {water:'water',rail:'rail',bus:'bus',metro:'metro',tram:'tram'}[m]||'other'; }
export function ernModeNeTEx(n) { const m=ERN_MODES[+n]; return m?{mode:m.mode,sub:m.sub}:{mode:'other',sub:''}; }

export function dirType(i) { return i===0?'outbound':'inbound'; }

/** Every PublicationDelivery's Description says only which app and version made it (user 2026-10-21). */
export function pubDelivery(cs, compositeFrame, timestamp = new Date().toISOString().slice(0,10)+'T00:00:00') {
    const ts = timestamp;
    return `<?xml version="1.0" encoding="utf-8"?>
<PublicationDelivery
    xmlns="http://www.netex.org.uk/netex"
    xmlns:gml="http://www.opengis.net/gml/3.2"
    version="${NETEX_PROFILE}">
  <PublicationTimestamp>${ts}</PublicationTimestamp>
  <ParticipantRef>${xe(cs)}</ParticipantRef>
  <Description>Created with Nepos ${xe(VERSION)}</Description>
  <dataObjects>
${compositeFrame}
  </dataObjects>
</PublicationDelivery>`;
}

/** `codespaceExtra`: true adds the REJ codespace; `{ currency }` writes FrameDefaults with that default currency (the fares file). */
export function compositeFrame(cs, id, fromDate, toDate, codespaceExtra, ...frames) {
    const opts = codespaceExtra && typeof codespaceExtra === 'object' ? codespaceExtra : { rej: !!codespaceExtra };
    const defaults = opts.currency ? `
  <FrameDefaults>
    <DefaultCodespaceRef ref="${cs.toLowerCase()}"/>
    <DefaultCurrency>${xe(opts.currency)}</DefaultCurrency>
  </FrameDefaults>` : '';
    const codeExtra = opts.rej ? `
    <Codespace id="rej">
      <Xmlns>REJ</Xmlns>
      <XmlnsUrl>http://www.rutebanken.org/ns/rej</XmlnsUrl>
    </Codespace>` : '';
    const validity = (fromDate && toDate) ? `
  <validityConditions>
    <AvailabilityCondition id="${cs}:AvailabilityCondition:${id}" version="1">
      <FromDate>${yyyymmdd2ts(fromDate)}</FromDate>
      <ToDate>${yyyymmdd2ts(toDate)}</ToDate>
    </AvailabilityCondition>
  </validityConditions>` : '';
    return `  <CompositeFrame id="${cs}:CompositeFrame:${id}" version="1">${validity}
  <codespaces>
    <Codespace id="${cs.toLowerCase()}">
      <Xmlns>${cs}</Xmlns>
      <XmlnsUrl>http://www.rutebanken.org/ns/${cs.toLowerCase()}</XmlnsUrl>
    </Codespace>${cs.toUpperCase() === 'NSR' ? '' : `
    <Codespace id="nsr">
      <Xmlns>NSR</Xmlns>
      <XmlnsUrl>http://www.rutebanken.org/ns/nsr</XmlnsUrl>
    </Codespace>`}${codeExtra}
  </codespaces>${defaults}
  <frames>
${frames.filter(Boolean).join('\n')}
  </frames>
  </CompositeFrame>`;
}

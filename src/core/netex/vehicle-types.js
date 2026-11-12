// The <vehicleTypes> of the shared ResourceFrame (design 108+123 §5, NeTEx 1.x element order): every own-data vehicle a
// trip uses (VehicleType, Train), and the own-data trains of a used compound train, then the compound trains.
import { xe } from './xml.js';
import { uuid5 } from '../uuid5.js';
import { vehicleExportId, isTrainNow, trainTotals, ROAD_MODES } from '../vehicles.js';

/** @param {any} a @param {any} b */
const byName = (a, b) => String(a.name).localeCompare(String(b.name), 'nb');
/** @param {number | null | undefined} n */
const has = (n) => n != null;

/** @param {string} ind @param {string} tag @param {string | number | null | undefined} v */
const el = (ind, tag, v) => (v == null || v === '' ? '' : `\n${ind}<${tag}>${xe(String(v))}</${tag}>`);

/** PassengerCapacity, when any of the three is set. @param {string} ind @param {number|null} seats @param {number|null} standing @param {number|null} wc */
function capacityXml(ind, seats, standing, wc) {
    if (!has(seats) && !has(standing) && !has(wc)) return '';
    const total = has(seats) || has(standing) ? (seats ?? 0) + (standing ?? 0) : null;
    const i2 = ind + '  ';
    return `\n${ind}<PassengerCapacity>${el(i2, 'TotalCapacity', total)}${el(i2, 'SeatingCapacity', seats)}${el(i2, 'StandingCapacity', standing)}${el(i2, 'WheelchairPlaceCapacity', wc)}\n${ind}</PassengerCapacity>`;
}

/** The facilities of one owner (Catering before Sanitary). @param {string} cs @param {string} ownerId @param {{ toilet: boolean, bistro: boolean }} f @param {string} ind */
function facilitiesXml(cs, ownerId, f, ind) {
    if (!f.toilet && !f.bistro) return '';
    const id = `${cs}:ServiceFacilitySet:${uuid5(`${ownerId}|facilities`)}`;
    const i2 = ind + '  ', i3 = ind + '    ';
    return `\n${ind}<facilities>\n${i2}<ServiceFacilitySet id="${id}" version="1">${f.bistro ? `\n${i3}<CateringFacilityList>bistro</CateringFacilityList>` : ''}${f.toilet ? `\n${i3}<SanitaryFacilityList>toilet</SanitaryFacilityList>` : ''}\n${i2}</ServiceFacilitySet>\n${ind}</facilities>`;
}

/** The shared head of VehicleType and Train: Name … Weight. Returns the pieces in order. @param {any} v @param {string} ind */
function headXml(v, ind) {
    const road = ROAD_MODES.includes(v.transportMode);
    return {
        keyList: v.transportMode === 'water' && has(v.draught) ? `\n${ind}<keyList><KeyValue><Key>Draught</Key><Value>${v.draught}</Value></KeyValue></keyList>` : '',
        name: `\n${ind}<Name>${xe(v.name)}</Name>${el(ind, 'ShortName', v.shortCode)}`,
        euro: road ? el(ind, 'EuroClass', v.euroClass) : '',
        fuelMode: `${el(ind, 'FuelType', v.fuelType)}${el(ind, 'TransportMode', v.transportMode)}`,
        flags: `\n${ind}<LowFloor>${v.lowFloor}</LowFloor>\n${ind}<HasLiftOrRamp>${v.hasLiftOrRamp}</HasLiftOrRamp>${el(ind, 'BoardingHeight', v.boardingHeight)}`,
        sizes: (/** @type {number | null} */ length) => `${el(ind, 'Length', length)}${el(ind, 'Width', v.width)}${el(ind, 'Height', v.height)}${has(v.weight) ? `\n${ind}<Weight>${Math.round(v.weight * 1000)}</Weight>` : ''}`,
    };
}

/** @param {any} v @param {string} cs */
function vehicleTypeXml(v, cs) {
    const id = vehicleExportId(v, cs), ind = '          ';
    const h = headXml(v, ind);
    return `        <VehicleType id="${xe(id)}" version="1">${h.keyList}${h.name}${h.euro}${h.fuelMode}${capacityXml(ind, v.seats, v.standing, v.wheelchairPlaces)}${h.flags}${h.sizes(v.length)}${facilitiesXml(cs, id, v, ind)}\n        </VehicleType>`;
}

/** @param {any} v @param {string} cs */
function trainXml(v, cs) {
    const id = vehicleExportId(v, cs), ind = '          ';
    const h = headXml(v, ind);
    const t = trainTotals(v);
    const cap = t.allOwn ? capacityXml(ind, t.seats, t.standing, t.wheelchairPlaces) : '';
    const comps = v.elements.map((/** @type {any} */ e, /** @type {number} */ i) => {
        const compId = `${cs}:TrainComponent:${xe(e.id)}`, elId = `${cs}:TrainElement:${xe(e.id)}`;
        const i14 = '              ', i16 = '                ';
        const label = el(i14, 'Label', e.carNumber);
        let body;
        if (e.source === 'pen') body = `
${i14}<TrainElementRef ref="${xe(e.penRef)}"/>`;
        else {
            const pax = e.passengers;
            body = `
${i14}<TrainElement id="${elId}" version="1">
${i16}<TrainElementType>${pax ? 'carriage' : 'engine'}</TrainElementType>${pax ? capacityXml(i16, e.seats, e.standing, e.wheelchairPlaces) : ''}${el(i16, 'Length', e.length)}${pax ? facilitiesXml(cs, elId, e, i16) : ''}
${i14}</TrainElement>`;
        }
        return `            <TrainComponent id="${compId}" version="1" order="${i + 1}">${label}${body}
${i14}<OperationalOrientation>${e.orientation}</OperationalOrientation>
            </TrainComponent>`;
    });
    return `        <Train id="${xe(id)}" version="1">${h.keyList}${h.name}${h.fuelMode}${cap}${h.flags}${h.sizes(t.length)}\n          <components>\n${comps.join('\n')}\n          </components>\n        </Train>`;
}

/** @param {any} v @param {string} cs @param {Map<string, any>} byId */
function compoundXml(v, cs, byId) {
    const id = vehicleExportId(v, cs);
    const parts = [];
    v.trains.forEach((/** @type {any} */ t, /** @type {number} */ i) => {
        const tv = byId.get(t.vehicleId);
        if (!tv || tv.vehicleKind === 'compoundTrain') return;
        let ref;
        if (tv.source === 'project') { if (!isTrainNow(tv)) return; ref = `<TrainRef ref="${xe(vehicleExportId(tv, cs))}" version="1"/>`; }
        else { const r = String(tv.vehicleTypeRef).trim(); if (!r) return; ref = `<TrainRef ref="${xe(r)}"/>`; }
        parts.push(`            <TrainInCompoundTrain id="${cs}:TrainInCompoundTrain:${uuid5(`${id}|${i}`)}" version="1" order="${i + 1}">\n            ${ref}${t.reversed ? '\n            <ReversedOrientation>true</ReversedOrientation>' : ''}\n          </TrainInCompoundTrain>`);
    });
    return `        <CompoundTrain id="${xe(id)}" version="1">${el('          ', 'Name', v.name)}${el('          ', 'ShortName', v.shortCode)}\n          <components>\n${parts.join('\n')}\n          </components>\n        </CompoundTrain>`;
}

/** The <vehicleTypes> of the shared ResourceFrame, or ''. @param {any} data */
export function vehicleTypesXml(data) {
    const cs = data.cs, used = data.usedVehicleIds;
    /** @type {any[]} */
    const all = data.vehicles ?? [];
    if (!used?.size || !all.length) return '';
    const byId = new Map(all.map((v) => [v.id, v]));
    const usedOwn = all.filter((v) => used.has(v.id));
    const compounds = usedOwn.filter((v) => v.vehicleKind === 'compoundTrain');
    /** @type {Set<string>} */
    const ids = new Set();
    for (const v of usedOwn) if (v.vehicleKind !== 'compoundTrain' && v.source === 'project') ids.add(v.id);
    for (const c of compounds) for (const t of c.trains) { const tv = byId.get(t.vehicleId); if (tv && tv.vehicleKind !== 'compoundTrain' && tv.source === 'project' && isTrainNow(tv)) ids.add(tv.id); }
    const own = all.filter((v) => ids.has(v.id));
    const types = own.filter((v) => !isTrainNow(v)).sort(byName).map((v) => vehicleTypeXml(v, cs));
    const trains = own.filter((v) => isTrainNow(v)).sort(byName).map((v) => trainXml(v, cs));
    const comps = compounds.sort(byName).map((v) => compoundXml(v, cs, byId));
    const body = [...types, ...trains, ...comps];
    return body.length ? `\n      <vehicleTypes>\n${body.join('\n')}\n      </vehicleTypes>` : '';
}

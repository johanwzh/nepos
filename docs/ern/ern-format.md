# ERN Format Specification

ERN is a Norwegian timetable data format developed in the early 1990s, used by NRI/WinConsult (formerly DGBuss/DataGrafikk) for public transport schedule editing and publishing. The format stores timetable data as literal table grids — rows are stops, columns are departures — mirroring printed timetables. Nepos has adopted this format in order to create an easier interface for creating timetable information in a human-readable way before exporting it to other computer readable data.

**Maintenance rule:** Nepos is the only remaining user of ERN, and the format continues in it. The current definition of the format is [ern-standard.md](ern-standard.md) (version 2.0): any change to the format is written there before it is implemented in Nepos. This document keeps the original NRI description (version 1.8) and the notes on how Nepos reads and writes the format: its conventions, what it keeps and what it refuses.

ERN uses semicolon-delimited `.txt` files where each line is prefixed by a `#XXX` record type code. Files are encoded in **Windows-1252** (single-byte, Norwegian characters ø æ å Ø Æ Å are not UTF-8).

The last official NRI format documentation was v1.8 (last updated in 2013), now expanded on to meet the demands of conversion to NeTEx and data creation possibilites.

---

## File Structure

An ERN file contains one or more `#RUT` blocks. Each block follows this hierarchy:

```
#RUT          ← Line definition
  #SEK        ← Operator(s)
  #TRA        ← Route variant (one or more per RUT)
    #KOR      ← Connections between periods (optional)
    #PER      ← Validity period (one or more per TRA)
      #KOM    ← Note/footnote definitions (Bokmål)
      #KON    ← Note/footnote (Nynorsk)
      #KOE    ← Note/footnote (English)
      #KOT    ← Note/footnote (German)
      #KOS    ← Special comments (time window, fare, change, stretch, capacity)
      #FRE    ← Frequency time limits (for frequency routes)
      #PMK    ← PageMaker layout data (NRI-internal)
      #TAB    ← Table header (1–2 per PER: outbound and/or return)
        #TUR  ← Column / departure definition
          #HKP ← Accessibility (handicap) info per departure
        #TUT  ← Text-column (free text column, not timetable data)
        #TRL  ← Row / stop definition
          #TRC ← Cell data (passing times)
        #TTL  ← Info row (free-text row, not timetable data)
          #TTC ← Info row cell
        #FOT  ← Footnote per column or cell
        #UNT  ← Date-based exceptions per column or cell
        #DAG  ← Public holidays / special days
        #MCT  ← Minimum connection time between trips
        #RIR  ← Route-in-route (cross-reference)
#DAG          ← Public holidays (can also appear at file level)
```

That is the ERN 1.8 hierarchy. A Nepos 2 file has exactly one `#RUT` and is written like this (the order is set out in *Order of the records* in the standard):

```
#LEV          ← Delivery: project name and codespace (first record)
#RUT          ← Line
#TRM          ← Transport mode (Transmodel)
#MRK          ← Brand (optional)
#EKS          ← Exported (0/1)
#OFF          ← Public (0/1)
#SEK          ← Organisations (authority, operators)
#NTV          ← The line's own Network (optional)
#DST          ← All destinations of the line (optional)
#TRA          ← Table set (one or more per line)
  #UID        ← The table set's stable ID
  #TAK        ← Fare products of the table set (optional)
  #PER        ← Period (one or more per table set)
    #KAL      ← Calendars the period runs on
    #TAB      ← The period's table (exactly one)
      #TUR    ← Column / trip
        #UID  ← The trip's stable ID
        #INT  ← Interval block (optional)
      #TTL    ← Trip-number, label and vehicle row (each optional)
        #TTC  ← Their cells
      #TRL    ← Row / stop
        #TRC  ← Time cell
      #FOT #UNT #INS   ← Notes, dates and cancelled dates, per trip and per cell
      #BOD #BOF        ← Booking
      #MVT #KNP #KNL   ← Interchanges and knutepunkter
      #DSK             ← Destination links
```

---

## Record Types

The records below are described as ERN 1.8 defined them. Nepos 2 changes some of them (ERN 2.0: see [ern-standard.md](ern-standard.md) and *Nepos Conventions and Deviations* below).

### #RUT — Rute (Line)

```
#RUT;internal_id;public_code;name;extra_name;transport_mode;priority;return_name
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Internal ID | `2477` | Numeric identifier (-1 if unavailable) |
| 1 | Public code | `45-100` | Published route number |
| 2 | Name | `Bodø-Fauske-Narvik` | Route name |
| 3 | Extra name | Valdresekspressen | Brand name as text (replaced in ERN 2.0 by `#MRK`) |
| 4 | Transport mode | `1` | See transport mode table below |
| 5 | Priority | `0` | International=4, National=3, Regional=2, Local=1, 0=none |
| 6 | Return route name | *(empty)* | If different from outbound name; empty if same |

**Transport modes (pos 4):**

Deprecated. Nepos uses the Transmodel transport modes.

| Code | Mode |
|------|------|
| 1 | Bus |
| 2 | Tram |
| 3 | Rail |
| 4 | Airport (Flyplass) |
| 5 | Fast-boat (Hurtigbåt) |
| 6 | Ship (Skip) |
| 7 | Ferry (Ferge) |
| 8 | Metro (T-bane) |
| 9 | Helicopter |
| 10 | Intercity train |
| 11 | Airport rail link |
| 12 | Heritage/museum rail |
| 13 | Express bus |
| 14 | Shuttle bus |
| 15 | Airport bus |
| 16 | Replacement bus |
| 17 | Train bus (Togbuss) |
| 18 | Combi-boat (Kombibåt) |
| 19 | Taxi |

### #SEK — Selskap (Operator)

Multiple SEK records per RUT are possible (one for the operating company, one for the responsible authority).

```
#SEK;operator_id;name;responsibility;driver;percent;fare_flag;offset
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Operator ID | `291` | Numeric identifier (-1 if unavailable) |
| 1 | Name | `Nordland fylkeskommune` | Organisation name |
| 2 | Responsibility | `1` | Flag (0/1): has operational responsibility → **NeTEx Authority** |
| 3 | Driver | `1` | Flag (0/1): operates/drives the route → **NeTEx Operator** |
| 4 | Percent | `100` | Billing percentage |
| 5 | Fare flag | `0` | How fare should be applied |
| 6 | Offset | `-1` | Internal (observed in real files; not in v1.8 spec) |

### #TRA — Trasé (Route variant)

```
#TRA;local_route_number
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Local route number | `100` | Also called "Lokalt rutenummer". Can be empty |

### #PER — Periode (Validity period)

```
#PER;name;start1;end1;start2;end2;ref_date
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Name | `Periode 1` | Period name |
| 1 | Start date 1 | `20120622` | YYYYMMDD |
| 2 | End date 1 | `20121104` | YYYYMMDD |
| 3 | Start date 2 | `0` | Second range start (0 = none) |
| 4 | End date 2 | `0` | Second range end (0 = none) |
| 5 | Reference date | `20120905` | Date of last update |

### #KOM — Kommentar (Comments, Bokmål)

```
#KOM;text
```

Two uses:
- **Plain text**: General information displayed with the timetable.
- **Letter-prefixed**: Defines a footnote. E.g. `f. Sørlandsruta med korrespondanse i Lyngdal.` defines footnote letter "f".

An empty `#KOM;` is a blank separator line. Note: `#KOM` is also used in the stop file with a completely different meaning (Municipality record).

### #KON / #KOE / #KOT

Same structure as `#KOM` but for Nynorsk, English, and German respectively.

### #KOS — Spesiell kommentar (Special comment)

```
#KOS;type;text;language
```

| Pos | Field | Description |
|-----|-------|-------------|
| 0 | Type | 4=Change, 8=Time window, 16=Stretch, 32=Fare, 64=Capacity |
| 1 | Text | Comment text |
| 2 | Language | 0=Norwegian, 1=English |

### #FRE — Frekvenstid (Frequency time limits)

For frequency-based routes only. Defines time windows for day/evening/rush periods.

```
#FRE;day_from;day_to;evening_from;evening_to;rush1_from;rush1_to;rush2_from;rush2_to
```

All values are times in minutes.

---

## Table Records

### #TAB — Tabell (Table header)

```
#TAB;direction;km_header;zone_header;price_header
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Direction | `0` or `1` | 0 = Tur (outbound), 1 = Retur (inbound) |
| 1 | Km header | `Km` | Label for km column |
| 2 | Zone header | `Sone` | Label for zone column |
| 3 | Price header | `Kr` | Label for price column |

### #TUR — Tur (Column / Departure)

```
#TUR;column_index;day_code;on_demand;co2_per_km;comfort;replacement_mode
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Column index | `0`, `1`, `2`... | Sequential left to right |
| 1 | Day code | `DX67`, `S`, `6`, `135` | When this departure runs (see day codes) |
| 2 | On-demand | `0` | Flag (0/1): this is a demand-responsive route |
| 3 | CO2 per km | `0` | CO2 output per km |
| 4 | Comfort | `0` | Abstract comfort factor |
| 5 | Replacement mode | *(optional)* | Transport mode if this is a replacement service |

All fields beyond field 1 are typically `0` for standard timetables.

### #HKP — Handikap (Accessibility, per departure)

Follows a `#TUR` record. One record per accessibility attribute.

```
#HKP;id;type;door_width_category
```

| Pos | Field | Description |
|-----|-------|-------------|
| 0 | Internal ID | -1 if unavailable |
| 1 | Type | 0=Universal design, 1=No stairs, 2=Tactile marking, 3=Next-stop speaker, 4=Info board, 5=Wheelchair, 6=Door width |
| 2 | Door width category | Only for type 6: <70cm, <80cm, <90cm |

### #TUT — Tekst-tur (Text column)

A free-text column (not a departure). Used for headers, notes, etc.

```
#TUT;column_index;font_name;font_size;text
```

### #TRL — TurLinje (Row / Stop)

```
#TRL;row_index;stop_id;stop_name;typography;km;zone;price;flags;platform
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Row index | `0`, `1`, `2`... | Sequential top to bottom |
| 1 | Stop ID | `11268` | Numeric stop identifier (-1 if unavailable) |
| 2 | Stop name | `Bodø Lufthavn` | Display name |
| 3 | Typography | `0`, `2`, `10` | Bitmask (see below) |
| 4 | Km from start | `0.00` or `-1` | Distance (-1 = not specified) |
| 5 | Zone | `-1` | Zone reference (-1 = not specified) |
| 6 | Price | `-1` | Price in NOK (-1 = not specified) |
| 7 | Flags | `34` | Bitmask (see below) |
| 8 | Platform | `-1` | Platform info (-1 if unavailable) |

**Typography bitmask (pos 3):**

| Bit | Meaning |
|-----|---------|
| 0 | Italic |
| 1 | Bold |
| 2 | Line above |
| 3 | Underline |

**Flags bitmask (pos 7):**

| Bit | Meaning |
|-----|---------|
| 0 | Route variant separator (trasé-skille) in multi-variant routes |
| 8 | Direction change marker in round-trip routes (first stop on new direction) |
| 9 | Split stop — converter should generate 2 abstract stops (A–B–C → A–B'B''–C) |
| others | NRI-internal use |

Value `34` (bits 1+5) observed consistently in R100.TXT — these are NRI-internal bits.

A stop appearing **twice consecutively** (same stop ID, two TRL rows) represents a dwell/pause — arrival row followed by departure row. Example: stop 6650 Bodø sentrumsterminal appears at TRL;1 and TRL;2.

### #TRC — TurCelle (Cell / Passing time)

```
#TRC;column_index;time_value;day_offset;hour_offset;delta_x;delta_y;mask
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Column index | `6` | References a #TUR column |
| 1 | Time value | `0745` | HHMM format, or `\|` for pass-through |
| 2 | Day offset | `0` | Days elapsed since departure start (0=same day, 1=next day) |
| 3 | Hour offset | `0` | Hours offset (used for minute-based routes only) |
| 4 | Delta X | `0` | Internal interchange reference (X direction) |
| 5 | Delta Y | `0` | Internal interchange reference (Y direction) |
| 6 | Mask | `0` | Status bitmask (see below) |

**Mask bitmask (pos 6):**

| Bit | Meaning |
|-----|---------|
| 0 | Alight only (kun avstigning) — displayed as suffix `a` |
| 1 | Board only (kun påstigning) — displayed as suffix `p` |
| 2 | Minute-time cell |
| 3 | Frequency cell (rush period 1) |
| 4 | Frequency cell (rush period 2) |
| 5 | Frequency cell (daytime) |
| 6 | Frequency cell (evening) |
| 7 | `-` sign: stops but time unknown |
| 8 | `x` sign: request stop (stopper ved behov) |
| 9 | Calculated time (not provided by operator) |

**Missing TRC entries**: no TRC for a column at a given row means the departure does not serve this stop. Visual rendering:
- Before first served stop in column: `...`
- After last served stop in column: `...`
- Between two served stops: `|` (passes through)

The pipe value `|` in field 1 is an explicit pass-through marker.

### #TTL — TabellTekstLinje (Info row)

Free-text information row inserted into the table (connecting services, day markers, train numbers, etc.).

```
#TTL;row_index;typography;font_name;font_size;label;flags;language
```

| Pos | Field | Description |
|-----|-------|-------------|
| 0 | Row index | Position in table row sequence |
| 1 | Typography | Same bitmask as TRL field 3 |
| 2 | Font name | e.g. `NRI/WinConsult 8` |
| 3 | Font size | Default 10 |
| 4 | Label | Display text for row header |
| 5 | Flags | Reserved for future use; set to 0 in 1.8. Nepos 2 uses bit 0 (a row of column labels) and bit 1 (a row of vehicles) |
| 6 | Language | ERN 2.0: a three-letter language code; empty = `nob` (not in 1.8) |

Note: the original ERN-applications used custom a font to include symbols, such as bus, or sleeper car icons.

### #TTC — TabellTekstCelle (Info row cell)

```
#TTC;column_index;font_name;font_size;value;flags;language
```

| Pos | Field | Description |
|-----|-------|-------------|
| 0 | Column index | References a #TUR column |
| 1 | Font name | e.g. `NRI/WinConsult 8` |
| 2 | Font size | Default 10 |
| 3 | Value | Cell content: time+footnote (`0905f`), train number, day number, `\|` |
| 4 | Flags | Bitmask: bit0=italic, bit1=bold, bit2=line above, bit3=underline, bit4=flight number, bit5=flight type, bit6=train number, bit7=trip number; Nepos 2 adds bit8 = column label, bit9 = vehicle |
| 5 | Language | ERN 2.0: a three-letter language code; empty = `nob` (not in 1.8) |

---

## Supplementary Records

### #FOT — Fotnote (Footnote)

Can belong to a cell (TRC) or a column (TUR).

```
#FOT;column_index;row_index;text;language
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | Column index | `1` | References a #TUR column |
| 1 | Row index | `2` | References a #TRL row; `-1` = column-level footnote (TUR) |
| 2 | Text | `Via Hamrebakkene.` | Footnote text |
| 3 | Language | `0` | 0=Norwegian, 1=English |

### #UNT — Unntak (Exception)

Date-based exception for a column or cell. Can belong to a TRC or a TUR (row_index = -1).

```
#UNT;column_index;row_index;from_date;from_pmu;to_date;to_pmu;day_mask;deviation_minutes;name
```

| Pos | Field | Description |
|-----|-------|-------------|
| 0 | Column index | References a #TUR column |
| 1 | Row index | References a #TRL row; `-1` = applies to whole TUR column |
| 2 | From date | YYYYMMDD |
| 3 | From PMU | Period mask (see below) |
| 4 | To date | YYYYMMDD |
| 5 | To PMU | Period mask (see below) |
| 6 | Day mask | Day bitmask (see below) |
| 7 | Deviation | Deviation from normal time in minutes |
| 8 | Name | Holiday/exception name |

**Period mask (PMU):**

| Bit | Meaning |
|-----|---------|
| 15 | Period is open-ended (either from–... or ...–to) |
| 14 | Period is NOT operated |
| 13 | Period IS operated |
| 3 | Holiday period |
| 2 | Boundary is approximate: ultimo |
| 1 | Boundary is approximate: medio |
| 0 | Boundary is approximate: primo |

**Day mask:**

| Bit | Meaning |
|-----|---------|
| 14 | Day NOT operated |
| 13 | Day IS operated |
| 12 | Adjacent day is a weekday |
| 11 | Adjacent day is a holiday |
| 10 | This day is the day AFTER a holiday/weekday |
| 9 | This day is the day BEFORE a holiday/weekday |
| 8 | School day |
| 7 | Holiday (helligdag) |
| 6 | Sunday |
| 5 | Saturday |
| 4 | Friday |
| 3 | Thursday |
| 2 | Wednesday |
| 1 | Tuesday |
| 0 | Monday |

### #DAG — Dag (Public holiday / special day)

```
#DAG;from_date;to_date;day;flag;description
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 1 | From date | `20020101` | YYYYMMDD |
| 2 | To date | *(empty)* | YYYYMMDD, empty if single day |
| 3 | Day | `0` | Day number |
| 4 | Flag | `1` | Status flag |
| 5 | Description | `New Years' day` | Name of the holiday |

### #KOR — Korrespondanse (Connection between routes)

```
#KOR;stop_id;stop_name;route_id;route_number;return_stop_id;return_stop_name
```

Links two routes/periods that have guaranteed connections.

### #MCT — Minimum Connection Time

Minimum transfer time between two trips at a stop.

```
#MCT;stop_id;stop_name;column_x;connected_route_id;connected_route_number;connected_tra;connected_per;connected_direction;connected_column_x;mct_minutes
```

### #RIR — Rute i Rute (Route in route)

Cross-reference embedding one table's data within another.

---

## Day Codes

Day codes appear in `#TUR` field 1.

| Pattern | Example | Meaning |
|---------|---------|---------|
| `D` | `D` | Daily (all 7 days) |
| `DX` + digits | `DX67` | Daily except listed days (6=Sat, 7=Sun → weekdays only) |
| `S` | `S` | School days |
| `H` | `H` | Holidays (helligdager) |
| Single digit | `6` | One specific day (Saturday) |
| Combined digits | `135` | Multiple specific days (Mon+Wed+Fri) |

**Weekday numbering:** 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat, 7=Sun

**DX reversal rule:** When more than 3 days would be excepted, the code uses positive form instead. E.g. `567` (Fri+Sat+Sun) rather than `DX1234`.

---

## Stop File Records

Stops are stored in a separate file. Records are exported one type at a time (all FYL first, then all KOM, etc.).

### #FYL — Fylke (County)
```
#FYL;county_number;county_name;county_code
```

### #KOM — Kommune (Municipality)
Note: same code as timetable comments but different context.
```
#KOM;municipality_number;municipality_name;municipality_code
```

### #REG — Region
```
#REG;region_number;county_number;region_name;region_code
```

### #STE — Sted (Place/Area)
```
#STE;place_id;municipality_number;region_number;postal_code;place_name;timezone
```

### #HPL — Holdeplass (Stop)

```
#HPL;national_id;place_id;name;short_name;x;y;flags;local_number;stop_type;description
```

| Pos | Field | Example | Description |
|-----|-------|---------|-------------|
| 0 | National ID | `761000237` | Unique stop identifier (-1 if unavailable) |
| 1 | Place ID | `760000031` | Parent STE reference |
| 2 | Name | `Asak kirke` | Stop name |
| 3 | Short name | *(empty)* | Abbreviated name |
| 4 | X coordinate | `11,454446` | Longitude, decimal degrees (European comma notation) |
| 5 | Y coordinate | `59,142779` | Latitude, decimal degrees (European comma notation) |
| 6 | Flags | `0` | Interchange priority: 4=International, 3=National, 2=Regional, 1=Local, 0=none |
| 7 | Local number | `01016626` | Local stop register reference (optional) |
| 8 | Stop type | `1` | -1=Abstract, 0=Multi-modal, 1=Bus, 2=Rail, 3=Metro, 4=Tram, 5=Airport, 6=Ferry, 7=Taxi, 8=Address |
| 9 | Description | *(empty)* | Street or location description (optional) |

Stops with coordinates `0;0` have no valid position data.

### #STP — Stoppunkt (Stop point / Platform)

```
#STP;national_id;stop_id;name;locality;direction;x;y;local_number;description
```

**Locality values:** 1=Bus platform, 2=Rail platform, 3=Metro platform, 4=Tram platform, 5=Airport gate, 6=Ferry quay, 7=Taxi, 8=Address, 9=Street, 10=Position, 11=Parking, -1=Undefined

**Direction values:** 1=ToCity, 2=FromCity, 3=South, 4=West, 5=North, 6=East, -1=Undefined

**Note on stop IDs:** The short numeric IDs used in timetable `#TRL` records (e.g. `11268`) are **not** the same as the long-form national IDs in the stop file (e.g. `761xxxxxx`). A separate mapping is required.

### #GAN — Gangavstand (Walking distance)

Transfer link between two stops.

```
#GAN;from_stop_id;from_name;to_stop_id;to_name;minutes;meters;type;importance
```

**Type:** 0=Walking, 1=Driving distance

### #ALI — Alias (Alternative stop name)

```
#ALI;stop_id;alias_count;alias1;alias2;...
```

---

## Visual Rendering Rules

| Cell state | Display | Meaning |
|------------|---------|---------|
| TRC with HHMM | `0745` | Stops here at this time |
| TRC mask bit 8 | `0745x` | Request stop. The symbol is red. |
| TRC mask bit 0 | `0745a` | Alight only. The symbol is red. |
| TRC mask bit 1 | `0745p` | Board only. The symbol is red. |
| TRC mask bit 7 | `–` | Stops but time unknown |
| TRC value `\|` | `\|` | Passes through without stopping. The symbol is red. |
| No TRC, before first stop | `...` | Departure not yet started |
| No TRC, after last stop | `...` | Departure already ended |
| No TRC, between stops | `\|` | Passes through. The symbol is red. |

Double-listed stops (same stop ID, consecutive TRL rows) = dwell/pause. A separator line is drawn between the two rows.

---

## Verified Example (from an original Reggi-created file "R100.TXT")

This is the ERN 1.8 format. Nepos 2 does not open a file like this for editing: it is read-only (damaged, see below), because the period has a name and dates, the table has headings, and the rows have kilometres and flags. A file as Nepos writes it is at the end of the section on Nepos conventions.

```
#RUT;2477;45-100;Bodø Lufthavn - Fauske jb.st.;;1;0
#SEK;291;Nordland fylkeskommune;1;1;100;-1
#TRA;100
#PER;Periode 1;20120622;20121104;0;0;20120905
#TAB;0;Km;Sone;Kr
#TUR;0;DX67;0;0;0
#TUR;1;DX67;0;0;0
...
#TRL;0;11268;Bodø Lufthavn;2;0.00;-1;-1;34;-1
#TRC;0;0705;0;0;0;0;0
#TRC;1;0950;0;0;0;0;0
...
#TRL;1;6650;Bodø sentrumsterminal;0;2.00;-1;-1;34;-1   ← arrival
#TRL;2;6650;Bodø sentrumsterminal;0;2.00;-1;-1;34;-1   ← departure (dwell)
...
#TAB;1;Km;Sone;Kr    ← return table follows
```

---

## Nepos Conventions and Deviations

Nepos reads and writes the records above with the following extensions and known deviations. Where a record is defined in ERN 2.0, [ern-standard.md](ern-standard.md) has its fields; this section says what Nepos does with it.

**Rule for Nepos additions (Nepos 2.x).** Nepos never reuses or extends an ERN field for another
purpose. Where ERN defines a field, Nepos uses it exactly as defined. Information ERN has no field
for gets a **new record**, defined in the standard and described here together with its NeTEx mapping.

### Files

Windows-1252, `;`-separated, one record per line. Nepos writes CRLF line ends and reads LF as well; the rules for fields, numbers, dates and times are in *The file* in the standard.

### Reading a file: ok, outdated, damaged

Every line file is checked when a project is opened (and again before an export). The check reads the file the way Nepos would, saves it in memory, and compares the result with the file, record by record. It gives one of three results:

- **ok.** Reading and saving loses nothing.
- **outdated.** The file is valid but written with an older Nepos convention (for example `#MOD`, `#BRA`, `#KOM`, the old `#TRL` layout, bit 3 as request stop, personal data in `#LEV`, a vehicle field in `#TUR`, a language code `0`). Nepos reads it, and saving rewrites it in the current form.
- **damaged.** Nepos would misread the file or lose data by saving it: an unknown record, a record in the wrong place, a value Nepos cannot hold (see below), or a record it does not keep. The line opens **read-only** until the file is fixed.

The check also gives notes, which change nothing: a sign (`#DSS`) or a destination in another language that Nepos does not keep, a destination whose vias loop, a file with no period.

**What Nepos does not keep.** Nepos is not a general ERN reader. A file from another tool, or from the original NRI programs, that has any of these is damaged, and Nepos does not try to convert it:

- Records Nepos does not know: `#AVG`, `#KOR`, `#FRE`, `#KOS`, `#TUT`, `#HKP`, `#DAG`, `#MCT`, `#RIR`, `#PMK`, `#LAY`, `#STL`, and the place, company and fare records. A line that is not a record at all (no `#`) is also damaged.
- A `#RUT` with an extra name, priority or return name, a `#SEK` with a percentage or fare flag, a `#PER` with a name or dates, a `#TAB` with headings or a second `#TAB` (return table) in a period.
- A `#TUR` with on-demand or replacement values other than `0`, or column numbers that are not 0, 1, 2 …
- A `#TRL` with kilometres, zone, flags or platform; a `#TRC` with bits other than 0, 1, 8, 10 and 11, with both bits 0 and 1, or an hour counter.
- A `#UNT` with a period mask other than `8192` or `16384`, a day mask, a deviation or a name.
- Text rows other than the trip-number, label and vehicle rows; notes in more than one language on the same trip or cell, or in a language other than Bokmål (the route's note is kept in every language).
- Comment lines (`//`) and a UTF-8 byte order mark. Blank lines are skipped and need no care.
- A second `#RUT`, two notes or two bookings at one position, and anything that a save would write differently from the file for another reason.

Two things are dropped without any warning, because the check does not compare them: the italic and the line-above bits of the `#TRL` typography.

What Nepos drops on purpose without calling the file damaged: `#VAL` (the currency; `#CUR` is marked outdated), `#DSJ` (written by 2.4 test builds), a sixth field of `#NTV` (an emoji, written by 2.6.4 test builds), the personal data in `#LEV` (marked outdated), and the signs and the other-language destinations named above.

**What an older Nepos does with a newer file.** Every Nepos 2 has this check, so a newer record or field is never lost without a word: a record the older Nepos does not know is `unsupported-record`, and a new field of a known record (for example `#TRA` fields 8–9 from 2.7) is a value it would lose, so both make the file damaged and read-only. Update Nepos first. There is no version number in the file. Files written by older Nepos versions are read (the older conventions named above have readers).

### The line flags, changed in place

`#EKS` and `#OFF` are the two flags the line list switches (exported, public). Nepos changes them in the saved text without rewriting the rest of the file; a file without them gets them after `#RUT`, `#TRM` and `#MRK`.

### #RUT fields 0 and 1 — private and public code *Nepos 2*

Used as ERN defines them: field 0 is the line's private code (NeTEx `PrivateCode`; `-1` = none)
and field 1 its public code (NeTEx `PublicCode`; empty = none — many lines, e.g. boats, have no
line number). Field 4 keeps the nearest ERN mode code for the Transmodel mode in `#TRM` (`0` when
the mode has no ERN code), so the file stays readable as ERN.

### #TRM — transport mode *Nepos 2*

```
#TRM;mode;submode
```

Directly after `#RUT`. Transmodel values as Entur accepts them, e.g. `#TRM;bus;expressBus`;
`submode` is empty when not specified. NeTEx: `TransportMode` and `TransportSubmode` on the Line.
A file without `#TRM` gets the mode from `#RUT` field 4. Nepos's own files before ERN 2.0 wrote
`#MOD` (read as `#TRM`, outdated).

### #MRK — brand *Nepos 2*

```
#MRK;branding id
```

After `#TRM`, only when the line has a branding (its commonly used name, e.g. "Sørlandsekspressen").
The ID refers to `data/brandings.json`. NeTEx: `BrandingRef` on the Line, and the `Branding` in the
shared file's `ResourceFrame/typesOfValue`. Nepos's own files before ERN 2.0 wrote `#BRA` (read as
`#MRK`, outdated).

### #EKS — exported *Nepos 2*

```
#EKS;1|0
```

After `#MRK` (or `#TRM`/`#RUT` without it), always written. `0` = the line is left out of the
NeTEx export entirely. A file without the record means `1`; any value other
than `0` or `1` makes the file damaged.

### #OFF — public *Nepos 2*

```
#OFF;1|0
```

Directly after `#EKS`, always written. `0` = the line is delivered but not for public release:
`publication="restricted"` on its `Line`, `ServiceJourney` and `DatedServiceJourney` (NeTEx pull
request 899). A missing record means `1`; other values make the file damaged.

### #UID — stable ID *Nepos 2*

```
#UID;uuid
```

Gives the record directly before it a stable ID that never changes and carries no data. After a
`#TUR` it is the column's ID, and the NeTEx `ServiceJourney` ID is `<codespace>:ServiceJourney:<uuid>`;
after a `#TRA` it is the table set's ID (the NeTEx `Route` ID). A column or table set without a
valid, unique `#UID` gets a new UUID when the file is saved.

### #TRA — table set *Nepos 2*

```
#TRA;table set name;direction;prefix;digits;block digits;parity;unique in set;unique in line;submode;operator
#UID;uuid
```

A route holds any number of table sets: master patterns the user navigates between, such as
"Bergen–Oslo", "Oslo–Bergen" or "Oslo–Bergen–Kristiansand–Oslo". Field 0 holds the
name; `#UID` follows with the table set's stable ID. The other fields are optional (see the
standard): the direction (`outbound`, `inbound`, `clockwise`, `anticlockwise`), the trip-number
template (fields 2–7) and the table set's own submode and operator (fields 8–9). NeTEx: one `Route`
per table set (Name = the table set's name, ID from its UUID, `DirectionType` from field 1).
JourneyPatterns are worked out from the trips: one per distinct stop sequence in the table set,
named `<table set name>-1`, `-2` … There is no fixed Tur/Retur pair. The trip numbers are exported
as the template says (prefix + the typed number padded + the generated digits of a block trip);
fields 8 and 9 become `TransportSubmode` and `OperatorRef` on the table set's ServiceJourneys when
they differ from the line's.

### #TAK — fare product *Nepos 2.7*

```
#TAK;fare product id
```

After a table set's `#TRA` and `#UID`: one per fare product of `data/fares.json` that applies to the set. Part of ERN 2.0. A `#TAK` anywhere else makes the file damaged. A Nepos older than 2.7 does not know the record and opens such a file read-only.

### #NTV — the line's own Network *Nepos 2.6.4*

```
#NTV;network id;name;short code;authority;colour
```

At most one per line, after the `#SEK` records; the first one counts. The ID is the project's own Network ID, shared by every line in the Network. NeTEx: a `Network` (`Name`, `ShortName`) in the shared file, with the Line's `RepresentedByGroupRef` pointing to it. Without `#NTV` the line belongs to its authority's Network. The colour is kept as it is and not shown.

### #DST and #DSK — destinations *Nepos 2.1*

```
#DST;1;Oslo;
#DSK;column;row;;1
```

`#DST` defines a destination (the text a journey planner shows, with optional vias), once, before the first `#TRA`; `#DSK` says from which stop a trip shows it. NeTEx: a `DestinationDisplay` (`FrontText` and `Vias`) in the shared file, referred to from the `StopPointInJourneyPattern`s of the trip's JourneyPattern. `#DSS` (the vehicle's own sign) is not kept.

### #INT — interval block *Nepos 2.4*

```
#INT;column;every;last
```

After the `#TUR` and `#UID` of the first trip of a clock-face series: the table shows only that trip, and the others as minutes past the hour. NeTEx: every trip of the series is exported as a ServiceJourney of its own, derived from the first one (with an ID made from the first trip's UUID and the shift; no trip number). Replaces the 1.8 minute routes (`#FRE`, `#TRC` mask bits 2–6, hour counter), which Nepos does not read.

### #MVT, #KNP and #KNL — interchanges *Nepos 2.4 and 2.6*

`#MVT` gives a guaranteed interchange (a `#TRC` with mask bit 10) its maximum wait time: NeTEx `MaximumWaitTime` on the `ServiceJourneyInterchange`. `#KNP` marks a row of the table as a knutepunkt: a stop where the line's trips wait for feeders from other lines, and `#KNL` lists the trips that wait with the feeder each was approved with. NeTEx: a guaranteed `ServiceJourneyInterchange` in the line's file, between the feeder trip and ours, with `MaximumWaitTime` and `MinimumTransferTime`, only when both lines are in the delivery.

### #BOD and #BOF — booking *Nepos 2.4*

```
#BOD;column;row;contact;phone;e-mail;url;details;access;book when;methods;buy when;latest;minimum;maximum
#BOF;column;row;note;language
```

Booking of the whole line (`-1;-1`), of a trip (`column;-1`) or of a stop on a trip (`column;row`). NeTEx: `BookingArrangements` on the `StopPointInJourneyPattern`, and the same elements in `FlexibleServiceProperties` on the `ServiceJourney` (a trip's own booking, else the line's). Nepos follows the Nordic profile: `timeOfTravelOnly` and the buy-when value "no ticket" are not accepted.

### #PER and #KAL — period and calendars *Nepos 2*

```
#PER;;;;;;
#KAL;calendar id
#KAL;calendar id
#TAB;0;;;;
```

A period belongs to the `#TRA` above it. Nepos writes `#PER` with no name and no dates and does not
read them: the period's operating days are the union of the calendars named by the `#KAL`
records directly after it (calendars live in `data/calendars.json`; a range `[from, to]` includes
both days). A file whose `#PER` has a name or dates is damaged: saving would lose them. Each period
has exactly one `#TAB`, written `#TAB;0;;;;`; a second `#TAB` in the same
period, a return table (`#TAB;1`), or headings in `#TAB` are reported as damaged by the integrity check.

### Day codes and operating days *Nepos 2*

A column's operating days are its period's days filtered by its day code. Allowed: `D`, `DX` with
1–3 weekday digits, 1–4 weekday digits, and the holiday forms `H` (Norwegian public holidays only),
`DXH` and `DX…H` (holidays excluded). Holidays are calculated (fixed dates and the Easter-based
days). `S` (school days) is not allowed. A trip after midnight (`+1`) belongs to the operating day
it starts on.

NeTEx: each trip is a `ServiceJourney` without day types, plus one `DatedServiceJourney` per
operating day (`ServiceJourneyRef` + `OperatingDayRef`), with derived UUID v5 IDs. The shared file's
`ServiceCalendarFrame` holds only `OperatingDay`s (`<cs>:OperatingDay:YYYY-MM-DD`). No `DayType`,
`DayTypeAssignment` or `OperatingPeriod` is written. A column's own dates (`#UNT` on the column) are applied: its days are the period's days filtered by the day code, plus the days it adds (whatever the day code says), minus the days it removes (removing wins). `#UNT` on a single cell splits the trip into a variant `ServiceJourney` for the days it applies to. A column's cancelled dates (`#INS`) do not change its days: each cancelled day is still written as a `DatedServiceJourney`, now with `<ServiceAlteration>cancellation</ServiceAlteration>`.

### #LEV — Leveranse (Delivery) *Nepos*

Always the first record in a Nepos file (a file without one is outdated).

```
#LEV;name;codespace
```

| Pos | Field | Description |
|-----|-------|-------------|
| 0 | Name | Project / delivery name |
| 1 | Codespace | NeTEx codespace, used as the prefix of every NeTEx ID |

Files written by Nepos 1.x have two more fields (creator name, creator email). Nepos 2 does not
keep them: the check marks such a file outdated, and saving removes them.

### #CUR — Currency (older Nepos files) *Nepos 1.x*

```
#CUR;currency_id;rate
```

The currency the route's stop prices are expressed in. In ERN 2.0 it is `#VAL`. Nepos 2 reads
`#CUR` and `#VAL` and writes neither: the currency is dropped when a file is saved (the price field of
`#TRL` is kept, as it is). A file with `#CUR` is outdated.

### #SEK field 0 — organisation ID *Nepos 2*

From Nepos 2, field 0 holds the organisation's ID as text, normally a full NeTEx ID such as
`RUT:Authority:1` or `INN:Operator:62`. The middle part of the ID gives the role, and Nepos
writes fields 2 (Responsibility) and 3 (Driver) to match it: `1;0` for an Authority, `0;1` for an
Operator. On read, the ID wins over the flags. For an ID without that form (older data), the
flags decide the role. `-1` or an empty field means "no organisation". Fields 4 and 5 are written
`0;0`; another value is damaged.

### #TUR field 6 — vehicle reference *Nepos 1.x only*

Nepos 1.x wrote a seventh `#TUR` field holding a vehicle reference. Nepos 2 ignores it on read
(outdated) and no longer writes it. From Nepos 2.3 a trip's vehicle is in the vehicle row instead (`#TTL` field 5
bit 1, `#TTC` flags `512`, see the standard): the field is not reused.

### #TRL field layout *Nepos 2.1; older files differ*

From Nepos 2.1 Nepos writes the `#TRL` fields as ERN 2.0 defines them (the NRI layout above):

```
#TRL;row;stop ID;name;typography;-1;-1;price;0;-1
```

Typography: bit 1 = bold, bit 3 = underline (drawn as a separator line); the other bits are not
kept. Km, zone and platform are `-1` and the flags `0`: a file that has other values there is damaged.
The price is a decimal with six places (`12.500000`) or `-1`.

Nepos's own files before 2.1 used these positions instead, which Nepos still reads (the file is outdated):

| Pos | What the older Nepos wrote |
|-----|----------------------------|
| 3 | always `34` (this is how the older layout is recognised) |
| 4 | display flags: bit 0 = bold, bit 1 = row separator line |
| 5 | price (`-1` = none) |
| 6 | always `-1` |
| 7 | always `34` |
| 8 | always `-1` |

A file from another ERN source that uses the km or zone fields is damaged; it is never misread.

### #TRL stop ID *Nepos 2*

From Nepos 2 the stop ID field (pos 1) holds an NSR Quay ID such as `NSR:Quay:12345`, stored as
text. `:` is safe because the field delimiter is `;`. Older files have numbers there, kept as the
text they are; empty, `0` and negative numbers mean no stop and are written `-1`.

### #TRC mask *Nepos*

| Value | Meaning in Nepos |
|-------|------------------|
| `1` (bit 0) | Alight only — suffix `a` (as NRI) |
| `2` (bit 1) | Board only — suffix `p` (as NRI) |
| `256` (bit 8) | Request stop — suffix `x` (as NRI), may be combined with bit 0 or 1 |
| `1024` (bit 10) | Guaranteed interchange *(extension, ERN 1.9)* |
| `2048` (bit 11) | Stay-seated interchange *(extension, ERN 1.9)* |

Nepos's own files before 2.1 wrote request stop as bit 3 (value `8`, which NRI defines as a
frequency cell); Nepos reads it as bit 8 and the file is outdated. Any other bit is damaged.

For bits 10 and 11, fields 4 and 5 (delta X / delta Y) give the target cell as a column and row
offset relative to this cell, within the same `#TAB`.

### #FOT and #UNT — notes and dates *Nepos 2*

A column (row `-1`) or a cell has its own note (`#FOT`, text only) and its own dates (`#UNT`,
inclusive ranges). They are separate: there is no shared footnote that ties a text to dates. Nepos
writes the same value in both PMU fields: `8192` (bit 13, the trip also runs on these days) or
`16384` (bit 14, it does not run on these days). A `#UNT` without dates is not written; the other
fields are written `0;0;`, and a `#UNT` with other values there is damaged. A note is in Bokmål (`nob`) and
there is one per position. The route's own note is `#FOT;-1;-1;text;nob` (other languages after it), written once, in the first table; older files had it as `#KOM`.

A trip (row `-1` only) can also have cancelled dates (`#INS;col;-1;from;to`, one inclusive range per
record, written after the column's `#FOT` and `#UNT`). They are kept apart from `#UNT` on purpose: a
cancelled day is still a planned day, a day that does not run is not. A row of 0 or more is reserved
and ignored when read (Nepos still opens such a file read-only, because saving would drop the record). Nepos before 2.7.1 reports a file with `#INS` as damaged.

### #TTL and #TTC — the text rows *Nepos 2*

```
#TTL;-1;0;;10;Turnummer;0
#TTC;column_index;;10;number;128
```

Written after the table's `#TUR` records, before the first `#TRL`, when the row is shown. Nepos keeps three
rows, all at row index `-1` (the row sits between the day codes and the first stop):

| Row | `#TTL` | `#TTC` flags |
|-----|--------|--------------|
| Trip numbers | label "Turnummer" ("Tognummer" for rail), flags `0` | `128` (bit 7, trip number); `64` (bit 6, train number) for rail |
| Column labels | label "Etikett", flags `1` | `256` |
| Vehicles | label "Kjøretøy", flags `2` | `512` |

One `#TTC` per column that has a value. On reading only the `#TTL` flags decide which row it is.
NeTEx: the trip number is the ServiceJourney's `PrivateCode` (for rail also a `TrainNumber`); the
vehicle is the trip's vehicle reference; the label is for the planner and is not exported. Other `#TTL`/`#TTC` uses
(info rows at any other row index) are not kept: such a file is damaged.

### A file as Nepos writes it

Every record here is as Nepos writes it (checked against the parser: it reads this as `ok` and writes it back unchanged).

```
#LEV;Example project;EXA
#RUT;-1;100;Alpha - Gamma;;13;
#TRM;bus;expressBus
#EKS;1
#OFF;1
#SEK;EXA:Authority:1;Example county;1;0;0;0
#SEK;EXA:Operator:1;Example Bus AS;0;1;0;0
#DST;1;Gamma;
#TRA;Alpha - Gamma;outbound
#UID;3b241101-e2bb-4255-8caf-4136c566a962
#PER;;;;;;
#KAL;EXA:Calendar:1
#TAB;0;;;;
#TUR;0;DX67;0;0;0;0
#UID;a1f0c2de-5b34-4d4e-9a5b-0f6d3c1e7a01
#INT;0;60;120
#TUR;1;67;0;0;0;0
#UID;a1f0c2de-5b34-4d4e-9a5b-0f6d3c1e7a02
#TTL;-1;0;;10;Turnummer;0
#TTC;0;;10;101;128
#TRL;0;NSR:Quay:1001;Alpha;2;-1;-1;-1;0;-1
#TRC;0;0805;0;0;0;0;0
#TRC;1;0905;0;0;0;0;0
#TRL;1;NSR:Quay:1002;Beta;0;-1;-1;-1;0;-1
#TRC;0;0820;0;0;0;0;258
#TRC;1;0920;0;0;0;0;256
#TRL;2;NSR:Quay:1003;Gamma;0;-1;-1;-1;0;-1
#TRC;0;0840;0;0;0;0;0
#TRC;1;0940;0;0;0;0;0
#UNT;0;-1;20270101;8192;20270102;8192;0;0;
#INS;0;-1;20270301;20270303
#FOT;1;1;Request stop on the way out;nob
#DSK;0;0;;1
#DSK;1;0;;1
```

(Lines end with CRLF; the file is Windows-1252.)

---

## Norwegian Record Names

The record codes come from Norwegian words:

| Code | Norwegian | English |
|------|-----------|---------|
| LEV | Leveranse | Delivery |
| RUT | Rute | Route / line |
| SEK | Selskap | Company / organisation |
| TRA | Trasé | Route variant |
| KOR | Korrespondanse | Connection |
| PER | Periode | Period |
| KOM | Kommentar | Comment |
| KOS | Spesiell kommentar | Special comment |
| FRE | Frekvens | Frequency |
| TAB | Tabell | Table |
| TUR | Tur | Trip / departure (column) |
| HKP | Handikap | Accessibility |
| TUT | Tekst-tur | Text column |
| TRL | Tur-linje | Table row (stop) |
| TRC | Tur-rutecelle | Timetable cell |
| TTL | Tekst-linje | Text row |
| TTC | Tekstcelle | Text cell |
| FOT | Fotnote | Footnote |
| UNT | Unntak | Exception |
| DAG | Dag | Special day / holiday |
| MCT | Minste overgangstid | Minimum connection time |
| MOD | Modus | Transport mode (Nepos's older name for TRM; in ERN 1.8 a discount record) |
| BRA | Branding | Branding (Nepos's older name for MRK) |
| TRM | Transportmodus | Transport mode (Nepos 2) |
| MRK | Merkevare | Brand (Nepos 2) |
| EKS | Eksport | Export flag (Nepos 2) |
| OFF | Offentlig | Public flag (Nepos 2) |
| NTV | Nettverk (?) | Network (Nepos 2) |
| UID | Unik ID | Stable ID (Nepos 2) |
| TAK | Takst | Fare product (Nepos 2) |
| KAL | Kalender | Calendar reference (Nepos 2) |
| INT | Intervall | Interval block (Nepos 2) |
| INS | Innstilt | Cancelled dates of a trip (Nepos 2) |
| MVT | Maks ventetid | Maximum wait time of an interchange (Nepos 2) |
| KNP | Knutepunkt | Hub (Nepos 2) |
| KNL | Knutepunktlenke | Hub link (Nepos 2) |
| BOD | Bookingdata | Booking data (Nepos 2) |
| BOF | Bookingfotnote | Booking note (Nepos 2) |
| DST | Destinasjon | Destination (Nepos 2) |
| DSK | Destinasjonskobling | Destination link (Nepos 2) |
| DSS | Destinasjonsskilt | Destination sign (Nepos 2; not kept by Nepos) |
| VAL | Valuta | Currency (Nepos 1.x: CUR) |
| LND | Land | Country (Nepos 2) |
| RIR | Rute i rute | Route in route |
| FYL | Fylke | County |
| REG | Region | Region |
| STE | Sted | Place |
| HPL | Holdeplass | Stop |
| STP | Stoppunkt | Stop point / platform |
| GAN | Gangavstand | Walking distance |
| ALI | Alias | Alias |

---

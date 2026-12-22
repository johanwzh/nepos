# ERN Format Specification

Current version 2.0

ERN is a Norwegian timetable data format developed in the early 1990s, used by Norsk Reiseinformasjon and DataGrafikk for public transport schedule editing and publishing. The format stores timetable data as literal table grids — rows are stops, columns are departures — mirroring printed timetables. Nepos has adopted this format in order to create an easier interface for creating timetable information in a human-readable way before exporting it to other computer readable data.

**Maintenance rule:** Nepos is the only remaining user of ERN, and this document is a direct continuation of the format, and the only description of it. The last official NRI format documentation was v1.8 (last updated in 2013), now expanded on to meet the demands of conversion to NeTEx and data creation possibilities. Any change to the format is written here before it is implemented in Nepos.

Every record is described here with its fields, with what Nepos keeps and refuses, and with how Nepos exports it to NeTEx. *Origin of the records* says which records are the original NRI definition and which were added for Nepos.

## The file

A route is exported as many lines. The record types are described here in the order in which they are written, with the exceptions named in *Order of the records* below. The first field of a line says which record type the line is. Fields are separated by semicolons (`;`); a field never contains a semicolon or a line break. The text encoding is Windows-1252.

Details that every reader and writer needs:

- **Encoding.** Windows-1252, one byte per character (æ ø å are single bytes, not UTF-8; a UTF-8 file is misread). A character outside Windows-1252 is written as `?`. A byte order mark at the start of the file is not allowed.
- **Lines.** A line ends with CRLF (`\r\n`). Readers also accept a bare LF. Spaces at the start and end of a line are ignored. Blank lines are skipped. A line that starts with `//` is a comment, and is skipped as well; no record keeps comments, so a writer drops them.
- **Record names** are upper case: `#TRC`, not `#trc`.
- **Fields.** A writer replaces `;` inside a text with `,` and a line break (with the spaces around it) with one space. A writer may leave off optional fields at the end of a record, and a reader treats a missing field as empty.
- **Numbers.** Decimal numbers (the price in `#TRL`) use a full stop, never a comma: `12.500000`. `-1` means none, where the description says so.
- **Dates** are YYYYMMDD (`20270131`); an empty field or `0` is no date. **Times** are HHMM (`0805`), hours 00–29 and minutes 00–59. Past midnight, a trip uses the day counter of `#TRC`. A pipe character (`|`) in place of a time means the trip passes without stopping.
- **IDs** are text. Nepos writes NSR Quay IDs (`NSR:Quay:12345`) and NeTEx organisation IDs (`RUT:Authority:1`) in full; `:` is safe in a field.
- **Languages** are three-letter ISO 639 codes (`nob`, `nno`, `eng`, …); empty means `nob`. The old values `0` (Norwegian) and `1` (English) are deprecated.

ERN keeps three kinds of data, each in its own files: **routes** (one file per route), **places** (stops and the areas they belong to) and **companies**.

A record or field marked **deprecated** is still part of the format, and files that use it are still valid. A record or field is deprecated when its information has moved to another place in the format, or when it only made sense for a use that no longer exists.

## The file structure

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

That is the ERN 1.8 hierarchy. A Nepos 2 file has exactly one `#RUT` and is written like this (the order is set out in *Order of the records* below):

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

## Order of the records

Nepos writes a route file in this order. A reader should rely only on the rules marked *must*; the rest is what Nepos does.

1. `#LEV`, `#RUT`, `#TRM`, `#MRK`, `#EKS`, `#OFF`, then the `#SEK` records, `#NTV`, and all the `#DST` records (a via before the destination that uses it).
2. Each route pattern: `#TRA`, its `#UID`, its `#TAK` records, then each of its periods: `#PER`, its `#KAL` records, `#TAB`, and the table below.
3. In the table: first all the trips, each as `#TUR`, its `#UID` and (if it has one) its `#INT`. Then the text rows with their cells (`#TTL` and `#TTC`: the trip-number row, the label row, the vehicle row), each only when the table has it. Then the rows, each as `#TRL` followed by its `#TRC` records.
4. After the rows: in the first table of the route, the line's booking (`#BOD` at `-1;-1`) and the line's note (`#FOT` at `-1;-1`, one per language); then, trip by trip, `#FOT`, `#UNT`, `#INS`; then the same for each cell (`#FOT`, `#UNT`), row by row; then the trips' `#BOD` and `#BOF`; then all `#MVT`; then the cells' `#BOD` and `#BOF`; then `#KNP` for each row, `#KNL` for each cell; then the `#DSK` records, trip by trip.

A reader *must* take `#UID` as belonging to the `#TRA` or `#TUR` directly before it, `#KAL` to the `#PER` directly before it, `#TAK` to the `#TRA` above it (after its `#UID`), `#TRC` to the `#TRL` before it, and `#TTC` to the `#TTL` before it. Every other record that names a column or a row by its position (`#FOT`, `#UNT`, `#INS`, `#INT`, `#BOD`, `#BOF`, `#MVT`, `#KNP`, `#KNL`, `#DSK`) may stand anywhere after the table's `#TUR` records. Nepos does not keep the order of a file it has read: it writes its own order when it saves.

## Route information

### #LEV

Delivery record. Groups routes into a single delivery package. The first record in a route file; one per file.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the delivery (the project). |
| 1 | text | Codespace: three letters A–Z. Every NeTEx ID made from the file starts with it. |

Version 1.9 had two more fields, the name and the e-mail address of whoever made the delivery. They are not part of 2.0: a writer must not write them, and Nepos removes them when it saves a file that has them.

### #RUT

Route record. Holds the route heading. One per route.

| Field | Type | Description |
|---|---|---|
| 0 | text | Private code: the route's internal code. `-1` if none. |
| 1 | text | Route number: the line number shown to passengers (N54). Empty if none. |
| 2 | text | Route name. |
| 3 | text | Extra name. Deprecated and replaced by `#MRK`. |
| 4 | int | Transport type, from the table below. Deprecated and replaced by the Transmodel-based `#TRM`. |
| 5 | int | Priority: International = `4`, National = `3`, Regional = `2`, Local = `1`, `0` = no priority. Deprecated: the Transmodel mode and submode in `#TRM` say this. |
| 6 | text | Return name. Empty if the return name is the same as the route name. |

Nepos 2 uses fields 0, 1, 2 and 4, and writes `#RUT;<private code>;<route number>;<name>;;<transport type>;`: fields 3 and 5 empty, no field 6. Field 4 is the ERN code that best fits the mode in `#TRM` (`0` if no code fits, for example for `coach`). A file with an extra name, a priority or a return name is opened read-only, because saving it would lose them.

NeTEx: field 0 is the Line's `PrivateCode` and field 1 its `PublicCode`. Many lines, boats for example, have no line number, and field 1 is then empty.

The original ERN transport types (field 4), for classic ERN datasets; Nepos 2 uses `#TRM`:

| Code | Type | Code | Type |
|---|---|---|---|
| 1 | Bus | 11 | Airport train |
| 2 | Tram | 12 | Heritage railway |
| 3 | Train | 13 | Express bus |
| 4 | Airport | 14 | Shuttle bus |
| 5 | Express boat | 15 | Airport bus |
| 6 | Ship | 16 | Replacement bus |
| 7 | Ferry | 17 | Train bus |
| 8 | Metro | 18 | Combi boat |
| 9 | Helicopter | 19 | Taxi |
| 10 | Intercity train | | |

### #TRM

Transport mode record. The route's mode as Transmodel (NeTEx) values. One per route, after `#RUT`.

| Field | Type | Description |
|---|---|---|
| 0 | text | Transport mode (`bus`, `coach`, `rail`, `water`, …). |
| 1 | text | Transport submode (`expressBus`, `regionalRail`, …). Empty if none. |

A file without `#TRM` takes the mode from `#RUT` field 4. A mode and submode that are not a Transmodel pair Nepos knows make the file damaged (opened read-only).

NeTEx: `TransportMode` and `TransportSubmode` on the Line, with the values Entur accepts (`#TRM;bus;expressBus`).

Nepos's own files before ERN 2.0 called this record `#MOD`. In ERN 1.8 `#MOD` is a discount record, which route files never hold; Nepos reads `#MOD` as `#TRM` and writes `#TRM`.

### #MRK

Brand record. The name the route is known by (Valdresekspressen). At most one per route, after `#TRM`.

| Field | Type | Description |
|---|---|---|
| 0 | text | ID of the brand (a NeTEx Branding ID). |

In a Nepos project the ID refers to the project's list of brands (`data/brandings.json`). NeTEx: `BrandingRef` on the Line, and the `Branding` in the shared file's `ResourceFrame/typesOfValue`.

Nepos's own files before ERN 2.0 called this record `#BRA`; Nepos reads it and writes `#MRK`.

### #EKS

Export record. Marks whether the route is to be included in or excluded from exports. One per route, after `#MRK`.

| Field | Type | Description |
|---|---|---|
| 0 | int | `1` = exported, `0` = not exported. |

A file without `#EKS` means `1`. Any other value than `0` or `1` makes the file damaged in Nepos. Nepos writes `#EKS` and `#OFF` always. `0` leaves the route out of the NeTEx export entirely.

### #OFF

Public record. Whether the route is for public release. One per route, after `#EKS`.

| Field | Type | Description |
|---|---|---|
| 0 | int | `1` = public, `0` = delivered, but not for public release. |

A file without `#OFF` means `1`. Any other value than `0` or `1` makes the file damaged in Nepos. NeTEx: `0` gives `publication="restricted"` on the Line, its `ServiceJourney`s and its `DatedServiceJourney`s.

### #AVG

Departure–arrival record. Departure and arrival times at stops; one per stop. Deprecated: times are kept in the tables (`#TRC`).

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID. `-1` if none. |
| 1 | text | Name of the stop. |
| 2 | int | Departure time in minutes. |
| 3 | int | Arrival time in minutes. |

### #SEK

Company record. The organisations responsible for the route and running it; one record per organisation, one after the other.

| Field | Type | Description |
|---|---|---|
| 0 | text | Organisation ID: a NeTEx ID (`RUT:Authority:1`, `INN:Operator:62`). `-1` if none. |
| 1 | text | Organisation name. May be empty when field 0 is given. |
| 2 | int | Responsible: flag (`0`/`1`), `1` = the organisation is responsible for the route (NeTEx Authority). |
| 3 | int | Operates: flag (`0`/`1`), `1` = the organisation runs the route (NeTEx Operator). |
| 4 | int | Percentage for invoicing. Deprecated. |
| 5 | int | Fare flag. Deprecated. |

When field 0 is a NeTEx ID, its middle part (`Authority`, `Operator`) gives the role, and fields 2 and 3 agree with it. A reader that finds them disagreeing goes by the ID. For an ID without that form (numbers in older files) the flags decide.

Nepos writes fields 4 and 5 as `0`, and takes the name from the project's list of organisations when it has the ID there. A file with another value in field 4 or 5 is opened read-only: saving would lose it. A route with no organisation at all gets the record `#SEK;-1;;0;0;0;0`. Files from the original programs often have a seventh field (an offset, `-1`) that is not in the 1.8 description; Nepos does not keep it, and opens such a file read-only.

### #NTV

Network record. The route's own Network (a grouping of routes under one authority, NeTEx `Network`). At most one per route, after the `#SEK` records. Without it the route belongs to its authority's own Network. Every route in the same Network carries the same record (the same ID).

| Field | Type | Description |
|---|---|---|
| 0 | text | Network ID: a UUID. Routes with the same ID are in the same Network. |
| 1 | text | Name of the Network. |
| 2 | text | Short code, shown as a label. |
| 3 | text | Authority: the NeTEx organisation ID of the Network's authority (`RUT:Authority:1`). Must be the route's own authority; otherwise the Network is not valid for the route and the route cannot be exported. |
| 4 | text | Colour of the label, `#rrggbb`. May be empty. Nepos keeps it, but does not show it. |

NeTEx: a `Network` (`Name`, `ShortName`) in the shared file, with the Line's `RepresentedByGroupRef` pointing to it. If a route has more than one `#NTV`, the first counts.

### #VAL

Currency record. The currency of the prices in `#TRL`. Kept for older datasets with prices. At most one per route, after the `#SEK` records. Without it, prices are in NOK. Nepos 2 neither uses nor writes it, and drops it when it saves a file that has it. Nepos 1.x called it `#CUR`, which Nepos still reads.

| Field | Type | Description |
|---|---|---|
| 0 | text | Currency code (`NOK`, `EUR`, …). |
| 1 | decimal | Exchange rate against the dataset's base currency. |

### #DSS

Destination sign record. What the vehicle's own display shows (front and side). One per sign, defined once per route file and used by `#DSK` in any table.

| Field | Type | Description |
|---|---|---|
| 0 | text | ID of the sign. |
| 1 | text | Front text. |
| 2 | text | Side text. |
| 3 … | text | Via: the IDs of other `#DSS` records, in order. Any number. |

A via may not point to the record itself, directly or through other vias.

Nepos does not keep signs: it drops the `#DSS` records, and the sign in `#DSK`, when it saves. The file check notes it, and the file stays editable.

### #DST

Destination record. The destination a journey planner shows ("Line 1 towards Oslo"). It need not be a stop name. One per destination and language, defined once per route file and used by `#DSK` in any table; the records of one destination share its ID.

| Field | Type | Description |
|---|---|---|
| 0 | text | ID of the destination. |
| 1 | text | Destination text. |
| 2 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. |
| 3 … | text | Via: the IDs of other `#DST` records, in order. Any number. |

A via may not point to the record itself, directly or through other vias.

Nepos keeps the Bokmål destinations only (empty or `nob`); records in other languages are dropped when it saves (the file check notes it). It writes all the destinations of a file together, before the first `#TRA`, numbering the IDs `1`, `2`, … in the order of first use, each as `#DST;<id>;<text>;` (language empty), with the vias after the empty language field: `#DST;1;Oslo;;2`. A via that leads back to its own record is left out, and the file check notes it.

NeTEx: a `DestinationDisplay` (`FrontText` and `Vias`) in the shared file, referred to from the `StopPointInJourneyPattern`s of the trip's JourneyPattern.

The sign and the destination are kept apart on purpose: what a vehicle shows ("EKSPRESSEN") is not always what a traveller should be told it goes to.

### #TRA

Route pattern record. One per route pattern: a named set of tables, such as Bergen–Oslo and Oslo–Bergen.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the route pattern. |
| 1 | text | Direction, as NeTEx's DirectionType: `outbound`, `inbound`, `clockwise` or `anticlockwise`. Optional; empty = not given. |
| 2 | text | Trip-number prefix, letters and digits, up to 6. Optional. |
| 3 | int | Digits of the typed trip number (the template pads to it); 0 or empty = no template, numbers are free text. |
| 4 | int | Digits generated for the trips of a timeband block (Nepos); 0 or empty = block trips have no number. |
| 5 | text | `even` or `odd`: numbers limited to that parity (block trips step by two). Empty = either. |
| 6 | int | `1` = warn about duplicate trip numbers in the table set. |
| 7 | int | `1` = warn about duplicate trip numbers in the line. |
| 8 | text | Submode of the route pattern's trips, a NeTEx submode value of the line's transport mode (for example `schoolBus` on a bus line). Optional; empty = the line's own submode. |
| 9 | text | Operator of the route pattern's trips, a full organisation ID of the operator role (for example `NOG:Operator:123`). Optional; empty = the line's operator. |

Field 1 (Nepos 2.2), fields 2–7 (Nepos 2.6.4) and 8–9 (Nepos 2.7) are optional and written only when set. A field is written empty when a later one is set. Nepos before the version that added a field opens a file that uses it read-only, since saving would lose the value (update Nepos first). A direction that is not one of the four values makes the file damaged. In fields 2–7 Nepos keeps a prefix of letters and digits only, at most 6; at most 8 digits in field 3 and 6 in field 4. A trip's number (`#TTC`) is stored as typed; the number exported is prefix + the typed digits padded to field 3 + the block digits.

NeTEx: one `Route` per route pattern (its Name is the pattern's name, its ID is made from the UUID in `#UID`, and `DirectionType` comes from field 1). The JourneyPatterns are worked out from the trips: one per distinct sequence of stops in the route pattern, named `<name>-1`, `-2`, …. There is no fixed outbound and return pair: a route holds any number of route patterns, such as Bergen–Oslo, Oslo–Bergen and Oslo–Bergen–Kristiansand–Oslo, and the user moves between them.

Fields 8–9 let one line carry trips that differ from it in submode or operator, never in transport mode. The submode must be one of the line's mode that is routed the same way as the line's own submode (a water taxi is a ferry, other taxis go by road). In NeTEx each ServiceJourney of such a route pattern gets `TransportMode` (the line's) and `TransportSubmode`, and/or an `OperatorRef`; a value the line has anyway is not repeated.

### #UID

Stable ID record. Gives the record directly before it (`#TRA` or `#TUR`) an ID that never changes and carries no data.

| Field | Type | Description |
|---|---|---|
| 0 | text | A UUID. |

Every `#UID` in a file is different. Nepos replaces a value that is not a UUID, or that is used twice (a copied trip), with a new UUID when it saves; a trip's `#UID` is the base of its NeTEx ServiceJourney ID (`<codespace>:ServiceJourney:<uuid>`), and a route pattern's `#UID` the base of its `Route` ID. A `#UID` after any other record is an error.

### #TAK

Fare product record (Nepos 2.7). A fare product that applies to the table set of the `#TRA` above it. One per product, directly after the set's `#UID` (or the previous `#TAK`) and before its first `#PER`; anywhere else it is an error.

| Field | Type | Description |
|---|---|---|
| 0 | text | The ID of a fare product in `data/fares.json`. |

A Nepos older than 2.7 does not know the record and opens a file that has it read-only.

### #KOR

Connection record. Links the periods of two routes that connect. One per link. Deprecated: advertised connections were for print; journey planners find connections themselves.

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID of the connection. `-1` if none. |
| 1 | text | Name of the stop. |
| 2 | text | Route ID of the connecting route. `-1` if none. |
| 3 | text | Route number. |
| 4 | text | Stop ID for the connecting route's direction. `-1` if none. |
| 5 | text | Name of the stop. |

### #PER

Period record. One per period; a period belongs to the `#TRA` above it.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the period. |
| 1 | text | From date of validity interval 1, as YYYYMMDD. |
| 2 | text | To date of validity interval 1, as YYYYMMDD. |
| 3 | text | From date of validity interval 2, as YYYYMMDD. |
| 4 | text | To date of validity interval 2, as YYYYMMDD. |
| 5 | text | Date the period was last updated, as YYYYMMDD. |

When `#KAL` records follow, they give the period's days, and fields 0–5 may be empty.

Nepos writes `#PER;;;;;;` and does not read fields 0–5: a period's days come only from its calendars. A file whose `#PER` has a name or dates is therefore opened read-only; saving would lose them. A table (`#TAB`) must follow a `#PER`.

### #KAL

Calendar record. A calendar the period runs on. One per calendar, directly after its `#PER`; the period's days are the days of all its calendars.

| Field | Type | Description |
|---|---|---|
| 0 | text | ID of the calendar. |

A `#KAL` that does not stand directly after its `#PER` (or another `#KAL`) is an error. Nepos takes the calendar's days from the project's own calendar list (`data/calendars.json`); a range from–to includes both days. How the days become NeTEx is described under *Day codes*.

### #FRE

Frequency time record. The time limits for frequency routes. One per time limit. **Deprecated (2.x):** replaced by `#INT`; never written. Nepos opens a file that has one read-only.

| Field | Type | Description |
|---|---|---|
| 0 | int | Day: from time. |
| 1 | int | Day: to time. |
| 2 | int | Evening: from time. |
| 3 | int | Evening: to time. |
| 4 | int | Rush 1: from time. |
| 5 | int | Rush 1: to time. |
| 6 | int | Rush 2: from time. |
| 7 | int | Rush 2: to time. |

### #KOS

Special comment record. Comments about a time span, fares, changes, a stretch of the route or capacity.

| Field | Type | Description |
|---|---|---|
| 0 | int | Kind: `4` = change, `8` = time span, `16` = stretch, `32` = fares, `64` = capacity. |
| 1 | text | The comment. |
| 2 | text | Language, as a three-letter ISO 639 code (`nob`, `eng`, …). Empty means `nob`. The old values `0` (Norwegian) and `1` (English) are deprecated. |

### #KOM

Comment record. A description of the period's table, in one language. Any number per period: one per language. In ERN 1.8 the text is either plain information shown with the table, or begins with a letter and a full stop and defines a footnote (`f. Connects with route 12 at Beta.` defines the footnote letter `f`); an empty `#KOM;` is a blank separator line. `#KOM` is also the municipality record of the place files, with a quite different meaning.

| Field | Type | Description |
|---|---|---|
| 0 | text | The description. |
| 1 | text | Language, as a three-letter ISO 639 code (`nob`, `nno`, `eng`, `deu`, `sme`, …). Empty means `nob`. |

Nepos reads `#KOM`, `#KON`, `#KOE` and `#KOT` as the note of the whole route (the text of the line's one note, with other languages kept beside it), and writes it as `#FOT` at `-1;-1`, once, in the route's first table. Reading one of these records marks the file outdated, and saving brings it up to date. More than one `#KOM` in the same language cannot be kept: such a file is opened read-only.

### #KON

Comment record. A comment in Norwegian Nynorsk. Deprecated and replaced by `#KOM` with the language `nno`.

| Field | Type | Description |
|---|---|---|
| 0 | text | The comment. |

### #KOE

Comment record. A comment in English. Deprecated and replaced by `#KOM` with the language `eng`.

| Field | Type | Description |
|---|---|---|
| 0 | text | The comment. |

### #KOT

Comment record. A comment in German. Deprecated and replaced by `#KOM` with the language `deu`.

| Field | Type | Description |
|---|---|---|
| 0 | text | The comment. |

### #TAB

Table record. One per table; a table belongs to the `#PER` above it.

| Field | Type | Description |
|---|---|---|
| 0 | int | Return: flag (`0`/`1`), `1` = a return table. |
| 1 | text | Heading of the distance column (Kilometer, …). |
| 2 | text | Heading of the zone column (Zone, …). |
| 3 | text | Heading of the price column (Kr, …). |

Nepos writes `#TAB;0;;;;` and keeps one table for each period. A second table in a period (a return table, `#TAB;1`) or a heading in fields 1–3 cannot be kept: such a file is opened read-only.

Across the table, each column is either a trip (`#TUR`) or a text column (`#TUT`), described next.

### #TUR

Trip record. One per trip: a column in the table. A trip's `#UID` follows directly after it.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the trip (its column, from 0). |
| 1 | text | Day code of the trip (`DX67`); see *Day codes*. |
| 2 | int | On demand: flag (`0`/`1`), `1` = the trip must be booked. |
| 3 | int | CO2 produced per km. Deprecated: emissions follow from vehicle data and distance. |
| 4 | int | An abstract comfort factor. |
| 5 | int | Replacement transport type, when the trip is a replacement service: `1` = bus, `5` = express boat, `7` = ferry, `18` = combi boat, `19` = taxi. Optional. |

Nepos writes fields 2–5 as `0` and keeps no other value: a trip that is on demand, or a replacement service, makes the file read-only. The trips are numbered 0, 1, 2 … without gaps, and the rows of `#TRL` the same; Nepos opens a file that numbers them otherwise read-only. Version 1.9 had a seventh field (a vehicle reference); Nepos ignores it and removes it when it saves (a trip's vehicle is a vehicle row now, see `#TTL`).

### #INT

Interval record (2.x). A virtual-interval block on a trip: the trip is the first of a clock-face series, and the table
shows the trips in between only as minutes past the hour (in Norwegian *Intervall*). It follows the trip's `#TUR` and `#UID`;
at most one per trip. Only this first trip is written as a `#TUR`; the others follow from the record. A reader that does not
know `#INT` sees only the first trip.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the trip (its column). |
| 1 | int | Interval in minutes: one that divides an hour (60, 30, 20, 15, 12, 10, 6, 5, 4, 3, 2 or 1). |
| 2 | int | The last departure, in minutes after the trip's first departure: a multiple of the interval, at least 60 and at least twice the interval (120 for an hourly series), at most 1439. |

Every trip of the series is the first trip moved by n × the interval (n = 1, 2, … up to field 2), with everything else
the same. Example: a trip at 06:05, every 30 minutes, the last at 22:35: `#INT;4;30;990`. A record that breaks the rules above is not kept: such a file is opened read-only.

NeTEx: every trip of the series is exported as a ServiceJourney of its own, derived from the first (its ID is made from the first trip's UUID and the shift; it has no trip number). `#INT` replaces the 1.8 minute routes (`#FRE`, `#TRC` mask bits 2–6 and the hour counter), which Nepos does not read.

### #MVT

Maximum wait time record (2.x). How long a trip with a guaranteed interchange (`#TRC` mask bit 10) waits for the
feeding trip, at most. One per guaranteed interchange; it belongs to the time cell at its position. On a cell without a guaranteed interchange it is not kept (the file is opened read-only). NeTEx: `MaximumWaitTime` on the guaranteed `ServiceJourneyInterchange`.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position (its column). |
| 1 | int | Y position (its row). |
| 2 | int | Minutes, 0–60. `0` = no waiting time given (the export check warns). |

### #KNP

Knutepunkt record (2.6). A hub on a row: the line's trips at this stop wait for feeders from other lines (an interchange
between lines, not inside one table). One per row at most, written after the table's `#MVT` records. The trips that wait,
and the feeder each one was approved with, are `#KNL` records. Lists inside a field are separated by commas; an empty
field means not set.

| Field | Type | Description |
|---|---|---|
| 0 | int | Y position (its row): the departure row of the stop's call. |
| 1 | text | The row's stop (NSR Quay ID) when the hub was made. A row whose stop has changed since keeps the hub, but its links are not exported. |
| 2 | list | Where the feeder may arrive: NSR StopPlace IDs (or Quay IDs). |
| 3 | int | Or within this many metres of the row's stop. Empty: only the stops in field 2. |
| 4 | int | The window: a feeder's arrival counts from this many minutes before our departure … |
| 5 | int | … up to this many. |
| 6 | int | Maximum wait time in minutes: how long our trip may be held for the feeder. |
| 7 | int | Walk in minutes: the minimum transfer time. |
| 8 | list | The feeder's authority: NeTEx organisation IDs. |
| 9 | list | The feeder's operator: NeTEx organisation IDs. |
| 10 | text | The feeder's transport mode (Transmodel). |
| 11 | text | The feeder's submode (Transmodel). |
| 12 | text | The feeder's line number (public code). |
| 13 | list | Stops the feeder must have called at before it arrives: NSR StopPlace IDs. |

Empty fields mean: window 2 to 15 minutes, maximum wait time 5 minutes, walk 0, no radius (also when the radius is 0 or less), no criteria. A `#KNL` needs the `#KNP` of its row, and both need a row and a column that exist; one that does not is not kept (the file is opened read-only).

### #KNL

Knutepunkt link record (2.6). A trip that waits at a hub (`#KNP` on the same row), and the feeder it was approved with.
It belongs to the time cell at its position. With fields 2–6 empty, the trip is picked but has no link yet.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position (our trip's column). |
| 1 | int | Y position (the hub's row). |
| 2 | text | The feeder's line: its code (the line file's name) in the same project. |
| 3 | text | The feeder trip's `#UID`. |
| 4 | text | The feeder's stop (NSR Quay ID). |
| 5 | int | The feeder's arrival, in minutes after midnight (a later day adds 1440). |
| 6 | text | When the link was approved (ISO 8601). |

The export writes each link as a guaranteed `ServiceJourneyInterchange` in our line's file: the feeder is the From
journey, our trip the To journey, with `MaximumWaitTime` (field 6 of `#KNP`) and `MinimumTransferTime` (field 7, when
above 0); only when both journeys are in the delivery.

### #TUT

Text column record. A column of text instead of times; one per text column and language.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the text column. |
| 1 | text | Font name. |
| 2 | char | Font size (default 10). |
| 3 | text | The text. |
| 4 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. |

### #HKP

Accessibility record. Accessibility of the trip above it; one per feature, after the trip. Deprecated: accessibility belongs to the vehicle, not the route.

| Field | Type | Description |
|---|---|---|
| 0 | int | Internal accessibility ID. `-1` if none. |
| 1 | int | Kind: `0` = universal design, `1` = step-free access, `2` = tactile markings, `3` = next-stop announcements, `4` = information display, `5` = wheelchair access, `6` = door width. |
| 2 | int | Door width category, only for kind `6`: less than 70 cm, less than 80 cm, less than 90 cm. |

Down the table, each row is either a trip row (`#TRL`) or a text row (`#TTL`), described next.

### #TRL

Trip row record. One per row of the table: a stop.

| Field | Type | Description |
|---|---|---|
| 0 | int | Y position of the row (from 0). |
| 1 | text | Stop ID: an NSR Quay ID (`NSR:Quay:12345`). `-1` if none. |
| 2 | text | Name of the stop. |
| 3 | int | Typography: a bitmask, see below. |
| 4 | decimal | Kilometres from the start. `-1` if none. |
| 5 | int | Zone. `-1` if none. |
| 6 | decimal | Price, in the currency of `#VAL`. `-1` if none. |
| 7 | int | Flags: a bitmask, see below. |
| 8 | text | Platform. `-1` if none. Deprecated: the Quay ID in field 1 gives the platform. |

A stop on two rows in a row (the same stop ID) is one stop with an arrival row and a departure row. Nepos treats the two rows that way only when at least one trip has a time on both; otherwise they are two separate stops (a stop that one trip arrives at and another leaves from).

Flags (field 7):

- Bit 0: the row separates route patterns in routes with several patterns.
- Bit 8: the row marks a change of direction in round trips (the first stop in the new direction).
- Bit 9: the stop is a split stop: a converter makes two stops of it (A – B – C becomes A – B′B″ – C).

The other bits are reserved.

In files from the original programs, field 1 is a short number that is not the same as the long national stop ID in the place files; a mapping between them is needed. Field 7 has the value `34` (bits 1 and 5, internal to NRI) in the files seen.

What Nepos does with `#TRL`:

- It writes `#TRL;<row>;<stop ID>;<name>;<typography>;-1;-1;<price>;0;-1`. The price has six decimals (`12.500000`) or is `-1`. Nepos 2 does not show prices, but keeps them.
- It keeps two typography bits: bold (bit 1) and underline (bit 3, drawn as a separator line under the row). Italic and a line above are dropped when it saves, without a warning.
- Kilometres, zone, flags and platform are not kept: a value other than `-1`, `-1`, `0`, `-1` (empty counts as that) makes the file read-only.
- The stop ID is text. Empty, `0` and a negative number mean no stop, and are written `-1`. A positive number from an older file is kept as the text it is.
- Nepos's own files before ERN 2.0 had another layout: field 3 always `34`, the typography in field 4 (bit 0 bold, bit 1 separator), the price in field 5. Nepos reads that layout too, tells the two apart by the `34`, and marks the file outdated.

### #TTL

Text row record. A row of text instead of a stop; one per text row and language.

| Field | Type | Description |
|---|---|---|
| 0 | int | Y position of the row. `-1` = before the first row. |
| 1 | int | Typography: a bitmask, see below. |
| 2 | text | Font name. |
| 3 | char | Font size (default 10). |
| 4 | text | The text. |
| 5 | int | Flags. Bit 0 (`1`): a row of column labels, the planner's own labels for trips (such as "Normal" or "Rush"); its `#TTC` cells have flags `256` and the label as their text. Bit 1 (`2`): a row of vehicles, the vehicle that runs each trip (a name from the project's own vehicle list, such as "Buss 7"); its `#TTC` cells have flags `512` and the vehicle's name as their text. Otherwise `0`. |
| 6 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. |

The original programs used a font with symbols (a bus, a sleeping car) in these rows; the font name (`NRI/WinConsult 8`) says which.

Typography, for both `#TRL` and `#TTL`:

- Bit 0: italic.
- Bit 1: bold.
- Bit 2: a line above.
- Bit 3: underline.

Nepos 2 keeps three text rows, each at `-1` (above the first stop), and writes them before the first `#TRL`, each only when the table shows it. A text row at any other position, or its cells, cannot be kept: the file is opened read-only.

| Row | Written as | Cells |
|---|---|---|
| Trip numbers | `#TTL;-1;0;;10;Turnummer;0` (`Tognummer` on a rail line) | `#TTC;<column>;;10;<number>;128` (`64` on a rail line) |
| Labels | `#TTL;-1;0;;10;Etikett;1` | `#TTC;<column>;;10;<label>;256` |
| Vehicles | `#TTL;-1;0;;10;Kjøretøy;2` | `#TTC;<column>;;10;<vehicle>;512` |

One `#TTC` for each trip that has a value. NeTEx: the trip number is the ServiceJourney's `PrivateCode` (on a rail line also a `TrainNumber`); the vehicle is the trip's vehicle reference; the label is for the planner and is not exported. On reading, Nepos goes by field 5 of the `#TTL` alone (`1` labels, `2` vehicles, anything else trip numbers): it ignores the text and font of the row and cells, the flags and the language of a cell. The row text is Norwegian whatever the language of the program.

Each cell of the table is either a time cell (`#TRC`) or a text cell (`#TTC`), described next.

### #TRC

Time cell record. One per cell with a time.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the cell (its column). |
| 1 | text | The time (`0800`). A pipe character (\|) = the trip passes without stopping. |
| 2 | int | Day counter: days after the day the trip starts. |
| 3 | int | Hour counter: hours after the trip starts (only for minute routes). **Deprecated (2.x):** replaced by `#INT`; written as `0`. |
| 4 | int | Interchange: the target cell's column, relative to this cell. |
| 5 | int | Interchange: the target cell's row, relative to this cell. |
| 6 | int | Mask: a bitmask, see below. |

Mask (field 6):

- Bit 0: alighting only.
- Bit 1: boarding only.
- Bit 2: a minute-time cell.
- Bit 3: a frequency cell (rush 1).
- Bit 4: a frequency cell (rush 2).
- Bit 5: a frequency cell (daytime).
- Bit 6: a frequency cell (evening).

  Bits 2–6 (minute and frequency cells) are **deprecated (2.x)**: replaced by `#INT`, never written. Nepos reads bit 3 in its own older files as a request stop.

- Bit 7: `-`: stops without a time given.
- Bit 8: `x`: stops on request.
- Bit 9: the time is calculated, not given by the operator.
- Bit 10: a guaranteed interchange to the cell given by fields 4 and 5.
- Bit 11: a stay-seated interchange to the cell given by fields 4 and 5.

Bits 10 and 11 are not in the original ERN 1.8 (see *Origin of the records*). The target cell is in the same table; fields 4 and 5 are `0` when neither bit is set.

A column with no `#TRC` at a row does not serve that stop; *Reading a table* below says how that is shown.

What Nepos does with `#TRC`:

- It keeps bits 0 (`a`), 1 (`p`), 8 (request stop), 10 and 11, and the day counter. Bit 3 in Nepos's own older files is read as a request stop (bit 8) and the file marked outdated. A cell with any other bit set, a cell with both bits 0 and 1, an hour counter other than `0`, or a time that is not `HHMM`, `|` or empty is not kept: the file is opened read-only.
- Request stop (bit 8) may be combined with bit 0 or 1.
- A cell with an empty time is not a cell: it is not written, and a file that has one is read-only.

### #TTC

Text cell record. One per text cell and language.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the cell (its column). |
| 1 | text | Font name. |
| 2 | char | Font size (default 10). |
| 3 | text | The text: a time with a footnote letter (`0905f`), a train number, a day number, `\|`, … |
| 4 | int | Flags: a bitmask, see below. |
| 5 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. |

Flags (field 4):

- Bit 0: italic.
- Bit 1: bold.
- Bit 2: a line above.
- Bit 3: underline.
- Bit 4: flight number.
- Bit 5: aircraft type.
- Bit 6: train number.
- Bit 7: trip number.
- Bit 8: a column label (in the label row of `#TTL`).
- Bit 9: a vehicle (in the vehicle row of `#TTL`).

### #FOT

Footnote record. A note on the whole table, on a trip or on a time cell; one per note and language.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the note (its column). `-1` = a note on the whole table. |
| 1 | int | Y position of the note (its row). `-1` = a note on the trip (`#TUR`), or on the whole table. |
| 2 | text | The note. |
| 3 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. The old values `0` (Norwegian) and `1` (English) are deprecated. |

Nepos keeps one note in Bokmål (`nob` or empty) on a trip and on a time cell, and writes it as `#FOT;<column>;<row>;<text>;nob`. A second note at the same position, a note in another language, and a note on a cell that has no time cannot be kept: the file is opened read-only. The note on the whole table (`-1;-1`) is the route's one note, kept once, in the route's first table, in every language (see `#KOM`); a note on the whole table in a later table is not kept. The old language value `0` is read as Bokmål and marks the file outdated; `1` (English) is a note in another language, so a cell or trip note with it makes the file read-only.

### #INS

Cancelled (*innstilt*) record. A trip that is published but does not run on a date range; one per range. Written after the column's `#FOT` and `#UNT`, in the same table block.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the trip (its column). |
| 1 | int | Y position. `-1` = the trip (`#TUR`). A row of 0 or more is reserved and is ignored when read (Nepos then opens the file read-only, since saving would drop the record). |
| 2 | text | From date, as YYYYMMDD. |
| 3 | text | To date, as YYYYMMDD. The range includes both dates. |

Unlike a `#UNT` that removes a day, a cancelled day is still part of the plan. In NeTEx it is written as that day's `DatedServiceJourney` with `ServiceAlteration` `cancellation`. A cancelled date on which the trip does not run is ignored. A date that is not a real date makes the file read-only. Nepos writes both dates (a single day has the same date twice). Nepos before 2.7.1 does not know the record and opens a file that has it read-only.

### #UNT

Exception record. Dates on which a trip or a time cell differs from its period; one per exception.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position of the exception (its column). |
| 1 | int | Y position of the exception (its row). `-1` = an exception for the trip (`#TUR`). |
| 2 | text | From date, as YYYYMMDD. |
| 3 | int | From period mask, see below. |
| 4 | text | To date, as YYYYMMDD. |
| 5 | int | To period mask, see below. |
| 6 | int | Day mask, see below. |
| 7 | int | Deviation from the normal time, in minutes. |
| 8 | text | Name of the exception (a holiday name). |

The period runs from the from date to the to date, both included. A from or to date that is empty or `0` is not a date.

Nepos writes `#UNT;<column>;<row>;<from>;<mask>;<to>;<mask>;0;0;` where both masks are `8192` (the trip also runs on these days) or both `16384` (it does not run on these days), on a trip (row `-1`) or on a time cell. A trip or cell can have any number of them. Nepos reads the mask of field 3 only. A record with any other mask, a day mask, a deviation or a name, a date that is not a real date, or on a cell without a time, cannot be kept: the file is opened read-only.

Period mask (fields 3 and 5):

- Bit 15: the period is not a closed interval (either from … or … to).
- Bit 14: the period is not run.
- Bit 13: the period is run.
- Bit 3: the period is a holiday period.
- Bit 2: the period boundary is not fixed, but is to be read as *ultimo*.
- Bit 1: the period boundary is not fixed, but is to be read as *medio*.
- Bit 0: the period boundary is not fixed, but is to be read as *primo*.

Day mask (field 6):

- Bit 14: the day is not run.
- Bit 13: the day is run.
- Bit 12: the day before or after is a weekday.
- Bit 11: the day before or after is a public holiday.
- Bit 10: the day is the day after a public holiday or weekday.
- Bit 9: the day is the day before a public holiday or weekday.
- Bit 8: the day is a school day.
- Bit 7: the day is a public holiday.
- Bit 6: the day is a Sunday.
- Bit 5: the day is a Saturday.
- Bit 4: the day is a Friday.
- Bit 3: the day is a Thursday.
- Bit 2: the day is a Wednesday.
- Bit 1: the day is a Tuesday.
- Bit 0: the day is a Monday.

### #BOD

Booking data record. How a trip, or a stop on a trip, can or must be booked; at most one per position. The fields follow NeTEx's booking arrangements. The line's booking is the record at `-1;-1`, written once, in the line's first table (as the line's note, `#FOT -1;-1`). Nepos 2.4 reads the contact person (field 2) and writes it back, but does not show it. A `#BOD` or `#BOF` with a column `-1` and a row of 0 or more, or on a stop where the trip has no time, is not kept (the file is opened read-only). NeTEx: `BookingArrangements` on the `StopPointInJourneyPattern`, and the same elements in `FlexibleServiceProperties` on the `ServiceJourney` (the trip's own booking, otherwise the line's).

| Field | Type | Description |
|---|---|---|
| 0 | int | X position (its column). `-1` = the whole table. |
| 1 | int | Y position (its row). `-1` = the whole trip (`#TUR`). |
| 2 | text | Contact person. |
| 3 | text | Phone. |
| 4 | text | E-mail. |
| 5 | text | URL. |
| 6 | text | Further details about the contact. |
| 7 | text | Booking access: `public`, `authorisedPublic` or `staff`. |
| 8 | text | Book when: `timeOfTravelOnly`, `dayOfTravelOnly`, `untilPreviousDay` or `advanceAndDayOfTravel`. |
| 9 | int | Booking methods: a bitmask, see below. |
| 10 | int | Buy when: a bitmask, see below. |
| 11 | text | Latest booking time, as hhmm. |
| 12 | text | Minimum booking period before departure, as an ISO 8601 duration (`PT5M`). |
| 13 | text | Maximum booking period before departure, as an ISO 8601 duration (`P14D`). |

An empty field is not given.

Booking methods (field 9):

- Bit 0: call the driver.
- Bit 1: call the office.
- Bit 2: online.
- Bit 3: phone at the stop.
- Bit 4: text message.

Buy when (field 10):

- Bit 0: on reservation.
- Bit 1: before boarding.
- Bit 2: after boarding.
- Bit 3: on checkout.
- Bit 4: no ticket is required.

Nepos does not accept two of the NeTEx values, because the Nordic profile does not: book when `timeOfTravelOnly`, and buy when bit 4. A record that has one cannot be kept, and the file is opened read-only. Every other value in fields 7 and 8 that is not in the lists is left out when Nepos saves, and the file is read-only for that reason too. Fields 11–13 are kept as text. A record with fewer than 14 fields is read with the missing ones empty; Nepos writes all of them.

### #BOF

Booking note record. A note on how to book; one per position and language. It belongs to the `#BOD` at the same position. Either record may stand without the other.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position (its column). `-1` = the whole table. |
| 1 | int | Y position (its row). `-1` = the whole trip (`#TUR`). |
| 2 | text | The note. |
| 3 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. |

Nepos keeps Bokmål notes only; a note in another language cannot be kept, and the file is opened read-only.

### #DSK

Destination link record. From this cell on, the trip shows the given sign and/or goes to the given destination; one per cell where either changes.

| Field | Type | Description |
|---|---|---|
| 0 | int | X position (its column). |
| 1 | int | Y position (its row). |
| 2 | text | ID of the `#DSS` shown from this stop on. Empty = unchanged. |
| 3 | text | ID of the `#DST` from this stop on. Empty = unchanged. |

Rules:

- A trip has a `#DSK` on the first stop it serves, giving a sign, a destination or both.
- A sign or destination holds until the next `#DSK` in the same column that changes it. The two change independently.
- No `#DSK` on the last stop a trip serves.
- On a stop shown as two rows (arrival and departure), the `#DSK` goes on the departure row; one found on the arrival row is read as being on the departure row.
- A trip without a `#DSK` is incomplete: a file may hold such trips while it is being worked on, but every trip needs one before export.

Nepos writes `#DSK;<column>;<row>;;<destination ID>`: the sign field is empty, and the sign of a record that has one is ignored (a `#DSK` that gives only a sign is dropped). Nepos opens a file read-only when a `#DSK` stands on the last stop a trip serves, since it would drop it. Nepos does not write a `#DSK` on a trip that has no destination.

### #DAG

Days record. A public holiday or special day to take into account in searches; one per day. Deprecated: no known use.

| Field | Type | Description |
|---|---|---|
| 0 | text | From date of the day(s), as YYYYMMDD. |
| 1 | text | To date of the day(s), as YYYYMMDD. Empty for a single day. |
| 2 | int | Day. |
| 3 | int | Flags. |
| 4 | text | Description of the day. |

### #MCT

Minimum connection time record. The time needed to change between a trip in this table and a trip in another table; one per link. Deprecated: journey planners work out connection times.

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID. `-1` if none. |
| 1 | text | Name of the stop. |
| 2 | int | X position of the trip in this table. |
| 3 | text | Route ID of the other table. `-1` if none. |
| 4 | text | Route number of the other table. |
| 5 | text | Route pattern of the other table. |
| 6 | text | Period name of the other table. |
| 7 | int | Return flag (`0`/`1`) of the other table. |
| 8 | int | X position of the trip in the other table. |
| 9 | int | The minimum connection time. |

### #RIR

Route in route record. Places a part of another route's table inside this route; one per link. Deprecated: a print feature for nested tables.

| Field | Type | Description |
|---|---|---|
| 0 | text | Route ID of the other table. `-1` if none. |
| 1 | text | Route number of the other table. |
| 2 | text | Route pattern of the other table. |
| 3 | text | Period name of the other table. |
| 4 | int | Return flag (`0`/`1`) of the other table. |
| 5 | int | Original X position in the other table. |
| 6 | int | Original Y position in the other table. |
| 7 | int | Delta X from the original table position. |
| 8 | int | Delta Y from the original table position. |

### #PMK

Publication record: how the route is laid out in a printed publication. Deprecated: for NRI's internal use only.

| Field | Type | Description |
|---|---|---|
| 0 | int | Line number of the route's position in the route register. |
| 1 | int | Flags, see below. |
| 2 | int | Space in pixels between the text above and the table. |
| 3 | int | Space in pixels between the table and the text after it. |
| 5–9 | int | Start and stop positions in the comment text for the part shown above the table. |
| 10–14 | int | Start and stop positions in the comment text for the part shown below the table. |
| 15–214 | int | Which trips in the outbound table are shown: bitmasks of 8 trips each. |
| 214–413 | int | Which stops in the outbound table are shown: bitmasks of 8 stops each. |
| 413–612 | int | Which trips in the return table are shown: bitmasks of 8 trips each. |
| 612–811 | int | Which stops in the return table are shown: bitmasks of 8 stops each. |
| 812 | text | Name of the publication. |
| 813 | text | Name of the route. |
| 814 | text | Number of the route. |

Flags (field 1): `1` = standard table, `2` = period table, `3` = frequency table, `4` = up/down table, `5` = start time table, `6` = stop table, `7` = flight table, `8` = city table, `16` = print vertically, `32` = use the route name, `64` = use the extra name, `128` = use the local route number (pattern), `256` = use approximate times, `512` = fill empty cells with dots, `1024` = use restrictions, `2048` = use comments in Bokmål, `4096` = use comments in Nynorsk, `8192` = use comments in English, `16384` = use comments in German, `32768` = use fare information, `65536` = use km/zone information.

### #LAY

Layout record. The layout of a publication. Deprecated: for NRI's internal use only.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name. |
| 1 | int | Flags. |
| 2 | int | Size X. |
| 3 | int | Size Y. |
| 4 | int | Top margin. |
| 5 | int | Bottom margin. |
| 6 | int | Inner margin. |
| 7 | int | Outer margin. |

### #STL

Style record. The styles of a layout. Deprecated: for NRI's internal use only.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name. |
| 1 | int | Flags. |
| 2 | int | Height. |
| 3 | text | Font name. |
| 4 | int | Font flags. |
| 5 | int | Font height. |
| 6 | int | Font width. |
| 7 | int | Number of tab stops (at most 30). |
| 8 … | float | The tab stops, first to last. |

## Reading a table

How the cells of a table read, as a printed timetable shows them:

| Cell | Shown as | Meaning |
|---|---|---|
| `#TRC` with a time | `0745` | The trip stops here at this time. |
| `#TRC` mask bit 8 | `0745x` | Request stop. The symbol is red. |
| `#TRC` mask bit 0 | `0745a` | Alighting only. The symbol is red. |
| `#TRC` mask bit 1 | `0745p` | Boarding only. The symbol is red. |
| `#TRC` mask bit 7 | `–` | Stops, but the time is not given. |
| `#TRC` with `\|` as the time | `\|` | Passes without stopping. The symbol is red. |
| No `#TRC`, before the trip's first stop | `...` | The trip has not started. |
| No `#TRC`, after the trip's last stop | `...` | The trip has ended. |
| No `#TRC`, between two stops | `\|` | Passes without stopping. The symbol is red. |

A column with no `#TRC` at a row therefore does not serve that stop. A stop on two rows in a row (an arrival row and a departure row) has a separator line drawn between the two rows.

## Place information

The records are exported one type at a time: all country records first, then all county records, all municipality records, all region records, and so on.

### #LND

Country record.

| Field | Type | Description |
|---|---|---|
| 0 | text | Country code: a two-letter ISO 3166 code (`NO`, `SE`). |
| 1 | text | Country name. |

### #FYL

County record.

| Field | Type | Description |
|---|---|---|
| 0 | text | County number. `-1` if none. |
| 1 | text | County name. |
| 2 | text | County code: a two-letter code for the county. |
| 3 | text | Country code of the country the county is in. |

### #KOM

Municipality record.

| Field | Type | Description |
|---|---|---|
| 0 | text | Municipality number, as FFKK (county and municipality). `-1` if none. |
| 2 | text | Municipality name. |
| 3 | text | Municipality code: a two-letter code for the municipality. |

### #REG

Region record.

| Field | Type | Description |
|---|---|---|
| 0 | text | Region number. `-1` if none. |
| 1 | text | County number of the county the region belongs to. `-1` if none. |
| 2 | text | Region name. |
| 3 | text | Region code: a two-letter code for the region. |

### #STE

Place record.

| Field | Type | Description |
|---|---|---|
| 0 | text | Place number. `-1` if none. |
| 1 | text | Municipality number, as FFKK. `-1` if none. |
| 2 | text | Region number. `-1` if none. |
| 3 | text | Postcode. |
| 4 | text | Place name. |
| 5 | int | Time zone. |

### #PST

Postcode record.

| Field | Type | Description |
|---|---|---|
| 0 | text | Postcode, four digits. `-1` if none. |
| 1 | text | Name of the post town. |
| 2 | text | Name of the country the post town is in. |

### #HPL

Stop record. A stop belongs to a place (`#STE`). Where places and stops are not told apart, a place with the stop's name is still made and used as the stop's place.

| Field | Type | Description |
|---|---|---|
| 0 | text | National stop ID. `-1` if none. |
| 1 | text | Place number of the stop's place. `-1` if none. |
| 2 | text | Name of the stop. |
| 3 | text | Short name of the stop. |
| 4 | long | X coordinate: longitude in decimal degrees, written with a decimal comma in the files seen (`11,454446`). `0` if none. |
| 5 | long | Y coordinate: latitude, the same way (`59,142779`). `0` if none. |
| 6 | char | Flags. Bits 0 and 1: hub priority: `4` = international, `3` = national, `2` = regional, `1` = local, `0` = not a hub. Bits 2–7 are not used. |
| 7 | text | Local stop number. Optional. |
| 8 | int | Stop type. Optional. `-1` = abstract stop (an area), `0` = used by several transport types, `1` = bus stop or bus terminal, `2` = railway station, `3` = metro station, `4` = tram stop, `5` = airport, `6` = ferry quay or boat terminal, `7` = taxi stand, `8` = address. |
| 9 | text | Description of the stop (the street it is on). Optional. |

### #HKP

Accessibility record. Accessibility at a stop; one per feature.

| Field | Type | Description |
|---|---|---|
| 0 | int | Internal accessibility ID. `-1` if none. |
| 1 | text | Stop ID of the stop it belongs to. `-1` if none. |
| 2 | int | Kind: `0` = universal design, `1` = step-free access, `2` = tactile markings, `3` = next-stop announcements, `4` = information display, `5` = wheelchair access. |

### #PAR

Park and ride record. A car park at a stop; one per car park.

| Field | Type | Description |
|---|---|---|
| 0 | int | Internal park and ride ID. `-1` if none. |
| 1 | text | Stop ID of the stop it belongs to. `-1` if none. |
| 2 | int | Kind: `1` = indoor parking, `2` = outdoor parking. |
| 3 | text | Name, if any. |
| 4 | long | X coordinate. `0` if none. |
| 5 | long | Y coordinate. `0` if none. |
| 6 | int | Flags: `1` = free parking, `2` = parking paid by the hour. |

### #STP

Stop point record. A stop point (platform, gate, quay) of a stop. A stop always has at least one stop point.

| Field | Type | Description |
|---|---|---|
| 0 | text | National stop point ID. `-1` if none. |
| 1 | text | Stop ID of the stop it belongs to. `-1` if none. |
| 2 | text | Name, if any (Exit 13, Platform 2, …). |
| 3 | int | Kind of location, see below. |
| 4 | int | Direction, see below. |
| 5 | long | X coordinate. `0` if none. |
| 6 | long | Y coordinate. `0` if none. |
| 7 | text | Local stop point number. Optional. |
| 8 | text | Description of the stop point (the street it is on). Optional. |

Kind of location (field 3): `1` = bus platform, `2` = railway platform, `3` = metro platform, `4` = tram platform, `5` = airport gate, `6` = ferry quay, `7` = taxi, `8` = address, `9` = street, `10` = position, `11` = parking, `-1` = undefined.

Direction (field 4): `1` = towards the centre, `2` = away from the centre, `3` = southbound, `4` = westbound, `5` = northbound, `6` = eastbound, `-1` = undefined.

### #GAN

Walking distance record. The distance between two stops. Deprecated: journey planners work out walking times and distances.

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID of the stop it goes from. `-1` if none. |
| 1 | text | Name of the stop it goes from. |
| 2 | text | Stop ID of the stop it goes to. `-1` if none. |
| 3 | text | Name of the stop it goes to. |
| 4 | int | Time between the stops, in minutes. |
| 5 | int | Distance between the stops, in metres. |
| 6 | int | Kind: `0` = walking distance, `1` = driving distance. |
| 7 | int | Importance of the link: `0` = low, `1` = medium, `2` = high. `-1` if none. |

### #ALI

Alias record. Other names for a stop, in one language; one per stop and language.

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID. `-1` if none. |
| 1 | int | Number of aliases (n). |
| 2 … n+1 | text | The aliases, one per field. |
| n+2 | text | Language, as a three-letter ISO 639 code. Empty means `nob`. |

## Company information

### #SEL

Company record. A transport company.

| Field | Type | Description |
|---|---|---|
| 0 | text | Company ID. `-1` if none. |
| 1 | text | Name. |
| 2 | text | Company address, line 1. |
| 3 | text | Company address, line 2. |
| 4 | text | Phone number. |
| 5 | text | Fax number. |
| 6 | text | Contact person. |
| 7 | text | Contact person's address, line 1. |
| 8 | text | Contact person's address, line 2. |
| 9 | text | Contact person's phone. |
| 10 | text | Contact person's fax. |
| 11 | text | Mailing address. |
| 12 | long | Timetable change 1. |
| 13 | long | Timetable change 2. |
| 14 | text | Company's postcode. |
| 15 | text | Contact person's postcode. |
| 16 | int | Company flags: how fares are applied. |
| 17 | text | ID of the group the company belongs to. `-1` if none. |
| 18 | text | E-mail address. |
| 19 | text | Website (URL). |
| 20 | text | Legal name: the company's registered name. |
| 21 | text | Company number (organisation number). |
| 22 | text | VAT number. |

## Fare information

All records in this section are deprecated: fares are out of scope for timetable data.

### #TXR

Fare scale record. The fare that follows is a fare scale. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the fare. |
| 1 | text | Period 1 from date. |
| 2 | text | Period 1 to date. |
| 3 | text | Period 2 from date. |
| 4 | text | Period 2 to date. |
| 5 | float | Minimum price of the fare. |
| 6 | int | Flags. |

### #TXE

Single fare record. The fare that follows is a single fare. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the fare. |
| 1 | text | Period 1 from date. |
| 2 | text | Period 1 to date. |
| 3 | text | Period 2 from date. |
| 4 | text | Period 2 to date. |
| 5 | float | Minimum price of the fare. |
| 6 | int | Flags. |

### #TXD

Other fare record. The fare that follows is an other (miscellaneous) fare. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the fare. |
| 1 | text | Period 1 from date. |
| 2 | text | Period 1 to date. |
| 3 | text | Period 2 from date. |
| 4 | text | Period 2 to date. |
| 5 | float | Minimum price of the fare. |
| 6 | int | Flags. |

### #TCR

Fare link to a route. The fare is linked to a route. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Route ID. |
| 1 | text | Route number. |

### #TCS

Fare link to a company. The fare is linked to a company. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Company ID. |
| 1 | text | Company name. |

### #TCK

Fare link to a municipality. The fare is linked to a municipality. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Municipality ID. |
| 1 | text | Municipality name. |

### #TCF

Fare link to a county. The fare is linked to a county. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | County ID. |
| 1 | text | County name. |

### #TRR

Route membership of a fare. Several routes can each belong to the fare link. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Route ID. |
| 1 | text | Route number. |

### #TRT

Fare scale head. The head of a fare scale; belongs to a fare link. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | int | Flags: `1` = distance fare, `2` = zone fare, `3` = flat fare (one price for the whole journey). |

### #TRS

Fare scale cell. A cell of a fare scale; belongs to a fare scale. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | float | From zone or kilometre. |
| 1 | float | To kilometre. |
| 2 | float | Price for this unit, kilometre or zone, in kroner. |

### #TEC

Single fare price. The price from stop X to stop Y; belongs to a fare link. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID of stop X. |
| 1 | text | Name of stop X. |
| 2 | text | Stop ID of stop Y. |
| 3 | text | Name of stop Y. |
| 4 | float | Price of the journey. |

### #TDC

Other fare price. A miscellaneous price. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Short description of the fare. |
| 1 | text | Long description of the fare. |
| 2 | float | Price of the journey. |
| 3 | int | Flags. |

### #MOD

Discount record. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the discount. |
| 1 | int | Flags. |
| 2 | text | Stop ID of the from stop, if any. `-1` if none. |
| 3 | text | Name of the from stop. |
| 4 | text | Stop ID of the to stop, if any. `-1` if none. |
| 5 | text | Name of the to stop. |

### #MOR

Discount link to a route. The discount is linked to a route. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Route ID. |
| 1 | text | Route number. |

### #MOS

Discount link to a company. The discount is linked to a company. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Company ID. |
| 1 | text | Company name. |

### #MOK

Discount link to a municipality. The discount is linked to a municipality. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Municipality ID. |
| 1 | text | Municipality name. |

### #MOF

Discount link to a county. The discount is linked to a county. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | County ID. |
| 1 | text | County name. |

### #MOL

Discount line. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the discount line. |
| 1 | int | ID of the line within a branch. The root line has ID `0`. |
| 2 | int | ID of the parent line within the branch. `-1` if it has no parent. |
| 3 | text | Description of the discount line. |
| 4 | text | Valid from date. |
| 5 | text | Valid to date. |
| 6 | text | Valid from time. |
| 7 | text | Valid to time. |
| 8 | text | Day code it is valid on. |
| 9 | float | Discount in percent. |
| 10 | float | Discount as a price. |
| 11 | float | Minimum price of the discount. |
| 12 | float | Maximum price of the discount. |
| 13 | float | Minimum price of the journey. |
| 14 | float | Rounding price. |
| 15 | int | Rounding flags. |
| 16 | float | Distance from. |
| 17 | float | Distance to. |
| 18 | int | Distance flags. |
| 19 | int | Number. |
| 20 | int | Flags. |

### #TIT

Feeder line linked to a fare. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the linked fare. |

### #TIM

Feeder line linked to a discount. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the linked discount link. |
| 1 | text | Name of the linked discount line. |

### #TIL

Feeder line. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of the feeder line. |
| 1 | int | ID of the line within a branch. The root line has ID `0`. |
| 2 | int | ID of the parent line within the branch. `-1` if it has no parent. |
| 3 | text | Description of the feeder line. |
| 4 | text | Valid from date. |
| 5 | text | Valid to date. |
| 6 | text | Valid from time. |
| 7 | text | Valid to time. |
| 8 | text | Day code it is valid on. |
| 9 | float | Surcharge in percent. |
| 10 | float | Surcharge as a price. |
| 11 | int | Flags. |

### #TLT

Feeder line trip. Links a feeder line to a trip in a timetable; refers to the feeder line on the line before it in the file. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Route ID. `-1` if none. |
| 1 | text | Route number. |
| 2 | text | Name of the route pattern. |
| 3 | text | Name of the period. |
| 4 | int | Return: flag (`0`/`1`), `1` = a return table. |
| 5 | int | X position of the trip. |

### #OVM

Transfer discount. Deprecated.

| Field | Type | Description |
|---|---|---|
| 0 | text | Name of company 1. |
| 1 | text | Name of company 2. |
| 2 | text | Name of the linked discount, if any. |
| 3 | text | Name of the linked discount line, if any. |
| 4 | text | Name of the linked fare link, if any. |
| 5 | text | Valid from date. |
| 6 | text | Valid to date. |
| 7 | text | Valid from time. |
| 8 | text | Valid to time. |
| 9 | text | Day code it is valid on. |
| 10 | int | Interval. |
| 11 | float | Price. |
| 12 | int | Flags. |

## Day codes

A day code (`#TUR` field 1, and the fare records) says on which days something runs. Weekdays are numbered `1` = Monday to `7` = Sunday.

| Code | Example | Meaning |
|---|---|---|
| `D` | `D` | Every day. |
| Digits | `135` | The listed weekdays (here Monday, Wednesday and Friday), 1 to 4 different digits. |
| `DX` + digits | `DX67` | Every day except the listed weekdays (here Saturday and Sunday), 1 to 3 different digits. |
| `H` | `H` | Public holidays only. |
| `DX` (+ digits) + `H` | `DXH`, `DX67H` | Every day (except the listed weekdays), but not on public holidays. |
| `S` | `S` | School days. |

A code with more than three weekdays left out is written the other way round: `567` (Friday to Sunday), not `DX1234`.

Nepos accepts `D`, `H`, the digit forms and the `DX` forms above, in capital letters, and nothing else: a trip with another day code (`S`, `DX1234`) makes the file read-only. An empty day code is accepted, for a column not yet filled in. Public holidays are the Norwegian ones, calculated (the fixed dates and those that follow Easter); on a holiday a trip with `D`, digits or `DX` runs as on the weekday it falls on, unless the code has `H` (`DXH` and `DX…H` leave holidays out, `H` runs on holidays only).

A trip's operating days are its period's days (the days of the period's calendars) filtered by its day code. A trip after midnight belongs to the operating day it starts on. A trip's own dates (`#UNT` on the trip) are applied after that: the days it adds (whatever the day code says) are added, and the days it removes are taken away; removing wins. A `#UNT` on a single cell splits the trip into a variant for the days it applies to.

NeTEx: each trip is a `ServiceJourney` without day types, plus one `DatedServiceJourney` per operating day (`ServiceJourneyRef` and `OperatingDayRef`), with IDs derived as UUID v5. The shared file's `ServiceCalendarFrame` holds only `OperatingDay`s (`<codespace>:OperatingDay:YYYY-MM-DD`); no `DayType`, `DayTypeAssignment` or `OperatingPeriod` is written. A trip's cancelled dates (`#INS`) do not change its days: each cancelled day is still written as a `DatedServiceJourney`, now with `<ServiceAlteration>cancellation</ServiceAlteration>`.

## Nepos conventions

**Rule for Nepos additions.** Nepos never reuses or extends an ERN field for another purpose. Where ERN defines a field, Nepos uses it exactly as defined. Information ERN has no field for gets a **new record**, defined in this document together with its NeTEx mapping.

### Reading a file: ok, outdated, damaged

Every line file is checked when a project is opened (and again before an export). The check reads the file the way Nepos would, saves it in memory, and compares the result with the file, record by record. It gives one of three results:

- **ok.** Reading and saving loses nothing.
- **outdated.** The file is valid but written with an older Nepos convention (see *Older conventions that are still read* below). Nepos reads it, and saving rewrites it in the current form.
- **damaged.** Nepos would misread the file or lose data by saving it: an unknown record, a record in the wrong place, a value Nepos cannot hold, or a record it does not keep. The line opens **read-only** until the file is fixed.

The check also gives notes, which change nothing: a sign (`#DSS`) or a destination in another language that Nepos does not keep, a destination whose vias loop, a file with no period.

### What Nepos does not keep

Nepos is not a general ERN reader. A file from another tool, or from the original NRI programs, that has any of these is damaged, and Nepos does not try to convert it:

- Records Nepos does not know: `#AVG`, `#KOR`, `#FRE`, `#KOS`, `#TUT`, `#HKP`, `#DAG`, `#MCT`, `#RIR`, `#PMK`, `#LAY`, `#STL`, and the place, company and fare records. A line that is not a record at all (no `#`) is also damaged.
- A `#RUT` with an extra name, priority or return name, a `#SEK` with a percentage, a fare flag or an offset, a `#PER` with a name or dates, a `#TAB` with headings or a second `#TAB` (return table) in a period.
- A `#TUR` with on-demand or replacement values other than `0`, or column numbers that are not 0, 1, 2 …
- A `#TRL` with kilometres, zone, flags or platform; a `#TRC` with bits other than 0, 1, 8, 10 and 11, with both bits 0 and 1, or an hour counter.
- A `#UNT` with a period mask other than `8192` or `16384`, a day mask, a deviation or a name.
- Text rows other than the trip-number, label and vehicle rows; notes in more than one language on the same trip or cell, or in a language other than Bokmål (the route's note is kept in every language).
- Comment lines (`//`) and a UTF-8 byte order mark. Blank lines are skipped and need no care.
- A second `#RUT`, two notes or two bookings at one position, and anything that a save would write differently from the file for another reason.

Two things are dropped without any warning, because the check does not compare them: the italic and the line-above bits of the `#TRL` typography.

Nepos drops these on purpose, without calling the file damaged: `#VAL` (the currency), `#DSS` and the destinations in other languages (noted by the check), `#DSJ` (written by 2.4 test builds), a sixth field of `#NTV` (an emoji, written by 2.6.4 test builds) and the personal data in `#LEV`.

### Older conventions that are still read

These are Nepos's own older conventions. A file that has one is *outdated*: Nepos reads it, and saving writes the current form.

| Older convention | Now |
|---|---|
| `#MOD` | `#TRM` |
| `#BRA` | `#MRK` |
| `#CUR` (Nepos 1.x) | `#VAL`, which Nepos does not write |
| `#KOM`, `#KON`, `#KOE`, `#KOT` for the route's note | `#FOT` at `-1;-1` |
| `#TRL` with `34` in field 3 (typography in field 4, price in field 5) | the ERN 2.0 layout of `#TRL` |
| `#TRC` mask bit 3 as request stop | bit 8 |
| `#LEV` with a name and an e-mail address | `#LEV` with two fields |
| `#TUR` with a seventh field (vehicle) | the vehicle row of `#TTL` |
| the language `0` in `#FOT` | empty (Bokmål) |

### What an older Nepos does with a newer file

Every Nepos 2 has this check, so a newer record or field is never lost without a word: a record the older Nepos does not know is `unsupported-record`, and a new field of a known record (for example `#TRA` fields 8–9 from 2.7) is a value it would lose, so both make the file damaged and read-only. Update Nepos first. There is no version number in the file. Files written by older Nepos versions are read.

### The line flags, changed in place

`#EKS` and `#OFF` are the two flags the line list switches (exported, public). Nepos changes them in the saved text without rewriting the rest of the file; a file without them gets them after `#RUT`, `#TRM` and `#MRK`.

## Origin of the records

Three layers make up this format. The original is the last NRI definition, version 1.8 (2013); the others were added for Nepos.

**ERN 1.8, the original.** Every record in this document that is not named below, with the fields it had in 1.8: `#RUT`, `#AVG`, `#SEK`, `#TRA`, `#KOR`, `#PER`, `#FRE`, `#KOS`, `#KOM`, `#KON`, `#KOE`, `#KOT`, `#TAB`, `#TUR`, `#TUT`, `#HKP`, `#TRL`, `#TTL`, `#TRC`, `#TTC`, `#FOT`, `#UNT`, `#DAG`, `#MCT`, `#RIR`, `#PMK`, `#LAY`, `#STL`, the place records (`#FYL`, `#KOM` as municipality, `#REG`, `#STE`, `#PST`, `#HPL`, `#PAR`, `#STP`, `#GAN`, `#ALI`), `#SEL` (fields 0–17) and the fare records (`#TXR` to `#OVM`, and the record called `#MOD` there, a discount). The 1.8 definition of a route has no delivery record, no Transmodel mode and no calendars: its dates are in `#PER` and its day codes in `#TUR`.

**ERN 1.9, added by Nepos 1.x.** `#LEV`; field 6 of `#TUR` (a vehicle reference, dropped again in 2.0); bits 10 (guaranteed interchange) and 11 (stay-seated interchange) of the `#TRC` mask.

**ERN 2.0, added by Nepos 2.** The records `#TRM`, `#MRK`, `#EKS`, `#OFF`, `#NTV`, `#VAL` (Nepos 1.x: `#CUR`), `#DSS`, `#DST`, `#DSK`, `#UID`, `#TAK`, `#KAL`, `#INT`, `#MVT`, `#KNP`, `#KNL`, `#BOD`, `#BOF`, `#INS` and `#LND`. New fields: fields 1–9 of `#TRA`, fields 18–22 of `#SEL`, the flags (field 5, which 1.8 left unused) of `#TTL` with the values of the label and vehicle rows, the language field of `#KOM`, `#TUT`, `#TTL`, `#TTC` and `#ALI`, and the flags `256` and `512` of `#TTC`. New meaning of old fields: the name in field 0 of `#TRA` (1.8: the local route number), the private code and the route number of `#RUT` as text, organisation IDs in `#SEK` as text, stop IDs in `#TRL` as NSR Quay IDs, languages in `#FOT` and `#KOS` as ISO codes instead of `0` and `1`, a note on the whole table (`#FOT` at `-1;-1`), and the period of `#PER` given by `#KAL`. Deprecated in 2.0: the records and fields marked so in this document.

Nepos 2 itself reads and writes only the records `#LEV` to `#OFF`, `#SEK`, `#NTV`, `#DST`, `#DSK`, `#TRA` to `#TAB`, `#TUR`, `#UID`, `#INT`, `#TRL`, `#TRC`, `#TTL`, `#TTC`, `#FOT`, `#INS`, `#UNT`, `#BOD`, `#BOF`, `#MVT`, `#KNP`, `#KNL`, reads and drops `#VAL` and `#DSS`, and reads the old names `#MOD`, `#BRA`, `#CUR`, `#KON`, `#KOE`, `#KOT` and `#KOM` for the route's note. A file with any other record (`#AVG`, `#KOR`, `#FRE`, `#KOS`, `#TUT`, `#HKP`, `#DAG`, `#MCT`, `#RIR`, `#PMK`, `#LAY`, `#STL`, and the place, company and fare records) is opened read-only: Nepos would drop the record when it saves. See *Nepos conventions*.

## Examples

### An original ERN 1.8 file

This is the ERN 1.8 format, with invented names. Nepos 2 does not open a file like this for editing: it is read-only (damaged), because the period has a name and dates, the table has headings, and the rows have kilometres and flags.

```
#RUT;1001;45-100;Alpha Airport - Gamma;;1;0
#SEK;201;Example county;1;1;100;-1
#TRA;100
#PER;Periode 1;20120622;20121104;0;0;20120905
#TAB;0;Km;Sone;Kr
#TUR;0;DX67;0;0;0
#TUR;1;DX67;0;0;0
...
#TRL;0;5001;Alpha Airport;2;0.00;-1;-1;34;-1
#TRC;0;0705;0;0;0;0;0
#TRC;1;0950;0;0;0;0;0
...
#TRL;1;5002;Beta terminal;0;2.00;-1;-1;34;-1   ← arrival
#TRL;2;5002;Beta terminal;0;2.00;-1;-1;34;-1   ← departure (dwell)
...
#TAB;1;Km;Sone;Kr    ← return table follows
```

### A file as Nepos writes it

Every record here is as Nepos writes it (checked against the parser: it reads this as ok and writes it back unchanged).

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

## Record names

ERN itself stands for *Elektronisk Rutebok for Norge* (Electronic Timetable Book for Norway).

What the record codes stand for, in alphabetical order. Most are Norwegian; a (?) marks an origin that is not certain.

| Record | Stands for | Meaning |
|---|---|---|
| `#ALI` | alias | Alias |
| `#AVG` | avgang | Departure–arrival |
| `#BOD` | bookingdata | Booking data |
| `#BOF` | bookingfotnote | Booking note |
| `#DAG` | dag | Days |
| `#DSK` | destinasjonskobling | Destination link |
| `#DSS` | destinasjonsskilt | Destination sign |
| `#DST` | destinasjon | Destination |
| `#EKS` | eksport | Export |
| `#FOT` | fotnote | Footnote |
| `#FRE` | frekvens | Frequency time |
| `#FYL` | fylke | County |
| `#GAN` | gangavstand | Walking distance |
| `#HKP` | handikap | Accessibility |
| `#HPL` | holdeplass | Stop |
| `#INS` | innstilt | Cancelled |
| `#INT` | intervall | Interval (virtual-interval block) |
| `#KAL` | kalender | Calendar |
| `#KNL` | knutepunktlenke | A trip waiting at a hub, and its approved feeder |
| `#KNP` | knutepunkt | A hub: our trips wait here for feeders from other lines |
| `#KOE` | kommentar, engelsk | Comment in English |
| `#KOM` | kommentar | Comment (route information) |
| `#KOM` | kommune | Municipality (place information) |
| `#KON` | kommentar, nynorsk | Comment in Nynorsk |
| `#KOR` | korrespondanse | Connection |
| `#KOS` | kommentar, spesiell | Special comment |
| `#KOT` | kommentar, tysk | Comment in German |
| `#LAY` | layout | Layout |
| `#LEV` | levering | Delivery |
| `#LND` | land | Country |
| `#MCT` | minimum connection time | Minimum connection time |
| `#MOD` | moderasjon | Discount |
| `#MOF` | moderasjon, fylke | Discount link to a county |
| `#MOK` | moderasjon, kommune | Discount link to a municipality |
| `#MOL` | moderasjon, linje | Discount line |
| `#MOR` | moderasjon, rute | Discount link to a route |
| `#MOS` | moderasjon, selskap | Discount link to a company |
| `#MRK` | merkevare | Brand |
| `#MVT` | maks ventetid | Maximum wait time of a guaranteed interchange |
| `#NTV` | nettverk (?) | Network |
| `#OFF` | offentlig | Public |
| `#OVM` | overgangsmoderasjon | Transfer discount |
| `#PAR` | parkering | Park and ride |
| `#PER` | periode | Period |
| `#PMK` | PageMaker | Publication |
| `#PST` | poststed | Postcode |
| `#REG` | region | Region |
| `#RIR` | rute i rute | Route in route |
| `#RUT` | rute | Route |
| `#SEK` | selskapskobling (?) | Company on the route: links a company to the route |
| `#SEL` | selskap | Company |
| `#STE` | sted | Place |
| `#STL` | stil | Style |
| `#STP` | stoppunkt | Stop point |
| `#TAB` | tabell | Table |
| `#TAK` | takst | Fare product |
| `#TCF` | takstkobling, fylke (?) | Fare link to a county |
| `#TCK` | takstkobling, kommune (?) | Fare link to a municipality |
| `#TCR` | takstkobling, rute (?) | Fare link to a route |
| `#TCS` | takstkobling, selskap (?) | Fare link to a company |
| `#TDC` | takst, diverse, celle (?) | Other fare price |
| `#TEC` | takst, enkelt, celle (?) | Single fare price |
| `#TIL` | tilbringer, linje (?) | Feeder line |
| `#TIM` | tilbringer, moderasjon (?) | Feeder line linked to a discount |
| `#TIT` | tilbringer, takst (?) | Feeder line linked to a fare |
| `#TLT` | tilbringerlinje, tur (?) | Feeder line trip |
| `#TRA` | trasé | Route pattern |
| `#TRC` | turcelle | Time cell |
| `#TRL` | turlinje | Trip row |
| `#TRM` | transportmodus | Transport mode |
| `#TRR` | takstregulativ, rute (?) | Route membership of a fare |
| `#TRS` | takstregulativ, celle (?) | Fare scale cell |
| `#TRT` | takstregulativ, topp (?) | Fare scale head |
| `#TTC` | tekstcelle (?) | Text cell: a cell of free text |
| `#TTL` | tekstlinje | Text row: a row of free text instead of a stop |
| `#TUR` | tur | Trip |
| `#TUT` | tur-tekst | Text column: a trip column turned into free text |
| `#TXD` | takst, diverse | Other fare |
| `#TXE` | takst, enkelt | Single fare |
| `#TXR` | takst, regulativ (?) | Fare scale |
| `#UID` | unique ID | Stable ID |
| `#UNT` | unntak | Exception |
| `#VAL` | valuta | Currency |

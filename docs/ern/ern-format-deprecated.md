# ERN deprecated records

This is the archive for the parts of the ERN format that are deprecated and that Nepos does not read or write. They are kept here in full, so that a file from the original NRI programs, or an old description, can still be looked up. The format itself, and everything Nepos uses, is in [ern-format.md](ern-format.md).

A record is deprecated when its information has moved to another place in the format, or when it only made sense for a use that no longer exists. Files that use these records are still valid ERN, but Nepos opens a file that has one read-only. A deprecated *field* of a record that is still in use stays in [ern-format.md](ern-format.md), because the record's field table has to be complete.

## Route information

### #AVG

Departure–arrival record. Departure and arrival times at stops; one per stop. Deprecated: times are kept in the tables (`#TRC`).

| Field | Type | Description |
|---|---|---|
| 0 | text | Stop ID. `-1` if none. |
| 1 | text | Name of the stop. |
| 2 | int | Departure time in minutes. |
| 3 | int | Arrival time in minutes. |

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

### #HKP

Accessibility record. Accessibility of the trip above it; one per feature, after the trip. Deprecated: accessibility belongs to the vehicle, not the route.

| Field | Type | Description |
|---|---|---|
| 0 | int | Internal accessibility ID. `-1` if none. |
| 1 | int | Kind: `0` = universal design, `1` = step-free access, `2` = tactile markings, `3` = next-stop announcements, `4` = information display, `5` = wheelchair access, `6` = door width. |
| 2 | int | Door width category, only for kind `6`: less than 70 cm, less than 80 cm, less than 90 cm. |

Down the table, each row is either a trip row (`#TRL`) or a text row (`#TTL`), described next.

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

## Place information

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

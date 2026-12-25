# Changelog

Newest first. Version rule: fixes and tweaks x.x.+1, new features x.+1.0, major or breaking changes +1.0.0.

## 2.8.4 — 2026-12-25

**Bug fixes**

A multitude of bugs were fixed in this version: saving, opening, importing, exporting and typing in the timetable are all a bit more robust.

## 2.8.3 — 2026-12-22

**New features**

A rough CO₂ estimate in Analysis: Nepos now estimates the tailpipe emissions of your trips from distance, vehicle, fuel and size, and shows them per fuel and in the text and Excel exports. It is an estimate based on typical consumption figures, not a measurement. Trips without enough information (for example no vehicle) say why they have no figure.

**Improvements**
Routing tool redesigned with a simpler workflow. The routed traces now show directional arrows to make it easier to spot incorrect directions and understand the routing result. Sharp turns have orange and red indicators to make it easier to see potential issues.

Nepos is now able to include existing NeTEx zips in its export. Only to be used in very special cases. Add datasets under Project settings → Incorporate external datasets. Nepos makes sure that there are no ID conflicts, but makes no other changes to the dataset. Any data errors in the added dataset are kept.

Trip numbers on rail lines are now exported as the trip's private code only. TrainNumber is no longer written by the exporter since Entur currently is unable to import it.

**Bug fixes**

Import asks for a missing submode: a line that comes in with a transport mode but no submode, or a submode that doesn't belong to its mode, is now marked "Must be fixed" on Import.

Incorrect text in validation report fixed.

**Your project files**

If you add an external dataset, Nepos keeps its zip in your project folder under data/external and your choices in data/external-datasets.json. Nothing in your existing files changes, and there is nothing you need to do.

## 2.8.2 — 2026-12-16

**Improvements**

The export now follows NeTEx 1.16, the version Entur is moving all producers to.

**Bug fixes**

A new calendar or line no longer disappears from the navigator after you save it.

## 2.8.1 — 2026-12-08

**New features**

More consistent look between different views and more unified visual cues for the various types of data.
Navigation and tools re-organised.

Notably the following tools are now located below the timetable:
* Time shifter
* Virtual intervals
* Destinations

The following views are now found as selectable options to the top-right of the timetable:
* Timetable editor view
* Visual timetable view
* Fares editor
* Routing tool
* Hubs tool

Transport submode is now visible as a text below the transport selector icon.

## 2.8.0 — 2026-12-04

**Layout reorganised**

In Nepos 2.8 there are significant layout changes. All editing has been consolidated to one page, where the user can navigate between any type of information and edit it. Likewise, all lists have been consolidated to one large list view. Both list and the navigation pane have their items grouped by type.

Additionally, the navigation has been move to the left side of the page, and the map has been moved to the right, which should give a much better workflow.

**Bug fixes**

Strengthened the way Nepos remembers recent projects. The browser is less prone to wipe history.

**Removed**

The tool for Recording stops has been removed since the feature of clicking and shift+clicking stops in the map performs the same task in a more efficient way.

## 2.7.2 — 2026-12-03

**Improvements**

The menu for timetable columns has been revamped. All annotations are now located in the cell above the daycode. Special data lines (Vehicles, Labels and Trip numbers) can now be enabled with the small menu button above the stop places column.

**Bug fixes**

Minor bugfix related to editing stops.

## 2.7.1 — 2026-11-18

**New features**

Set up fares: the new Fares tab holds your rider categories (adult, child, senior …) and fare products. Give a product a price for each stop pair, or choose Zones, pick the fare zones set a price per number of zones. Apply a product to a table set in Edit timetable, where the fares view shows the prices (a zone product shows the zones).

Export fares to NeTEx: tick "Include fares" on the Export page and the delivery gets a fares file with your products, prices and discount categories. It is off by default, and the normal export is unchanged without it.

Cancel a trip on chosen dates: in the Dates dialog of a trip, the new × Cancelled mode marks days the trip is planned not to run. Cancelled days are shown struck out in the calendar and counted in the note on the trip's 📅 mark, and they are copied with the trip's note and dates. In the export the trip is still published, with those days marked as cancelled (ServiceAlteration), so travellers can see the cancellation. A warning in the export check tells you if you cancel a day the trip doesn't run.

**Bug fixes**

Saving in a folder synced by iCloud (Mac) no longer fails when the sync holds a file for a moment. Nepos waits and tries once more, and if saving still fails the message now hints that the project folder is synced.

**Your project files**

Fares are stored in the project as before. A fares file from the earlier version opens as it is, and zone products add a few new fields to it. Trips with cancelled dates add a new line to the line file, so a line file saved with cancelled dates is reported as damaged by older versions of Nepos. Nothing to do if everyone on the project updates.

## 2.7.0 — 2026-11-13

**New features**

- **Import existing timetables from NeTEx:** the new **Import** tab reads a NeTEx zip, lists the lines it finds and lets you pick the ones you want. You arrange its table sets and trip patterns and choose how to optimise the table. Calendars can be left out, mapped to your saved calendars, or taken from the dataset's dates. Operators and authorities are matched against your Resources. The import is not a perfect transfer of information. After importing, some work must be done to turn them into Nepos style data.
- **Vehicles and trains:** in Resources, a vehicle can now hold more data (seats, standing places, wheelchair places, boarding height, toilet, bistro, EuroClass for road vehicles and more) or point to an external register (National Vehicle Registry). Rail, metro and tram vehicles can be marked as trains with their own elements (car number, passengers, orientation), and **+ New compound train** joins several trains into one. Vehicles or Trains can be used on trips that match their modes.
- **Fares:** the new experimental **Fares** tab lets you create fare products with calendars, coverage, purchase timing, currency and rider categories. A price matrix per table set between every pair of stops lets you create stop to stop prices. The **Fares** editor can be reached from its own tab, or directly from the timetable that uses it. If Fares are applied a new **Kr** column when you edit your timetable. Fares can be saved in the project but export to NeTEx comes in a later version.
- **Own submode and operator per table set:** in a table set's Edit dialog you can give it its own submode (for example a school bus) and its own operator. The export writes them on the trips of that table set.

**Improvements**

- Alt+number follows the tabs that are shown, so the numbers stay in order whatever is shown.
- Routing shows only the distance where a leg has no driving time, instead of «0 min».
- The mode menu and the organisation picker now open on top of the dialog they are used from.
- The export check has new errors and warnings for table sets with a wrong submode or operator, for empty trains and compound trains, and for vehicles without a reference.
- Large numbers of lines are now handled faster, but Nepos may not function optimally if the dataset exceeds 500-1000 lines.

**Your project files**

- Fare products are saved in a new file, `data/fares.json`. A table set with fares gets a new `#TAK` line in its line file. Vehicles gain optional fields, and a table set can carry two new fields on its `#TRA` record for its own submode and operator. Existing projects open as before and you need not do anything.
- Older Nepos versions report a line file that uses `#TAK` as damaged and open it read-only, and the same goes for a line file that uses the new submode and operator fields. Update every copy of Nepos that opens the project.

## 2.6.4 — 2026-11-07

**New features**

- **Networks (backlog 132), your own:** on the Lines list, Tools → *New network…* makes a Network (name, short code, Authority, colour) and puts it on the selected lines. It shows as a chip in the Authority column; *Network…* in the same tools puts an existing one on the selected lines (or takes them back to the Authority's own Network). A line is in one Network, and a Network belongs to one Authority. Click a chip, in the list or under the mode icon in the line editor, to edit or delete the Network.
- **Authority changes:** when a line gets another Authority than its Network, Nepos says so and the export is blocked until the Network or Authority is fixed. *Replace Authority* on the list asks «Move the Network too?».
- **Export:** each custom Network is written with its Authority; the line points to it. Two Networks with the same short code give a warning.
- A Network no line uses is forgotten when the page is reloaded.
- **One note box (backlog 119):** the line above the note list is gone; the box under the grid is now one list. Each row is a letter with its note and dates; the row of the selected time is marked. a, p and x are rows in the same list (when the table uses them), and the other things the selected time says (the trip's note, day offset, maximum wait, booking) sit below, wrapping to a second row when there are many.
- **Click to edit:** click a letter's note to edit it, or its dates to change them. The change goes on every selected time, also those that did not have the note; with no time selected it goes on the times that carry the letter. The day offset, wait and booking rows open their own editors.
- **Trip numbers (backlog 83), template per table set:** in the table set's Edit dialog you can set a prefix, how many digits you type, how many digits Nepos adds for the trips of a timeband block, even-only or odd-only numbers, and whether trip numbers must be unique in the table set or in the line. Type `7` with the template `B` + 3 digits and the trip is `B007`.
- **Block trips get numbers:** with block digits, a timeband block numbers its trips from the real trip (2000, then 2001, 2002 …; even/odd step by two). The trip-number row shows them and the export writes them.
- **Trip-number typing:** with a template the trip-number row takes digits only, adds the prefix by itself, pads to the digit count and refuses numbers that are too large or zero.
- **Trip-number checks:** a duplicate is an error (blocks the export) when «unique in table set / line» is on; a number that does not fit the template, the wrong even/odd and a block that outgrows its range are warnings. New table sets have «unique in table set» on.
- **Rail trip numbers also in PrivateCode:** a train number is still written as a TrainNumber, and now the same value is also written as the ServiceJourney's PrivateCode, like for other modes.
- **Faster typing in wide timetables (backlog 66):** typing a time, moving with the arrow keys and clicking a time no longer redraw the whole table: only the cells that change are drawn again. In a table of 19 columns × 44 stops a typed time (4 digits + Enter) now takes about 0.1 s instead of about 1 s, and in 150 columns × 60 stops about 0.4 s instead of about 6 s. Pasting, inserting and deleting still redraw the table.

**Bug fixes**

- **Trip-number dialog:** the text in the table set's Edit dialog is no longer greyed.

**Your project files**

- A line with a custom Network gets a new `#NTV` line in its file. Older Nepos versions will report a line file with `#NTV` as unreadable, so update every copy of Nepos that opens the project. Nothing else changes; you need not do anything.
- New optional fields on the table set's `#TRA` record in the line file (ERN standard updated); files without them behave as before.

## 2.6.3 — 2026-11-06

**Fixes and tweaks**

- **Norwegian wording of the footer for heavy lines (backlog 120):** the note now says «kontrolleres når du er ferdig med å skrive» (checked when you are done typing) instead of «når du stopper å skrive».
- **Vehicles in the export (backlog 121):** a trip's vehicle is now exported with its national vehicle register id (the ServiceJourney gets a VehicleTypeRef), so Antu can check it.
- **Help menu (backlog 130):** Delivery to Entur now sits above Version history.

## 2.6.2 — 2026-11-04

**New features**

- **Paste like Excel (backlog 102):** copy one time and paste it onto many selected cells, and all of them get it. Copy
  a block and select a bigger area that is a whole multiple of it (two rows copied, four selected) and the block is
  repeated over the area; otherwise it is pasted once from the top-left cell. A block pasted once that hangs over the
  edge adds the columns and rows it needs, also for a copy made inside Nepos (it was cut off before); a selected area
  never grows the table, and more than 50 new columns or rows still asks first. After pasting, the pasted area is
  selected. The **day-code row** works the same way, and now also takes day codes from Excel (a row or a column of codes,
  tidied as typed ones are); anything that is not a day code pastes nothing. A block's generated columns are never
  written to. Times and day codes are not pasted together (later).
- **All note letters under the timetable:** the note box under the grid now also lists every note letter of the table
  (b, c, d …, in letter order), each with its note text and a summary of its dates. The letter of the selected time is
  marked. The list follows your edits and scrolls inside the box when it is long. The grid and the box show the same
  letters, ready for a printout later. Typing is unchanged: only **a** and **p** are typed with a time.

**Faster with many departures**

- **Big lines no longer slow Nepos down (backlog 96):** a line with a block every minute (1 322 trips, a million
  departures over two years) took seconds for every redraw, edit and page change; now a redraw takes about 50 ms and the
  Lines page 0.1 s instead of 5 s. A trip's days are worked out once per day code instead of once per trip, the open line
  is checked once per change instead of two or three times per redraw, and a block's trips are made about twice as fast.
  From 20 000 passing times (trips × stops) the open line is checked when you pause typing; from 150 000 the footer says
  **Heavy line** with its size, and its tooltip says what makes a line heavy. The user guide has a new section, "Big
  lines" ("Store linjer").

## 2.6.1 — 2026-11-04

**New features**

- **Browsers that cannot open folders:** in Firefox, Safari or a phone browser, Nepos used to show one grey line and
  an error from **Project → Open project…**. Now the start screen (the **Edit timetable** tab) says calmly that Nepos
  needs Chrome or Edge on a desktop computer (Windows, Mac or Linux), that other Chromium browsers may work, and that
  phones and tablets are not supported. **New project…** and **Open project…** are greyed out there. Nepos asks the
  browser what it can do, not what it is called, so a browser that gets folder access later just works.
- **Tabs wait for a project:** with no project open, every tab except **Edit timetable** (with its start screen) is
  locked, and so are Alt+1…7. They unlock when a project opens, and **Project → Close project** returns to the start screen.
- **Vehicles and modes:** a vehicle may run any line of its mode group: bus, coach and taxi go together, and so do
  water and the old ferry. One way, a snowAndIce vehicle (a snowcoach) may run any road line (bus, coach, taxi), but
  a road vehicle may not run a snowAndIce line. Every other mode must match exactly. This goes for the vehicle picker in the timetable and for the
  export check's "another transport mode than the line" error.
- **Stops and modes:** a snowAndIce line may use road stops (bus, coach); a bus or coach line still may not use
  snowAndIce stops.

- **Backups of more than the lines:** saving calendars, organisations, brandings, labels or vehicles now keeps the
  previous version of that file in `data/backups/` (`calendars.<time>.json`, `orgs.…`, `brandings.…`, `labels.…`,
  `vehicles.…`), the 10 newest of each, as for the lines. Before, a calendar you had broken could only be restored from
  your own copy of the folder. Nothing is backed up when a file is saved unchanged. To get a version back, close Nepos
  and copy the file back into `data/` under its original name.

- **Routing knows the vehicle's size:** a vehicle's height, width, length and weight (new on **Resources**: **Weight (t)**,
  the permitted total weight) now steer **Routing**: a road whose OpenStreetMap limit the vehicle is over is never
  used. Height, width and length are hard limits; up to 5 % over a weight limit is a warning. The same stops run by
  vehicles of different sizes are routed separately, one thumbnail each, with the vehicles beside it. Trips without a
  vehicle, or with a vehicle without sizes, route as before.
- **Why a route goes round:** where the limits send a route round, **Routing** draws the route it would have taken in
  red and says why, e.g. "TB (4.0 m) is taller than the 3.7 m clearance on Matrandvegen – +1.4 km, +2 min", with a
  link to the road in OpenStreetMap, so a wrong tag can be checked and fixed there. A stop the vehicle cannot reach
  says "No route for this vehicle".
- **Export check:** a trip whose vehicle is over a limit on its route is an error; less than 0.5 m to spare, or a
  weight close to the limit, is a warning. Routes to reconfirm after a vehicle change, or not yet checked against the
  vehicle sizes, are one warning per line. Where Nepos can tell that a changed vehicle still gets the same route, it
  does not ask.
- **U-turns:** a vehicle may now turn at a stop, a waypoint or a junction on a small road (residential, unclassified,
  service, at most 50 km/h), at a cost that grows with its length: a minibus turns at its stop where a 12 m bus drives
  on to turn. On larger and faster roads U-turns stay out. **Routing** marks each U-turn on the map.
- **Newer map data:** a monthly map build no longer turns every route orange. When **Routing** opens, Nepos checks the
  saved routes against the new limits by itself and only marks a route when a limit matters for its vehicle.
- **Two journey patterns** in the export where two vehicle groups with the same stops take different roads (Antu notes
  this as information only).

**Your project files**

- **Routes (`data/links/`):** saved routes get their lowest limits along the road, the U-turn length they were routed
  with and, for a vehicle group's own route, a key of its own. Routes saved before keep working; their limits are
  filled in the first time **Routing** opens on the line. Nothing to do.
- **Vehicles:** a vehicle gets an optional weight. Nothing to do. (Nepos 2.6.0 drops the weight if it saves the
  vehicle list.)
- **Vehicles:** a vehicle saved with the old mode "ferry" becomes "water" the next time the vehicle list is saved.
  Nothing to do.

## 2.6.0 — 2026-11-01

**New features**

- **Routing:** **Routing** (Alt+L, bus lines) is a view of its own in place of the timetable: the line's journey
  patterns as small pictures framed red (not routed), orange (to check: a stop moved in NSR, newer map data, another
  stop on a row) or green; the selected pattern's stops beside a large map with the stops' names; and an info pane
  for the table set, the pattern and the selected leg. The stop list shows every row of the table, each stop numbered
  as on the map and a passed one with **|**; each picture counts the pattern's trips; a legend explains the colours. Nothing routes and no saved distance changes without you:
  **Route** makes a proposal, drawn over the old route with the change in km and minutes; add or drag waypoints on a
  leg; **Accept** saves it in `data/links/<line>.json`, and **Keep** marks an orange pattern checked without changing a
  metre. At the bottom right, **Discard** drops the proposal, **Apply** accepts it, saves and closes, and **Close** leaves.
  The info pane shows the map data being fetched in a new area. An **Automatic routing** setting (View menu) adds **Update all**. The map data
  comes from Nepos's own road tiles (nepos-tiles, rebuilt monthly) and is kept in the project's `cache/`, so routing
  works offline where it has run before. A link no trip uses any more is not exported but kept until you remove it
  (**Remove unused**), so fixing a typo in the timetable brings the same route back.
- **Speed strip:** on a bus line a routed leg is measured along the road (the status bar says "by road" or
  "straight line"); the colours still follow the straight line, as the speed limits and the export check do.
- **Map:** on a bus line the selected trip's legs have Routing's colours: along the routed road, orange where a stop has
  moved, red dashed where there is no route, and a stop on a leg without a route is a red dot. While you pick a stop,
  a note says how close to zoom before stops (and then their platforms) show.
- **Overview:** the network follows the routed roads, and shows only the main stops (bold in a timetable), as small dots.
- **Stops and modes:** every road vehicle (bus, coach, taxi) may use the road stops, and a car ferry any ferry or boat
  quay (and the other way round); other modes use their own stops.
- **Export:** each pattern whose legs are all routed gets its ServiceLinks (per line); legs not routed or out of date
  (a stop moved more than 5 m) are a warning in the check, never an error. The old routing (off since 2.3) is removed.
- **Manage lines:** a Routing column shows how many of each bus line's journey patterns are routed, and how many to check.
- **Tabs:** **Tasks** (Alt+1) is a tab of its own, the first one and where a project opens: what needs you today, as
  Overview's to-do part was. The other tabs move one up (Edit timetable Alt+2 … Export Alt+6), and Overview is now
  **Analysis** (Alt+7) with two sub-tabs, **Statistics** and **Network map**.
- **Analysis → Statistics:** the plan's numbers as a receipt, for
  the whole project, an authority or an operator (a tree on the left). Scope per mode (lines, trips, departures,
  stops), the routed network per routing group, production planned / done / remaining with average speed, per fuel
  (km, hours, seat-km), accessibility (low floor by km, booking by departures, each its own bar), per day type, vehicles on the road at once (per 15 minutes) and
  production through the period. km counts only where every stretch is routed; missing data is a grey "Unknown" row in
  the sum, never a warning. Pick a period, or everything planned. **Download as Excel** saves
  `analyse/<time> <name>.xlsx` in the project; **Copy as plain text** puts the figures on the clipboard.
- **Analysis → Network map:** the network for the level picked on Statistics, with the trips moving on it at a date and time (a jog and a slider in 10-second steps, ▶ at a
  plan-minute per 0.6 s, ×5 or ×20 faster): a dot per trip gliding along the road, a ring while it waits. Switch back to Statistics at any time; there is
  nothing to close.
- **Routing for every mode:** rail, tram, metro, boats and ferries, cableways, funiculars and lifts are routed along
  OpenStreetMap like buses (air is not): each network is its own map data set from nepos-tiles, cached in
  `cache/routing/<set>/`. Trains, trams and cableways never turn sharply at a switch; a ferry quay may lie further from
  the route (up to 500 m, flagged past 170 m). Routing, the Routing column in Manage lines, the map, the speed strip, Analysis's km
  and the export's ServiceLinks treat these lines as they treat bus lines. The routing address in the settings is now
  the nepos-tiles root (an old `…/road/` address still works).
- **Table sets:** a new table set you do not name is called Tab1, Tab2 … (the first number not taken), not "Unnamed"; type over it as before.

**Bug fixes**

- **Routing a boat out and back** (A–B–A on the same quays): the boat had to leave a quay the way it came in, as a
  bus must, and went far round to turn. A boat now turns at the quay.
- **Routing a new area:** after the map data was downloaded, Nepos wrote every tile into the project's `cache/`
  and read it back before routing began, which took minutes in a OneDrive folder. It now routes from the downloaded
  data at once and fills the cache in the background; the info pane says "Routing…" once the download is done.
  Each Route fetches only the map data its own pattern needs (a short branch fetched the whole line's), and map data
  fetched once is kept while the page is open.
- **Record stops:** the map was dimmed and locked like the rest of the page while the tool was on; it stays usable now.

## 2.5.1 — 2026-10-30

**Bug fixes**

- **The trip-number row's caption** lines up with Label and Vehicle above it.
- **Booking deadlines that contradict each other are caught:** "at most before" must be longer than "at least before"; the
  form marks both and holds Apply, and the export check reports it.

## 2.5.0 — 2026-10-30

**New features**

- **Copy several stops or day codes:** with several stops selected, Ctrl+C copies all their Quay IDs as a list (a
  waiting stop once); pasting the list fills the rows down and adds rows as needed. With several columns selected in the
  day-code row, Ctrl+C copies their day codes, and Ctrl+V puts them in order from the selected column, adding columns as
  needed.
- **A stop's name is never free text:** Enter or F2 on a stop opens the stop search with its name (selected, so typing
  replaces it), instead of editing the name. The map stays open.
- **Modes from the Nordic profile only:** the mode menu (and the vehicles' modes) offer only what Entur's Nordic NeTEx
  profile allows — no lift, trolley bus, miniBus and the like. A line already set to something outside it still shows
  its setting.
- **Street View** beside NSR on the stop card, at the stop's position.
- **Linjer:** the Gyldig column is gone (the timeline under each row shows it), and the mode's icon sits before the
  line code instead of in a column of its own.
- **The map follows the stop column, or stays pinned:** unpinned, the map opens when the cursor is in the stop column
  and hides when it leaves. The pin in the map's header keeps it open; **Alt+M** opens and pins it, Alt+M again unpins
  and hides it; ✕ closes and unpins. A click or Shift+click on the map no longer moves the map back to the first stop
  place.
- **Stop picking 2:** typing a stop name in a stop cell opens a small **search window at the cell** (the map pane no
  longer takes the keyboard). The hits are a tree — each stop place with its platforms (platform and private code)
  under it — and only a platform is ever picked, so it can't be forgotten: arrows, Enter, and the cell flashes. On the
  map, **a click on a platform puts it on the selected stop row** at once; **Shift+click** adds a row below;
  right-click also has Add above (Alt+Shift switches keyboard layout on Windows). The platform marked in the window —
  with the arrows or the mouse — is marked on the map; a platform without codes has a dot. Platforms are **pins** (the tip is the place) and show one zoom
  step further out. **Registrer stopp** moved to Spesialverktøy (Alt+R), where a greyed **Optimalisering** shows where
  later tools will go. The stop card shows NSR's facts as symbols with a short word.
- **The speed strip reads better:** the dashed limit line is gone (the colour warns); a line marks **the trip's own
  average** (`⌀ 42 km/h`), so a section faster or slower than the rest stands out. Each arc has a faint **band for
  the speeds the minutes allow** — seconds are never typed, so a trip's first departure and a departure after a wait
  count from :00 and every other time can be anywhere in its minute; short sections get wide bands. Hovering an arc
  shows **just its km/h**; the status bar gives from–to, distance, minutes and the range. No tooltips on the arcs.
- **Switches on Linjer:** **Offentlig** and **Eksporteres** are switches on every row, saved at once (export settings,
  not edits of the line: only those two records of the file change, and no backup is made). Unsaved timetable edits
  stay unsaved and carry the new value. On a selected row, a switch sets every selected line. The dropdowns in
  Verktøy and the "Utkast" / "Lukket rute" tags are gone; a line not exported is still hatched.
- **Save / discard under the lists:** Linjer, Kalendere and Ressurser have a bar with **Save all in list** and
  **Discard changes in list**, for that list's own unsaved changes only.
- **Map layers:** a switch at the top right of the map: **Map** (OpenFreeMap, as before), **OpenStreetMap** (the
  standard map, darkened in dark mode) or **Aerial** (Esri imagery). Remembered in your personal settings; hidden when
  the project settings name a map style of their own.
- **Day offsets without +1 text:** a time on a later day than the day code is marked with a pale green band at the
  cell's right edge, 5 px wider for each day (+1 … +6); the note letters stay readable on it. The bar under the timetable
  says "2 days after the day code". **Time cells are narrower** (56 px, from 68), so more of a table fits on screen.
- **Interchanges as a chain:** a thin dashed line joins the source time to its target, from the empty space after the
  source's time to the space before the target's; the target is marked inside its cell (yellow: guaranteed, teal: stay
  seated).
- **Visual timetable (Marey chart):** **Alt+V** shows the open table as a chart in place of the timetable — the rows down
  the side (spaced by distance or evenly), time along the top, every trip a line through its times. A stop a trip passes
  is a straight dashed line to its next stop, with no marker; runs of trips with the same pattern share a coloured band, so the trips that differ
  stand out; interchanges and how long a trip waits are drawn. Day, week or month, with weekdays to highlight; click a
  trip to pick it out. Scroll to zoom in time, drag to move, double-click a trip to zoom to it. Alt+V again goes back.
- **An unnamed table set is red** (only a new line has one), like "No calendar".
- **+ and − step times a minute:** with times selected, **+** moves them a minute later and **−** a minute earlier, with a
  short flash (one colour each way); past midnight the day offset follows. Copy a time to the next row and press + a
  few times — a whole trip from copy/paste. + and − turn on the Tidsforskyver, and while it is on the cells stay
  editable (typing, paste, the cell menu), so the dial is for longer moves and + and − for single steps.

**Bug fixes**

- **Oversikt:** the Network section follows a change of language (it stayed in Norwegian).
- **Stops of the wrong mode are caught for every mode:** a cableway (or coach, funicular …) line was offered stops of
  any mode, and nothing warned — the filter used the old ERN code, which those modes lack. The search, the map and the
  export check now use the line's own mode, and a stop of another mode is an export error, as in Entur's validator.
- **Small fixes from the first look:** time cells never show "…" (a pipe cell and a cell being typed in did); the speed strip's average sits in the top right corner; the disabled tool's text follows
  the language.
- **The label, vehicle and trip-number rows** at the top of the timetable keep their bottom edge when the timetable
  scrolls.

## 2.4.0 — 2026-10-27

**Booking and request stops**

- **Request stop or booking on a time (the x):** select one or many times and press **F8** (or right-click → Request
  stop / booking…). One dialog: **None**, **Stops on request** or **Booking**, opening on what the time already has, so
  editing a booking is F8, change, Apply. x is never typed.
- **For a whole trip and for the line:** F8 on a day code (or right-click → Booking for the trip…), and the ☎ button at
  the end of the line's note. Each level is complete on its own; a new one starts as a copy of the level above.
- **The booking form goes top to bottom:** who can book, how (at least one way), the contact those ways need (a phone
  for calls and text messages, a web address for online), the deadline — **by a time** (when to book and the latest
  booking time) or **at least … before departure**, with **at most … before** above it — and a note. It checks one step
  at a time and Apply waits until the booking is right. Durations ("1 d 4 h") are set with a dial (Shift: hours) or
  typed. Only values Entur's validator accepts are offered.
- **a/p and x together** on one time. a and p only go on the stops in between: not on a trip's first or last stop.
- **Note letters:** a time's note and dates show as a letter beside it (b, c, d … skipping a, p and x), the same note the
  same letter, in place of the small triangle. The bar under the timetable shows the selected time's note, dates,
  boarding rule, request stop, booking and interchange wait in full; the timetable has no hover texts.
- **Copying carries everything:** Ctrl+C / Ctrl+V inside Nepos copies the whole cell. **Ctrl+Shift+V = paste special:**
  choose times, alighting/boarding, booking/request stop and/or note and dates (in the note row: note, dates, booking).
- In NeTEx: RequestStop and BookingArrangements on the stop point, FlexibleServiceProperties on the trip. The line's
  booking is written on every trip for now, until Entur says how a fixed line where every trip is booked is delivered.

**Power tools**

- **A toolbox at the bottom of the line panel** (Spesialverktøy / Power tools). Turning a tool on (Alt+J, Alt+I) changes
  what the mouse and keys do and locks the rest of the page (Save and Discard still work); Esc or ✕ turns it off.
- **Time shifter** (the jog, no longer on the right-click menu): a box above the calendar row with a dial that moves the
  selected times — drag down for later, Shift for ten minutes; its +N counts the current selection.
- **Virtual intervals:** drag a trip (or its day code) to the right to repeat it every 60, 30, 20, 15, 12 or 10 minutes,
  one more column per step, or further for every 6–1 minutes; drop at one step to type the interval and last
  departure. The table shows the first trip, one column per minute of the hour (`35`, `05`) with the first trip's marks,
  and the last trip, whose own dial moves the end by the interval. A block is at least an hour (two hours when hourly),
  follows its first trip in everything, is locked (also its destinations) and marked by a line in the day-code row;
  **Unpack block** turns it into ordinary columns. The export writes every trip in full. Copy at intervals stays for
  other intervals (40 minutes) and suggests the new tool when it fits.

**Checked before export, as Entur's validator (Antu) checks**

- Booking rules (deadline, contact for each way to book); times that go backwards and a/p that leaves a stop with no
  use are errors; problems say where they are and take you there.
- **Guaranteed interchanges wait up to 0–60 minutes** ("Waits up to…" on the right-click menu), exported as
  MaximumWaitTime; 0 or none is a warning.
- A warning when two trips run the same times at the same stops on a shared day (often a block over another column).
- Identical journey patterns are written once, also across table sets (seasons); the trips keep their IDs.

**The rest**

- **Oversikt, the project's first page:** what needs you today (lines ending within 30 days, lines with errors, lines
  changed since export), what is coming (Entur's 120 days, lines not exported for half a year, warnings), every line's
  validity against 30, 60, 90 and 120 days, and the network of all exported lines on one map. The tab right of Eksport,
  Alt+6. Exports are remembered (`data/exports.json`).
- **Problems grouped on the export page:** the same problem on many trips is one row with a count.
- **Delete several columns or rows at once:** select a run of day codes or stops (Shift+click or Shift+arrows), then the
  × on one of them, Delete, or right-click → Delete the selected columns / rows.
- **Save backups rotate:** `data/backups/` keeps the 10 newest backups of each line.
- **Right-click menus** regrouped; "Clear" is "Clear cell". Time cells keep one width, with the marks right after the time.
- **Help → Delivery to Entur:** where to upload, that the codespace must match, whom to ask when something is missing.
- **North up:** a compass button on the map; the map's buttons speak the app's language.
- The NeTEx files say "Created with Nepos 2.4.0".

## 2.3.0 — 2026-10-20

- **Vehicles:** the project's own vehicles ("Buss 7") on Ressurser, and a vehicle row in the timetable (right-click a
  day code → Vis kjøretøy) to say which vehicle runs each trip; it works like the label row. A vehicle has a short code
  (shown in the timetable instead of the name), a transport mode (a vehicle of another mode than the line is an export
  error, and the timetable offers only matching vehicles), fuel (NeTEx's fuel types), low floor, seats, length, width
  and height in metres, a vehicle type ID made by Nepos, and a VehicleTypeRef after the fixed `NMR:VehicleType:`. Its
  colour only marks it in the timetable. Saved in `data/vehicles.json` and as a text row in the line file; not exported
  yet (later a vehicle will refer to Entur's vehicle register).
- **Several columns at once:** Shift+click or Shift+arrows in the day-code row select several columns; F7 (or
  right-click → note) puts one note on all of them, and Ctrl+V pastes a day code into all of them.
- **The note row can be selected:** click a cell in the row above the day codes (Shift+click for several); a
  double-click or Enter edits the note, Ctrl+C / Ctrl+V copies a column's note and dates to other columns.
- **Ctrl+S on Ressurser** saves the open organisation alias, merkevare, label or vehicle (on the list: all unsaved ones).
- **What is new:** after an update, Nepos shows the changes since the version you used last, once (this window).
- **New map:** the map is MapLibre on OpenFreeMap's free vector tiles: Positron in light mode, Dark in dark mode. A
  custom raster tile address from before still works.
- **One marker at a time:** selecting a label or vehicle cell takes the marker off the timetable cell.
- **Fewer destination warnings:** the export check no longer warns that a destination or via is not one of the stops
  the trip goes on to (it repeated itself on every trip). The other destination checks stay.

## 2.2.0 — 2026-10-19

- **Direction of a table set:** an optional "Retning" (outbound, inbound, clockwise, anticlockwise) beside the
  calendars; saved in `#TRA` field 1 and exported as the Route's DirectionType.
- **Platform codes:** the NSR platform code (e.g. "A", "2") is shown beside the stop name; View → "Show stops'
  private codes" adds the NSR private code in a grey chip.
- **A missing submode** is an export error (modes without submodes excepted).
- **New project** asks for the language and light/dark from the start.
- **Big timetables are faster:** a redraw no longer searches the whole table for interchanges per cell, and the
  time jog changes only the moved cells while it turns; the rest follows when it rests.
- **Floating boxes stay on screen:** the date picker (and the other helper boxes) are placed by their full size and
  scroll inside when taller than the window.
- **Too fast is an export error:** a leg faster than the mode's speed limit (a red arc in the speed strip) stops the
  export, and the problems marker goes to its time. The limits can be changed per mode in Prosjektinnstillinger; a
  limit more than 1.5 × the default gives a warning that Entur may not accept such speeds.
- **A note on several times at once:** select times and press F7 (or right-click → note).
- **The grid follows the cursor:** the header rows (day codes, trip numbers) and the stop column stay frozen, and the
  selected cell never hides under them.
- **Reversing a table set** keeps the divider between the same two stops.
- **Times are aligned** in their column, with room for marks (a/p/x and the +1 day offset) to the right.
- **Help → Version history** shows this changelog; Help → GitHub links to the code.
- **Table-set tabs:** right-click for New / Duplicate / Edit / Delete; Edit (or double-click) sets the name and the
  direction, and the tab shows it ("Oslo–Bergen [Retur]"). Directions in Norwegian: Tur, Retur, Med klokka, Mot klokka.
- **Labels:** the planner's own labels for trips ("Normal", "Rush"), made on Resources with a colour, shown in a
  label row in the timetable; copy and paste between columns. Not exported.
- **Paste a list of stops:** every NSR Quay ID in pasted text, CSV or JSON fills the stop rows from the selected one
  down, adding rows as needed.
- **Pastes grow the table:** a block of times wider or taller than the table adds the columns and rows it needs (asks
  above 50).
- **Small fixes:** a blank table set starts as 3×3 like a new line; "New…" in a tab's menu copies that tab's stops;
  Ctrl+S never opens the browser's Save dialog; interpolating across midnight gives the later times their +1; a paste of
  non-times adds no rows or columns; a failed loose-file export leaves nothing behind; the export says where it is, from the project
  folder; a destination change on the last stop is warned about; pasting only a start
  keeps the changes below; a flagged destination change no longer cuts the line before it; the note bar sits above the
  speed profile.
- **Problems on the editor page:** "⚠ 2 feil · 1 advarsel"; a click goes to the next problem and marks the field.

## 2.1.0 — 2026-10-18

The first version tested against Entur's import (dev): it passes both the old and the new import.

- **Destinations** (destination displays): destination columns in the grid (Alt+D) with vias, changes along the trip,
  suggestions from bold and underlined stops, copy and paste, drag and shift+drag; `#DST`/`#DSK` in ERN, and
  DestinationDisplays with vias in NeTEx.
- **NeTEx for Entur's import:** notes on lines, trips and times as Notices; first stop departure only, last stop arrival
  only; no getting off at the first stop or on at the last; the Network carries an authority; NSR codespace declared;
  Routes cover all their patterns; no TransportMode on ServiceJourney; the ZIP named `<codespace>_<time>.zip`,
  compressed, with dates.
- **Dates on a single time:** a time can be switched off on some of the trip's days; the export splits the trip.
- **The line note** is saved as a note on the whole table (`#FOT -1;-1`); older `#KOM` files can be updated.
- **A new line takes its mode from its first stop.** Stop search: arrows/Tab and Enter pick a result.
- **Small fixes:** "+ New line" in the line navigator, copy and paste of day codes, day codes tidy themselves (DX76 →
  DX67), one-line notes, plain public/export flags ("Åpen rute / Lukket rute", "Eksporteres / Eksporteres ikke"),
  calendar chips by date, readable drop-down lists, bigger text in the export check, a warning for organisations
  without an export ID.

## 2.0.0 — 2026-10-17

Nepos 2: the web version of the ERN timetable editor, with ERN 2.0 files and NeTEx export.

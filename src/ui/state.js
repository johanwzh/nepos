// The running app's shared state. UI modules read and change it, then call refreshAll().
import { DEFAULT_SETTINGS } from '../project/settings.js';

export const app = {
  /** @type {import('../project/fs.js').ProjectFs | null} the open project folder */
  fs: null,
  /** @type {any} the folder handle, when opened from disk */
  handle: null,
  /** @type {object | null} one token per project folder: opening the same folder again keeps it, another folder gets a new one (what must not follow into another project asks this, not `fs`, which is new at every opening) */
  projectKey: null,
  /** @type {any} remembered handle from last session, offered as "Reopen" */
  lastHandle: null,
  /** @type {{ formatVersion: number, name: string, codespace: string, orgExportMode?: string, speedLimits?: Record<string, number> } | null} */
  meta: null,
  /** @type {Record<string, any>} */
  settings: { ...DEFAULT_SETTINGS },
  /** @type {import('../core/orgs.js').Company[]} the project's copy of the organisations in use */
  orgs: [],
  /** @type {null | 'unreadable'} */
  orgsError: null,
  /** @type {import('../project/brandings-store.js').Branding[]} the project's brandings */
  brandings: [],
  /** @type {null | 'unreadable'} */
  brandingsError: null,
  /** @type {import('../project/labels-store.js').Label[]} the project's column labels (62) */
  labels: [],
  /** @type {null | 'unreadable'} */
  labelsError: null,
  /** @type {(import('../project/labels-store.js').Label & Partial<import('../core/vehicles.js').Vehicle>)[]} the project's vehicles (user 2026-10-20), kept like the labels; older ones may lack the vehicle fields */
  vehicles: [],
  /** @type {null | 'unreadable'} */
  vehiclesError: null,
  /** @type {import('../core/networks.js').Group[]} the project's groups of lines (backlog 132) */
  groups: [],
  /** @type {null | 'unreadable'} */
  groupsError: null,
  /** @type {import('../project/external-store.js').ExternalEntry[]} the external datasets of the project, as last read on the Export page (backlog 163) */
  external: [],
  /** @type {any} the project `external` belongs to */
  externalFs: null,
  /** @type {boolean} data/external-datasets.json could not be read */
  externalSettingsProblem: false,
  /** @type {null | { fs: any, state: 'checking' | 'own-errors' | 'lines-first' | 'done' | 'failed', issues: import('../core/netex/external.js').ExternalIssue[], inBoth: import('../core/netex/external-merge.js').InBoth[], message?: string }} the Export page's check of the exported datasets together with the project's lines (backlog 163 part 2); nothing is written */
  externalCheck: null,
  /** @type {import('../core/fares.js').Fares} the project's fare products and rider categories (backlog 125) */
  fares: { categories: [], products: [] },
  /** @type {null | 'unreadable'} */
  faresError: null,
  /** @type {string | null} the open fare product (p:<id>) or rider category (c:<id>) */
  fareSelected: null,
  /** @type {Map<string, { kind: 'product' | 'category', value: any, seed?: boolean }>} unsaved fare edits (`seed`: the three starting categories a first visit makes; they count as unsaved only together with a real edit) */
  fareDrafts: new Map(),
  /** @type {Map<string, import('../core/networks.js').Network>} the Networks created this session (the lines carry the saved ones, in #NTV) */
  networks: new Map(),
  /** @type {null | 'unreadable'} data/networks.json could not be read (it is then never overwritten) */
  networksError: null,
  /** @type {import('../project/exports-store.js').ExportRecords} when each line was last exported (Tasks) */
  exports: {},
  /** @type {Map<string, import('../project/links-store.js').LineLinks>} routed links by line code, from data/links/ (2.6;
   *  a project's 2.3 data/shapes.json is never read) */
  lineLinks: new Map(),
  /** @type {import('../core/calendars.js').Calendar[]} the project's calendars */
  calendars: [],
  /** @type {null | 'unreadable'} */
  calendarsError: null,
  /** @type {{ companies: import('../core/orgs.js').Company[], fetchedAt: string } | null} Entur's register (browser cache) */
  orgRegister: null,
  /** @type {'idle' | 'loading' | 'ok' | 'failed'} */
  orgRegisterStatus: 'idle',
  /** @type {{ zones: import('../services/fare-zones.js').FareZone[], fetchedAt: string } | null} Entur's fare zones (browser cache); null until loaded */
  fareZones: null,
  /** @type {'idle' | 'loading' | 'ok' | 'failed'} */
  fareZonesStatus: 'idle',
  /** @type {{ changed: string[], missing: string[] }} found by the last register refresh */
  orgChanges: { changed: [], missing: [] },
  /** @type {'line' | 'calendar' | 'resource' | 'network'} what the Editor shows (2.8 steps 4 and 6) */
  editorKind: 'line',
  /** @type {string | null} the calendar shown in the calendar editor */
  calendarSelected: null,
  /** @type {string} the first month shown in the calendar editor, YYYYMM ('' = from the calendar) */
  calendarMonth: '',
  /** @type {Map<string, import('../core/calendars.js').Calendar>} unsaved calendar edits */
  calendarDrafts: new Map(),
  /** @type {string | null} the resource open in its editor on Ressurser (b:… a merkevare, o:… an organisation) */
  resourceSelected: null,
  /** @type {Map<string, any>} unsaved resource edits: a merkevare, or an organisation's aliases by NOG ID */
  resourceDrafts: new Map(),
  /** @type {string | null} the network open in its editor */
  networkSelected: null,
  /** @type {Map<string, any>} unapplied network edits (a network lives in its lines); a new one has isNew and applyTo */
  networkDrafts: new Map(),
  /** @type {import('../project/open.js').RouteEntry[]} */
  routes: [],
  /** @type {{ fileName: string, problem: string, rename: string | null }[]} */
  fileNameProblems: [],
  /** @type {string | null} code of the selected route */
  activeRoute: null,
  /** @type {any} the open route's state (from parseERN), or null */
  routeState: null,
  dirty: false,
  /** @type {Map<string, any>} unsaved route states of lines that are not open (navigation spec §2) */
  drafts: new Map(),
  sampleMode: false,
};

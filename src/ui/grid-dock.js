// The grid dock (2.8.1 step 9): the row at the bottom of the sheet. Left, under the stop-name column: tiles for the tools
// that work on the grid (Time shifter, Virtual intervals, Destinations). Right: the speed arcs (speed-strip.js) — or,
// while Time shifter / Virtual intervals is on, that tool's controls (power-tools.js puts them in #gd-tool).
import { t } from '../i18n/strings.js';
import { onRefresh } from './shell.js';
import { editingLine } from './editor-host.js';
import { grid, onGridRender, tableHidden } from './grid.js';
import { activeTool, setTool, toolUnavailable, onToolChange } from './power-tools.js';
import { destColumnsOpen, toggleDestColumns, onDestToggle } from './dest-columns.js';

const MIN_W = 252;
const ICONS = {
  jog: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 12V7M12 12l3 2"/></svg>',
  intervals: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h6M14 12h6M4 17h16"/></svg>',
  dest: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14M5 6h12l-2.5 3.5L17 13H5"/></svg>',
};
const TILES = /** @type {{ id: 'jog' | 'intervals' | 'dest', label: string, key: string }[]} */ ([
  { id: 'jog', label: 'ptJog', key: 'Alt+J' },
  { id: 'intervals', label: 'ptIntervals', key: 'Alt+I' },
  { id: 'dest', label: 'destToggle', key: 'Alt+D' },
]);

/** Is the tile's tool on? @param {string} id */
const isOn = (id) => (id === 'dest' ? destColumnsOpen() : activeTool() === id);

/** Draw the tiles and the dock's visibility and width. */
export function renderDock() {
  const dock = document.getElementById('grid-dock'), box = document.getElementById('gd-tiles');
  if (!dock || !box) return;
  if (!box.childElementCount) {
    for (const x of TILES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gd-tile pt-tool';
      if (x.id !== 'dest') b.dataset.tool = x.id;
      b.dataset.tile = x.id;
      b.innerHTML = `<span class="gd-ic">${ICONS[x.id]}</span><span class="gd-lb" data-lk="${x.label}">${t(x.label)}</span>`;
      b.addEventListener('click', () => {
        if (x.id === 'dest') toggleDestColumns();
        else setTool(activeTool() === x.id ? '' : x.id);
      });
      box.appendChild(b);
    }
  }
  dock.hidden = !editingLine() || !grid.active;
  if (dock.hidden) return;
  for (const b of /** @type {NodeListOf<HTMLButtonElement>} */ (box.querySelectorAll('.gd-tile'))) {
    const id = /** @type {string} */ (b.dataset.tile);
    b.classList.toggle('on', isOn(id));
    const why = id === 'dest' ? null : toolUnavailable(/** @type {any} */ (id));
    b.disabled = tableHidden() || (id === 'dest' ? false : why != null); // nothing to change while the visual timetable or the Fares view hides the table
    const x = TILES.find((y) => y.id === id);
    b.title = why ?? x?.key ?? '';
  }
  // as wide as the grid's stop-name column
  const name = document.querySelector('#tbl .g-td-name, #tbl .g-th-name');
  const w = name ? Math.round(name.getBoundingClientRect().width) : 0;
  dock.style.setProperty('--gd-tiles-w', `${Math.max(MIN_W, w)}px`);
}

let wired = false;
export function initGridDock() {
  renderDock();
  if (wired) return;
  wired = true;
  onRefresh(renderDock);
  onGridRender(renderDock);
  onDestToggle(renderDock);
  document.addEventListener('nepos-view', renderDock);
  onToolChange(() => renderDock());
}

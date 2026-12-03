// The application menus (navigation spec §6): Prosjekt, Linjer and Visning.
import { app } from './state.js';
import { $, refreshAll, runAction, persistSettings, applyTheme, onRefresh, openProjectSettings, currentPage, setPage } from './shell.js';
import { t } from '../i18n/strings.js';
import { createMenuBar } from './menubar.js';
import { hasFolderAccess } from '../project/folder-access.js';
import { pickAndOpen, openNewDialog, openRecent, closeProject, copyProject, setOnRecentChanged, openCodespaceDialog } from './project-ui.js';
import { newRoute, saveRoute, saveAllRoutes, discardAllChanges } from './route-editor.js';
import { grid, render as renderGrid } from './grid.js';
import { newDraft as newCalendarDraft, saveOpenCalendar } from './calendars-page.js';
import { unsavedCalendarCount, saveAllCalendars } from './calendar-drafts.js';
import { unsavedFareCount, saveAllFares } from './fare-drafts.js';
import { unsavedResourceCount, saveAllResources } from './resources-page.js';
import { unsavedCodes } from './drafts.js';
import { loadRecentFolders, clearRecentFolders } from './recent-folders.js';
import { loadColourTheme, saveColourTheme, applyColourTheme, openThemeDialog } from './theme.js';
import { showShortcuts, showUserGuide, showVersionHistory, showContact, showGitHub } from './help.js';

/** @type {{ name: string, handle: any }[]} */
let recent = [];
export async function reloadRecent() { recent = await loadRecentFolders(); }

/** Redraw the timetable (a view setting changed). */
function renderGridIfOpen() { if (grid.active) renderGrid(); }

/** @param {string} lang */
function setLanguage(lang) {
  app.settings.lang = lang;
  refreshAll();
  runAction(persistSettings);
}

/** @param {string} theme */
function setLightDark(theme) {
  app.settings.theme = theme;
  applyTheme();
  runAction(persistSettings);
}

/** @type {import('./menubar.js').Menu[]} */
const MENUS = [
  { label: () => t('menuProject'), items: () => [
    { label: t('newProjectItem'), disabled: !hasFolderAccess(), action: () => { void openNewDialog(); } },
    { label: t('openProjectItem'), disabled: !hasFolderAccess(), action: () => { void pickAndOpen(); } },
    { label: t('openRecent'), submenu: () => (recent.length
      ? [...recent.map((f) => /** @type {import('./menubar.js').MenuItem} */ ({ label: f.name, action: () => { void openRecent(f.handle); } })),
        'separator', { label: t('recentClear'), action: () => { void clearRecentFolders().then(reloadRecent); } }]
      : [{ label: t('recentNone'), disabled: true }]) },
    'separator',
    { label: t('projectSettings') + '…', disabled: !app.meta, action: openProjectSettings },
    { label: t('copyProject'), disabled: !app.meta || app.sampleMode, action: () => { void copyProject(); } },
    { label: t('csMenu'), disabled: !app.meta || app.sampleMode, action: openCodespaceDialog },
    'separator',
    { label: t('closeProject'), disabled: !app.meta, action: () => { void closeProject(); } },
  ] },
  // Rediger: making and saving lines and calendars (the two lists have "+ Ny" buttons too).
  { label: () => t('menuEdit'), items: () => {
    const onCalendars = currentPage() === 'edit' && app.editorKind === 'calendar';
    const canSave = onCalendars ? !!app.calendarSelected && app.calendarDrafts.has(app.calendarSelected) : !!app.activeRoute && app.dirty;
    const unsaved = unsavedCodes().length + unsavedCalendarCount() + unsavedFareCount() + unsavedResourceCount();
    return [
      { label: t('newLine'), disabled: !app.meta, action: () => { void newRoute().then(() => setPage('edit')); } },
      { label: t('newCalendar'), disabled: !app.meta, action: () => { newCalendarDraft(); } },
      'separator',
      { label: t('saveCurrent'), hint: 'Ctrl+S', disabled: !canSave, action: () => { if (onCalendars) saveOpenCalendar(); else void saveRoute(); } },
      { label: t('saveAllChanges'), hint: 'Ctrl+Shift+S', disabled: !unsaved, action: () => { void saveEverything(); } },
      { label: t('discardAll'), disabled: !unsaved, action: discardAllChanges },
    ];
  } },
  { label: () => t('menuView'), items: () => [
    { label: t('language'), submenu: () => [
      { label: 'Norsk', checked: app.settings.lang === 'no', action: () => setLanguage('no') },
      { label: 'English', checked: app.settings.lang === 'en', action: () => setLanguage('en') },
    ] },
    { label: t('lightDark'), submenu: () => [
      { label: t('themeLight'), checked: app.settings.theme === 'light', action: () => setLightDark('light') },
      { label: t('themeDark'), checked: app.settings.theme === 'dark', action: () => setLightDark('dark') },
      { label: t('themeSystem'), checked: app.settings.theme === 'system', action: () => setLightDark('system') },
    ] },
    { label: t('colourTheme'), submenu: () => [
      { label: 'Nepos', checked: !loadColourTheme(), action: () => { saveColourTheme(null); applyColourTheme(); } },
      { label: t('themeCustom'), checked: !!loadColourTheme(), action: openThemeDialog },
    ] },
    { label: t('showPrivateCodes'), checked: !!app.settings.showPrivateCode, action: () => { app.settings.showPrivateCode = !app.settings.showPrivateCode; refreshAll(); renderGridIfOpen(); runAction(persistSettings); } },
    { label: t('autoRoute'), checked: !!app.settings.autoRoute, action: () => { app.settings.autoRoute = !app.settings.autoRoute; runAction(persistSettings); } },
  ] },
  { label: () => t('menuHelp'), items: () => [
    { label: t('helpShortcuts'), action: showShortcuts },
    { label: t('helpGuide'), action: showUserGuide },
    { label: t('helpContact'), action: showContact },
    'separator',
    { label: t('helpVersions'), action: showVersionHistory },
    { label: 'GitHub', action: showGitHub },
  ] },
];

/** Lagre alle endringer: lines, calendars and resources, in that order; stops at a failed save. */
async function saveEverything() {
  if (await saveAllRoutes()) {
    if ((await saveAllCalendars()) !== false && (await saveAllFares()) !== false) await saveAllResources();
  }
  refreshAll();
}

let keysWired = false;
export function initMenus() {
  if (!keysWired) {
    keysWired = true;
    // Ctrl+Shift+S: save all changes, from any page (not behind a window)
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey) || !e.shiftKey || e.key.toLowerCase() !== 's' || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (document.body.classList.contains('route-on')) return; // Ruting locks the app (routing editor, 2026-10-31)
      void saveEverything();
    }, true);
  }
  const relabel = createMenuBar($('menubar'), MENUS);
  onRefresh(relabel); // menu names follow the language
  setOnRecentChanged(reloadRecent); // a folder opened or forgotten shows at once
  void reloadRecent();
}

export { MENUS };

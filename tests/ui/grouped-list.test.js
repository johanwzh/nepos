// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createGroupedListView, resetGroupedStates, clearListFilters } from '../../src/ui/list-view.js';

/** @param {string} kind @param {string[]} names @param {Record<string, any>} [extra] */
function group(kind, names, extra = {}) {
  const rows = names.map((n) => ({ id: `${kind}:${n}`, name: n }));
  return {
    kind,
    title: () => kind.toUpperCase(),
    spec: {
      id: kind, rows: () => rows, rowId: (/** @type {any} */ r) => r.id,
      columns: [{ key: 'name', label: () => 'Name', cell: (/** @type {any} */ r) => r.name, text: (/** @type {any} */ r) => r.name, sort: (/** @type {any} */ r) => r.name }],
      tools: [{ id: `t-${kind}`, label: () => `Tool ${kind}`, run: () => {} }],
      renderFinders: (/** @type {HTMLElement} */ box) => { box.innerHTML = `<span id="f-${kind}">finder ${kind}</span>`; },
      onEdit: vi.fn(),
      ...extra,
    },
  };
}

describe('grouped list frame', () => {
  /** @type {HTMLElement} */ let root;
  let unsaved = 3;
  const footer = { count: () => unsaved, save: vi.fn(async () => { unsaved = 0; }), discard: vi.fn(() => { unsaved = 0; }) };
  beforeEach(() => {
    localStorage.clear();
    resetGroupedStates();
    unsaved = 3;
    footer.save.mockClear(); footer.discard.mockClear();
    document.body.innerHTML = '<div id="root"></div>';
    root = /** @type {HTMLElement} */ (document.getElementById('root'));
  });
  const make = () => {
    const groups = [group('line', ['Alpha', 'Beta']), group('calendar', ['Weekdays', 'Alpha days']), group('network', [])];
    const view = createGroupedListView(root, { id: 'g', groups, footer });
    view.render();
    return { view, groups };
  };

  it('draws a band with its name and count, then rows, per group in order', () => {
    make();
    const kinds = [...root.querySelectorAll('.lv-group')].map((g) => /** @type {HTMLElement} */ (g).dataset.kind);
    expect(kinds).toEqual(['line', 'calendar', 'network']);
    expect(root.querySelector('.lv-group[data-kind="calendar"] .lv-gname')?.textContent).toBe('CALENDAR');
    expect(root.querySelector('.lv-group[data-kind="calendar"] .lv-gcount')?.textContent).toBe('2');
    expect(root.querySelectorAll('.lv-group[data-kind="line"] .lv-row').length).toBe(2);
    expect(root.querySelectorAll('.lv-group[data-kind="line"] .lv-head span').length).toBe(1);
  });

  it('remembers folds in localStorage', () => {
    make();
    /** @type {HTMLElement} */ (root.querySelector('.lv-group[data-kind="calendar"] .lv-ghdr')).click();
    expect(root.querySelector('.lv-group[data-kind="calendar"]')?.classList.contains('folded')).toBe(true);
    expect(root.querySelectorAll('.lv-group[data-kind="calendar"] .lv-row').length).toBe(0);
    expect(JSON.parse(localStorage.getItem('nepos.listFolds') ?? '{}').calendar).toBe(true);
    root.innerHTML = '';
    resetGroupedStates();
    make();
    expect(root.querySelector('.lv-group[data-kind="calendar"]')?.classList.contains('folded')).toBe(true);
  });

  it('search hides groups without matches and unfolds the rest', () => {
    localStorage.setItem('nepos.listFolds', JSON.stringify({ line: true }));
    make();
    const input = /** @type {HTMLInputElement} */ (root.querySelector('#lv-search'));
    input.value = 'alpha';
    input.dispatchEvent(new Event('input'));
    const kinds = [...root.querySelectorAll('.lv-group')].map((g) => /** @type {HTMLElement} */ (g).dataset.kind);
    expect(kinds).toEqual(['line', 'calendar']);
    expect(root.querySelectorAll('.lv-group[data-kind="line"] .lv-row').length).toBe(1);
    expect(root.querySelectorAll('.lv-group[data-kind="calendar"] .lv-row').length).toBe(1);
  });

  it('keeps the selection inside one current group and shows that group\'s finders and tools', () => {
    const { view } = make();
    expect(root.querySelector('#f-line')).not.toBeNull();
    const click = (/** @type {string} */ id, init = {}) => /** @type {HTMLElement} */ (root.querySelector(`.lv-row[data-id="${id}"]`)).dispatchEvent(new MouseEvent('click', { bubbles: true, ...init }));
    click('line:Alpha');
    click('line:Beta', { shiftKey: true });
    expect(view.selected()).toEqual(['line:Alpha', 'line:Beta']);
    click('calendar:Weekdays');
    expect(view.current()).toBe('calendar');
    expect(view.selected()).toEqual(['calendar:Weekdays']);
    expect(root.querySelectorAll('.lv-row.selected').length).toBe(1);
    expect(root.querySelector('#f-calendar')).not.toBeNull();
    expect(root.querySelector('#f-line')).toBeNull();
    expect(root.querySelector('#t-calendar')).not.toBeNull();
    expect(root.querySelector('.lv-group[data-kind="calendar"]')?.classList.contains('current')).toBe(true);
  });

  it('review 53 (E-13): Enter and Space on a button do not edit the selected row; a folded group has no rows for the keys', () => {
    const { view, groups } = make();
    const click = (/** @type {string} */ id) => /** @type {HTMLElement} */ (root.querySelector(`.lv-row[data-id="${id}"]`)).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    click('line:Alpha');
    const onEdit = /** @type {any} */ (groups[0].spec.onEdit);
    const btn = /** @type {HTMLElement} */ (root.querySelector('.lv-gfold'));
    btn.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onEdit).not.toHaveBeenCalled();
    // the keys still work from the list itself
    root.querySelector('.lv-gbody')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onEdit).toHaveBeenCalledWith('line:Alpha');
    // fold the group the selection is in: nothing is selected for the keys or the tools any more
    /** @type {HTMLElement} */ (root.querySelector('.lv-group[data-kind="line"] .lv-gfold')).click();
    expect(view.selected()).toEqual([]);
    expect(root.querySelector('.lv-count')?.textContent).toBe('');
    onEdit.mockClear();
    root.querySelector('.lv-gbody')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(onEdit).not.toHaveBeenCalled();
  });

  it('review 53 (E-18): the search, the finders and the selection can be cleared for another project, the sort stays', () => {
    const { view } = make();
    const input = () => /** @type {HTMLInputElement} */ (root.querySelector('#lv-search'));
    input().value = 'zzz'; input().dispatchEvent(new Event('input'));
    expect(root.querySelectorAll('.lv-row').length).toBe(0);
    clearListFilters();
    view.render();
    expect(input().value).toBe('');
    expect(root.querySelectorAll('.lv-row').length).toBe(4);
    /** @type {HTMLElement} */ (root.querySelector('.lv-row[data-id="line:Beta"]')).dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(view.selected()).toEqual(['line:Beta']);
    clearListFilters();
    view.render();
    expect(view.selected()).toEqual([]);
  });

  it('has one footer that counts everything; Discard all asks once', () => {
    make();
    expect(root.querySelectorAll('.lv-foot').length).toBe(1);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    /** @type {HTMLElement} */ (root.querySelector('.lv-foot-discard')).click();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toContain('3');
    expect(footer.discard).toHaveBeenCalledTimes(1);
    ask.mockRestore();
  });

  it('Save all saves through the footer', async () => {
    make();
    /** @type {HTMLElement} */ (root.querySelector('.lv-foot-save')).click();
    expect(footer.save).toHaveBeenCalledTimes(1);
  });

  it('focusGroup unfolds, makes current and clears nothing else', () => {
    localStorage.setItem('nepos.listFolds', JSON.stringify({ calendar: true }));
    const { view } = make();
    view.focusGroup('calendar');
    expect(view.current()).toBe('calendar');
    expect(root.querySelectorAll('.lv-group[data-kind="calendar"] .lv-row').length).toBe(2);
  });
});

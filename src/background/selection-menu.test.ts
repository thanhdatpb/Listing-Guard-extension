import { describe, expect, it, vi } from 'vitest';
import { installSelectionMenu, selectionMenuId } from './selection-menu';
import { selectionListing, selectionStorageKey } from '../shared/selection';

function setupMenu() {
  const entries: Record<string, unknown> = {};
  const installed = vi.fn();
  const clicked = vi.fn();
  const create = vi.fn();
  const open = vi.fn().mockResolvedValue(undefined);
  const set = vi.fn(async (values: Record<string, unknown>) => { Object.assign(entries, values); });
  const remove = vi.fn(async (key: string) => { delete entries[key]; });
  const take = installSelectionMenu({
    runtime: { onInstalled: { addListener: installed } },
    contextMenus: { create, onClicked: { addListener: clicked } },
    sidePanel: { open },
    storage: { session: { set, remove, get: async (key: string) => ({ [key]: entries[key] }) } },
  } as unknown as typeof chrome);
  const click = (selectionText: string, menuItemId = selectionMenuId) =>
    clicked.mock.calls[0][0]({ menuItemId, selectionText }, { windowId: 8 });
  return { create, install: () => installed.mock.calls[0][0](), open, click, take, set, remove, entries };
}

describe('selection handover', () => {
  it('registers a selection-only menu and opens the closed panel before session I/O', async () => {
    const menu = setupMenu();
    menu.install();
    expect(menu.create).toHaveBeenCalledWith({
      id: selectionMenuId, title: 'Kiểm nhãn hiệu: "%s"', contexts: ['selection'],
    }, expect.any(Function));
    menu.click('ignored', 'other-command');
    expect(menu.open).not.toHaveBeenCalled();
    menu.click('selected text');
    expect(menu.open).toHaveBeenCalledWith({ windowId: 8 });
    expect(menu.set).not.toHaveBeenCalled();
    expect(await menu.take(7)).toBeNull();
    expect(await menu.take(8)).toBe('selected text');
    expect(menu.remove).toHaveBeenCalledWith(selectionStorageKey(8));
    expect(menu.entries).toEqual({});
  });

  it('keeps the latest of rapid selections and lets an open panel read again', async () => {
    const menu = setupMenu();
    menu.click('older');
    menu.click('newer');
    expect(await menu.take(8)).toBe('newer');
    expect(await menu.take(8)).toBeNull();
    menu.click('next');
    expect(await menu.take(8)).toBe('next');
    expect(menu.entries).toEqual({});
  });

  it('uses title through 200 code points, description through 5000, and refuses longer text', () => {
    expect(selectionListing('🧵'.repeat(200))).toEqual({ title: '🧵'.repeat(200) });
    expect(selectionListing('a'.repeat(201))).toEqual({ description: 'a'.repeat(201) });
    expect(selectionListing('a'.repeat(5000))).toEqual({ description: 'a'.repeat(5000) });
    expect(() => selectionListing('a'.repeat(5001))).toThrow('5.000 ký tự');
  });
});

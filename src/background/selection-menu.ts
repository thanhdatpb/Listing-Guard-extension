import { selectionStorageKey } from '../shared/selection';

export const selectionMenuId = 'listing-guard-check-selection';

export function installSelectionMenu(api: Pick<typeof chrome, 'runtime' | 'contextMenus' | 'sidePanel' | 'storage'>) {
  // Writes and destructive reads share a queue so a read cannot remove a newer selection.
  let queue = Promise.resolve();
  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  api.runtime.onInstalled.addListener(() => {
    api.contextMenus.create({ id: selectionMenuId, title: 'Kiểm nhãn hiệu: "%s"', contexts: ['selection'] }, () => {
      // The item can already exist after an extension update.
      void api.runtime.lastError;
    });
  });

  api.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId !== selectionMenuId || tab?.windowId === undefined || !info.selectionText) return;
    const { windowId } = tab;
    const text = info.selectionText;
    const opened = api.sidePanel.open({ windowId }).then(() => true, () => false);
    void enqueue(async () => {
      if (!await opened) return;
      await api.storage.session.set({ [selectionStorageKey(windowId)]: text });
    }).catch(() => undefined);
  });

  return (windowId: number): Promise<string | null> => enqueue(async () => {
    const key = selectionStorageKey(windowId);
    const text: unknown = (await api.storage.session.get(key))[key];
    if (typeof text !== 'string') return null;
    await api.storage.session.remove(key);
    return text;
  });
}

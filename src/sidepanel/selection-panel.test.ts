import { expect, it, vi } from 'vitest';
import { selectionStorageKey } from '../shared/selection';
import { readFileSync } from 'node:fs';

const html = readFileSync('src/sidepanel/index.html', 'utf8');

it('reads the pending selection on startup and renders only the newest check after a storage event', async () => {
  document.body.innerHTML = new DOMParser().parseFromString(html, 'text/html').body.innerHTML;
  vi.stubGlobal('__DEV_FIXTURE_CAPTURE__', false);
  const storageListener = vi.fn();
  let pending = 'first selection';
  const completions: Array<(value: unknown) => void> = [];
  const send = vi.fn(async (message: { type: string; text?: string }) => {
    if (message.type === 'TAKE_SELECTION') {
      const text = pending;
      pending = '';
      return { ok: true, data: text || null };
    }
    return new Promise((resolve) => { completions.push(resolve); });
  });
  vi.stubGlobal('chrome', {
    runtime: { sendMessage: send },
    windows: { getCurrent: async () => ({ id: 8 }) },
    storage: {
      local: { get: async () => ({ listingGuardLastMarketplace: 'AMAZON', listingGuardTrademarkProduct: 'mug' }), set: async () => undefined },
      onChanged: { addListener: storageListener },
    },
  });
  try {
    await import('./index');
    expect(document.querySelector<HTMLButtonElement>('#adapter-tab-button')?.hidden).toBe(true);
    expect(document.querySelector<HTMLElement>('#selection-panel')?.hidden).toBe(false);
    await vi.waitFor(() => expect(completions).toHaveLength(1));
    expect(send).toHaveBeenCalledWith({ type: 'CHECK_SELECTION', text: 'first selection', marketplace: 'AMAZON', productType: 'mug' });
    pending = 'second selection';
    storageListener.mock.calls[0][0]({ [selectionStorageKey(8)]: { newValue: pending } }, 'session');
    await vi.waitFor(() => expect(completions).toHaveLength(2));
    const result = (disclaimer: string) => ({
      ok: true, data: { disclaimer, riskLevel: 'LOW', completeness: 'COMPLETE', catalogStatus: 'SERVED', findings: [] },
    });
    completions[1](result('new disclaimer'));
    completions[0](result('old disclaimer'));
    await vi.waitFor(() => expect(document.querySelector('#results')?.textContent).toContain('new disclaimer'));
    expect(document.querySelector('#results')?.textContent).not.toContain('old disclaimer');
    expect(document.querySelector<HTMLTextAreaElement>('#selection-text')?.value).toBe('second selection');
    const input = document.querySelector<HTMLTextAreaElement>('#selection-text')!;
    input.value = 'x'.repeat(5001);
    document.querySelector<HTMLButtonElement>('#selection-check-button')!.click();
    expect(document.querySelector('#status')?.textContent).toContain('5.000 ký tự');
    expect(completions).toHaveLength(2);
  } finally {
    vi.unstubAllGlobals();
  }
});

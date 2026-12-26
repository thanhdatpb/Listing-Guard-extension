import { expect, it, vi } from 'vitest';
import type { ExtensionMessage, ExtensionMessageResponse } from '../shared/api-types';

it('keeps successful trademark results when the parallel rules check fails, and sends selected text only to trademarks', async () => {
  const panelUrl = 'chrome-extension://fixture/src/sidepanel/index.html';
  const listener = vi.fn();
  const settings = { baseUrl: 'https://example.test', apiKey: 'synthetic-key' };
  vi.stubGlobal('chrome', {
    sidePanel: { setPanelBehavior: vi.fn().mockResolvedValue(undefined) },
    contextMenus: { onClicked: { addListener: vi.fn() } },
    runtime: {
      getURL: (path: string) => `chrome-extension://fixture/${path}`,
      onInstalled: { addListener: vi.fn() }, onMessage: { addListener: listener },
    },
    storage: { local: { get: async () => ({ listingGuardSettings: settings }) } },
  });
  let resolveRules: (value: Response) => void = () => undefined;
  const trademark = { checkId: 'mark', findings: [], disclaimer: 'Disclaimer' };
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (url) => {
    if (String(url).endsWith('/checks')) return new Promise((resolve) => { resolveRules = resolve; });
    return new Response(JSON.stringify(String(url).endsWith('/limits') ? { limits: [] } : trademark));
  });
  vi.stubGlobal('fetch', fetchMock);
  try {
    await import('./index');
    const send = (message: ExtensionMessage) => new Promise<ExtensionMessageResponse<unknown>>((resolve) => {
      listener.mock.calls[0][0](message, { url: panelUrl }, resolve);
    });
    const check = send({
      type: 'CHECK_LISTING', request: { marketplace: 'ETSY', listing: {}, product_type: 'mug' }, limits: true,
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ marketplace: 'ETSY', listing: {} });
    resolveRules(new Response(JSON.stringify({ code: 'internal-error', requestId: 'fixture-id' }), { status: 500 }));
    await expect(check).resolves.toMatchObject({
      ok: true, data: { rules: null, rulesMessage: expect.stringContaining('fixture-id'), trademark },
    });
    fetchMock.mockClear();
    await expect(send({ type: 'CHECK_SELECTION', text: 'Synthetic text', marketplace: 'AMAZON' }))
      .resolves.toMatchObject({ ok: true, data: trademark });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('https://example.test/api/v1/trademark-checks');
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      marketplace: 'AMAZON', listing: { title: 'Synthetic text' },
    });
    fetchMock.mockClear();
    await expect(send({ type: 'CHECK_SELECTION', text: 'x'.repeat(5001), marketplace: 'AMAZON' }))
      .resolves.toMatchObject({ ok: false, error: { message: expect.stringContaining('5.000') } });
    expect(fetchMock).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

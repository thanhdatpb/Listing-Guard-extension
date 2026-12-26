import { installMarketplaceBridge } from './bridge';

const state = globalThis as typeof globalThis & { listingGuardBridgeInstalled?: boolean };
const patterns: readonly string[] = chrome.runtime.getManifest().host_permissions ?? [];
const isEditor = () => patterns.some((pattern) => location.href.startsWith(pattern.slice(0, -1)));

if (!state.listingGuardBridgeInstalled && isEditor()) {
  // No Etsy adapter is installed until a sanitized fixture has been reviewed.
  installMarketplaceBridge(null, {
    addListener: (listener) => chrome.runtime.onMessage.addListener((message, sender, reply) => {
      if (sender.id !== chrome.runtime.id || !isEditor()) return false;
      return listener(message, sender, reply);
    }),
  }, { enabled: __DEV_FIXTURE_CAPTURE__, documentRef: document });
  state.listingGuardBridgeInstalled = true;
}

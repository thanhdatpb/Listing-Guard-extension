import { installSelectionMenu } from './selection-menu';
import { selectionListing } from '../shared/selection';
import { ApiClientError, ListingGuardApiClient } from './api-client';
import type { ApiSettings, ExtensionMessage, ExtensionMessageResponse, PublicSettings } from '../shared/api-types';

import { configureSidePanelOnActionClick } from './side-panel-behavior';
import { DEFAULT_TSV_COLUMN_MAPPING, validateTsvColumnMapping, type TsvColumnMapping } from '../shared/tsv-mapping';

const STORAGE_KEY = 'listingGuardSettings';

const apiClient = new ListingGuardApiClient();
configureSidePanelOnActionClick(chrome.sidePanel);
const takeSelection = installSelectionMenu(chrome);

function isOptionsPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.url === chrome.runtime.getURL('src/options/index.html');
}

function isSidePanelPage(sender: chrome.runtime.MessageSender): boolean {
  return sender.url === chrome.runtime.getURL('src/sidepanel/index.html');
}

function isExtensionMessage(value: unknown): value is ExtensionMessage {
  return typeof value === 'object' && value !== null && 'type' in value;
}

function safeError(error: unknown): ExtensionMessageResponse<never> {
  if (error instanceof ApiClientError) {
    return {
      ok: false,
      error: {
        message: error.message,
        ...(error.requestId ? { requestId: error.requestId } : {}),
        ...(error.code ? { code: error.code } : {}),
      },
    };
  }
  return { ok: false, error: { message: 'Không thể xử lý yêu cầu Listing Guard.' } };
}

function getErrorMessage(error: unknown): string {
  const response = safeError(error);
  if (response.ok) return 'Không thể xử lý yêu cầu Listing Guard.';
  return response.error.requestId
    ? response.error.message + ' Mã yêu cầu: ' + response.error.requestId
    : response.error.message;
}

async function readSettings(): Promise<ApiSettings | undefined> {
  const result = await chrome.storage.local.get(STORAGE_KEY);
  return result[STORAGE_KEY] as ApiSettings | undefined;
}

async function handleMessage(message: ExtensionMessage): Promise<ExtensionMessageResponse<unknown>> {
  if (message.type === 'GET_SETTINGS') {
    const settings = await readSettings();
    const storedMapping = await chrome.storage.local.get('listingGuardTsvColumnMapping');
    const publicSettings: PublicSettings = {
      baseUrl: settings?.baseUrl ?? '',
      hasApiKey: Boolean(settings?.apiKey),
      hasCloudflareAccess: Boolean(settings?.cloudflareAccessClientId && settings.cloudflareAccessClientSecret),
      tsvColumnMapping: storedMapping.listingGuardTsvColumnMapping
        ? validateTsvColumnMapping(storedMapping.listingGuardTsvColumnMapping as TsvColumnMapping)
        : DEFAULT_TSV_COLUMN_MAPPING,
    };
    return { ok: true, data: publicSettings };
  }

  if (message.type === 'SAVE_TSV_COLUMN_MAPPING') {
    const mapping = validateTsvColumnMapping(message.mapping);
    await chrome.storage.local.set({ listingGuardTsvColumnMapping: mapping });
    return { ok: true, data: { saved: true } };
  }

  if (message.type === 'SAVE_SETTINGS') {
    const previous = await readSettings();
    const apiKey = message.settings.apiKey?.trim() || previous?.apiKey;
    if (!apiKey) {
      return { ok: false, error: { message: 'Vui lòng nhập API key trước khi lưu cấu hình.' } };
    }

    const baseUrl = new URL(message.settings.baseUrl);
    if (!['http:', 'https:'].includes(baseUrl.protocol) || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
      return { ok: false, error: { message: 'Base URL phải là địa chỉ HTTP(S), không chứa thông tin đăng nhập hoặc query.' } };
    }
    const originPermission = `${baseUrl.origin}/*`;
    if (!await chrome.permissions.contains({ origins: [originPermission] })) {
      return { ok: false, error: { message: 'Cấp quyền host API trước khi lưu cấu hình.' } };
    }

    const hasClientId = Boolean(message.settings.cloudflareAccessClientId?.trim());
    const hasClientSecret = Boolean(message.settings.cloudflareAccessClientSecret?.trim());
    if (hasClientId !== hasClientSecret) {
      return { ok: false, error: { message: 'Nhập cả Cloudflare Access Client ID và Secret, hoặc để trống cả hai.' } };
    }

    const saved: ApiSettings = {
      baseUrl: baseUrl.toString().replace(/\/+$/, ''),
      apiKey,
      ...(hasClientId && hasClientSecret
        ? {
            cloudflareAccessClientId: message.settings.cloudflareAccessClientId?.trim(),
            cloudflareAccessClientSecret: message.settings.cloudflareAccessClientSecret?.trim(),
          }
        : {}),
    };
    await chrome.storage.local.set({ [STORAGE_KEY]: saved });
    return { ok: true, data: { saved: true } };
  }

  if (message.type === 'TAKE_SELECTION') {
    if (!Number.isSafeInteger(message.windowId) || message.windowId < 0) {
      return { ok: false, error: { message: 'Không tìm thấy cửa sổ hiện tại.' } };
    }
    return { ok: true, data: await takeSelection(message.windowId) };
  }

  const settings = await readSettings();
  if (!settings) {
    return { ok: false, error: { message: 'Hãy lưu cấu hình API trước khi kiểm tra listing.' } };
  }

  if (message.type === 'CHECK_LISTING') {
    const { marketplace, listing } = message.request;
    const [rulesResult, limitsResult, trademarkResult] = await Promise.allSettled([
      apiClient.checkRules(settings, { marketplace, listing }),
      apiClient.getRulesetLimits(settings, message.request.marketplace),
      apiClient.checkTrademark(settings, message.request),
    ]);
    const bundle: import('../shared/api-types').CheckBundleResult = {
      rules: rulesResult.status === 'fulfilled' ? rulesResult.value : null,
      ...(rulesResult.status === 'rejected' ? { rulesMessage: getErrorMessage(rulesResult.reason) } : {}),
      limits: limitsResult.status === 'fulfilled' ? limitsResult.value.limits : [],
      trademark: trademarkResult.status === 'fulfilled' ? trademarkResult.value : null,
      trademarkState: trademarkResult.status === 'fulfilled' ? 'complete'
        : trademarkResult.reason instanceof ApiClientError && trademarkResult.reason.code === 'trademark-not-configured'
          ? 'not-configured'
          : 'unavailable',
      ...(limitsResult.status === 'rejected' ? { limitsMessage: getErrorMessage(limitsResult.reason) } : {}),
      ...(trademarkResult.status === 'rejected' ? { trademarkMessage: getErrorMessage(trademarkResult.reason) } : {}),
    };
    return { ok: true, data: bundle };
  }

  if (message.type === 'CHECK_SELECTION') {
    let listing;
    try {
      listing = selectionListing(message.text);
    } catch (error) {
      return { ok: false, error: { message: error instanceof Error ? error.message : 'Văn bản không hợp lệ.' } };
    }
    const data = await apiClient.checkTrademark(settings, {
      marketplace: message.marketplace,
      listing,
      ...(message.productType ? { product_type: message.productType } : {}),
    });
    return { ok: true, data };
  }

  if (message.type === 'TRADEMARK_FEEDBACK') {
    if (!message.checkId || !Number.isSafeInteger(message.findingIndex) || message.findingIndex < 0) {
      return { ok: false, error: { message: 'Cảnh báo cần báo nhầm không hợp lệ.' } };
    }
    await apiClient.reportTrademarkFinding(settings, message.checkId, message.findingIndex);
    return { ok: true, data: null };
  }

  const connection = await apiClient.checkConnection(settings);
  return { ok: true, data: connection };
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!isExtensionMessage(message)) {
    return false;
  }
  const allowed = (['CHECK_LISTING', 'TRADEMARK_FEEDBACK', 'TAKE_SELECTION', 'CHECK_SELECTION'].includes(message.type))
    ? isSidePanelPage(sender)
    : message.type === 'GET_SETTINGS'
      ? isOptionsPage(sender) || isSidePanelPage(sender)
      : isOptionsPage(sender);
  if (!allowed) {
    return false;
  }

  void handleMessage(message).then(sendResponse).catch((error: unknown) => sendResponse(safeError(error)));
  return true;
});

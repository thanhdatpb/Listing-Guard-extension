import { marketplacePreferenceKey, selectionListing, selectionStorageKey } from '../shared/selection';
import type {
  ExtensionMessage,
  ExtensionMessageResponse,
  TrademarkCheckRequest,
  CheckBundleResult,
  TrademarkCheckResult,
} from '../shared/api-types';
import type { MarketplaceContentResponse } from '../content/bridge';
import { findingTarget, renderCheckResults } from './check-view';

import type { MarketplaceListingInput, EtsyListingInput } from '../adapters/marketplace-adapter';
import { DEFAULT_TSV_COLUMN_MAPPING, mapTsvRow, normalizeManualListing, parseTsvRow, type Marketplace } from '../shared/tsv-mapping';
import { createCustomizationForm } from './customization-form';
import { createCodeField, readCodeField, writeCodeField } from './etsy-fields';
import { DEFAULT_WHEN_MADE, DEFAULT_WHO_MADE, WHEN_MADE_CODES, WHO_MADE_CODES } from '../shared/etsy-codes';

import { configureProductSelect } from './product-select';

const productSelect = document.querySelector<HTMLSelectElement>('#trademark-product');
const productReady = productSelect ? configureProductSelect(productSelect) : Promise.resolve();

const checkButton = document.querySelector<HTMLButtonElement>('#check-button');
const status = document.querySelector<HTMLElement>('#status');
const results = document.querySelector<HTMLElement>('#results');
const adapterPanel = document.querySelector<HTMLElement>('#adapter-panel');
const manualPanel = document.querySelector<HTMLElement>('#manual-panel');
const adapterTabButton = document.querySelector<HTMLButtonElement>('#adapter-tab-button');
const manualTabButton = document.querySelector<HTMLButtonElement>('#manual-tab-button');
const manualCheckButton = document.querySelector<HTMLButtonElement>('#manual-check-button');
const manualMarketplace = document.querySelector<HTMLSelectElement>('#marketplace-select');
const manualFields = document.querySelector<HTMLElement>('#manual-fields');
const tsvRowInput = document.querySelector<HTMLTextAreaElement>('#tsv-row');
const customizationSection = document.querySelector<HTMLElement>('#customization-section');
const customizationRoot = document.querySelector<HTMLElement>('#customization-form');
const customizationForm = customizationRoot ? createCustomizationForm(customizationRoot) : undefined;
const parseTsvButton = document.querySelector<HTMLButtonElement>('#parse-tsv-button');
let currentTabId: number | undefined;
type Mode = 'adapter' | 'manual' | 'selection';
let activeMode: Mode = __DEV_FIXTURE_CAPTURE__ ? 'adapter' : 'selection';
let checkVersion = 0;

const selectionTab = document.querySelector<HTMLButtonElement>('#selection-tab-button');
const selectionPanel = document.querySelector<HTMLElement>('#selection-panel');
const selectionMarketplace = document.querySelector<HTMLSelectElement>('#selection-marketplace');
const selectionText = document.querySelector<HTMLTextAreaElement>('#selection-text');
const selectionButton = document.querySelector<HTMLButtonElement>('#selection-check-button');

const marketplaceReady = chrome.storage.local.get(marketplacePreferenceKey).then((saved) => {
  if (selectionMarketplace && saved[marketplacePreferenceKey] === 'AMAZON') selectionMarketplace.value = 'AMAZON';
}).catch(() => undefined);

function rememberMarketplace(marketplace: Marketplace): void {
  if (selectionMarketplace) selectionMarketplace.value = marketplace;
  void chrome.storage.local.set({ [marketplacePreferenceKey]: marketplace }).catch(() => undefined);
}

async function sendMessage<T>(message: ExtensionMessage): Promise<T> {
  const response = await chrome.runtime.sendMessage(message) as ExtensionMessageResponse<T>;
  if (!response.ok) {
    throw new Error(response.error.requestId
      ? response.error.message + '\nMã yêu cầu: ' + response.error.requestId
      : response.error.message);
  }
  return response.data;
}

async function injectEtsyBridge(): Promise<number> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const patterns: readonly string[] = chrome.runtime.getManifest().host_permissions ?? [];
  const url = tab?.url;
  if (tab?.id === undefined || !url || !patterns.some((pattern) => url.startsWith(pattern.slice(0, -1)))) {
    throw new Error('Hãy mở trang soạn Etsy trong tab hiện tại.');
  }
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content.js'] });
  return tab.id;
}

async function getListing(): Promise<{ tabId: number; listing: EtsyListingInput; fieldSnapshots: Record<string, string> }> {
  const tabId = await injectEtsyBridge();
  const response = await chrome.tabs.sendMessage(tabId, { type: 'READ_LISTING' }) as MarketplaceContentResponse;
  if (!response.ok) {
    throw new Error(response.code === 'ADAPTER_UNAVAILABLE'
      ? 'Chưa có adapter cho trang này. Chuyển sang tab “Nhập tay” để kiểm tra listing.'
      : 'Không tìm thấy dữ liệu listing trên trang hiện tại.');
  }
  if (!response.listing) throw new Error('Adapter không trả về dữ liệu listing.');
  return { tabId, listing: response.listing, fieldSnapshots: response.fieldSnapshots ?? {} };
}

async function submitCheck(
  marketplace: Marketplace,
  listing: MarketplaceListingInput,
  manualMode: boolean,
  fieldSnapshots: Record<string, string> = {},
): Promise<void> {
  if (!status || !results) return;
  const version = ++checkVersion;
  results.replaceChildren();
  status.textContent = 'Đang kiểm tra quy tắc và nhãn hiệu…';
  try {
    await Promise.all([productReady, marketplaceReady]);
    if (version !== checkVersion) return;
    rememberMarketplace(marketplace);
    const productType = productSelect?.value;
    const request: TrademarkCheckRequest = { marketplace, listing, ...(productType ? { product_type: productType } : {}) };
    const bundle = await sendMessage<CheckBundleResult>({ type: 'CHECK_LISTING', request, limits: true });
    if (version !== checkVersion) return;
    renderCheckResults(results, bundle.rules, bundle.trademark, bundle.trademarkState, listing, bundle.limits, fieldSnapshots, manualMode, bundle);
    status.textContent = bundle.limitsMessage ?? 'Đã hoàn tất lượt kiểm tra.';
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Không thể kiểm tra listing.';
    if (version !== checkVersion) return;
    renderCheckResults(results, null, null, 'unavailable', listing, [], {}, manualMode,
      { rulesMessage: message, trademarkMessage: message });
    status.textContent = '';
  }
}

async function checkListing(): Promise<void> {
  if (!checkButton || !status) return;
  checkButton.disabled = true;
  const version = checkVersion;
  status.textContent = 'Đang đọc listing qua marketplace adapter…';
  try {
    const { tabId, listing, fieldSnapshots } = await getListing();
    if (version !== checkVersion) return;
    currentTabId = tabId;
    activeMode = 'adapter';
    await submitCheck('ETSY', listing, false, fieldSnapshots);
  } catch (error) {
    if (version === checkVersion) status.textContent = error instanceof Error ? error.message : 'Không thể kiểm tra listing.';
  } finally {
    checkButton.disabled = false;
  }
}

async function handleResultClick(event: Event, tabId: number | undefined, manualMode: boolean): Promise<void> {
  if (!(event.target instanceof HTMLElement)) return;
  const button = event.target.closest<HTMLButtonElement>('button');
  if (!button) return;
  if (button.dataset.action === 'trademark-feedback') {
    const checkId = button.dataset.checkId;
    if (!checkId) return;
    button.disabled = true;
    try {
      await sendMessage({ type: 'TRADEMARK_FEEDBACK', checkId, findingIndex: Number(button.dataset.findingIndex) });
      button.textContent = 'Đã báo nhầm';
    } catch (error) {
      if (status && button.isConnected) status.textContent = error instanceof Error ? error.message : 'Không gửi được phản hồi.';
      button.disabled = false;
    }
    return;
  }
  if (button.dataset.action === 'copy-suggestion') {
    const value = button.dataset.proposedValue;
    if (value === undefined) return;
    try {
      await navigator.clipboard.writeText(value);
      if (status) status.textContent = 'Đã sao chép giá trị đề xuất.';
    } catch {
      if (status) status.textContent = 'Không thể sao chép. Hãy kiểm tra quyền clipboard của trình duyệt.';
    }
    return;
  }
  if (manualMode || tabId === undefined) return;
  const fieldPath = button.dataset.field;
  if (!fieldPath) return;
  if (button.dataset.action === 'apply-suggestion') {
    const field = fieldPath;
    const index = Number(button.dataset.index);
    const value = button.dataset.proposedValue;
    const expectedValue = button.dataset.expectedValue;
    if (!['title', 'description', 'tags', 'price', 'quantity', 'personalization'].includes(field)
      || !Number.isInteger(index) || index < 0 || value === undefined || expectedValue === undefined) return;
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        type: 'FILL_SUGGESTION',
        field,
        index,
        value,
        expectedValue,
      }) as MarketplaceContentResponse;
      if (response.ok && response.filled) {
        if (status) status.textContent = 'Đã điền gợi ý. Chưa lưu và chưa chạy kiểm tra lại.';
      } else if (!response.ok && response.code === 'FIELD_CHANGED') {
        if (status) status.textContent = 'Ô đã thay đổi từ lúc kiểm tra. Hãy chạy Check thủ công trước khi áp dụng gợi ý.';
      } else {
        if (status) status.textContent = 'Không thể điền gợi ý vào trường này.';
      }
    } catch {
      if (status) status.textContent = 'Không thể gửi gợi ý tới trang listing hiện tại.';
    }
    return;
  }

  const targetField = findingTarget(fieldPath);
  if (!targetField) return;
  try {
    await chrome.tabs.sendMessage(tabId, {
      type: 'LOCATE_FINDING',
      field: targetField.field,
      index: targetField.index,
    });
  } catch {
    if (status) status.textContent = 'Không thể chuyển tới trường trên trang listing hiện tại.';
  }
}

checkButton?.addEventListener('click', () => { void checkListing(); });
function renderManualFields(marketplace: Marketplace): void {
  if (!manualFields) return;
  type FieldSpec = { field: string; label: string; multiline: boolean; codes?: readonly string[]; defaultCode?: string };
  const fieldSpecs: FieldSpec[] = marketplace === 'ETSY'
    ? [
        { field: 'title', label: 'Tiêu đề', multiline: false },
        { field: 'tags', label: 'Thẻ (phân tách bằng dấu phẩy)', multiline: true },
        { field: 'description', label: 'Mô tả', multiline: true },
        { field: 'category', label: 'Danh mục (tên hoặc taxonomy_id)', multiline: false },
        { field: 'who_made', label: 'Ai làm ra (who_made)', multiline: false, codes: WHO_MADE_CODES, defaultCode: DEFAULT_WHO_MADE },
        { field: 'when_made', label: 'Làm khi nào (when_made)', multiline: false, codes: WHEN_MADE_CODES, defaultCode: DEFAULT_WHEN_MADE },
        { field: 'price', label: 'Giá (số thập phân, ví dụ 19.99)', multiline: false },
        { field: 'quantity', label: 'Số lượng (số nguyên ≥ 0)', multiline: false },
      ]
    : [
        { field: 'title', label: 'Tiêu đề', multiline: false },
        { field: 'brand', label: 'Thương hiệu', multiline: false },
        { field: 'bullet_points', label: 'Điểm nổi bật (mỗi dòng một mục)', multiline: true },
        { field: 'description', label: 'Mô tả', multiline: true },
        { field: 'search_terms', label: 'Từ khóa tìm kiếm', multiline: false },
        { field: 'product_type', label: 'Mã loại sản phẩm Amazon', multiline: false },
      ];
  manualFields.replaceChildren();
  for (const spec of fieldSpecs) {
    const id = `manual-${spec.field}`;
    const label = document.createElement('label');
    label.htmlFor = id;
    label.textContent = spec.label;
    if (spec.codes && spec.defaultCode) {
      manualFields.append(label, createCodeField(spec.field, spec.codes, spec.defaultCode));
      continue;
    }
    const input = spec.multiline ? document.createElement('textarea') : document.createElement('input');
    input.id = id;
    input.dataset.manualField = spec.field;
    if (spec.field === 'price') input.inputMode = 'decimal';
    if (spec.field === 'quantity') input.inputMode = 'numeric';
    manualFields.append(label, input);
  }
}

function readManualFields(): Record<string, string> {
  const values: Record<string, string> = {};
  manualFields?.querySelectorAll<HTMLElement>('[data-manual-field]').forEach((element) => {
    const field = element.dataset.manualField;
    if (!field) return;
    values[field] = element.dataset.codeField
      ? readCodeField(element)
      : (element as HTMLInputElement | HTMLTextAreaElement).value;
  });
  return values;
}

/** `importedFields` are the fields that had a TSV column, so only they can get the default-code reminder. */
function setManualFields(listing: MarketplaceListingInput, importedFields: readonly string[] = []): void {
  const record = listing as unknown as Record<string, unknown>;
  manualFields?.querySelectorAll<HTMLElement>('[data-manual-field]').forEach((element) => {
    const field = element.dataset.manualField;
    if (!field) return;
    const value = record[field];
    const text = Array.isArray(value) ? value.join(field === 'tags' ? ', ' : '\n')
      : typeof value === 'string' ? value
        : typeof value === 'number' ? String(value) : '';
    if (element.dataset.codeField) writeCodeField(element, text, importedFields.includes(field));
    else (element as HTMLInputElement | HTMLTextAreaElement).value = text;
  });
}

function setActiveTab(mode: Mode): void {
  if (activeMode !== mode) {
    checkVersion++;
    results?.replaceChildren();
    if (status) status.textContent = '';
  }
  activeMode = mode;
  if (adapterPanel) adapterPanel.hidden = mode !== 'adapter';
  if (manualPanel) manualPanel.hidden = mode !== 'manual';
  if (selectionPanel) selectionPanel.hidden = mode !== 'selection';
  selectionTab?.setAttribute('aria-selected', String(mode === 'selection'));
  adapterTabButton?.setAttribute('aria-selected', String(mode === 'adapter'));
  manualTabButton?.setAttribute('aria-selected', String(mode === 'manual'));
}

async function checkManualListing(): Promise<void> {
  if (!manualCheckButton || !status || !manualMarketplace) return;
  manualCheckButton.disabled = true;
  try {
    const marketplace = manualMarketplace.value as Marketplace;
    const customization = marketplace === 'AMAZON' ? customizationForm?.read() : undefined;
    const listing = normalizeManualListing(marketplace, readManualFields(), customization);
    currentTabId = undefined;
    activeMode = 'manual';
    await submitCheck(marketplace, listing, true);
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Không thể kiểm tra listing nhập tay.';
  } finally {
    manualCheckButton.disabled = false;
  }
}

async function parsePastedTsv(): Promise<void> {
  if (!status || !manualMarketplace || !tsvRowInput) return;
  try {
    const row = parseTsvRow(tsvRowInput.value);
    const settings = await sendMessage<{ tsvColumnMapping: typeof DEFAULT_TSV_COLUMN_MAPPING }>({ type: 'GET_SETTINGS' });
    const marketplace = manualMarketplace.value as Marketplace;
    const mapping = settings.tsvColumnMapping ?? DEFAULT_TSV_COLUMN_MAPPING;
    const listing = mapTsvRow(row, marketplace, mapping);
    setManualFields(listing, mapping[marketplace]);
    status.textContent = 'Đã điền các trường từ hàng TSV. Kiểm tra nội dung rồi bấm Kiểm tra listing nhập tay.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Không thể đọc hàng TSV.';
  }
}

function showMarketplaceFields(marketplace: Marketplace): void {
  renderManualFields(marketplace);
  // Like the other manual fields, customization is cleared when the marketplace changes, and only Amazon has it.
  customizationForm?.reset();
  if (customizationSection) customizationSection.hidden = marketplace !== 'AMAZON';
}

showMarketplaceFields('ETSY');
manualMarketplace?.addEventListener('change', () => showMarketplaceFields(manualMarketplace.value as Marketplace));
adapterTabButton?.addEventListener('click', () => setActiveTab('adapter'));
manualTabButton?.addEventListener('click', () => setActiveTab('manual'));
manualCheckButton?.addEventListener('click', () => { void checkManualListing(); });
parseTsvButton?.addEventListener('click', () => { void parsePastedTsv(); });
results?.addEventListener('click', (event) => { void handleResultClick(event, currentTabId, activeMode !== 'adapter'); });

async function exportFixture(): Promise<void> {
  if (!status) return;
  status.textContent = 'Đang tạo fixture đã làm sạch…';
  try {
    const tabId = await injectEtsyBridge();
    const response = await chrome.tabs.sendMessage(tabId, { type: 'EXPORT_FIXTURE_DOM' }) as MarketplaceContentResponse;
    if (!response.ok || !response.html) throw new Error('Không thể đọc DOM của trang hiện tại.');
    const url = URL.createObjectURL(new Blob([response.html], { type: 'text/html;charset=utf-8' }));
    await chrome.downloads.download({ url, filename: 'listing-guard-fixture.html', saveAs: true });
    status.textContent = 'Đã tải fixture đã làm sạch. Kiểm tra file trước khi gửi.';
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    status.textContent = 'Không thể xuất fixture. Hãy mở trang soạn Etsy trong tab hiện tại.';
  }
}

setActiveTab(activeMode);
if (__DEV_FIXTURE_CAPTURE__) {
  if (adapterTabButton) adapterTabButton.hidden = false;
  const exportButton = document.createElement('button');
  exportButton.type = 'button';
  exportButton.className = 'secondary';
  exportButton.textContent = 'Xuất fixture';
  exportButton.addEventListener('click', () => { void exportFixture(); });
  checkButton?.insertAdjacentElement('afterend', exportButton);
}

async function checkSelection(): Promise<void> {
  if (!selectionText || !selectionMarketplace || !results || !status) return;
  const version = ++checkVersion;
  const text = selectionText.value;
  results.replaceChildren();
  status.textContent = 'Đang kiểm tra nhãn hiệu…';
  let listing: MarketplaceListingInput;
  try {
    listing = selectionListing(text);
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Văn bản không hợp lệ.';
    return;
  }
  await Promise.all([productReady, marketplaceReady]);
  if (version !== checkVersion) return;
  const marketplace = selectionMarketplace.value as Marketplace;
  const productType = productSelect?.value;
  rememberMarketplace(marketplace);
  try {
    const trademark = await sendMessage<TrademarkCheckResult>({ type: 'CHECK_SELECTION', text, marketplace, productType });
    if (version !== checkVersion) return;
    renderCheckResults(results, null, trademark, 'complete', listing, [], {}, true, { trademarkOnly: true });
    status.textContent = '';
  } catch (error) {
    if (version !== checkVersion) return;
    const message = error instanceof Error ? error.message : 'Không thể kiểm tra nhãn hiệu.';
    renderCheckResults(results, null, null, 'unavailable', listing, [], {}, true,
      { trademarkOnly: true, trademarkMessage: message });
    status.textContent = '';
  }
}

selectionTab?.addEventListener('click', () => setActiveTab('selection'));
selectionButton?.addEventListener('click', () => { void checkSelection(); });
selectionText?.addEventListener('input', () => {
  checkVersion++;
  results?.replaceChildren();
  if (status) status.textContent = '';
});

async function listenForSelections(): Promise<void> {
  const { id } = await chrome.windows.getCurrent();
  if (id === undefined || !selectionText) return;
  const windowId = id;
  const textarea = selectionText;
  async function receive(): Promise<void> {
    const text = await sendMessage<string | null>({ type: 'TAKE_SELECTION', windowId });
    if (text === null) return;
    setActiveTab('selection');
    textarea.value = text;
    void checkSelection();
  }
  function readPending(): void {
    void receive().catch(() => {
      if (status) status.textContent = 'Không đọc được văn bản đã chọn.';
    });
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes[selectionStorageKey(windowId)]?.newValue !== undefined) readPending();
  });
  readPending();
}

void listenForSelections().catch(() => {
  if (status) status.textContent = 'Không tìm thấy cửa sổ để nhận văn bản đã chọn.';
});

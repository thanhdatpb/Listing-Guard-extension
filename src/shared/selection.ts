export const selectionStorageKey = (windowId: number): string => `listingGuardSelection:${windowId}`;
export const marketplacePreferenceKey = 'listingGuardLastMarketplace';

export const selectionLimitMessage = 'Văn bản vượt quá 5.000 ký tự. Hãy chọn hoặc dán đoạn ngắn hơn.';

export function selectionListing(text: string): { title: string } | { description: string } {
  if (!text.trim()) throw new Error('Hãy chọn hoặc dán văn bản cần kiểm tra.');
  const length = [...text].length;
  if (length > 5000) throw new Error(selectionLimitMessage);
  return length <= 200 ? { title: text } : { description: text };
}

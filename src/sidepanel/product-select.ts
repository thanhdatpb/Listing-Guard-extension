const products = {
  '': 'Khác / không rõ',
  apparel: 'Quần áo',
  mug: 'Cốc',
  poster: 'Áp phích',
  sticker: 'Nhãn dán',
  phone_case: 'Ốp điện thoại',
  jewelry: 'Trang sức',
  bag: 'Túi',
  furniture_decor: 'Nội thất và đồ trang trí',
  fabric: 'Vải',
  toy: 'Đồ chơi',
};

const storageKey = 'listingGuardTrademarkProduct';

export async function configureProductSelect(select: HTMLSelectElement): Promise<void> {
  select.replaceChildren(...Object.entries(products).map(([value, label]) => new Option(label, value)));
  select.disabled = true;
  try {
    const saved = (await chrome.storage.local.get(storageKey))[storageKey];
    if (typeof saved === 'string' && Object.hasOwn(products, saved)) select.value = saved;
  } catch {
    // The default remains available when storage cannot be read.
  } finally {
    select.disabled = false;
  }
  select.addEventListener('change', () => {
    void chrome.storage.local.set({ [storageKey]: select.value }).catch(() => {
      select.setCustomValidity('Không lưu được loại sản phẩm.');
      select.reportValidity();
      select.setCustomValidity('');
    });
  });
}

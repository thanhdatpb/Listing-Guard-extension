import type {
  CheckFinding,
  LimitView,
  RulesCheckResult,
  TrademarkCheckResult,
} from '../shared/api-types';

import type { EtsyListingInput, MarketplaceListingInput } from '../adapters/marketplace-adapter';

import type { ListingField } from '../adapters/marketplace-adapter';

export function findingTarget(fieldPath: string): { field: ListingField; index: number } | null {
  const indexed = /^(tags|personalization)\[(\d+)\]$/u.exec(fieldPath);
  if (indexed) return { field: indexed[1] as ListingField, index: Number(indexed[2]) };
  const personalization = /^personalization\.questions(?:\[(\d+)\])?(?:\.(?:question_text|instructions|options(?:\[\d+\])?|max_chars|required|max_files|type))?$/u.exec(fieldPath);
  if (personalization) return { field: 'personalization', index: Number(personalization[1] ?? 0) };
  if (['title', 'description', 'price', 'quantity'].includes(fieldPath)) {
    return { field: fieldPath as ListingField, index: 0 };
  }
  return null;
}

function snapshotValue(
  listing: EtsyListingInput,
  field: ListingField,
  index: number,
): string {
  if (field === 'title' || field === 'description') return listing[field] ?? '';
  if (field === 'tags') return listing.tags?.[index] ?? '';
  if (field === 'quantity') return listing.quantity === undefined ? '' : String(listing.quantity);
  if (field === 'price') {
    if (typeof listing.price === 'string' || typeof listing.price === 'number') return String(listing.price);
    if (listing.price && typeof listing.price === 'object') return String(listing.price.amount);
    return '';
  }
  return listing.personalization?.questions[index]?.question_text ?? '';
}

export type FindingGroup = 'ERROR' | 'WARNING' | 'INFO' | 'UNKNOWN';

export function groupFindings(findings: readonly CheckFinding[]): Record<FindingGroup, CheckFinding[]> {
  const groups: Record<FindingGroup, CheckFinding[]> = { ERROR: [], WARNING: [], INFO: [], UNKNOWN: [] };
  for (const finding of findings) {
    const severity = finding.severity;
    groups[severity === 'ERROR' || severity === 'WARNING' || severity === 'INFO' ? severity : 'UNKNOWN'].push(finding);
  }
  return groups;
}

const levels: Record<string, string> = {
  HIGH: 'Cần sửa ngay', ERROR: 'Cần sửa ngay', MEDIUM: 'Nên xem', WARNING: 'Nên xem',
  LOW: 'Thông tin tham khảo', INFO: 'Thông tin tham khảo',
};
const levelLabel = (value: string): string => Object.hasOwn(levels, value) ? levels[value] : 'Chưa rõ';

const fields: Record<string, string> = {
  title: 'Tiêu đề', description: 'Mô tả', tags: 'Thẻ', price: 'Giá', quantity: 'Số lượng',
  brand: 'Thương hiệu', search_terms: 'Từ khóa tìm kiếm', bullet_points: 'Điểm nổi bật',
  personalization: 'Cá nhân hóa', category: 'Danh mục', who_made: 'Người làm', when_made: 'Thời điểm làm',
  product_type: 'Loại sản phẩm', shop_name: 'Tên cửa hàng', customization: 'Tùy biến',
  materials: 'Chất liệu', images: 'Hình ảnh', item_highlights: 'Điểm nổi bật của sản phẩm', taxonomy_path: 'Đường dẫn danh mục',
};

function trademarkLevel(risk: string): string {
  return risk === 'LOW' || risk === 'MEDIUM' || risk === 'HIGH' ? levelLabel(risk) : 'Chưa rõ';
}

function fieldLabel(path: string): string {
  const [base] = path.split(/[.[]/u);
  const index = /\[(\d+)\]/u.exec(path);
  const label = Object.hasOwn(fields, base) ? fields[base] : 'Trường chưa rõ';
  return index ? `${label} ${Number(index[1]) + 1}` : label;
}

function disclosure(title: string): HTMLDetailsElement {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = title;
  details.append(summary);
  return details;
}

function countFor(value: string, unit: string): number | null {
  if (unit === 'CODE_POINTS') return [...value].length;
  if (unit === 'UTF8_BYTES') return new TextEncoder().encode(value).length;
  if (unit === 'WORDS') return value.trim() ? value.trim().split(/\s+/u).length : 0;
  return null;
}

export interface LimitCounter {
  field: string;
  current: number;
  limit: number;
  unit: string;
  sourceStatus: string;
}

export function buildLimitCounters(listing: MarketplaceListingInput, limits: readonly LimitView[]): LimitCounter[] {
  const counters: LimitCounter[] = [];
  const fields = listing as unknown as Record<string, unknown>;
  for (const limit of limits) {
    if (!limit.enabled || !Number.isFinite(limit.value)) continue;
    const indexed = /^(tags|bullet_points)\[(\d+)\]$/u.exec(limit.field);
    if (indexed && limit.kind === 'MAX_LENGTH' && limit.unit === 'CODE_POINTS') {
      const items = fields[indexed[1]];
      const value = Array.isArray(items) ? items[Number(indexed[2])] : undefined;
      if (typeof value === 'string') counters.push({
        field: limit.field, current: [...value].length, limit: limit.value, unit: limit.unit, sourceStatus: limit.sourceStatus,
      });
      continue;
    }
    const value = fields[limit.field];
    if (typeof value === 'string' && limit.kind === 'MAX_LENGTH') {
      const current = countFor(value, limit.unit);
      if (current !== null) counters.push({
        field: limit.field, current, limit: limit.value, unit: limit.unit, sourceStatus: limit.sourceStatus,
      });
    } else if (Array.isArray(value) && limit.kind === 'MAX_COUNT' && limit.unit === 'ITEMS') {
      counters.push({
        field: limit.field, current: value.length, limit: limit.value, unit: limit.unit, sourceStatus: limit.sourceStatus,
      });
    } else if (Array.isArray(value) && limit.kind === 'MAX_LENGTH' && limit.unit === 'CODE_POINTS') {
      for (const [index, item] of value.entries()) {
        if (typeof item === 'string') counters.push({
          field: `${limit.field}[${index}]`,
          current: [...item].length,
          limit: limit.value,
          unit: limit.unit,
          sourceStatus: limit.sourceStatus,
        });
      }
    }
  }
  return counters;
}

export function renderCheckResults(
  root: HTMLElement,
  rules: RulesCheckResult | null,
  trademark: TrademarkCheckResult | null,
  trademarkState: 'complete' | 'not-configured' | 'unavailable',
  listing: MarketplaceListingInput,
  limits: readonly LimitView[],
  fieldSnapshots: Readonly<Record<string, string>> = {},
  manualMode = false,
  messages: { rulesMessage?: string; trademarkMessage?: string; trademarkOnly?: boolean } = {},
): void {
  root.replaceChildren();
  const groups = groupFindings(rules?.findings ?? []);
  const trademarks = trademark?.findings ?? [];
  const count = (risk: string) => trademarks.filter((finding) => finding.risk === risk).length;
  const urgent = groups.ERROR.length + count('HIGH');
  const review = groups.WARNING.length + count('MEDIUM');
  const info = groups.INFO.length + count('LOW');
  const trademarkReason = trademarkState === 'not-configured' || trademark?.catalogStatus === 'NOT_CONFIGURED'
    ? messages.trademarkMessage ?? 'Danh mục nhãn hiệu chưa cấu hình.'
    : !trademark
      ? messages.trademarkMessage ?? 'Không nhận được kết quả nhãn hiệu.'
      : trademark.completeness === 'INCOMPLETE'
        ? 'Một số quy tắc nhãn hiệu chưa chạy xong.'
        : trademark.completeness !== 'COMPLETE' || trademark.catalogStatus !== 'SERVED'
          || trademarkLevel(trademark.riskLevel) === 'Chưa rõ'
          || trademarks.some((finding) => trademarkLevel(finding.risk) === 'Chưa rõ')
          ? 'Có kết quả nhãn hiệu chưa rõ.'
          : '';
  const rulesReason = messages.trademarkOnly ? '' : !rules
    ? messages.rulesMessage ?? 'Không nhận được kết quả quy tắc.'
    : rules.status !== 'COMPLETED' || groups.UNKNOWN.length
      ? 'Có kết quả quy tắc chưa hoàn tất hoặc chưa rõ.'
      : '';
  const reasons = [trademarkReason, rulesReason].filter(Boolean).filter((reason, index, all) => all.indexOf(reason) === index).join(' ');
  const summary = document.createElement('p');
  const overall = reasons ? 'Chưa kiểm đủ' : urgent || trademark?.riskLevel === 'HIGH' ? 'Cần sửa ngay'
    : review || trademark?.riskLevel === 'MEDIUM' ? 'Nên xem' : 'Ổn';
  summary.textContent = `${overall} · ${urgent} cần sửa · ${review} nên xem · ${info} tham khảo`;
  root.append(summary);
  if (reasons) {
    const reason = document.createElement('p');
    reason.textContent = reasons;
    root.append(reason);
  }

  const trademarkSection = document.createElement('section');
  trademarkSection.className = 'trademark-section';
  const paired = document.createElement('div');
  paired.className = 'paired-status';
  const risk = document.createElement('strong');
  risk.textContent = `Nhãn hiệu · ${trademarkReason ? 'Chưa kiểm đủ' : trademark?.riskLevel === 'LOW' ? 'Ổn' : trademarkLevel(trademark?.riskLevel ?? '')}`;
  paired.append(risk);
  if (rules?.readiness) {
    const readiness = document.createElement('strong');
    readiness.textContent = `Mức sẵn sàng · ${rules.readiness.score === null ? 'Chưa rõ' : `${rules.readiness.score}/100`}`;
    paired.append(readiness);
  }
  trademarkSection.append(paired);
  const disclaimer = document.createElement('p');
  disclaimer.textContent = trademark?.disclaimer
    || 'Kết quả chỉ là cảnh báo tham khảo, không phải kết luận pháp lý về việc một nội dung có vi phạm nhãn hiệu hay không.';
  trademarkSection.append(disclaimer);
  root.append(trademarkSection);

  const reference = disclosure(`Thông tin tham khảo (${info})`);
  const visibleMarks = new Map<string, HTMLElement>();
  const referenceMarks = new Map<string, HTMLElement>();
  for (const [index, finding] of trademarks.entries()) {
    const hidden = finding.risk === 'LOW';
    const mark = finding.mark || 'Cảnh báo theo ngữ cảnh';
    const marks = hidden ? referenceMarks : visibleMarks;
    let group = marks.get(mark);
    if (!group) {
      group = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = mark;
      group.append(heading);
      (hidden ? reference : trademarkSection).append(group);
      marks.set(mark, group);
    }
    const row = document.createElement('p');
    row.className = 'finding';
    row.textContent = [trademarkLevel(finding.risk), fieldLabel(finding.field), finding.snippet,
      finding.message, finding.suggestion].filter(Boolean).join(' · ');
    for (const source of finding.sourceLinks ?? []) {
      let url: URL;
      try { url = new URL(source.url); } catch { continue; }
      if (url.protocol !== 'https:') continue;
      const link = document.createElement('a');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = source.label || 'Xem nguồn';
      row.append(' ', link);
    }
    if (trademark?.checkId) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Báo nhầm';
      button.dataset.action = 'trademark-feedback';
      button.dataset.checkId = trademark.checkId;
      button.dataset.findingIndex = String(index);
      row.append(' ', button);
    }
    group.append(row);
  }

  for (const severity of ['ERROR', 'WARNING', 'UNKNOWN', 'INFO'] as const) {
    if (groups[severity].length === 0) continue;
    const section = document.createElement('section');
    const heading = document.createElement('h2');
    heading.textContent = `Quy tắc · ${levelLabel(severity)}`;
    section.append(heading);
    for (const finding of groups[severity]) {
      const row = document.createElement('div');
      row.className = 'finding-row';
      const target = manualMode ? null : findingTarget(finding.field);
      if (manualMode) {
        const message = document.createElement('p');
        message.className = 'finding';
        message.textContent = `${fieldLabel(finding.field)} · ${finding.message}`;
        row.append(message);
      } else {
        const locateButton = document.createElement('button');
        locateButton.type = 'button';
        locateButton.className = 'finding';
        locateButton.dataset.field = finding.field;
        locateButton.textContent = `${fieldLabel(finding.field)} · ${finding.message}`;
        row.append(locateButton);
      }

      if (finding.fix && typeof finding.fix.proposedValue === 'string') {
        if (manualMode) {
          const copyButton = document.createElement('button');
          copyButton.type = 'button';
          copyButton.className = 'copy-suggestion';
          copyButton.textContent = 'Sao chép giá trị đề xuất';
          copyButton.dataset.action = 'copy-suggestion';
          copyButton.dataset.proposedValue = finding.fix.proposedValue;
          row.append(copyButton);
        } else if (target) {
          const applyButton = document.createElement('button');
          applyButton.type = 'button';
          applyButton.className = 'apply-suggestion';
          applyButton.textContent = 'Điền gợi ý';
          applyButton.dataset.action = 'apply-suggestion';
          applyButton.dataset.field = target.field;
          applyButton.dataset.index = String(target.index);
          applyButton.dataset.proposedValue = finding.fix.proposedValue;
          applyButton.dataset.expectedValue = fieldSnapshots[finding.field]
            ?? snapshotValue(listing as EtsyListingInput, target.field, target.index);
          row.append(applyButton);
        }
      }
      section.append(row);
    }
    (severity === 'INFO' ? reference : root).append(section);
  }
  if (info) root.append(reference);

  const counters = buildLimitCounters(listing, limits);
  const optionalCounters = disclosure('Bộ đếm theo giới hạn API');
  const units: Record<string, string> = {
    CODE_POINTS: 'ký tự', UTF8_BYTES: 'byte UTF-8', WORDS: 'từ', ITEMS: 'mục', OCCURRENCES: 'lần',
  };
  for (const counter of counters) {
    const line = document.createElement('p');
    const unit = Object.hasOwn(units, counter.unit) ? units[counter.unit] : 'đơn vị chưa rõ';
    line.textContent = `${fieldLabel(counter.field)} · ${counter.current} / ${counter.limit} ${unit}`;
    if (counter.current > counter.limit) {
      line.textContent += ' · Vượt giới hạn';
      root.append(line);
    } else {
      optionalCounters.append(line);
    }
  }
  if (optionalCounters.childElementCount > 1) root.append(optionalCounters);
}

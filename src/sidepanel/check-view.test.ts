import { describe, expect, it } from 'vitest';
import { buildLimitCounters, findingTarget, groupFindings, renderCheckResults } from './check-view';
import type { CheckFinding, LimitView, RulesCheckResult, TrademarkFinding } from '../shared/api-types';

const finding = (severity: CheckFinding['severity'], ruleId: string): CheckFinding => ({
  ruleId, source: 'RULE', severity, field: 'title', value: null, message: ruleId, suggestion: '', fix: null,
});

describe('side panel check view', () => {
  it('groups rule findings by their API severity without rewriting the severity', () => {
    const groups = groupFindings([finding('ERROR', 'one'), finding('WARNING', 'two'), finding('INFO', 'three')]);
    expect(groups.ERROR.map((item) => item.ruleId)).toEqual(['one']);
    expect(groups.WARNING.map((item) => item.ruleId)).toEqual(['two']);
    expect(groups.INFO.map((item) => item.ruleId)).toEqual(['three']);
  });

  it('maps API personalization field paths through the adapter contract', () => {
    expect(findingTarget('personalization.questions[2].question_text')).toEqual({ field: 'personalization', index: 2 });
    expect(findingTarget('personalization.questions')).toEqual({ field: 'personalization', index: 0 });
    expect(findingTarget('tags[1]')).toEqual({ field: 'tags', index: 1 });
    expect(findingTarget('unmapped.field')).toBeNull();
  });

  it('uses API limits and units for counters', () => {
    const limits: LimitView[] = [
      { field: 'title', kind: 'MAX_LENGTH', value: 12, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED', enabled: true },
      { field: 'tags', kind: 'MAX_COUNT', value: 7, unit: 'ITEMS', sourceStatus: 'SECONDARY', enabled: true },
      { field: 'tags', kind: 'MAX_LENGTH', value: 5, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED', enabled: true },
      { field: 'description', kind: 'MAX_LENGTH', value: 4, unit: 'WORDS', sourceStatus: 'VERIFIED', enabled: true },
      { field: 'title', kind: 'MAX_LENGTH', value: 3, unit: 'CODE_POINTS', sourceStatus: 'UNVERIFIED', enabled: false },
    ];
    expect(buildLimitCounters({ title: 'Hi 🧵', description: 'one two three', tags: ['a', 'b'] }, limits)).toEqual([
      { field: 'title', current: 4, limit: 12, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED' },
      { field: 'tags', current: 2, limit: 7, unit: 'ITEMS', sourceStatus: 'SECONDARY' },
      { field: 'tags[0]', current: 1, limit: 5, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED' },
      { field: 'tags[1]', current: 1, limit: 5, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED' },
      { field: 'description', current: 3, limit: 4, unit: 'WORDS', sourceStatus: 'VERIFIED' },
    ]);
  });

  it('counts Amazon fields using the selected API limits', () => {
    const limits: LimitView[] = [
      { field: 'title', kind: 'MAX_LENGTH', value: 80, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED', enabled: true },
      { field: 'bullet_points', kind: 'MAX_COUNT', value: 5, unit: 'ITEMS', sourceStatus: 'SECONDARY', enabled: true },
      { field: 'bullet_points', kind: 'MAX_LENGTH', value: 20, unit: 'CODE_POINTS', sourceStatus: 'UNVERIFIED', enabled: true },
    ];
    expect(buildLimitCounters({ title: 'Bag', bullet_points: ['Lightweight', 'Durable'] }, limits)).toEqual([
      { field: 'title', current: 3, limit: 80, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED' },
      { field: 'bullet_points', current: 2, limit: 5, unit: 'ITEMS', sourceStatus: 'SECONDARY' },
      { field: 'bullet_points[0]', current: 11, limit: 20, unit: 'CODE_POINTS', sourceStatus: 'UNVERIFIED' },
      { field: 'bullet_points[1]', current: 7, limit: 20, unit: 'CODE_POINTS', sourceStatus: 'UNVERIFIED' },
    ]);
  });

  it('keeps INCOMPLETE and UNKNOWN visible and pairs readiness with trademark status', () => {
    document.body.innerHTML = '<div id="results"></div>';
    const rules: RulesCheckResult = {
      checkId: 'rules-id', status: 'COMPLETED', marketplace: 'ETSY', cached: false, findings: [],
      readiness: { score: null, ready: false, status: 'INCOMPLETE', version: 'v1' },
    };
    renderCheckResults(document.querySelector('#results')!, rules, {
      checkId: 'mark-id', catalogStatus: 'SERVED', completeness: 'INCOMPLETE', riskLevel: 'UNKNOWN', disclaimer: 'Disclaimer', findings: [],
    }, 'complete', {}, []);
    expect(document.querySelector('.paired-status')?.textContent).toContain('Nhãn hiệu · Chưa kiểm đủ');
    expect(document.querySelector('.paired-status')?.textContent).toContain('Mức sẵn sàng · Chưa rõ');
    expect(document.querySelector('.trademark-section')?.textContent).toContain('Disclaimer');
  });

  it('renders an explicit apply button with the check-time value for verified fixes', () => {
    document.body.innerHTML = '<div id="results"></div>';
    const rules: RulesCheckResult = {
      checkId: 'rules-id', status: 'COMPLETED', marketplace: 'ETSY', cached: false,
      findings: [{
        ...finding('WARNING', 'title_fix'),
        fix: { action: 'REPLACE', description: 'Shorten title', proposedValue: 'Suggested title' },
      }],
      readiness: null,
    };
    renderCheckResults(document.querySelector('#results')!, rules, null, 'not-configured', { title: 'Original title' }, []);

    const button = document.querySelector<HTMLButtonElement>('[data-action="apply-suggestion"]');
    expect(button?.textContent).toBe('Điền gợi ý');
    expect(button?.dataset.field).toBe('title');
    expect(button?.dataset.expectedValue).toBe('Original title');
    expect(button?.dataset.proposedValue).toBe('Suggested title');
  });

  it('offers no copy or apply control for a REMOVE fix, whose proposedValue is null in the contract', () => {
    document.body.innerHTML = '<div id="results"></div>';
    const rules: RulesCheckResult = {
      checkId: 'rules-id', status: 'COMPLETED', marketplace: 'ETSY', cached: false,
      findings: [{
        ...finding('WARNING', 'title_repeated_words'),
        fix: { action: 'REMOVE', description: 'Remove the repeated word', proposedValue: null },
      }],
      readiness: null,
    };
    for (const manualMode of [false, true]) {
      renderCheckResults(document.querySelector('#results')!, rules, null, 'not-configured', { title: 'Mug mug' }, [], {}, manualMode);
      expect(document.querySelector('[data-action="apply-suggestion"]')).toBeNull();
      expect(document.querySelector('[data-action="copy-suggestion"]')).toBeNull();
      expect(document.querySelector('.finding-row')?.textContent).toContain('title_repeated_words');
    }
  });

  it('renders manual findings without field navigation or apply controls', () => {
    document.body.innerHTML = '<div id="results"></div>';
    const rules: RulesCheckResult = {
      checkId: 'rules-id', status: 'COMPLETED', marketplace: 'AMAZON', cached: false,
      findings: [{
        ...finding('WARNING', 'title_fix'),
        fix: { action: 'REPLACE', description: 'Change title', proposedValue: 'Suggested title' },
      }],
      readiness: null,
    };
    renderCheckResults(document.querySelector('#results')!, rules, null, 'not-configured', {
      title: 'Original title', brand: 'Acme',
    }, [], {}, true);

    expect(document.querySelector('button.finding')).toBeNull();
    expect(document.querySelector('[data-action="apply-suggestion"]')).toBeNull();
    expect(document.querySelector('[data-action="copy-suggestion"]')?.textContent).toBe('Sao chép giá trị đề xuất');
  });
});

it('groups visible marks, preserves feedback indices and accepts only HTTPS source links', () => {
  const root = document.createElement('div');
  const row: TrademarkFinding = {
    mark: 'Sample mark', snippet: 'matched text', message: 'Lý do', suggestion: '', risk: 'HIGH',
    field: 'title', matchType: 'EXACT',
    sourceLinks: [
      { sourceId: '1', label: 'Nguồn', url: 'https://example.test/record' },
      { sourceId: '2', label: 'Loại', url: 'http://example.test/record' },
    ],
  };
  renderCheckResults(root, {
    checkId: 'rules', status: 'COMPLETED', marketplace: 'ETSY', cached: false,
    findings: [finding('INFO', 'info rule'), finding('WARNING', 'visible rule')], readiness: null,
  }, {
    checkId: 'marks', catalogStatus: 'SERVED', completeness: 'COMPLETE', disclaimer: 'Disclaimer',
    riskLevel: 'HIGH', findings: [{ ...row, risk: 'LOW' }, row, row],
  }, 'complete', { title: 'ab', description: 'abc' }, [
    { field: 'title', kind: 'MAX_LENGTH', value: 1, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED', enabled: true },
    { field: 'description', kind: 'MAX_LENGTH', value: 10, unit: 'CODE_POINTS', sourceStatus: 'VERIFIED', enabled: true },
  ]);
  expect(root.firstElementChild?.textContent).toBe('Cần sửa ngay · 2 cần sửa · 1 nên xem · 2 tham khảo');
  expect(root.querySelectorAll('.trademark-section h3')).toHaveLength(1);
  expect([...root.querySelectorAll<HTMLButtonElement>('.trademark-section [data-finding-index]')]
    .map((button) => button.dataset.findingIndex)).toEqual(['1', '2']);
  expect(root.querySelector('a')?.outerHTML).toContain('target="_blank" rel="noopener"');
  expect(root.querySelector('a[href^="http:"]')).toBeNull();
  expect(root.querySelector('details')?.open).toBe(false);
  expect(root.querySelector('details')?.textContent).toContain('info rule');
  expect(root.querySelector('details:last-child')?.textContent).toContain('Mô tả · 3 / 10 ký tự');
  expect(root.textContent).toContain('Tiêu đề · 2 / 1 ký tự · Vượt giới hạn');
});

it('shows a missing catalog, a failed request and a future enum as incomplete', () => {
  const root = document.createElement('div');
  renderCheckResults(root, null, {
    checkId: 'marks', catalogStatus: 'NOT_CONFIGURED', completeness: 'INCOMPLETE', disclaimer: 'Disclaimer',
    riskLevel: 'LOW', findings: [{
      mark: null, snippet: 'text', message: 'Lý do', suggestion: '', risk: 'FUTURE' as TrademarkFinding['risk'],
      field: 'title', matchType: 'EXACT', sourceLinks: [],
    }],
  }, 'complete', {}, [], {}, true, { rulesMessage: 'Lỗi quy tắc' });
  expect(root.firstElementChild?.textContent).toMatch(/^Chưa kiểm đủ/u);
  expect(root.textContent).toContain('chưa cấu hình');
  expect(root.textContent).toContain('Chưa rõ');
  expect(root.textContent).toContain('Lỗi quy tắc');
  expect(root.querySelector('details')).toBeNull();
});

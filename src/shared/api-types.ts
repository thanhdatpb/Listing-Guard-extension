export interface ApiSettings {
  baseUrl: string;
  apiKey: string;
  cloudflareAccessClientId?: string;
  cloudflareAccessClientSecret?: string;
}

export interface PublicSettings {
  baseUrl: string;
  hasApiKey: boolean;
  hasCloudflareAccess: boolean;
  tsvColumnMapping: import('./tsv-mapping').TsvColumnMapping;
}

export interface UsageResponse {
  enforced: boolean;
  plan: string;
  monthlyQuota: number | null;
  used: number;
  remaining: number | null;
  periodStart: string;
  resetAt: string;
  packs: string[];
}

export interface ConnectionResult {
  health: { status: 'UP' };
  usage: UsageResponse;
}

export interface ListingCheckRequest {
  marketplace: import('./tsv-mapping').Marketplace;
  listing: import('../adapters/marketplace-adapter').MarketplaceListingInput;
}

export interface TrademarkCheckRequest {
  marketplace: import('./tsv-mapping').Marketplace;
  listing: import('../adapters/marketplace-adapter').MarketplaceListingInput;
  product_type?: string;
}

export interface TrademarkFeedback {
  checkId: string;
  findingIndex: number;
  pack: string;
  verdict: string;
}

export interface CheckFinding {
  ruleId: string;
  source: 'RULE' | 'LLM';
  severity: 'ERROR' | 'WARNING' | 'INFO';
  field: string;
  value: string | null;
  message: string;
  suggestion: string;
  fix: { action: 'REPLACE' | 'REMOVE'; description: string; proposedValue: string | null } | null;
}

export interface RulesCheckResult {
  checkId: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED';
  marketplace: string;
  cached: boolean;
  findings: CheckFinding[];
  readiness: { score: number | null; ready: boolean; status: string; version: string } | null;
}

export interface LimitView {
  field: string;
  kind: 'MAX_LENGTH' | 'MAX_COUNT' | 'MAX_BYTES' | 'MAX_OCCURRENCES' | string;
  value: number;
  unit: 'CODE_POINTS' | 'ITEMS' | 'WORDS' | 'UTF8_BYTES' | 'OCCURRENCES' | string;
  sourceStatus: 'VERIFIED' | 'SECONDARY' | 'UNVERIFIED' | string;
  enabled: boolean;
}

export interface RulesetLimitsResult {
  marketplace: string;
  limits: LimitView[];
}

export interface CheckBundleResult {
  rules: RulesCheckResult | null;
  rulesMessage?: string;
  limits: LimitView[];
  limitsMessage?: string;
  trademark: TrademarkCheckResult | null;
  trademarkState: 'complete' | 'not-configured' | 'unavailable';
  trademarkMessage?: string;
}

export interface SourceLink {
  sourceId: string;
  label: string;
  url: string;
}

export interface TrademarkFinding {
  mark: string | null;
  snippet: string;
  sourceLinks: SourceLink[];
  matchType: 'EXACT' | 'PHRASE' | 'FUZZY' | 'PLURAL' | 'SOUND_ALIKE' | 'WORD_ORDER_VARIANT' | 'CONTEXT';
  field: string;
  risk: 'LOW' | 'MEDIUM' | 'HIGH' | 'UNKNOWN';
  message: string;
  suggestion: string;
}

export interface TrademarkCheckResult {
  catalogStatus: 'SERVED' | 'NOT_CONFIGURED';
  checkId: string;
  completeness: 'COMPLETE' | 'INCOMPLETE';
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'UNKNOWN';
  disclaimer: string;
  findings: TrademarkFinding[];
}

export type ExtensionMessage =
  | { type: 'GET_SETTINGS' }
  | {
      type: 'SAVE_SETTINGS';
      settings: {
        baseUrl: string;
        apiKey?: string;
        cloudflareAccessClientId?: string;
        cloudflareAccessClientSecret?: string;
      };
    }
  | { type: 'CHECK_CONNECTION' }
  | { type: 'SAVE_TSV_COLUMN_MAPPING'; mapping: import('./tsv-mapping').TsvColumnMapping }
  | { type: 'CHECK_LISTING'; request: TrademarkCheckRequest; limits: true }
  | { type: 'TAKE_SELECTION'; windowId: number }
  | { type: 'CHECK_SELECTION'; text: string; marketplace: import('./tsv-mapping').Marketplace; productType?: string }
  | { type: 'TRADEMARK_FEEDBACK'; checkId: string; findingIndex: number };

export type ExtensionMessageResponse<T = undefined> =
  | { ok: true; data: T }
  | { ok: false; error: { message: string; requestId?: string; code?: string } };

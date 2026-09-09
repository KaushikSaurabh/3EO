import type { Kysely } from "kysely";
import type { Database } from "@3eo/db";

export interface UsageRecorder {
  record(source: "dataforseo" | "llm" | "elmo", costUsd: number): Promise<void>;
}

export interface Logger {
  info(msg: string, meta?: Record<string, unknown>): void;
  warn(msg: string, meta?: Record<string, unknown>): void;
  error(msg: string, meta?: Record<string, unknown>): void;
}

export interface HtmlFetcher {
  fetchHtml(url: string): Promise<string>;
}

export interface PsiMetrics {
  performanceScore: number | null; // 0-100
  lcp: number | null; // ms
  cls: number | null; // score
  inp: number | null; // ms
  fid: number | null; // ms
  source: "field" | "lab";
}

export interface PsiResult {
  strategy: "mobile" | "desktop";
  url: string;
  metrics: PsiMetrics;
}

export interface PsiClient {
  runPageSpeed(
    url: string,
    strategy?: "mobile" | "desktop"
  ): Promise<PsiResult>;
}

export interface CruxClient {
  queryRecord(
    url: string,
    formFactor?: "PHONE" | "DESKTOP" | "TABLET"
  ): Promise<PsiMetrics | null>;
}

export interface GscSitemapInfo {
  path: string;
  lastSubmitted?: string;
  isPending?: boolean;
  isSitemapsIndex?: boolean;
  type?: string;
  lastDownloaded?: string;
  warnings?: string;
  errors?: string;
}

export interface GscClient {
  fetchSearchAnalytics(
    siteUrl: string,
    range: { startDate: string; endDate: string }
  ): Promise<GscSearchAnalyticsRow[]>;
  inspectUrl(siteUrl: string, inspectionUrl: string): Promise<GscUrlInspectionResult>;
  getSitemap?(
    siteUrl: string,
    feedpath: string
  ): Promise<GscSitemapInfo | null>;
}

export interface GscSearchAnalyticsRow {
  date: string; // ISO date, e.g. "2026-08-30"
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscUrlInspectionResult {
  inspectionUrl: string;
  verdict?: string; // e.g. "PASS", "FAIL", "NEUTRAL", "PARTIAL"
  coverageState?: string; // e.g. "URL_IS_ON_GOOGLE", "BLOCKED_BY_ROBOTS_TXT", "NOT_FOUND_404", "EXCLUDED_BY_NOINDEX"
  indexingState?: string;
  robotsTxtState?: string;
  pageFetchState?: string;
  userCanonical?: string;
  googleCanonical?: string;
  lastCrawlTime?: string;
  mobileUsabilityVerdict?: string;
  mobileUsabilityIssues?: Array<{ issueType?: string; severity?: string; message?: string }>;
  richResultsVerdict?: string;
}

/**
 * Everything a step needs, injected — never read from process.env or a
 * module-level singleton inside /packages/tasks. Ambient state works with
 * one grant and one database (the pilot); it breaks silently the moment
 * credentials become per-tenant (BUILD_PLAN.md §1). Because every field
 * here is passed in, a step is testable with a fully fake ctx — no live
 * DB or live API credentials required.
 */
export interface CrawlingPageResult {
  url: string;
  statusCode: number;
  internalLinks: string[];
  images: Array<{
    src: string;
    alt: string | null;
    status: "present" | "missing" | "empty";
  }>;
}

export interface CrawlResult {
  startUrl: string;
  pages: CrawlingPageResult[];
  totalCrawled: number;
  robotsTxtBlockedCount?: number;
}

export interface CrawlOptions {
  maxPages?: number;
  maxDepth?: number;
  userAgent?: string;
}

export interface CrawlerClient {
  crawl(startUrl: string, options?: CrawlOptions): Promise<CrawlResult>;
}

/**
 * Result of a draft-then-lint-gate cycle (PRD.md: "must pass ai_tell_lint
 * before reaching Approve, capped retry then a lint_failed status ...
 * attempt count and lint output persisted"). `lintOutput` is the raw stdout
 * of the canonical linter (tools/ai_tell_lint.py in
 * github.com/KaushikSaurabh/RightWrite - the public "web-practice" skill
 * repo, vendored into scripts/ here since Jules sessions run against the
 * GitHub remote and can't reach a local client-folder path; run via
 * subprocess against a temp file - it's a shared cross-project tool, not
 * something Phase 2 re-implements in TS) - persisted verbatim so a human
 * reviewing a lint_failed artifact sees exactly what the tool flagged.
 */
export interface LlmDraftResult {
  content: string;
  attempts: number;
  lintPassed: boolean;
  lintOutput: string;
}

export interface LlmClient {
  /** Drafts content, running it through the ai_tell_lint gate with capped
   * retries; `lintPassed: false` on the final attempt means the caller
   * should surface a `lint_failed` status, not silently ship the draft. */
  draftWithLintGate(prompt: string, maxAttempts?: number): Promise<LlmDraftResult>;
}

export interface SerpResult {
  rankGroup: number;
  rankAbsolute: number;
  domain: string;
  title: string;
  url: string;
  description: string;
}

export interface BacklinksSummary {
  rank: number;
  backlinks: number;
  backlinksSpamScore: number;
  referringDomains: number;
}

export interface KeywordVolume {
  keyword: string;
  searchVolume: number;
  competition: string;
  cpc: number;
}

/**
 * DataForSEO client. Standard-queue SERP is a two-call async flow
 * (postSerpTask -> poll isSerpTaskReady -> getSerpResult) - deliberately no
 * polling/waiting logic inside these methods, since no task-module
 * step-runner convention for a multi-minute wait exists yet. Backlinks and
 * keyword-volume are Live-only (no Standard/async option exists for those
 * endpoints). Every method returns the real per-call `costUsd` DataForSEO's
 * own response reports, for usage_ledger (PRD.md §2) - never estimated.
 */
export interface DataforseoClient {
  postSerpTask(
    keyword: string,
    locationCode: number,
    languageCode: string
  ): Promise<{ data: string; costUsd: number }>;
  isSerpTaskReady(taskId: string): Promise<{ data: boolean; costUsd: number }>;
  getSerpResult(taskId: string): Promise<{ data: SerpResult[]; costUsd: number }>;
  fetchBacklinksSummary(target: string): Promise<{ data: BacklinksSummary; costUsd: number }>;
  fetchBulkSpamScores(targets: string[]): Promise<{ data: Record<string, number>; costUsd: number }>;
  fetchKeywordSearchVolume(
    keywords: string[],
    locationCode: number,
    languageCode: string
  ): Promise<{ data: KeywordVolume[]; costUsd: number }>;
}

export interface StepContext {
  tenantId: string;
  db: Kysely<Database>;
  logger: Logger;
  usage: UsageRecorder;
  clients: {
    gsc?: GscClient;
    ga4?: Ga4Client;
    psi?: PsiClient;
    crux?: CruxClient;
    crawler?: CrawlerClient;
    htmlFetcher?: HtmlFetcher;
    llm?: LlmClient;
    dataforseo?: DataforseoClient;
  };
}

export interface Ga4Client {
  fetchAnalytics(
    propertyId: string,
    range: { startDate: string; endDate: string }
  ): Promise<Ga4ReportRow[]>;
}

export interface Ga4ReportRow {
  date: string; // ISO date, e.g. "2026-08-30" or "YYYYMMDD"
  sessions: number;
  activeUsers: number;
  conversions: number;
  engagementRate: number;
}

/**
 * A named step in a task module. Steps run in array order and each one's
 * result is passed as `input` to the next — this is what lets Phase 5's
 * BullMQ Flow Producer schedule steps as independent, individually
 * retryable DAG nodes without rewriting the module (BUILD_PLAN.md §1).
 */
export interface Step<TIn = any, TOut = any> {
  name: string;
  run: (ctx: StepContext, input: TIn) => Promise<TOut>;
}

export interface TaskModule {
  taskId: string; // stable internal slug — see tasks.task_id in 0001_init.sql
  steps: Step[];
}

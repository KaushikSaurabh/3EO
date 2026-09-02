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

/**
 * Everything a step needs, injected — never read from process.env or a
 * module-level singleton inside /packages/tasks. Ambient state works with
 * one grant and one database (the pilot); it breaks silently the moment
 * credentials become per-tenant (BUILD_PLAN.md §1). Because every field
 * here is passed in, a step is testable with a fully fake ctx — no live
 * DB or live API credentials required.
 */
export interface StepContext {
  tenantId: string;
  db: Kysely<Database>;
  logger: Logger;
  usage: UsageRecorder;
  clients: {
    gsc?: GscClient;
    ga4?: Ga4Client;
    psi?: PsiClient;
  };
}

export interface GscClient {
  fetchSearchAnalytics(
    siteUrl: string,
    range: { startDate: string; endDate: string }
  ): Promise<GscSearchAnalyticsRow[]>;
}

export interface GscSearchAnalyticsRow {
  date: string; // ISO date, e.g. "2026-08-30"
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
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

export interface PsiClient {
  fetchPagespeed(
    url: string,
    strategy: "mobile" | "desktop"
  ): Promise<PsiResult>;
}

export interface PsiResult {
  url: string;
  strategy: "mobile" | "desktop";
  performanceScore: number;
  lcpMs: number;
  cls: number;
  inpMs: number;
  fcpMs: number;
  ttfbMs: number;
  observedAt: Date;
}

/**
 * A named step in a task module. Steps run in array order and each one's
 * result is passed as `input` to the next — this is what lets Phase 5's
 * BullMQ Flow Producer schedule steps as independent, individually
 * retryable DAG nodes without rewriting the module (BUILD_PLAN.md §1).
 */
export interface Step<TIn = unknown, TOut = unknown> {
  name: string;
  run: (ctx: StepContext, input: TIn) => Promise<TOut>;
}

export interface TaskModule {
  taskId: string; // stable internal slug — see tasks.task_id in 0001_init.sql
  steps: Step[];
}

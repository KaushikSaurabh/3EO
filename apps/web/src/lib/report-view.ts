// Display-side types and helpers for the report artifacts. The shapes mirror what the report tasks write
// (packages/tasks/src/monthly-report and audit-report, "version 2"). Stored JSON is untrusted input to
// the page, so the parse functions check the shape instead of casting.

export type Unit = "count" | "percent" | "position" | "ms" | "score" | "unitless";
export type Direction = "better" | "worse" | "flat" | "neutral" | "unknown";
export type Tier = "attention" | "worth" | "info";

export interface ReportMetric {
  key: string; label: string; dimension: string | null; unit: Unit;
  current: number | null; previous: number | null; delta: number | null; percentDelta: number | null;
  direction: Direction; sample: boolean; lowVolume: boolean; help: string;
}
export interface MonthlyReportView {
  version: 2;
  period: { start: string; end: string };
  previousPeriod: { start: string; end: string };
  sections: Array<{ id: string; title: string; metrics: ReportMetric[] }>;
  notes: string[];
  headline: { improvedMetricsCount: number; declinedMetricsCount: number; unchangedMetricsCount: number; sampleMetricsCount: number; totalMetricsTracked: number };
}
export interface AuditIssueView {
  taskId: string; taskLabel: string; findingType: string; title: string; why: string | null; fix: string | null;
  entityUrl: string | null; severity: string; tier: Tier; status: "open" | "resolved";
  firstSeen: string; lastSeen: string; newInPeriod: boolean; occurrences: number; note: string | null;
}
export interface AuditReportView {
  version: 2;
  period: { start: string; end: string };
  summary: { openIssues: number; resolvedIssues: number; newInPeriod: number; openByTier: Record<Tier, number>; openByTask: Array<{ taskId: string; label: string; open: number }> };
  issues: AuditIssueView[];
}
export interface BacklinkListView {
  target: string; fetchedAt: string; sample: boolean;
  items: Array<{ urlFrom: string; urlTo: string; anchor: string | null; dofollow: boolean | null; firstSeen: string | null; domainFromRank: number | null; backlinkSpamScore: number | null; isNew: boolean | null; isLost: boolean | null }>;
}

const rec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

export function parseMonthlyReport(value: unknown): MonthlyReportView | null {
  if (!rec(value) || value.version !== 2 || !Array.isArray(value.sections) || !rec(value.period) || !rec(value.previousPeriod) || !rec(value.headline) || !Array.isArray(value.notes)) return null;
  if (!value.sections.every((s) => rec(s) && Array.isArray(s.metrics))) return null;
  return value as unknown as MonthlyReportView;
}

export function parseAuditReport(value: unknown): AuditReportView | null {
  if (!rec(value) || value.version !== 2 || !Array.isArray(value.issues) || !rec(value.summary) || !rec(value.period)) return null;
  if (!rec(value.summary.openByTier) || !Array.isArray(value.summary.openByTask)) return null;
  return value as unknown as AuditReportView;
}

export function parseBacklinkList(value: unknown): BacklinkListView | null {
  if (!rec(value) || typeof value.target !== "string" || !Array.isArray(value.items)) return null;
  const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    target: value.target,
    fetchedAt: typeof value.fetchedAt === "string" ? value.fetchedAt : "",
    sample: value.sample === true,
    items: value.items.filter(rec).map((i) => ({
      urlFrom: String(i.urlFrom ?? ""), urlTo: String(i.urlTo ?? ""), anchor: str(i.anchor), dofollow: bool(i.dofollow),
      firstSeen: str(i.firstSeen), domainFromRank: num(i.domainFromRank), backlinkSpamScore: num(i.backlinkSpamScore),
      isNew: bool(i.isNew), isLost: bool(i.isLost),
    })),
  };
}

const nf = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

/** One number, in the unit a reader expects. null is "No data", never zero. */
export function formatValue(unit: Unit, value: number | null): string {
  if (value === null) return "No data";
  switch (unit) {
    case "count": return nf.format(value);
    case "percent": return `${value.toFixed(1)}%`;
    case "position": return value.toFixed(1);
    case "ms": return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${nf.format(value)} ms`;
    case "score": return nf.format(Math.round(value));
    case "unitless": return value.toFixed(3);
  }
}

/** The change in words first (so it survives greyscale and screen readers), the figure second. */
export function describeChange(m: Pick<ReportMetric, "direction" | "delta" | "percentDelta" | "unit" | "sample">): { label: string; detail: string } {
  if (m.sample) return { label: "Not compared", detail: "sample data" };
  if (m.direction === "unknown") return { label: "Not comparable", detail: "one period has no data" };
  if (m.direction === "flat") return { label: "No change", detail: "" };
  const sign = (m.delta ?? 0) > 0 ? "+" : "";
  const pct = m.percentDelta === null ? "" : `${sign}${m.percentDelta.toFixed(0)}%`;
  const abs = m.delta === null ? "" : `${sign}${formatValue(m.unit, m.delta).replace(/^-/, "−")}`;
  const detail = [pct, m.unit === "percent" || m.unit === "position" || m.unit === "ms" || m.unit === "score" || m.unit === "unitless" ? abs : ""].filter(Boolean).join(", ");
  const label = m.direction === "better" ? "Better" : m.direction === "worse" ? "Worse" : "Changed";
  return { label, detail };
}

export function monthYear(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** "October 2026" for a whole calendar month, the two dates for any other span, so a label never names the wrong month. */
export function periodLabel(p: { start: string; end: string }): string {
  const end = new Date(`${p.end}T00:00:00Z`);
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  const wholeMonth = p.start.slice(0, 7) === p.end.slice(0, 7) && p.start.endsWith("-01") && end.getUTCDate() === lastDay;
  return wholeMonth ? monthYear(p.start) : `${shortDate(p.start)} to ${shortDate(p.end)}`;
}

/** Reports stored before the wording changed name the data supplier in a note. The reader is told what matters: it is sample data. */
export function clientNote(note: string): string {
  return /dataforseo/i.test(note) ? "Backlink and keyword figures are sample data, not real measurements, and are left out of the better and worse counts. Do not act on them." : note;
}

export function shortDate(date: string | null): string {
  return date ? new Date(`${date.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "unknown";
}

export const TIER_TEXT: Record<Tier, { title: string; blurb: string }> = {
  attention: { title: "Needs attention", blurb: "Fix these first." },
  worth: { title: "Worth fixing", blurb: "Not urgent, but they hold the site back." },
  info: { title: "For your information", blurb: "No action needed unless you want to." },
};

/** "1 issue", "3 issues". */
export const plural = (n: number, one: string, many = `${one}s`) => `${nf.format(n)} ${n === 1 ? one : many}`;

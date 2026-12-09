import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { fetchLiveReport, reportCsv, reportPeriod } from "@/lib/live-report";

export const dynamic = "force-dynamic";

// The report for the chosen dates as a spreadsheet file. Same access rule as the page: a brand the person can see.
export async function GET(request: Request) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return new Response("Not found", { status: 404 });
  const query = new URL(request.url).searchParams;
  const period = reportPeriod({ from: query.get("from"), to: query.get("to") }, new Date());
  const csv = reportCsv(await fetchLiveReport(db, tenant.id, period));
  // The byte-order mark makes Excel read the file as UTF-8.
  return new Response(`﻿${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="report-${period.start}-to-${period.end}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

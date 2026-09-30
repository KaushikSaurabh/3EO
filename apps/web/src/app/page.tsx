import { fetchOverviewData } from "@/lib/data";
import { startDevDb, createDb } from "@3eo/db";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { LineChart } from "@/components/ui/tremor/LineChart";
import { FindingsTable } from "@/components/FindingsTable";

// This is required to force Next.js to not try to statically build this route
// since it relies on a local dev DB that might not be running during build time.
export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  // ponytail: preview-only tweak, same pattern apps/status already uses -
  // DATABASE_URL/SUPABASE_DATABASE_URL lets this show real pilot data
  // instead of an empty local seed, with zero setup. Not part of the
  // reviewed PR diff.
  const remoteUrl = process.env.DATABASE_URL || process.env.SUPABASE_DATABASE_URL;
  const db = remoteUrl ? createDb(remoteUrl) : (await startDevDb()).db;

  // Find the demo/pilot tenant ID - "Demo Tenant" locally, or the first
  // (only) real tenant when pointed at Supabase.
  const demoTenantRow = remoteUrl
    ? await db.selectFrom("tenants").select("id").executeTakeFirst()
    : await db.selectFrom("tenants").select("id").where("name", "=", "Demo Tenant").executeTakeFirst();
  const demoTenantId = demoTenantRow?.id || "";

  let data = { findings: [], metrics: [], artifacts: [] };
  if (demoTenantId) {
    data = await fetchOverviewData(db, demoTenantId) as any;
  }

  // Group metrics for the chart (using gsc_clicks as the primary example for Tremor-like structure)
  const chartDataMap = new Map();
  data.metrics.forEach((m: any) => {
    if (!chartDataMap.has(m.period_date)) {
      chartDataMap.set(m.period_date, { date: m.period_date });
    }
    const entry = chartDataMap.get(m.period_date);
    entry[m.metric_key] = parseFloat(m.value);
  });
  const chartData = Array.from(chartDataMap.values()).sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div className="space-y-8 max-w-7xl mx-auto">
      <div className="flex justify-between items-center">
        <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <Card className="col-span-1 md:col-span-2">
          <CardHeader>
            <CardTitle>Trends (GSC Performance)</CardTitle>
          </CardHeader>
          <CardContent>
            {chartData.length > 0 ? (
              <LineChart
                data={chartData}
                index="date"
                categories={["gsc_clicks", "gsc_impressions"]}
                colors={["#8884d8", "#82ca9d"]}
              />
            ) : (
              <div className="h-72 flex items-center justify-center text-gray-500">No metric data available</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Deliverables</CardTitle>
          </CardHeader>
          <CardContent>
             {data.artifacts.length > 0 ? (
                <div className="space-y-4">
                  {data.artifacts.map((artifact: any) => (
                    <div key={artifact.id} className="flex justify-between items-center text-sm border-b pb-2 last:border-0 last:pb-0">
                      <div>
                        <p className="font-medium capitalize">{artifact.kind.replace(/-/g, ' ')}</p>
                        <p className="text-gray-500 text-xs">{new Date(artifact.generated_at).toLocaleDateString()}</p>
                      </div>
                      <Badge variant={artifact.status === 'approved' ? 'default' : 'secondary'}>
                        {artifact.status.replace(/_/g, ' ')}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-gray-500 text-sm py-8 text-center">No recent artifacts</div>
              )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Attention Required (Open Findings)</CardTitle>
        </CardHeader>
        <CardContent>
          <FindingsTable data={data.findings} />
        </CardContent>
      </Card>

    </div>
  );
}

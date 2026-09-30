import { getOpenFindings, getTrendMetrics, getRecentArtifacts } from "@/lib/data";
import { FindingsTable } from "@/components/FindingsTable";
import { LineChart } from "@/components/ui/LineChart";
import { transformMetricsForChart } from "@/lib/data-transform";

export const dynamic = "force-dynamic";

export default async function OverviewPage() {
  const [findings, metrics, artifacts] = await Promise.all([
    getOpenFindings(),
    getTrendMetrics(),
    getRecentArtifacts(),
  ]);

  const chartData = transformMetricsForChart(metrics);

  return (
    <div className="p-8 space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Overview</h1>
        <p className="text-muted-foreground mt-2">
          Monitor your SEO, AEO, and GEO operations at a glance.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <section className="col-span-1 lg:col-span-2 border rounded-xl p-6 bg-card">
          <h2 className="text-xl font-semibold mb-4">Attention: Open Findings</h2>
          <FindingsTable data={findings} />
        </section>

        <section className="border rounded-xl p-6 bg-card">
          <h2 className="text-xl font-semibold mb-4">Trends (GSC Clicks)</h2>
          {chartData.length > 0 ? (
            <div className="h-[300px] w-full">
              <LineChart
                data={chartData}
                index="date"
                categories={["Clicks"]}
                colors={["blue"]}
                valueFormatter={(number: number) =>
                  Intl.NumberFormat("us").format(number).toString()
                }
              />
            </div>
          ) : (
            <div className="h-[300px] flex items-center justify-center text-muted-foreground bg-muted/20 rounded border border-dashed">
              No trend data available
            </div>
          )}
        </section>

        <section className="border rounded-xl p-6 bg-card">
          <h2 className="text-xl font-semibold mb-4">Recent Deliverables</h2>
          {artifacts.length > 0 ? (
            <div className="space-y-4">
              {artifacts.map((artifact) => (
                <div key={artifact.id} className="flex flex-col gap-1 border-b pb-4 last:border-0 last:pb-0">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">{artifact.kind}</span>
                    <span className="text-xs px-2 py-1 bg-muted rounded font-medium uppercase">
                      {artifact.status}
                    </span>
                  </div>
                  <div className="text-xs text-muted-foreground flex items-center justify-between mt-1">
                    <span>
                      Period: {artifact.period_start} to {artifact.period_end}
                    </span>
                    <span>
                      Generated: {new Date(artifact.generated_at).toLocaleDateString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-8 text-center text-muted-foreground">
              No recent deliverables found.
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
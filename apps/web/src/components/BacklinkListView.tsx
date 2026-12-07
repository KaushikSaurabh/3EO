import { webUrl } from "@/lib/finding-presentation";
import { plural, shortDate, type BacklinkListView as Backlinks } from "@/lib/report-view";

const host = (url: string) => { try { return new URL(url).host; } catch { return url; } };
// A stored URL is untrusted data: a malformed one must show as text, never crash the page.
const pathOf = (url: string, base: string) => { try { return new URL(url, base.includes("://") ? base : `https://${base}`).pathname || "/"; } catch { return url; } };

export function BacklinkListView({ list }: { list: Backlinks }) {
  return <section className="studio-content report" aria-labelledby="report-heading">
    <h2 id="report-heading">Links pointing to {host(list.target)}</h2>
    <p className="report-summary">{plural(list.items.length, "link")} from other sites{list.fetchedAt ? `, fetched ${shortDate(list.fetchedAt)}` : ""}.</p>
    {list.sample ? <p className="report-banner" role="note"><strong>Sample data.</strong> These links come from DataForSEO&rsquo;s test mode. They are not real links to this site, so do not act on them.</p> : null}
    {list.items.length === 0 ? <p className="finding-muted">No links were recorded.</p> : <div className="findings-table-wrap" role="region" aria-label="Backlinks" tabIndex={0}>
      <table className="findings-table report-table">
        <thead><tr><th scope="col">Linking page</th><th scope="col">Links to</th><th scope="col">Link text</th><th scope="col">Type</th><th scope="col" className="report-num">Source authority</th><th scope="col" className="report-num">Spam score</th><th scope="col">First seen</th></tr></thead>
        <tbody>{list.items.map((l, i) => {
          const from = webUrl(l.urlFrom);
          return <tr key={`${l.urlFrom}-${i}`}>
            <td>{from ? <a href={from} target="_blank" rel="noopener noreferrer">{host(l.urlFrom)}<span className="visually-hidden"> (opens in a new tab)</span></a> : l.urlFrom}{l.isNew ? <span className="report-chip">New</span> : null}{l.isLost ? <span className="report-chip">Lost</span> : null}</td>
            <td className="report-help">{l.urlTo ? pathOf(l.urlTo, list.target) : ""}</td>
            <td>{l.anchor ?? <span className="finding-muted">No text</span>}</td>
            <td>{l.dofollow === null ? "Unknown" : l.dofollow ? "Passes ranking credit" : "No ranking credit"}</td>
            <td className="report-num">{l.domainFromRank ?? "n/a"}</td>
            <td className="report-num">{l.backlinkSpamScore ?? "n/a"}</td>
            <td>{shortDate(l.firstSeen)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>}
    <p className="report-help">Source authority runs 0 to 100 (higher means a stronger linking site). Spam score runs 0 to 100 (lower is safer).</p>
  </section>;
}

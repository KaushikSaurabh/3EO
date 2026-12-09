import Link from "next/link";
import { db } from "@/lib/db";
import { fetchPilotTenant } from "@/lib/tenant-data";
import { ARTICLE_NOTICE, ARTICLE_STATUS_LABEL, canRequestArticle, fetchArticleRequests, fetchArticleUsage, fetchTopicSuggestions, isArticleNoticeCode } from "@/lib/article-requests";
import { timestamp } from "@/lib/finding-presentation";
import { cancelArticleAction, requestArticleAction, retryArticleAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function ArticlesPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const tenant = await fetchPilotTenant(db);
  if (!tenant) return <div><h1>No brand available</h1><p className="finding-muted">Your account has not been given access to a brand yet.</p></div>;

  const code = (await searchParams)?.notice;
  const notice = isArticleNoticeCode(code) ? ARTICLE_NOTICE[code] : null;
  const canRequest = canRequestArticle(tenant.role);
  const [usage, requests, suggestions] = await Promise.all([
    fetchArticleUsage(db, tenant.id),
    fetchArticleRequests(db, tenant.id),
    canRequest ? fetchTopicSuggestions(db, tenant.id) : Promise.resolve([]),
  ]);

  return <div className="findings-page studio-page">
    <header className="findings-heading">
      <div className="finding-tenant">{tenant.name}</div>
      <h1>Write an article</h1>
      <p>Choose a topic and the app writes a draft for you to review. Nothing is published, and every draft waits for your approval.</p>
    </header>
    <nav className="studio-views" aria-label="Studio views">
      <Link href="/studio">Content studio</Link>
      <Link href="/studio?kind=blog_post_draft">Blog post drafts</Link>
      <Link href="/studio/articles" aria-current="page">Write an article</Link>
    </nav>

    <p className="report-summary">{usage.used} of {usage.cap} articles used in {usage.monthLabel}. {usage.remaining === 0 ? "None left until next month." : `${usage.remaining} left.`}</p>
    {notice ? <p className={notice.ok ? "report-banner article-ok" : "report-banner"} role={notice.ok ? "status" : "alert"}>{notice.text}</p> : null}

    {!canRequest ? <p className="finding-muted">Your role can see articles but not request them. Owners, admins and editors can.</p>
      : usage.remaining === 0 ? <p className="finding-muted">This brand has used its {usage.cap} articles for {usage.monthLabel}.</p>
      : <>
        <section className="report-section" aria-labelledby="suggested-heading">
          <h3 id="suggested-heading">Suggested topics</h3>
          <p className="report-help">{suggestions.some((s) => s.source === "search")
            ? "Led by searches where your site already appears but is not on the first page. The rest come from the app’s research on your niche, the questions you track in AI answers, and your target keywords."
            : "Drawn from the app’s research on your niche, the questions you track in AI answers, and your target keywords. Suggestions based on searches that already show your site appear here once the site is shown often enough in Google results."}</p>
          {suggestions.length === 0 ? <p className="finding-muted">No suggestions right now. Enter your own topic below.</p> : <ul className="article-topics">
            {suggestions.map((s) => <li key={s.topic}>
              <form action={requestArticleAction}>
                <input type="hidden" name="topic" value={s.topic} />
                <div><strong>{s.topic}</strong><div className="report-help">{s.label}</div></div>
                <button type="submit" className="findings-button">Write this</button>
              </form>
            </li>)}
          </ul>}
        </section>
        <section className="report-section" aria-labelledby="custom-heading">
          <h3 id="custom-heading">Or choose your own topic</h3>
          <form action={requestArticleAction} className="article-custom">
            <label htmlFor="topic" className="report-help">The question or subject, in a sentence (8 to 200 characters)</label>
            <input id="topic" name="topic" type="text" required minLength={8} maxLength={200} autoComplete="off" />
            <button type="submit" className="findings-button">Write this article</button>
          </form>
        </section>
      </>}

    <section className="report-section" aria-labelledby="requests-heading">
      <h3 id="requests-heading">Your requests</h3>
      {requests.length === 0 ? <p className="finding-muted">No articles requested yet.</p> : <div className="findings-table-wrap" role="region" aria-label="Article requests" tabIndex={0}>
        <table className="findings-table">
          <thead><tr><th scope="col">Topic</th><th scope="col">Status</th><th scope="col">Requested</th><th scope="col">By</th><th scope="col">Result</th></tr></thead>
          <tbody>{requests.map((r) => <tr key={r.id}>
            <td>{r.topic}</td>
            <td>{ARTICLE_STATUS_LABEL[r.status] ?? r.status}</td>
            <td className="finding-date">{timestamp(r.requestedAt)}</td>
            <td>{r.requestedBy ?? <span className="finding-muted">Unknown</span>}</td>
            <td>
              {r.artifactId ? <Link href={`/studio/${r.artifactId}`}>Review the draft &rarr;</Link>
                : r.status === "failed" ? <span>{r.error ?? "No reason recorded."} <span className="finding-muted">This did not use one of your articles.</span></span>
                : r.status === "cancelled" ? <span className="finding-muted">Cancelled</span>
                : <span className="finding-muted">Not written yet</span>}
              {canRequest && r.status === "requested" ? <form action={cancelArticleAction} className="article-inline"><input type="hidden" name="requestId" value={r.id} /><button type="submit" className="findings-reset">Cancel</button></form> : null}
              {canRequest && r.status === "failed" ? <form action={retryArticleAction} className="article-inline"><input type="hidden" name="requestId" value={r.id} /><button type="submit" className="findings-reset">Try again</button></form> : null}
            </td>
          </tr>)}</tbody>
        </table>
      </div>}
    </section>
  </div>;
}

# DataForSEO alternatives review — settled before Phase 3

Requested by Johnny 2026-09-07: "we didn't discuss on dataforseo alternatives/competitors
- to get a real scope of what, where and how much we are investing. I'd like this
settled before we got into phase 3." Answers PRD.md §12 open item #2's vendor
question (the shadow *quality* comparison there is still separate, unstarted work -
this review settles *which vendor* and *what it costs*, not backlink-data accuracy).

## What Phase 3 actually needs (from PRD.md's pipeline/tiering section and cost-model table, plus BUILD_PLAN.md's Phase 3 bullet)

Three data types, at pilot scale (a handful of clients, not hundreds):
1. **Rank tracking / SERP data** - ~200-300 calls/client/month (PRD.md §10 estimate).
2. **Keyword volume data** - periodic keyword-gap refreshes, low call count.
3. **Backlink data + toxic-link ID** - periodic backlink-gap + spam-score pulls per client.

AI-citation tracking (Elmo) is a separate, already-decided line item - out of scope here.

## Source register

| # | Claim | Source (fetched 2026-09-07) | Tier |
|---|---|---|---|
| 1 | DataForSEO SERP API: Standard $0.0006/call, Priority $0.0012, Live $0.002; $50 min deposit, $1 free credit, no monthly fee | https://dataforseo.com/apis/serp-api/pricing (official, fetched directly) | Verified |
| 2 | DataForSEO Backlinks API: $0.024/request + $0.000036/row (max 1,000 rows/request); $100/mo commitment **removed** as of a July 1 2026 pricing update; Live-only, up to 2000 calls/min | https://dataforseo.com/pricing/backlinks/backlinks + https://dataforseo.com/update/pricing-update-in-dataforseo-apis (official) | Verified |
| 3 | DataForSEO spam-score (0-100, 18 signals) via `backlinks/bulk_spam_score/live`, up to 1,000 targets/request; **no native "toxic link" flag** - spam score is a proxy, not a unified toxicity classifier | https://dataforseo.com/help-center/what-is-spam-score-and-how-is-it-calculated + https://docs.dataforseo.com/v3/backlinks-bulk_spam_score-live/ (official docs) | Verified |
| 4 | DataForSEO Keywords Data (Google Ads): bulk up to 1,000 keywords/request, live-request cost billed per request regardless of keyword count within that array (sample: 3 keywords = $0.15/task in DataForSEO's own example) | https://dataforseo.com/pricing/keywords-data/google-ads (official) | Verified |
| 5 | SerpApi: free tier 250 searches/mo; Starter $25/mo=1,000 searches ($0.025/search); tiers up to $106,050/mo=54M searches; no backlink or keyword-volume data, SERP-only | https://serpapi.com/pricing (official, fetched directly) | Verified |
| 6 | Ahrefs: no public self-serve API pricing page; API access gated behind Enterprise-tier or a separate paid API subscription; third-party trackers disagree on the exact floor ($833-$1,499/mo Enterprise, or $500-$10,000/mo separate API tiers) - Ahrefs itself does not publish a number | https://docs.ahrefs.com/ (official docs, no pricing) cross-checked against vendr.com/marketplace/ahrefs, rankable.ai/blog/ahrefs-pricing, clarorank.com/ahrefs-pricing (third-party, inconsistent with each other) | Secondary (official page confirms gating; exact figure not vendor-published) |
| 7 | Majestic: no API access below the $399.99/mo "API" tier (Lite $49.99 and Pro $99.99 both explicitly list "API access: No"); backlink quality via Trust Flow/Topical Trust Flow, not a toxic-link flag either | https://majestic.com/plans-pricing (official, fetched directly) | Verified |
| 8 | SE Ranking: pay-as-you-go API from $50/250K credits (no recurring commitment) covering Backlinks + Keyword Research + Domain Research + rank tracking (Project Management API); also bundled free into Core ($129/mo) / Growth ($279/mo) subscriptions | https://seranking.com/api.html (official, fetched directly) | Verified |
| 9 | Semrush: Business plan $449.95/mo does not itself include API call units; separate API-unit packages start at $50/1,000,000 units | surfaced via DataForSEO's own comparison blog (dataforseo.com/blog/backlink-api-comparison-dataforseo-ahrefs-semrush), cross-check against Semrush's own pricing not independently re-fetched this session | Secondary |

Standing note per [[feedback_save_research_sources]]: raw WebSearch/WebFetch capture is in this
session's transcript only, not separately archived to disk - none of these figures are
disputed enough (or client-facing) to warrant an additional raw-capture folder beyond this
register; re-fetch before relying on a figure past a few months.

## Per-client monthly cost at 3EO's actual planned volume

DataForSEO, at BUILD_PLAN's own assumed volume, priced against Sources #1-#4:

| Data type | Assumed monthly volume/client | Cost/client/month |
|---|---|---|
| SERP (rank tracking), Standard queue | 200-300 calls | $0.12-$0.18 |
| Backlinks (gap pull, ~1,000 rows) + spam-score pass (~200 domains) | 1 backlinks request + 1 bulk_spam_score request | ~$0.09 |
| Keyword volume refresh | 1 bulk request (up to 1,000 keywords) | ~$0.05-$0.15 |
| **Total** | | **~$0.26-$0.42/client/month** |

PRD.md §10's existing $0.15-0.20/client/month figure covers SERP calls only - it
undercounts by omitting backlink/keyword calls. Still sub-$1/client/month either way; not
a figure worth re-litigating, just a gap to note for whoever next updates that table.

## Why every named alternative fails 3EO's actual shape, not just "is pricier"

The recurring problem isn't that competitors cost more per call - it's that **every one
with real API access has a fixed monthly cost floor**, and 3EO's Phase 3 model is
pay-as-you-go across a handful of pilot clients, not a subscription amortized across
hundreds:

- **Ahrefs** - gated behind Enterprise (best-case ~$833/mo, most sources ~$1,499/mo) just
  to get API access at all, regardless of how little is actually called. Best backlink
  index depth (~35T links per its own marketing), but irrational at pilot client counts.
- **Majestic** - no API below $399.99/mo flat. Same shape of problem; Trust Flow is a
  respected quality metric but the fixed floor makes it a non-starter at pilot scale.
- **SE Ranking** - the one real hybrid: its pay-as-you-go tier ($50/250K credits, no
  commitment) is structurally similar to DataForSEO and worth a second look if DataForSEO's
  data quality ever fails the shadow comparison. Its bundled-subscription path ($129-$279/mo)
  has the same fixed-floor problem as Ahrefs/Majestic at low client count.
- **Semrush** - already a known account (Semrush MCP, see [[seo_mcp_servers]]) with units
  currently exhausted - a live reliability flag against using it as Phase 3's backbone,
  independent of its $449.95/mo floor plus separate per-unit purchase.
- **SerpApi** - cheapest paid tier is $25/mo=1,000 searches ($0.025/search), ~40x
  DataForSEO's Standard-queue rate, and it only replaces the SERP/rank-tracking third of
  the need - no backlink or keyword-volume data at all. Not a substitute, only a possible
  narrow swap-in if DataForSEO's SERP freshness specifically underperforms.

**Recommendation: keep DataForSEO as Phase 3's default, as BUILD_PLAN.md already specifies.**
Nothing here overturns that default - every real alternative either costs 40x-2000x more
per unit of actual pilot-scale usage, or requires a subscription floor that only makes sense
once client count is far past pilot size. The known trade-off (backlink index shallower than
Ahrefs/Majestic's proprietary indexes, spam-score is a proxy not a native toxic-link flag)
is the same Medium risk PRD.md §8 already carries, with the same existing mitigation
(open item #2's 2-4 week shadow comparison) - this review didn't find a reason to skip that
step, only confirmed the vendor choice underneath it is sound on cost grounds.

**Revisit trigger, not an action now:** SE Ranking's flat $129/mo Core bundle breaks even
against DataForSEO's ~$0.30/client/month estimate above at roughly 430 clients/month
(129 / 0.30) - far beyond pilot or even early-external scale. Worth a second look only if
client count ever approaches that range, or if the Phase 3 shadow comparison finds
DataForSEO's backlink/toxic-link data genuinely insufficient and a hybrid platform's
better-curated data becomes worth the fixed cost.

# Screen-to-task map

Generated from the current Signal catalog, navigation, task declarations, and runner registration. **28 UI entries cover 28 distinct registered tasks**, with two deliberate non-1:1 mappings explained below. UI IDs are not API task IDs. Payload keys and schedules have not been validated.

| Workspace | Screen | UI route | Backend task ID(s) | Next step |
| --- | --- | --- | --- | --- |
| technical | GSC technical health | [#module/gsc-technical-health](http://127.0.0.1:4310/#module/gsc-technical-health) | [gsc-technical-health](../../../../packages/tasks/src/gsc-technical-health/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| search | Search analytics | [#module/search-analytics](http://127.0.0.1:4310/#module/search-analytics) | [gsc-health](../../../../packages/tasks/src/gsc-health/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| technical | Sitemap monitoring | [#module/sitemap-monitoring](http://127.0.0.1:4310/#module/sitemap-monitoring) | [sitemap-review](../../../../packages/tasks/src/sitemap-review/index.ts) | [#reports](http://127.0.0.1:4310/#reports) |
| technical | Core Web Vitals | [#module/core-web-vitals](http://127.0.0.1:4310/#module/core-web-vitals) | [psi-cwv](../../../../packages/tasks/src/psi-cwv/index.ts), [page-speed-recommendations](../../../../packages/tasks/src/page-speed-recommendations/index.ts) | [#opportunity/speed](http://127.0.0.1:4310/#opportunity/speed) |
| content | On-page content health | [#module/on-page-content-health](http://127.0.0.1:4310/#module/on-page-content-health) | [on-page-content-health](../../../../packages/tasks/src/on-page-content-health/index.ts) | [#opportunity/schema](http://127.0.0.1:4310/#opportunity/schema) |
| content | Internal link audit | [#module/internal-link-audit](http://127.0.0.1:4310/#module/internal-link-audit) | [internal-linking-audit](../../../../packages/tasks/src/internal-linking-audit/index.ts) | [#opportunity/links](http://127.0.0.1:4310/#opportunity/links) |
| content | GA4 analytics | [#module/ga4-analytics](http://127.0.0.1:4310/#module/ga4-analytics) | [ga4-analysis](../../../../packages/tasks/src/ga4-analysis/index.ts) | [#reports](http://127.0.0.1:4310/#reports) |
| answers | AI crawler access | [#module/ai-crawler-access](http://127.0.0.1:4310/#module/ai-crawler-access) | [ai-crawler-audit](../../../../packages/tasks/src/ai-crawler-audit/index.ts) | [#opportunity/discovery](http://127.0.0.1:4310/#opportunity/discovery) |
| answers | Schema validation | [#module/schema-validation](http://127.0.0.1:4310/#module/schema-validation) | [schema-validation](../../../../packages/tasks/src/schema-validation/index.ts) | [#opportunity/schema](http://127.0.0.1:4310/#opportunity/schema) |
| answers | AI discovery files | [#module/ai-discovery-files](http://127.0.0.1:4310/#module/ai-discovery-files) | [ai-discovery-files-audit](../../../../packages/tasks/src/ai-discovery-files-audit/index.ts) | [#opportunity/discovery](http://127.0.0.1:4310/#opportunity/discovery) |
| answers | Image alt-text audit | [#module/image-alt-text-audit](http://127.0.0.1:4310/#module/image-alt-text-audit) | [image-alt-audit](../../../../packages/tasks/src/image-alt-audit/index.ts) | [#opportunity/alt](http://127.0.0.1:4310/#opportunity/alt) |
| overview | Composite health | [#module/composite-health](http://127.0.0.1:4310/#module/composite-health) | [health-score](../../../../packages/tasks/src/health-score/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| reports | Monthly report | [#module/monthly-report](http://127.0.0.1:4310/#module/monthly-report) | [monthly-report](../../../../packages/tasks/src/monthly-report/index.ts) | [#reports](http://127.0.0.1:4310/#reports) |
| reports | Audit report | [#module/audit-report](http://127.0.0.1:4310/#module/audit-report) | [audit-report](../../../../packages/tasks/src/audit-report/index.ts) | [#reports](http://127.0.0.1:4310/#reports) |
| studio | Blog post drafts | [#module/blog-post-drafts](http://127.0.0.1:4310/#module/blog-post-drafts) | [blog-post-draft](../../../../packages/tasks/src/blog-post-draft/index.ts) | [#content/blog](http://127.0.0.1:4310/#content/blog) |
| content | Internal link remediation | [#module/internal-link-remediation](http://127.0.0.1:4310/#module/internal-link-remediation) | [internal-linking-remediation](../../../../packages/tasks/src/internal-linking-remediation/index.ts) | [#opportunity/links](http://127.0.0.1:4310/#opportunity/links) |
| answers | Schema generation | [#module/schema-generation](http://127.0.0.1:4310/#module/schema-generation) | [schema-generation](../../../../packages/tasks/src/schema-generation/index.ts) | [#content/schema](http://127.0.0.1:4310/#content/schema) |
| answers | Direct-answer optimization | [#module/direct-answer-optimization](http://127.0.0.1:4310/#module/direct-answer-optimization) | [direct-answer-optimization](../../../../packages/tasks/src/direct-answer-optimization/index.ts) | [#content/answer](http://127.0.0.1:4310/#content/answer) |
| answers | Alt-text generation | [#module/alt-text-generation](http://127.0.0.1:4310/#module/alt-text-generation) | [alt-text-generation](../../../../packages/tasks/src/alt-text-generation/index.ts) | [#content/alt](http://127.0.0.1:4310/#content/alt) |
| ai | AI citation setup | [#module/ai-citation-setup](http://127.0.0.1:4310/#module/ai-citation-setup) | [ai-citation-setup-suggestion](../../../../packages/tasks/src/ai-citation-setup-suggestion/index.ts) | [#opportunity/answers](http://127.0.0.1:4310/#opportunity/answers) |
| backlinks | Backlink audit | [#module/backlink-audit](http://127.0.0.1:4310/#module/backlink-audit) | [backlink-audit](../../../../packages/tasks/src/backlink-audit/index.ts) | [#reports](http://127.0.0.1:4310/#reports) |
| backlinks | Backlink list | [#module/backlink-list](http://127.0.0.1:4310/#module/backlink-list) | [backlink-list](../../../../packages/tasks/src/backlink-list/index.ts) | [#reports](http://127.0.0.1:4310/#reports) |
| search | Keyword research | [#module/keyword-research](http://127.0.0.1:4310/#module/keyword-research) | [keyword-research](../../../../packages/tasks/src/keyword-research/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| search | Rank tracking | [#module/rank-tracking](http://127.0.0.1:4310/#module/rank-tracking) | [rank-tracking](../../../../packages/tasks/src/rank-tracking/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| search | Competitor SERP benchmark | [#module/competitor-serp-benchmark](http://127.0.0.1:4310/#module/competitor-serp-benchmark) | [competitor-serp-benchmark](../../../../packages/tasks/src/competitor-serp-benchmark/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| ai | AI citation tracking | [#module/ai-citation-tracking](http://127.0.0.1:4310/#module/ai-citation-tracking) | [ai-citation-tracking](../../../../packages/tasks/src/ai-citation-tracking/index.ts) | [#finding](http://127.0.0.1:4310/#finding) |
| ai | Competitor battlecards | [#module/competitor-battlecards](http://127.0.0.1:4310/#module/competitor-battlecards) | [competitor-battlecards](../../../../packages/tasks/src/competitor-battlecards/index.ts) | [#content/answer](http://127.0.0.1:4310/#content/answer) |
| ai | Competitor discovery | [#module/competitor-discovery](http://127.0.0.1:4310/#module/competitor-discovery) | [ai-citation-tracking](../../../../packages/tasks/src/ai-citation-tracking/index.ts) | [#opportunity/answers](http://127.0.0.1:4310/#opportunity/answers) |

## Non-1:1 mappings

- **core-web-vitals:** PSI monitoring and page-speed recommendation artifacts share Page experience. The prototype has a speed finding/fix, not a dedicated page-speed artifact editor; adapt the real artifact into that journey.
- **competitor-discovery:** Derived view of ai-citation-tracking findings (ai_citation_discovered_competitor), not a separate runnable task.
- **search-analytics:** UI name differs from gsc-health; gsc-technical-health is the separate indexing/coverage task.

Machine-readable companion: [module-map.json](module-map.json). Regenerate: `node apps/web/signal/handoff/build-map.mjs`.

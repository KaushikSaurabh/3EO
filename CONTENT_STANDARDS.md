# Content standards — distilled from RightWrite (github.com/KaushikSaurabh/RightWrite)

Deliberately narrow: only the article/AEO-GEO-SEO subset of RightWrite's full skill applies
here. 3EO drafts blog posts and reports, not brochures/decks/ads/email/scripts/UX copy - don't
pull those sections in. This file is the whole reference; don't vendor RightWrite's other
8 files into this repo.

## Non-negotiables (every drafted piece, no exceptions)

1. **No em-dash `—` anywhere.** En-dash `–` only in numeric/time ranges (`Years 2-3`). Assert
   it in code, don't just intend it - verify from rendered output.
2. **Sweep for AI-writing tells** (`scripts/ai_tell_lint.py`, ported from RightWrite's
   `tools/ai_tell_lint.py`) before a draft is considered `lintPassed`. Banned vocab: delve,
   tapestry, testament to, underscore, pivotal, boasts, nestled, vibrant, foster, showcasing,
   highlighting, leverage, crucial, seamless, robust, game-changer, realm, navigating,
   landscape, multifaceted, nuanced, intricate, elevate, embark, unlock, harness, bustling,
   meticulous; moreover/furthermore/additionally as sentence openers. Negative parallelism
   ("not just X, but Y" / "not A, it's B") is the single worst tell - 0-1 max. Copula-opener
   monotony (It is/That is/There are to start sentences) ≤3 per piece.
3. **Every stat/figure needs a real named source + year** - no invented numbers, no guessed
   URLs. Applies to any client-facing report content this pipeline drafts.
   **How this is met for model-written drafts (articles, battlecards):** a model with no web
   access cannot supply a real source; told to cite one, it INVENTS one (the first real article,
   2026-12-07, cited a press release, a memo and a survey that do not exist). So the model is told
   to write no figures, dates or named documents of its own. Facts now come from retrieval, with no
   human gap-filling: each brand lists the sites it trusts (Brand settings, "Trusted source sites",
   at most 5 domains). For a topic the writer reads the matching pages on those sites
   (`packages/integrations/src/trusted-sources.ts`: sitemap, else home-page links; HTML only; never
   leaves the listed domains) and may state a figure, date or named document only from that text,
   tagging the sentence `[S1]`. Code then checks every such sentence (`article-writer/ground.ts`):
   it must cite a real passage, every number must appear in it, and most of its content words must
   too. Anything else carrying a figure or a citation is deleted, never left as a placeholder. The
   published article lists the pages it used under "Sources". With no trusted sites, or no matching
   page, the article simply contains no specific facts. Known ceilings: a named claim with no number
   is not checked; PDF-only notices are not read; a page can be out of date, so the reader sees the
   "read on" date. The trusted sites are researched by the app but confirmed by a person: `trusted-source-discovery` (monthly) has the model propose official domains and verifies each answers with a real page; nothing is used until an owner or admin says yes on the Brand page ("Suggested source sites"); a no is remembered and never proposed again. Battlecards use the same machinery, reading each competitor's own site and the brand's.
4. **Never reveal production methods/tools in client-facing output** (audit-report,
   monthly-report content) - describe findings and recommendations, not how the pipeline
   generated them.

## Article structure (blog-post-draft, DEL-001)

Acceptance criteria, not preferences:

1. One true H1, real H2/H3 (not bold-Normal-styled-as-heading).
2. Every subheading in QUESTION format.
3. Each section >= 2 paragraphs / 120+ words.
4. Target keyword(s) used naturally - not stuffed, not absent.
5. Conclusion: single paragraph, <=100 words.
6. FAQ = its own H2 ("Frequently Asked Questions") + one H3 per question (`Q:` prefix),
   answers 30-50 words. Questions must be traceable to real queries (GSC/Semrush), never
   invented - 3EO's own `gsc-health`/`gsc-technical-health` task output is the real-query
   source here, not an external tool call.
7. Length floor 1800+ words of body unless told otherwise, for a topic that genuinely
   supports it - don't pad a narrow topic with rule-of-three filler to hit the number; cut it
   short and flag instead.

## AEO/GEO on-page mechanics

- Definition block near the top ("X is...") for snippet capture.
- Tables for comparisons - machine-readable, snippet-friendly.
- Schema stack (JSON-LD) as fits: Article, FAQPage, BreadcrumbList.
- Title tag ~50-60 chars, primary keyword near the front. Meta description ~150-160 chars,
  states the value/answer, never generic filler ("Learn more about X").

## What's deliberately NOT pulled in from RightWrite

Design/visual rules, front-end dev traps, landing-page/email/brochure/deck/script/UX-copy/
press-release/RFP playbooks, source-tiering-by-client-vertical mechanics. None apply to what
this pipeline drafts. If a future Tier B/C task drafts a genuinely different content type,
pull the specific relevant section from RightWrite then - don't front-load it speculatively.

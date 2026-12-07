# edunews.today brand setup: research and source register

Accessed 2026-12-07. Saved to the pilot brand's settings the same day (brand names, competitors, prompts, platforms).
Tier: **Verified** = fetched live and read by the researcher this session. **Not verified** = could not be fetched or
confirmed, therefore NOT saved.

## What was saved

| Setting | Value | Basis |
|---|---|---|
| Brand names | edunews.today, EduNews, Edu News, EduNews Today | "edunews.today" is the site's own name (Verified, S1). EduNews / Edu News came from the app's setup suggestion. "EduNews Today" is an inferred variant AI answers may use; not on the site. |
| Competitors | ThePrint (theprint.in), Careers360 (careers360.com), University World News (universityworldnews.com), Times Higher Education (timeshighereducation.com) | Each Verified live as publishing Indian higher-education coverage (S3 to S6). The app's first suggestions (Inside Higher Ed, Chronicle of Higher Education, EdSurge) were dropped: US-centric, the site is India-focused (S1, S2). |
| Prompts (12) | Questions a person would ask an AI, one per site topic | Topics come from real articles and sections on the site (S1, S2) and the approved target keywords. |
| Platforms | chatgpt, claude, perplexity, google-ai-mode, copilot, grok | Johnny: "all", controlled by user, subscription, availability. Copilot and Grok capture is not live-verified (code note). |

## Sources

**S1 - https://edunews.today/** (Verified, primary)
- Name: "edunews.today" in header, footer and the line "© 2026 edunews.today".
- Tagline: "Higher education, decoded". Footer: "An independent publication." Byline on listed articles: Aisha Rahman.
- Sections: Policy, Campus, Research, Careers, Funding, Opinion. Focus: Indian higher education (NIRF, ANRF, UGC NET, GIFT City, RBI loan data) and study abroad.
- Recent headlines used for prompts: student visa rejections in 2026 (US, UK, Canada, Australia); aid formula rewrite (MoE); mandatory AI coursework in Indian universities; GIFT City campuses vs on-campus Australia; PhD overproduction; student loan defaults (RBI data); Indian degree competitiveness; UGC NET 2026.

**S2 - https://edunews.today/sitemap-0.xml** (Verified, primary)
- 42 URLs: 1 homepage, 7 utility pages, 6 section pages, 28 articles. Articles by section: policy 7, research 5, campus 5, funding 4, opinion 4, careers 3.
- Slugs include: ugc-net-2026-pattern-changes, nirf-2026-rankings-methodology, phd-overproduction-crisis-india-2026, aid-formula-rewrite-moe-2026, foreign-degree-premium-gift-city-2026, college-tuition-student-loan-defaults-2026, edtech-pivot-b2b-upskilling-2026, ai-in-indian-universities-2026.

**S3 - https://theprint.in/category/education/** (Verified)
- Dated Monday, December 7, 2026; "Comprehensive coverage of developments in the education sector." Headlines seen: faculty moving from public to private institutions (Nov 2); Indian universities slipping in QS Asia rankings (Nov 3); US fresh international enrolments down 15%, India top source (Nov 16).

**S4 - https://news.careers360.com/** (Verified)
- "News by Careers360", Pathfinder Publishing Pvt Ltd. Headlines seen (Dec 7, 2026): "Centre forms committee to review UGC Equity Regulations 2026"; IIMs and executive MBA funding; study-abroad coverage.

**S5 - https://www.universityworldnews.com/** (Verified)
- "University World News", Global Edition. No dedicated India section; India-tagged stories exist (for example "IITs add 6,000 seats in robotics, physical AI, space tech").

**S6 - https://www.timeshighereducation.com/** (Verified)
- "Times Higher Education". Carries "Best colleges in India 2027 - India University Rankings".

## Not verified, therefore not saved (candidates for Johnny to add)

The Hindu education section, Indian Express education, Hindustan Times education, Times of India education, Shiksha, EdexLive.
Reason: these sites block the research tools (fetch refused, or HTTP 403 for Shiksha). They are well-known Indian outlets, but
topical coverage was not confirmed here. A fetch with a spoofed browser identity was refused by policy and was not used.
Add any of them in Settings, then Brand, as `Name | domain`.

## Limits
- "Competitor" here means a site AI answers are likely to cite on the same topics, not a business rival.
- Prompt wording is original; no prompt is copied from a third party. Prompt volume or real user demand was not measured.

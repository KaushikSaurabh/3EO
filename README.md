# 3EO

An SEO, AEO and GEO ops automation tool. It runs scheduled checks against a
site, turns the findings into prioritised fixes and drafts, tracks whether AI
assistants name the brand, and compiles monthly reports.

Status: pilot. One maintainer. Built with TypeScript on Node 22 or later.

## What it does

- Scheduled tasks pull Google Search Console, GA4, PageSpeed and CrUX data and
  crawl the site: technical, content, answers and AI-crawler checks.
- Findings become prioritised issues with a reason and a suggested fix.
- It prepares drafts from those findings, such as blog post drafts.
- Monthly and live reports cover search, visits, speed, backlinks and the
  share of tracked questions where an AI answer named the brand.
- A web app shows the figures and the checks. Each brand is scoped to its own
  tenant in the database.

## Layout

- `apps/web`: the web app
- `apps/runner`: the scheduler that runs the task modules
- `apps/status`: a status page for the runner
- `packages/tasks`: one module per check, each an ordered list of named steps
- `packages/db`: Postgres schema, migrations, seed data
- `packages/integrations`: Google, PageSpeed and LLM clients

## Run it locally

Needs Node 22 or later. Copy `.env.example` to `.env` and fill in the keys you
have. Missing credentials degrade gracefully.

```bash
npm install
npm run db:dev        # local Postgres
npm run db:migrate
npm run db:seed       # demo data
npm run web:dev
npm run runner:loop
npm test
```

Google Search Console and GA4 use a service account, not OAuth.

## Docs

`PRD.md` (decisions and scope), `BUILD_PLAN.md` (build order),
`UI_PRODUCTIZATION_PLAN.md` (the web app plan), `AGENTS.md` (rules for coding
agents working in this repo).

## License

MIT. See `LICENSE`.

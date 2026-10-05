# Scope and setup contracts

## Ownership model

| Scope | Owns | Current browser model | Production status |
| --- | --- | --- | --- |
| Person | Profile, timezone, digest/alert preferences | `personal` | Proposed user settings; no authentication |
| Organization | Name, brands, memberships, role administration | `orgs[]` and `members[]` | Parent entity/relationships must be checked against real schema |
| Brand | Public URL, source property IDs, reporting timezone, priorities, automation, limits | `brands[]`, stable `id`, parent `org` | Assumed mapping to existing tenant; validate before implementing |
| Brand work | Findings, metrics, artifacts, runs, usage | EduNews fixtures only | Existing tenant-scoped backend data; not loaded here |

Session key `3eo-signal-scopes-v1` holds the local scope model and a single setup draft. `3eo-signal-demo` holds only EduNews's existing review journey. `3eo-navigation` holds personal presentation preferences. The previous flat `3eo-preferences` store is no longer read. Browser storage is never an authorization source. The current owner identity is fixed; new organizations belong to the same mock owner. Members are illustrative people, not actual accounts.

## Proposed roles

| Capability | Owner | Admin | Editor | Viewer |
| --- | --- | --- | --- | --- |
| Access | All organization brands | All organization brands | Assigned brands | Assigned brands |
| Read reports, findings, metrics; export | Yes | Yes | Yes | Yes |
| Edit/review draft work | Yes | Yes | Yes | No |
| Brand settings, source configuration, paid opt-in | Yes | Yes | No | No |
| Organization settings and membership | Yes | Yes | No | No |
| Ownership transfer / organization deletion | Future owner-only flow | No | No | No |

The UI edits role and brand assignments and stages invites locally. It does **not** enforce the matrix. Invites are visibly staged, no emails sent. Owner editing/transfer is excluded from this prototype. Production must prevent last-owner removal, privilege escalation, cross-organization grants, and stale-session access after revocation; invited users get no access until acceptance. These are implementation requirements, not features claimed to exist.

## Onboarding state machine

1. **Brand:** existing organization preselected; new-organization route also asks its name. Brand name, public HTTP(S) URL and reporting timezone. Duplicate website host within the same organization is rejected. Site URL is separate from GSC property ID. No credentials accepted.
2. **Sources:** optional GSC property and GA4 ID. Test sample access / simulate failure demonstrate verified, missing, failed, retry. Editing an identifier invalidates its sample verification. Continue without sources is allowed; dependent analytics remains unavailable.
3. **Operating rules:** SEO/AEO/GEO priorities, Tier A readiness, mandatory human approval, opt-in metered research. At least one priority; positive API limit required when research is enabled. Default new-brand budget is zero and paid research is off.
4. **Review:** organization, brand, website, source status, priorities, paid permission and approval policy. Back preserves values. Create commits the local brand only once and moves to readiness.
5. **First scan:** pending → run sample checks → configuration checked / analytics missing or failed → awaiting observations. It never claims real crawling or a measured health score. Open brand overview leads to empty state with source and team setup links.

Inputs and step persist through reload. Save & leave leads back to Overview with Resume setup. A completed draft clears after leaving setup, allowing another brand to be added. Only one draft is kept; starting setup for another organization replaces that unfinished draft. This is an explicit prototype simplification; production should store drafts per user and organization.

The first real observation should eventually lead to a baseline Overview, then the highest-priority finding and its evidence/fix/recheck journey. Today EduNews demonstrates that populated journey; other brands stop honestly at awaiting observations.

## Production setup mapping

- Public URL → `tenant_properties` provider `site`, type `base_url`; GSC → provider `gsc`, type `site_url`. Confirm GA4's exact property type and all constraints in the registry before writing. Source setup uses the deployment service account, not OAuth.
- Brand → tenant relationship must be validated. Brand display name/report timezone and org/member tables are not assumed to be existing columns.
- Required research configuration includes locale, target keywords, and citation queries. The prototype's specialized module scope forms are the intended follow-on homes; onboarding's priority checkboxes do not provision these inputs. Use the registry to derive task readiness and show missing configuration before scheduling.
- Tier A source readiness, Tier B generation/approval permissions, and Tier C opt-in/usage budgets are separate controls. Paid limits must be enforced atomically before execution; existing usage reporting is not enforcement.
- Record connection error states independently of results. Never convert a failed fetch or missing configuration into zero findings or a healthy score.
- No sources/limits/role values in this browser model are a production request contract. Implement typed, server-validated commands with authorized IDs, durable state and audit history.

## Acceptance to carry forward

Settings save only at their named scope. Switching brands changes every data query/cache/export context. New brands inherit no observations or approvals. Unauthorized deep links, cross-brand artifact IDs and revoked memberships are denied on the server. Source failures remain visible and retryable. Paused setup resumes. Task readiness distinguishes missing input, queued/running, failed, no data, and observed clean. Approval alone never resolves findings or increases the health score.

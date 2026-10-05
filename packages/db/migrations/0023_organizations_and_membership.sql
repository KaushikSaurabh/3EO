-- Organization -> Brand -> People/Roles model (UI_PRODUCTIZATION_PLAN.md §3,
-- Johnny's call 2026-10-05: real multi-user orgs are the monetization shape,
-- explicitly requested from Codex, sequenced as Phase 2 of the Next.js build
-- - this migration locks in the schema now so it's ready when that phase
-- starts, but nothing in the runner/registry/task modules reads these tables
-- yet. Design follows apps/web/signal/handoff/TENANCY_ONBOARDING.md's
-- ownership model and role matrix, independently cross-checked against the
-- real current schema (packages/db/src/types.ts) before writing this.
--
-- Brand = tenant. "One brand corresponds to one existing tenants row" (the
-- handoff's own flagged assumption) is adopted directly - organization_id is
-- a new PARENT boundary added onto tenants, not a replacement tenant_id, so
-- every existing findings/metrics/artifacts/runs query and RLS policy keeps
-- working unchanged.
--
-- No RLS on organizations/users/organization_members/organization_invites/
-- member_brand_access: these aren't per-tenant data rows the way
-- findings/metrics/etc. are, they're identity/catalog tables - same
-- RLS-exempt category as tenants and tasks themselves (neither has a
-- tenant_isolation policy either). CLAUDE_HANDOFF.md's own instruction is
-- explicit: "Resolve membership and authorized brand server-side before any
-- operation... Never trust a URL, session-storage brand ID, or hidden
-- control as authorization" - enforcement is an application-layer check
-- (does this user_id have a membership/brand-access row) before ever
-- calling withTenant(), not a Postgres session variable these tables would
-- need to key off.

CREATE TABLE organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Reporting timezone: same reasoning as migration 0006's
-- default_location_code/default_language_code - intrinsic brand config with
-- always exactly one active value, doesn't fit tenant_properties' (provider,
-- property_type, property_id) shape. Tier C budget/enable: the one real
-- per-brand automation control from TENANCY_ONBOARDING.md's "Automation &
-- limits" section - Tier A readiness is derived from source config (no
-- column needed) and Tier B approval is an existing invariant, not a toggle.
-- Enforcing the budget cap at spend time is separate, not-yet-built backend
-- work - this column only makes the limit a real, settable value instead of
-- a UI-only number.
-- ON DELETE SET NULL, not CASCADE: a brand is real, durable client data
-- (findings/metrics/artifacts hang off its tenant_id) and must survive its
-- organization being removed - only orphaned, never destroyed alongside it.
ALTER TABLE tenants
  ADD COLUMN organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  ADD COLUMN reporting_timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN tier_c_enabled BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN tier_c_monthly_budget_usd NUMERIC(10, 2) NOT NULL DEFAULT 0;

-- Auth-provider-agnostic on purpose: which real auth provider 3EO ends up
-- using is a Phase 2 decision this migration does not need to make.
-- auth_provider/external_id stay nullable until that's chosen; every FK
-- below points at users.id, which never changes regardless of provider.
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  auth_provider TEXT,
  external_id TEXT,
  default_timezone TEXT NOT NULL DEFAULT 'UTC',
  notification_preferences JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- TENANCY_ONBOARDING.md's role matrix: Owner/Admin reach every brand in the
-- organization (checked via this role alone - see member_brand_access
-- below for why they need no explicit grant rows). Editor/Viewer are
-- brand-scoped.
CREATE TYPE organization_role AS ENUM ('owner', 'admin', 'editor', 'viewer');

CREATE TABLE organization_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role organization_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

-- Only ever consulted for editor/viewer members - an owner/admin's access is
-- derived from organization_members.role alone, so this table never needs a
-- row for them (not "every brand explicitly granted", genuinely unnecessary
-- for those two roles per the handoff's own matrix).
CREATE TABLE member_brand_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_member_id UUID NOT NULL REFERENCES organization_members(id) ON DELETE CASCADE,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (organization_member_id, tenant_id)
);

-- Staged invite -> real organization_members row on acceptance. The mockup
-- "stages" these locally and sends no email (TENANCY_ONBOARDING.md); real
-- delivery + accept flow is Phase 2 application work, not this migration.
-- token is opaque/random; hash it at rest when the accept endpoint is built,
-- this column only reserves the shape.
CREATE TABLE organization_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role organization_role NOT NULL,
  invited_by UUID NOT NULL REFERENCES users(id),
  token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ
);

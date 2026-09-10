-- AEO/GEO/SEO results are locale-dependent (Google SERPs, AI-engine answers,
-- and DataForSEO's own location_code/language_code params all vary by
-- country). This was missing entirely - keyword-research/SERP task inputs
-- had nowhere real to read a tenant's country from, so every call would
-- have silently defaulted to whatever the caller happened to hardcode.
--
-- Lives directly on tenants, not tenant_properties: locale is an intrinsic
-- tenant setting shared across every provider (DataForSEO today, elmo GEO
-- captures later), not a per-provider external identifier like a GA4
-- property id or a GSC site URL - it doesn't fit tenant_properties'
-- (provider, property_type, property_id) shape, and there is always
-- exactly one active value, not a set.
--
-- location_code follows DataForSEO's own numeric scheme (confirmed live
-- against GET /v3/serp/google/locations 2026-09-10: 2840=United States,
-- 2356=India, 2826=United Kingdom, etc.) since that's the real consumer
-- today; language_code is a plain ISO 639-1 code. Default is US/en -
-- arbitrary but explicit, meant to be set for real per tenant at
-- onboarding, not relied on.
ALTER TABLE tenants
  ADD COLUMN default_location_code INTEGER NOT NULL DEFAULT 2840,
  ADD COLUMN default_language_code TEXT NOT NULL DEFAULT 'en';

-- Adds suspend_at to tenants to support offboarding gracefully.
-- If suspend_at IS NULL, the tenant is fully active.
-- If suspend_at IS NOT NULL, the tenant is in a grace period until
-- the timestamp is reached. After that, scheduled tasks stop.
--
-- Note: Nothing is deleted and read queries are unaffected, as data
-- is retained indefinitely for internal benchmarking.
ALTER TABLE tenants
  ADD COLUMN suspend_at TIMESTAMPTZ;

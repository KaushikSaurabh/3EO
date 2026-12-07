-- Who approved an artifact. Until now approval recorded only WHEN (approved_at); with real sign-in
-- (Supabase Auth, 2026-12-07) the approve action in the web app records the person as well.
-- ON DELETE SET NULL: removing a user must not delete or un-approve the artifacts they approved.
-- Nullable on purpose: artifacts approved before sign-in existed (apps/status) have no approver.
ALTER TABLE artifacts
  ADD COLUMN approved_by UUID REFERENCES users(id) ON DELETE SET NULL;

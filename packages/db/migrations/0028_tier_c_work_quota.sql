-- Paid (Tier C) work is capped by how much work runs, not by money: runs of Tier C tasks per calendar month (UTC).
-- tier_c_monthly_budget_usd stays in place but is no longer read.
ALTER TABLE tenants ADD COLUMN tier_c_monthly_task_runs INT NOT NULL DEFAULT 0 CHECK (tier_c_monthly_task_runs >= 0);
UPDATE tenants SET tier_c_monthly_task_runs = 20 WHERE tier_c_enabled;

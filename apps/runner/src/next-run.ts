/**
 * Calculates the next run time by advancing relative to the current scheduled next_run_at.
 */
export function calculateNextRunAt(cadence: string, currentScheduledNextRunAt: Date): Date {
  const next = new Date(currentScheduledNextRunAt.getTime());

  if (cadence === "hourly") {
    next.setUTCHours(next.getUTCHours() + 1);
    return next;
  }

  if (cadence === "daily") {
    next.setUTCDate(next.getUTCDate() + 1);
    return next;
  }

  if (cadence === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
    return next;
  }

  if (cadence === "monthly") {
    next.setUTCMonth(next.getUTCMonth() + 1);
    return next;
  }

  next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

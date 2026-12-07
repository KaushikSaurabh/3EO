/**
 * Calculates the logical period string for a given cadence and date in UTC.
 *
 * - hourly: YYYY-MM-DDTHH (runs on every tick; used by tasks that drain a queue of user requests)
 * - daily: YYYY-MM-DD
 * - weekly: YYYY-MM-DD of the ISO week's Monday
 * - monthly: YYYY-MM
 */
export function formatLogicalPeriod(cadence: string, date: Date = new Date()): string {
  const utcYear = date.getUTCFullYear();
  const utcMonth = String(date.getUTCMonth() + 1).padStart(2, "0");
  const utcDay = String(date.getUTCDate()).padStart(2, "0");

  if (cadence === "hourly") {
    return `${utcYear}-${utcMonth}-${utcDay}T${String(date.getUTCHours()).padStart(2, "0")}`;
  }

  if (cadence === "daily") {
    return `${utcYear}-${utcMonth}-${utcDay}`;
  }

  if (cadence === "weekly") {
    const d = new Date(Date.UTC(utcYear, date.getUTCMonth(), date.getUTCDate()));
    const day = d.getUTCDay();
    const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
    const mYear = monday.getUTCFullYear();
    const mMonth = String(monday.getUTCMonth() + 1).padStart(2, "0");
    const mDay = String(monday.getUTCDate()).padStart(2, "0");
    return `${mYear}-${mMonth}-${mDay}`;
  }

  if (cadence === "monthly") {
    return `${utcYear}-${utcMonth}`;
  }

  return `${utcYear}-${utcMonth}-${utcDay}`;
}

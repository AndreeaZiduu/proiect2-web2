export function lockSchedule(tx) {
  return tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(current_schema() || ':p35-schedule', 5))`;
}

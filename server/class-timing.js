// Ledger timestamps describe the booking as issued. Read the actual schedule
// from its occurrence, or undo later revisions when replaying a past decision.
export function scheduledUseStart(use, asOf) {
  const reservation = use.allocation?.reservation;
  if (!reservation) return use.classStart;
  if (reservation.cancelledAt && (!asOf || reservation.cancelledAt <= asOf)) {
    if (!reservation.cancelledClassStart) throw new Error('INSUFFICIENT_HISTORY');
    return reservation.cancelledClassStart;
  }

  const occurrence = reservation.occurrence;
  if (!asOf) return occurrence.startsAt;
  const revisions = (occurrence.revisions ?? [])
    .filter(row => row.recordedAt >= asOf)
    .sort((a, b) => +a.recordedAt - +b.recordedAt);
  const [first] = revisions;
  if (!first) return occurrence.startsAt;
  const before = first.before?.startsAt;
  const start = new Date(before);
  if (typeof before !== 'string' || !Number.isFinite(+start)) throw new Error('INSUFFICIENT_HISTORY');
  const sameTime = revisions.filter(row => +row.recordedAt === +first.recordedAt);
  if (sameTime.some(row => row.before?.startsAt !== before)) throw new Error('INSUFFICIENT_HISTORY');
  if (+first.recordedAt === +asOf) {
    const after = revisions[sameTime.length]?.before?.startsAt ?? occurrence.startsAt.toISOString();
    if (after !== before) throw new Error('INSUFFICIENT_HISTORY');
  }
  return start;
}

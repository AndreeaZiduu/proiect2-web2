export function inWindow(start, duration, window) {
  return !!window && duration > 0 && start >= window.start && start + duration <= window.endExclusive;
}

export function refundable(classStart, cancelledAt) {
  return classStart - cancelledAt >= 86400000;
}

export function selectEligibleSubscription(rows, serviceId, policy, selectedId = null) {
  const preferred = policy === 'PACKAGE_FIRST' ? 'PACKAGE' : 'UNLIMITED';
  // OFF_PEAK stays disabled until its purchased windows and priority are defined.
  const eligible = rows.filter(row => row.serviceId === serviceId && row.state === 'ACTIVE' &&
    (row.planType === 'UNLIMITED' || (row.planType === 'PACKAGE' && row.remaining > 0)));
  eligible.sort((a, b) => Number(b.planType === preferred) - Number(a.planType === preferred) ||
    a.effectiveExpiry.localeCompare(b.effectiveExpiry) || a.startDate - b.startDate || a.id.localeCompare(b.id));
  const result = selectedId === null ? eligible[0] : eligible.find(row => row.id === selectedId);
  if (!result) throw new Error('INELIGIBLE');
  return result;
}

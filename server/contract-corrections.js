// SQL protects the immutable pair. Always follow predecessors, never UUID order.
export function versions(root) {
  const links = new Map();
  for (const a of root.adjustments) {
    const c = a.contractCorrection;
    if (!c && a.snapshot?.kind !== 'OMITTED_FREEZE') continue;
    if (!c || a.snapshot?.kind !== 'OMITTED_FREEZE' || a.snapshot?.version !== 1 || c.rootSubscriptionId !== root.id ||
        c.adjustmentId !== a.id || links.has(c.previousAdjustmentId)) throw new Error('INSUFFICIENT_BASIS');
    links.set(c.previousAdjustmentId, a);
  }
  const ordered = [];
  let prior = null;
  while (links.has(prior)) {
    const a = links.get(prior);
    links.delete(prior);
    ordered.push(a);
    prior = a.id;
  }
  if (links.size) throw new Error('INSUFFICIENT_BASIS');
  return ordered;
}

export function projectGrant(row, correction) {
  if (!correction) return row;
  const { subscriptionId, baseExpiryDate, contractNumerator, contractDenominator,
    grantedActiveDays, referenceDays } = correction;
  if (subscriptionId !== row.id) throw new Error('INSUFFICIENT_BASIS');
  return { ...row, originalExpiryDate: baseExpiryDate, contractNumerator, contractDenominator,
    grantedActiveDays, referenceDays };
}

export const terminalGrant = { where: { next: null } };

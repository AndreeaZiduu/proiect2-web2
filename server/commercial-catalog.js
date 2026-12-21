import { lockOperator } from './authorization.js';
import { validWindows } from './subscription-selection.js';
import { isUuid } from './subscriptions.js';

const windowFields = { weekday: true, startMinute: true, endMinute: true };
const windowOrder = [{ weekday: 'asc' }, { startMinute: 'asc' }, { endMinute: 'asc' }];
const windows = { select: windowFields, orderBy: windowOrder };

export async function listOffPeakSettings(db) {
  const plans = await db.subscriptionPlan.findMany({
    where: { type: 'OFF_PEAK' }, select: { id: true, windows }, orderBy: { id: 'asc' },
  });
  return { plans: plans.map(plan => ({ planId: plan.id, windows: plan.windows })) };
}

export function replaceOffPeakWindows(db, context, body) {
  const { planId, windows: proposed } = body ?? {};
  if (!isUuid(planId) || Object.keys(body).length !== 2 || !validWindows(proposed) ||
      proposed.some(window => Object.keys(window).length !== 3) ||
      new Set(proposed.map(({ weekday, startMinute, endMinute }) =>
        [weekday, startMinute, endMinute].join(':'))).size !== proposed.length) {
    throw new Error('INVALID_REQUEST');
  }
  return db.$transaction(async tx => {
    // Match conversion confirmation: lock the offer before its windows and the operator.
    const [plan] = await tx.$queryRaw`
      SELECT type FROM "SubscriptionPlan" WHERE id = ${planId}::uuid FOR UPDATE`;
    if (context.activeRole !== 'MANAGER' || !await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    if (!plan) throw new Error('PLAN_NOT_FOUND');
    if (plan.type !== 'OFF_PEAK') throw new Error('NOT_OFF_PEAK');
    const id = planId.toLowerCase();
    await tx.offPeakWindow.deleteMany({ where: { planId: id } });
    await tx.offPeakWindow.createMany({ data: proposed.map(window => ({ ...window, planId: id })) });
    return { planId: id, windows: await tx.offPeakWindow.findMany({ where: { planId: id }, ...windows }) };
  });
}

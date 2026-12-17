import { lockOperator, permits } from './authorization.js';

// Hold the policy snapshot through the purchase/use. Different members share this lock.
export async function lockSettings(tx) {
  const [settings] = await tx.$queryRaw`SELECT simultaneous, policy FROM "ConsumptionSettings" WHERE id = 1 FOR SHARE`;
  if (!settings) throw new Error('MISSING_SETTINGS');
  return settings;
}

export function managerSettings(db, context, changes) {
  return db.$transaction(async tx => {
    if (changes) await tx.$queryRaw`SELECT id FROM "ConsumptionSettings" WHERE id = 1 FOR UPDATE`;
    if (!permits(context, ['MANAGER']) || !await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    if (!changes) return lockSettings(tx);
    return tx.consumptionSettings.update({ where: { id: 1 }, data: changes, select: { policy: true, simultaneous: true } });
  });
}

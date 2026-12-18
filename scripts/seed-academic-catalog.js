import { pathToFileURL } from 'node:url';
import { connectDatabase } from '../server/database.js';

// D-041. Academic offers share the two existing services, never their NOR plan keys.
const offers = [
  ['PACKAGE', 10, 7, 'WEEK', '620', '1100'],
  ['UNLIMITED', null, 1, 'MONTH', '900', '1700'],
  ['OFF_PEAK', 1, null, null, '60', '110'],
  ['OFF_PEAK', 4, 1, 'MONTH', '220', '390'],
  ['OFF_PEAK', 8, 6, 'WEEK', '400', '750'],
  ['OFF_PEAK', 12, 2, 'MONTH', '590', '1040'],
];

export async function seedAcademicCatalog(tx) {
  for (const serviceType of ['GROUP', 'INDIVIDUAL']) {
    const service = await tx.service.findUniqueOrThrow({ where: { catalogKey: 'NOR-REFORMER-' + serviceType } });
    if (service.type !== serviceType) throw new Error('INCOMPATIBLE_SERVICE');
    await tx.subscriptionPlan.createMany({
      data: offers.map(([type, sessionLimit, validityValue, validityUnit, group, individual]) => {
        const label = sessionLimit === null ? 'Unlimited' : sessionLimit === 1 ? 'o ședință' : sessionLimit + ' ședințe';
        return {
          catalogKey: ['ACADEMIC', serviceType, type, sessionLimit ?? 'MONTH'].join('-'),
          name: service.name + ' · ' + (type === 'OFF_PEAK' ? 'Off-peak ' : '') + label,
          serviceId: service.id, source: 'ACADEMIC', currency: 'RON', price: serviceType === 'GROUP' ? group : individual,
          type, sessionLimit, validityValue, validityUnit, freezeEligible: sessionLimit !== 1,
        };
      }),
      skipDuplicates: true,
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = connectDatabase(process.env.DATABASE_URL);
  try {
    await db.$transaction(seedAcademicCatalog);
  } finally {
    await db.$disconnect();
  }
}

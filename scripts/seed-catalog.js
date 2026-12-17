import { pathToFileURL } from 'node:url';
import { connectDatabase } from '../server/database.js';

// PLANS.md §2. D-023 applies the same durations to both services.
const packages = [
  { sessionLimit: 1, validityValue: null, validityUnit: null },
  { sessionLimit: 4, validityValue: 1, validityUnit: 'MONTH' },
  { sessionLimit: 8, validityValue: 6, validityUnit: 'WEEK' },
  { sessionLimit: 12, validityValue: 2, validityUnit: 'MONTH' },
];

export async function seedCatalog(tx) {
  for (const [type, name, prices] of [
    ['INDIVIDUAL', 'Pilates Reformer individual', ['140', '490', '940', '1300']],
    ['GROUP', 'Pilates Reformer de grup', ['75', '270', '500', '740']],
  ]) {
    const catalogKey = 'NOR-REFORMER-' + type;
    await tx.service.createMany({
      data: [{ catalogKey, name, type, durationMinutes: 50 }], skipDuplicates: true,
    });
    const service = await tx.service.findUniqueOrThrow({ where: { catalogKey } });
    await tx.subscriptionPlan.createMany({
      data: packages.map((pack, i) => ({
        ...pack, freezeEligible: pack.sessionLimit > 1, serviceId: service.id, source: 'NOR', type: 'PACKAGE',
        catalogKey: catalogKey + '-' + pack.sessionLimit,
        name: name + ' · ' + (pack.sessionLimit === 1 ? 'o ședință' : pack.sessionLimit + ' ședințe'),
        price: prices[i], currency: 'RON',
      })),
      skipDuplicates: true,
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const db = connectDatabase(process.env.DATABASE_URL);
  try {
    await db.$transaction(seedCatalog);
  } finally {
    await db.$disconnect();
  }
}

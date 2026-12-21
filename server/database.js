import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

export function connectDatabase(url) {
  if (!url) throw new Error('DATABASE_URL is required');
  // The Prisma PG adapter serializes UTC timestamps without an offset.
  // Studio dates are still derived explicitly in Europe/Bucharest.
  const adapter = new PrismaPg({ connectionString: url, connectionTimeoutMillis: 2000, options: '-c timezone=UTC' });
  return new PrismaClient({ adapter });
}

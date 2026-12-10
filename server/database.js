import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

export function connectDatabase(url) {
  if (!url) throw new Error('DATABASE_URL is required');
  const adapter = new PrismaPg({ connectionString: url, connectionTimeoutMillis: 2000 });
  return new PrismaClient({ adapter });
}

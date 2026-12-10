import { hashPassword, validCredentials } from '../server/credentials.js';
import { connectDatabase } from '../server/database.js';

const email = process.env.P35_ACCOUNT_EMAIL?.trim().toLowerCase();
const password = process.env.P35_ACCOUNT_PASSWORD;
if (!validCredentials(email, password) || password.length < 12) {
  throw new Error('Supply P35_ACCOUNT_EMAIL and P35_ACCOUNT_PASSWORD (at least 12 characters)');
}

const db = connectDatabase(process.env.DATABASE_URL);
try {
  await db.account.create({ data: { email, passwordHash: await hashPassword(password) } });
  console.log('Cont creat.');
} catch {
  console.error('Contul nu a putut fi creat. Verifică baza de date și unicitatea adresei.');
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

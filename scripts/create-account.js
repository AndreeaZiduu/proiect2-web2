import { lockStaffChanges } from '../server/account-access.js';
import { hashPassword, validCredentials } from '../server/credentials.js';
import { connectDatabase } from '../server/database.js';

const email = process.env.P35_ACCOUNT_EMAIL?.trim().toLowerCase();
const password = process.env.P35_ACCOUNT_PASSWORD;
if (!validCredentials(email, password) || password.length < 12) {
  throw new Error('Supply P35_ACCOUNT_EMAIL and P35_ACCOUNT_PASSWORD (at least 12 characters)');
}

const db = connectDatabase(process.env.DATABASE_URL);
try {
  const data = { email, passwordHash: await hashPassword(password) };
  if (process.argv[2] === '--first-manager') {
    await db.$transaction(async tx => {
      await lockStaffChanges(tx);
      if (await tx.accountRole.findFirst({ where: { role: 'MANAGER' } })) {
        throw new Error('Există deja un manager.');
      }
      await tx.account.create({ data: { ...data, roles: { create: { role: 'MANAGER' } } } });
    }, { isolationLevel: 'ReadCommitted' });
  } else {
    await db.account.create({ data });
  }
  console.log('Cont creat.');
} catch {
  console.error('Contul nu a putut fi creat. Verifică baza de date, unicitatea adresei și existența unui manager.');
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

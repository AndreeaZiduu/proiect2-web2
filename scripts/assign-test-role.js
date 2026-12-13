import { connectDatabase } from '../server/database.js';

const url = new URL(process.env.DATABASE_URL);
const email = process.env.P35_ACCOUNT_EMAIL?.trim().toLowerCase();
const role = process.env.P35_TEST_ROLE;
if (url.pathname !== '/app_test' || !email || !['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST'].includes(role)) {
  throw new Error('Necesită app_test, un cont de test și un rol valid diferit de MANAGER.');
}

const db = connectDatabase(url.href);
try {
  await db.$transaction(async tx => {
    const [account] = await tx.$queryRaw`
      SELECT id FROM "Account"
      WHERE current_database() = 'app_test' AND email = ${email} AND enabled
      FOR UPDATE`;
    if (!account) throw new Error('Cont indisponibil.');
    await tx.accountRole.createMany({
      data: [{ accountId: account.id, role }], skipDuplicates: true,
    });
  });
  console.log('Rol de test confirmat.');
} catch {
  console.error('Verifică baza de test și existența unui cont activ.');
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}

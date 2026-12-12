import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function migrateTestDatabase() {
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');

  execFileSync(process.execPath, [
    fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url)),
    'migrate', 'deploy',
  ], { stdio: 'inherit' });
  return url.href;
}

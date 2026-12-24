import { runExpiryReminderJob } from './expiry-reminders.js';
import { startRecurringJob } from './recurring-job.js';
import { startWaitlistJob } from './waitlist.js';
import { createApp } from './app.js';
import { connectDatabase } from './database.js';

const db = connectDatabase(process.env.DATABASE_URL);
const app = createApp({
  db,
  origin: process.env.APP_ORIGIN,
  authSecret: process.env.AUTH_SECRET,
  // Compose exposes only Caddy, the single proxy in front of this listener.
  trustProxy: process.env.TRUST_CADDY_PROXY === 'true' ? 1 : false,
});
const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, () => console.log('P35 HTTP server started'));
const stopWaitlist = startWaitlistJob(db);
const stopReminders = startRecurringJob(() => runExpiryReminderJob(db),
  error => console.error('P35 expiry reminder job failed', error.code ?? error.name), 60000);

function shutdown() {
  server.close(async () => {
    await Promise.all([stopWaitlist(), stopReminders()]);
    await db.$disconnect();
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

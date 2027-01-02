import { createAccountMail } from './account-mail.js';
import { runAccountNotificationJob } from './account-notifications.js';
import { runExpiryReminderJob } from './expiry-reminders.js';
import { startRecurringJob } from './recurring-job.js';
import { startWaitlistJob } from './waitlist.js';
import { createApp } from './app.js';
import { connectDatabase } from './database.js';

const db = connectDatabase(process.env.DATABASE_URL);
const origin = process.env.APP_ORIGIN;
const mail = createAccountMail(process.env);
const app = createApp({
  db, origin, mail,
  authSecret: process.env.AUTH_SECRET,
  // Compose exposes only Caddy, the single proxy in front of this listener.
  trustProxy: process.env.TRUST_CADDY_PROXY === 'true' ? 1 : false,
});
const port = Number(process.env.PORT ?? 3000);
const server = app.listen(port, () => console.log('P35 HTTP server started'));
const notifications = { queueEmail: mail.available };
const stopWaitlist = startWaitlistJob(db, console, 2000, notifications);
const stopReminders = startRecurringJob(() => runExpiryReminderJob(db, undefined, notifications),
  error => console.error('P35 expiry reminder job failed', error.code ?? error.name), 60000);

const stopMail = mail.available ? startRecurringJob(() => runAccountNotificationJob(db, { origin, mail }),
  error => console.error('P35 notification delivery job failed', error.code ?? error.name), 2000) : async () => {};

function shutdown() {
  server.close(async () => {
    await Promise.all([stopWaitlist(), stopReminders(), stopMail()]);
    await db.$disconnect();
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

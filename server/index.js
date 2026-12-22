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

function shutdown() {
  server.close(async () => {
    await stopWaitlist();
    await db.$disconnect();
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

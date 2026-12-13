import { hashToken, selectRole, sessionContext, startSession } from './authorization.js';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { validCredentials } from './credentials.js';

const webRoot = fileURLToPath(new URL('../dist/', import.meta.url));
const csrfCookie = '__Host-p35-csrf';
const sessionCookie = '__Host-p35-session';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };
const maxConcurrentLogins = 4;
let activeLogins = 0;
const sessionDuration = 8 * 60 * 60 * 1000;

function readCookie(request, name) {
  return request.headers.cookie?.split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(name + '='))
    ?.slice(name.length + 1);
}

export function createApp({ db, origin, authSecret, trustProxy = false }) {
  if (!origin || new URL(origin).origin !== origin) {
    throw new Error('APP_ORIGIN must be an origin without a trailing slash');
  }
  if (!authSecret || Buffer.byteLength(authSecret) < 32) {
    throw new Error('AUTH_SECRET must contain at least 32 bytes');
  }

  const app = express();
  app.set('trust proxy', trustProxy);
  const https = origin.startsWith('https://');
  app.use(helmet({
    strictTransportSecurity: https ? undefined : false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: https ? [] : null } },
  }));
  app.use(express.json({ limit: '4kb' }));
  app.use(['/api', '/health'], (_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  function signCsrf(token) {
    return createHmac('sha256', authSecret).update(token).digest('hex');
  }

  app.get('/health', async (_request, response) => {
    try {
      await db.$queryRaw`SELECT 1`;
      response.json({ status: 'ok' });
    } catch {
      response.status(503).json({ status: 'unavailable' });
    }
  });

  app.get('/api/csrf', (request, response) => {
    // Reuse a valid token so loading the form in a second tab keeps it usable.
    const cookie = readCookie(request, csrfCookie);
    let token = cookie?.slice(0, 64);
    if (!/^[a-f0-9]{64}$/.test(token ?? '') || cookie !== token + '.' + signCsrf(token)) {
      token = randomBytes(32).toString('hex');
    }
    response.cookie(csrfCookie, token + '.' + signCsrf(token), {
      ...cookieOptions, maxAge: 15 * 60 * 1000,
    });
    response.json({ token });
  });

  function csrf(request, response, next) {
    const token = request.get('x-csrf-token') ?? '';
    const cookie = readCookie(request, csrfCookie) ?? '';
    if (request.get('origin') !== origin || !/^[a-f0-9]{64}$/.test(token)
        || !/^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(cookie)
        || !timingSafeEqual(Buffer.from(cookie), Buffer.from(token + '.' + signCsrf(token)))) {
      return response.status(403).json({ error: 'Reîncarcă pagina și încearcă din nou.' });
    }

    next();
  }

  app.post('/api/login', rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Au fost prea multe încercări. Așteaptă înainte să încerci din nou.' },
  }), csrf, async (request, response) => {
    const { email, password } = request.body ?? {};
    if (!validCredentials(email, password)) {
      return response.status(400).json({ error: 'Introdu o adresă de e-mail validă și o parolă.' });
    }

    if (activeLogins >= maxConcurrentLogins) {
      return response.status(429).json({ error: 'Autentificarea este ocupată. Încearcă din nou.' });
    }
    const sessionToken = randomBytes(32).toString('hex');
    let authenticated;
    activeLogins++;
    try {
      authenticated = await startSession(db, email.toLowerCase(), password, {
        tokenHash: hashToken(sessionToken),
        expiresAt: new Date(Date.now() + sessionDuration),
      });
    } finally {
      activeLogins--;
    }
    if (!authenticated) {
      return response.status(401).json({
        error: 'Adresa de e-mail sau parola este incorectă. Verifică datele și încearcă din nou.',
      });
    }

    response.cookie(sessionCookie, sessionToken, { ...cookieOptions, maxAge: sessionDuration });
    return response.json({ authenticated: true });
  });

  async function authenticated(request, response, next) {
    const context = await sessionContext(db, readCookie(request, sessionCookie));
    if (!context) return response.status(401).json({ error: 'Autentifică-te pentru a continua.' });
    response.locals.context = context;
    next();
  }

  app.get('/api/me', authenticated, (_request, response) => {
    response.json({ email: response.locals.context.email });
  });

  app.get('/api/me/roles', authenticated, (_request, response) => {
    const { roles, activeRole } = response.locals.context;
    response.json({ roles, activeRole });
  });

  app.post('/api/me/active-role', authenticated, csrf, async (request, response) => {
    const role = request.body?.role;
    const status = await selectRole(db, response.locals.context, role);
    if (status === 400) return response.status(400).json({ error: 'Rol invalid.' });
    if (status === 403) return response.status(403).json({ error: 'Acces refuzat.' });
    response.json({ activeRole: role });
  });

  app.post('/api/logout', authenticated, csrf, async (_request, response) => {
    await db.session.deleteMany({ where: { tokenHash: response.locals.context.tokenHash } });
    response.clearCookie(sessionCookie, cookieOptions).sendStatus(204);
  });

  app.use('/api', (_request, response) => response.sendStatus(404));
  app.get('/', (_request, response) => response.redirect('/login'));
  app.get('/login', (_request, response) => response.sendFile('index.html', { root: webRoot }));
  app.use(express.static(webRoot, { index: false }));

  app.use((error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error.type === 'entity.parse.failed') {
      return response.status(400).json({ error: 'Datele trimise sunt invalide.' });
    }
    if (error.type === 'entity.too.large') {
      return response.status(413).json({ error: 'Datele trimise sunt prea mari.' });
    }
    return response.status(500).json({ error: 'A apărut o eroare. Încearcă din nou.' });
  });

  return app;
}

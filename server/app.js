import { accountRoutes } from './accounts.js';
import { createAccountMail } from './account-mail.js';
import { staffRoutes } from './staff.js';
import { listOwnFinancialDocuments, paymentPdf } from './payment-documents.js';
import { settleRegularization } from './regularizations.js';
import { studioReportRoutes } from './studio-reports.js';
import { attendanceRoutes } from './attendance.js';
import { waitlistRoutes } from './waitlist.js';
import { randomUUID } from 'node:crypto';
import { reservationRoutes, reservationSelection } from './reservations.js';
import { scheduleRoutes } from './schedule.js';
import { confirmConversion, previewConversion } from './conversions.js';
import { activatePaidSubscription, recordFinancialOperation } from './collections.js';
import { listRefunds, settleRefund } from './refunds.js';
import { approveRetroactive, previewRetroactive } from './financial-adjustments.js';
import { financialHistory, receivables } from './financial-history.js';
import { listOffPeakSettings, replaceOffPeakWindows } from './commercial-catalog.js';
import { managerSettings } from './consumption-settings.js';
import { creditHistory } from './session-credits.js';
import { freezeHistory, recordFreeze } from './freezes.js';
import { commercialCatalog, isUuid, listSubscriptions, publicCatalog, studioDate, subscriptionView } from './subscriptions.js';
import { canManageSubscriptions, permits, lockOperator, hashToken, selectRole, sessionContext, startSession } from './authorization.js';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { validCredentials, validEmail, withCredentialSlot } from './credentials.js';

const webRoot = fileURLToPath(new URL('../dist/', import.meta.url));
const csrfCookie = '__Host-p35-csrf';
const sessionCookie = '__Host-p35-session';
const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: '/' };
const sessionDuration = 8 * 60 * 60 * 1000;

function readCookie(request, name) {
  return request.headers.cookie?.split(';')
    .map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(name + '='))
    ?.slice(name.length + 1);
}

// UUIDv8 from a namespaced SHA-256 digest. The raw retry key is never persisted.
function operationId(kind, operatorId, key) {
  const hex = hashToken(kind + ':' + operatorId + ':' + key.toLowerCase());
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
    'a' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

export function createApp({ db, origin, authSecret, trustProxy = false, mail = createAccountMail() }) {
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

    const sessionToken = randomBytes(32).toString('hex');
    let authenticated;
    try {
      authenticated = await withCredentialSlot(() => startSession(db, email.toLowerCase(), password, {
        tokenHash: hashToken(sessionToken),
        expiresAt: new Date(Date.now() + sessionDuration),
      }));
    } catch (error) {
      if (error.message !== 'CREDENTIALS_BUSY') throw error;
      return response.status(429).json({ error: 'Autentificarea este ocupată. Încearcă din nou.' });
    }
    if (!authenticated) {
      return response.status(401).json({
        error: 'Adresa de e-mail sau parola este incorectă. Verifică datele și încearcă din nou.',
      });
    }

    response.cookie(sessionCookie, sessionToken, { ...cookieOptions, maxAge: sessionDuration });
    return response.json({ authenticated: true });
  });

  const readSession = request => sessionContext(db, readCookie(request, sessionCookie));
  const clearSession = response => response.clearCookie(sessionCookie, cookieOptions);

  async function authenticated(request, response, next) {
    const context = await readSession(request);
    if (!context) return response.status(401).json({ error: 'Autentifică-te pentru a continua.' });
    response.locals.context = context;
    next();
  }

  const accountConfig = { db, origin, mail, csrf, authenticated, readSession, clearSession };
  accountRoutes(app, accountConfig);
  staffRoutes(app, accountConfig);
  scheduleRoutes(app, db, authenticated, csrf);
  reservationRoutes(app, db, authenticated, csrf, authSecret);
  waitlistRoutes(app, db, authenticated, csrf);
  attendanceRoutes(app, db, authenticated, csrf, authSecret);
  studioReportRoutes(app, db, authenticated, csrf);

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

  app.get('/api/catalog', async (_request, response) => {
    response.json({ services: await publicCatalog(db) });
  });

  function staff(request, response, next) {
    if (!canManageSubscriptions(response.locals.context)) {
      return response.status(403).json({ error: 'Acces refuzat.' });
    }
    if (!isUuid(request.params.memberId) || Object.keys(request.query).length) {
      return response.status(400).json({ error: 'Cerere invalidă.' });
    }
    next();
  }

  async function history(accountId, response) {
    const asOf = studioDate(new Date());
    const rows = await listSubscriptions(db, accountId, asOf);
    response.json({ asOf, subscriptions: rows.map(subscriptionView) });
  }

  app.get('/api/me/subscriptions', authenticated, (request, response) => {
    const context = response.locals.context;
    if (!permits(context, ['MEMBER'])) return response.status(403).json({ error: 'Acces refuzat.' });
    if (Object.keys(request.query).length) return response.status(400).json({ error: 'Cerere invalidă.' });
    return history(context.accountId, response);
  });

  const memberLookup = role => async (request, response) => {
    const context = response.locals.context;
    if (!permits(context, [role])) return response.status(403).json({ code: 'ACCESS_DENIED' });
    const body = request.body;
    const email = body && typeof body.email === 'string' ? body.email.trim().toLowerCase() : null;
    if (!validEmail(email) || Object.keys(body).length !== 1 || Object.keys(request.query).length) {
      return response.status(400).json({ code: 'INVALID_REQUEST' });
    }
    const result = await db.$transaction(async tx => {
      if (!await lockOperator(tx, context)) return null;
      const member = await tx.account.findFirst({
        where: { email, enabled: true, roles: { some: { role: 'MEMBER' } } },
        select: { id: true, email: true },
      });
      return { member };
    }, { isolationLevel: 'RepeatableRead' });
    if (!result) return response.status(403).json({ code: 'ACCESS_DENIED' });
    response.set('Cache-Control', 'no-store').json(result);
  };
  app.post('/api/members/lookup', authenticated, csrf, memberLookup('MANAGER'));
  app.post('/api/reception/members/lookup', authenticated, csrf, memberLookup('RECEPTIONIST'));

  const memberPath = '/api/members/:memberId/subscriptions';
  app.get(memberPath, authenticated, staff, async (request, response) => {
    const id = request.params.memberId;
    const target = await db.account.findUnique({ where: { id }, select: {
      enabled: true, roles: { where: { role: 'MEMBER' }, select: { role: true } },
    } });
    if (!target) return response.status(404).json({ error: 'Cont inexistent.' });
    if (!target.enabled || !target.roles.length) return response.status(409).json({ error: 'Membru indisponibil.' });
    return history(id, response);
  });

  app.post(memberPath, authenticated, csrf, staff, async (request, response) => {
    const key = request.get('Idempotency-Key');
    if (!isUuid(request.body?.planId) || Object.keys(request.body).some(name => !['planId', 'payment'].includes(name)) ||
        !isUuid(key)) {
      return response.status(400).json({ error: 'Cerere invalidă.' });
    }
    const context = response.locals.context;
    const memberId = request.params.memberId.toLowerCase();
    const planId = request.body.planId.toLowerCase();
    try {
      const id = operationId('subscription', context.accountId, key);
      const { row, payment } = await activatePaidSubscription(db, context, memberId, planId, id,
        key.toLowerCase(), request.body.payment);
      return response.status(201).json({ subscription: subscriptionView(row), payment });
    } catch (error) {
      if (error.message === 'PAYMENT_CONFIRMATION_REQUIRED') return response.status(422).json({ code: error.message });
      if (error.message === 'INVALID_REQUEST') return response.status(400).json({ code: error.message });
      if (error.message === 'ACCESS_DENIED') return response.status(403).json({ error: 'Acces refuzat.' });
      if (error.message === 'PLAN_NOT_FOUND' || (error.message === 'MEMBER_REQUIRED' &&
          !await db.account.count({ where: { id: memberId } }))) {
        return response.status(404).json({ error: 'Cont sau plan inexistent.' });
      }
      if (['SIMULTANEOUS_DISABLED', 'UNKNOWN_TERMS', 'MEMBER_REQUIRED', 'INCOMPLETE_PLAN', 'INVALID_VALIDITY', 'KEY_CONFLICT'].includes(error.message)) {
        return response.status(409).json({ error: 'Activarea nu este posibilă.' });
      }
      throw error;
    }
  });

  function subscriptionAccess(roles) {
    return (request, response, next) => {
      if (!permits(response.locals.context, roles)) return response.status(403).json({ code: 'ACCESS_DENIED' });
      if (Object.keys(request.query).length || !Object.values(request.params).every(isUuid)) {
        return response.status(400).json({ code: 'INVALID_REQUEST' });
      }
      next();
    };
  }

  app.get('/api/commercial-catalog', authenticated, subscriptionAccess(['MEMBER', 'RECEPTIONIST', 'MANAGER']),
    async (_request, response) => response.json({ services: await commercialCatalog(db) }));

  const offPeakPath = '/api/settings/off-peak';
  const offPeakManager = subscriptionAccess(['MANAGER']);
  app.get(offPeakPath, authenticated, offPeakManager,
    async (_request, response) => response.json(await listOffPeakSettings(db)));
  app.put(offPeakPath, authenticated, csrf, offPeakManager, async (request, response) => {
    response.json(await replaceOffPeakWindows(db, response.locals.context, request.body));
  });

  const settingsPath = '/api/settings/consumption';
  app.get(settingsPath, authenticated, subscriptionAccess(['MANAGER']), async (_request, response) => {
    response.json(await managerSettings(db, response.locals.context));
  });
  app.put(settingsPath, authenticated, csrf, subscriptionAccess(['MANAGER']), async (request, response) => {
    const { policy, simultaneous } = request.body ?? {};
    if (!['UNLIMITED_FIRST', 'PACKAGE_FIRST'].includes(policy) || typeof simultaneous !== 'boolean' ||
        Object.keys(request.body).length !== 2) return response.status(400).json({ code: 'INVALID_REQUEST' });
    response.json(await managerSettings(db, response.locals.context, { policy, simultaneous }));
  });

  app.post('/api/subscriptions/:subscriptionId/conversions/preview', authenticated, csrf,
    subscriptionAccess(['MEMBER', 'RECEPTIONIST', 'MANAGER']), async (request, response) => {
      const { targetPlanId, selectedReservationIds } = request.body ?? {};
      if (!isUuid(targetPlanId) ||
          Object.keys(request.body).some(key => !['targetPlanId', 'selectedReservationIds'].includes(key))) {
        return response.status(400).json({ code: 'INVALID_REQUEST' });
      }
      const result = await previewConversion(db, response.locals.context,
        request.params.subscriptionId.toLowerCase(), targetPlanId.toLowerCase(), authSecret,
        reservationSelection(selectedReservationIds));
      response.status(result.status).json(result.body);
    });

  const commercial = subscriptionAccess(['RECEPTIONIST', 'MANAGER']);
  app.post('/api/subscriptions/:subscriptionId/conversions', authenticated, csrf, commercial, async (request, response) => {
    const result = await confirmConversion(db, response.locals.context, request.params.subscriptionId.toLowerCase(),
      request.body, request.get('Idempotency-Key'), authSecret);
    response.status(result.status).json(result.body);
  });

  app.get('/api/me/subscriptions/:subscriptionId/conversions', authenticated, subscriptionAccess(['MEMBER']),
    async (request, response) => {
      const { context } = response.locals;
      response.json(await financialHistory(db, context, context.accountId, request.params.subscriptionId.toLowerCase()));
    });
  app.get('/api/members/:memberId/subscriptions/:subscriptionId/conversions', authenticated, commercial,
    async (request, response) => {
      response.json(await financialHistory(db, response.locals.context, request.params.memberId.toLowerCase(),
        request.params.subscriptionId.toLowerCase()));
    });

  app.get('/api/members/:memberId/financial-history', authenticated, commercial, async (request, response) => {
    response.json(await financialHistory(db, response.locals.context, request.params.memberId.toLowerCase()));
  });

  app.get('/api/me/financial-documents', authenticated, async (request, response) => {
    try {
      response.set('Cache-Control', 'no-store');
      response.json(await listOwnFinancialDocuments(db, response.locals.context, request.query));
    } catch (error) {
      if (error.message === 'INVALID_REQUEST') return response.status(400).json({ code: 'INVALID_REQUEST' });
      if (error.message === 'ACCESS_DENIED') return response.status(403).json({ code: 'ACCESS_DENIED' });
      throw error;
    }
  });

  app.get('/api/financial-entries/:entryId/document.pdf', authenticated,
    subscriptionAccess(['MEMBER', 'RECEPTIONIST', 'MANAGER']), async (request, response) => {
      try {
        const { filename, buffer } = await paymentPdf(db, response.locals.context, request.params.entryId.toLowerCase());
        response.attachment(filename).type('application/pdf').send(buffer);
      } catch (error) {
        if (error.message === 'NOT_FOUND') return response.status(404).json({ code: 'NOT_FOUND' });
        if (error.message === 'ACCESS_DENIED') return response.status(403).json({ code: 'ACCESS_DENIED' });
        throw error;
      }
    });
  app.get('/api/members/:memberId/receivables', authenticated, commercial, async (request, response) => {
    response.json(await receivables(db, response.locals.context, request.params.memberId.toLowerCase()));
  });
  app.post('/api/regularizations/:id/settlements', authenticated, csrf, subscriptionAccess(['MANAGER']),
    async (request, response) => {
      response.status(201).json(await settleRegularization(db, response.locals.context,
        request.params.id.toLowerCase(), request.body, request.get('Idempotency-Key')));
    });

  app.get('/api/refunds', authenticated, async (request, response) => {
    response.json(await listRefunds(db, response.locals.context, request.query));
  });

  app.post('/api/refunds/:refundId/settle', authenticated, csrf, subscriptionAccess(['MANAGER']),
    async (request, response) => {
      const result = await settleRefund(db, response.locals.context, request.params.refundId.toLowerCase(),
        request.body, request.get('Idempotency-Key'));
      response.status(201).json(result);
    });

  async function recordPayment(request, response) {
    if (request.route.path === '/api/financial-reconciliations' && request.body?.action === 'APPROVE_RETROACTIVE') {
      const result = await approveRetroactive(db, response.locals.context, request.body,
        request.get('Idempotency-Key'), authSecret);
      return response.status(result.status).json(result.body);
    }
    if (request.route.path === '/api/financial-reconciliations' && request.body?.action === 'PREVIEW_RETROACTIVE') {
      const result = await previewRetroactive(db, response.locals.context, request.body, authSecret);
      return response.status(result.status).json(result.body);
    }
    const result = await recordFinancialOperation(db, response.locals.context, request.body,
      request.get('Idempotency-Key'), request.params.subscriptionId);
    response.status(201).json(result);
  }
  app.post('/api/subscriptions/:subscriptionId/collections', authenticated, csrf, commercial, recordPayment);
  app.post('/api/financial-reconciliations', authenticated, csrf, subscriptionAccess(['MANAGER']), recordPayment);

  const writeFreeze = '/api/subscriptions/:subscriptionId/freezes';
  async function handleFreeze(request, response, preview) {
    const key = request.get('Idempotency-Key');
    const body = request.body ?? {};
    const { startDate, endExclusive, reason, overrideAnnualLimit = false, overrideMinimumDuration = false,
      previewVersion, acceptReservationCancellations } = body;
    if ((!preview && !isUuid(key)) || typeof overrideAnnualLimit !== 'boolean' || typeof overrideMinimumDuration !== 'boolean' ||
        (reason !== undefined && (typeof reason !== 'string' || !reason.trim())) ||
        (previewVersion !== undefined && (preview || typeof previewVersion !== 'string' || !previewVersion)) ||
        (acceptReservationCancellations !== undefined && (preview || typeof acceptReservationCancellations !== 'boolean')) ||
        Object.keys(body).some(k => !['startDate', 'endExclusive', 'reason', 'overrideAnnualLimit',
          'overrideMinimumDuration', 'previewVersion', 'acceptReservationCancellations'].includes(k))) {
      return response.status(400).json({ code: 'INVALID_REQUEST' });
    }
    const context = response.locals.context;
    const result = await recordFreeze(db, context, {
      id: operationId('freeze', context.accountId, preview ? randomUUID() : key),
      subscriptionId: request.params.subscriptionId.toLowerCase(), startDate, endExclusive,
      reason: reason?.trim(), overrideAnnualLimit, overrideMinimumDuration,
    }, undefined, undefined, { secret: authSecret, preview, previewVersion, acceptReservationCancellations });
    if (preview) return response.status(200).json(result);
    const { freeze, originalExpiryDate, effectiveExpiry, annualUsage } = result;
    response.status(201).json({ freeze, originalExpiryDate, effectiveExpiry, annualUsage });
  }
  app.post(writeFreeze, authenticated, csrf, subscriptionAccess(['MEMBER', 'RECEPTIONIST', 'MANAGER']),
    (request, response) => handleFreeze(request, response, false));
  app.post(writeFreeze + '/preview', authenticated, csrf, subscriptionAccess(['MEMBER', 'RECEPTIONIST', 'MANAGER']),
    (request, response) => handleFreeze(request, response, true));

  app.get('/api/me/subscriptions/:subscriptionId/freezes', authenticated, subscriptionAccess(['MEMBER']),
    async (request, response) => {
      response.json(await freezeHistory(db, response.locals.context, response.locals.context.accountId,
        request.params.subscriptionId.toLowerCase(), false));
    });

  app.get(memberPath + '/:subscriptionId/freezes', authenticated, subscriptionAccess(['RECEPTIONIST', 'MANAGER']),
    async (request, response) => {
      response.json(await freezeHistory(db, response.locals.context, request.params.memberId.toLowerCase(),
        request.params.subscriptionId.toLowerCase(), true));
    });

  app.get('/api/me/subscriptions/:subscriptionId/credits', authenticated, subscriptionAccess(['MEMBER']),
    async (request, response) => {
      response.json(await creditHistory(db, response.locals.context, response.locals.context.accountId,
        request.params.subscriptionId.toLowerCase(), false));
    });

  app.get(memberPath + '/:subscriptionId/credits', authenticated, subscriptionAccess(['RECEPTIONIST', 'MANAGER']),
    async (request, response) => {
      response.json(await creditHistory(db, response.locals.context, request.params.memberId.toLowerCase(),
        request.params.subscriptionId.toLowerCase(), true));
    });

  app.use('/api', (error, request, response, next) => {
    if (request.route?.path !== settingsPath && request.route?.path !== offPeakPath && request.route?.path !== writeFreeze + '/preview' && !/\/(freezes|credits|conversions|collections|financial-history|financial-reconciliations|refunds|settle|receivables|settlements)$/.test(request.route?.path)) return next(error);
    const errors = {
      PLAN_NOT_FOUND: [404], NOT_OFF_PEAK: [422],
      PREVIEW_STALE: [409], RESERVATION_CANCELLATION_CONSENT_REQUIRED: [409], AMBIGUOUS_ACCESS: [422], REFUND_NOT_FOUND: [404], REFUND_ALREADY_SETTLED: [409], AMBIGUOUS_REFUND: [409], USE_REGULARIZATION_SETTLEMENT: [409],
      REGULARIZATION_SETTLED: [409], NOT_FOUND: [404],
      UNVERIFIED_FINANCIAL_BASIS: [409], INVALID_REQUEST: [400], MEMBER_NOT_FOUND: [404], ADJUSTMENT_NOT_FOUND: [404], INSUFFICIENT_BASIS: [422],
      INVALID_DATE: [400], INVALID_INTERVAL: [400], REASON_REQUIRED: [400],
      ACCESS_DENIED: [403], MANAGER_REQUIRED: [403], SUBSCRIPTION_NOT_FOUND: [404],
      SUBSCRIPTION_REPLACED: [409], MEMBER_REQUIRED: [409], INELIGIBLE: [409], OUTSIDE_VALIDITY: [409], KEY_CONFLICT: [409],
      OVERLAP: [409, 'FREEZE_OVERLAP'], MIN_DAYS: [409, 'MINIMUM_DURATION_NOT_MET'],
      MAX_DAYS: [409, 'ANNUAL_LIMIT_EXCEEDED'],
    };
    if (!Object.hasOwn(errors, error.message)) return next(error);
    const [status, code = error.message] = errors[error.message];
    response.status(status).json({ code });
  });

  app.use('/api', (_request, response) => response.sendStatus(404));
  app.get('/', (_request, response) => response.redirect('/login'));
  app.get(['/login', '/register', '/verify-email', '/forgot-password', '/reset-password', '/accept-invitation'],
    (_request, response) => response.set('Cache-Control', 'no-store').sendFile('index.html', { root: webRoot }));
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

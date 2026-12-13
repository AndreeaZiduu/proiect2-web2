import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { hashToken, selectRole } from '../server/authorization.js';
import { migrateTestDatabase } from './migrate.js';
import { randomBytes, scryptSync } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashPassword } from '../server/credentials.js';
import { connectDatabase } from '../server/database.js';

const origin = 'http://localhost:3000';
const authSecret = randomBytes(32).toString('hex');
const email = randomBytes(8).toString('hex') + '@example.test';
const password = randomBytes(24).toString('hex');
const config = { origin, authSecret };
let db;
let api;

function cookie(response, prefix) {
  return response.headers['set-cookie'].find((header) => header.startsWith(prefix));
}

async function csrf(client = api) {
  const response = await client.get('/api/csrf').expect(200);
  return { token: response.body.token, cookie: cookie(response, '__Host-p35-csrf=').split(';')[0] };
}

function login(state, body = { email, password }, client = api) {
  return client.post('/api/login')
    .set('Origin', origin)
    .set('Cookie', state.cookie)
    .set('X-CSRF-Token', state.token)
    .send(body);
}

beforeAll(async () => {
  db = connectDatabase(migrateTestDatabase());
  await db.account.create({ data: { email, passwordHash: await hashPassword(password) } });
}, 30000);

beforeEach(() => {
  api = request(createApp({ ...config, db }));
});

afterAll(async () => {
  if (!db) return;
  await db.account.deleteMany({ where: { email } });
  await db.$disconnect();
});

describe('health and configuration', () => {
  it('checks a live PostgreSQL connection', async () => {
    await api.get('/health').expect(200, { status: 'ok' });
  });

  it('reports an unavailable PostgreSQL connection without leaking details', async () => {
    const url = new URL(process.env.DATABASE_URL);
    url.port = '1';
    const unavailableDb = connectDatabase(url.href);
    try {
      await request(createApp({ ...config, db: unavailableDb }))
        .get('/health').expect(503, { status: 'unavailable' });
    } finally {
      await unavailableDb.$disconnect();
    }
  });

  it('requires an authentication secret', () => {
    expect(() => createApp({ db, origin })).toThrow(/AUTH_SECRET/);
  });
});

describe('login and protected API', () => {
  it('rejects unauthenticated access', async () => {
    await api.get('/api/me').expect(401);
  });

  it('logs in and uses a secure session cookie to access the protected API', async () => {
    const response = await login(await csrf()).expect(200, { authenticated: true });
    const session = cookie(response, '__Host-p35-session=');
    expect(session).toMatch(/; HttpOnly/i);
    expect(session).toMatch(/; Secure/i);
    expect(session).toMatch(/; SameSite=Lax/i);
    await api.get('/api/me').set('Cookie', session.split(';')[0]).expect(200, { email });
  });

  it('rejects a wrong password without establishing a session', async () => {
    const response = await login(await csrf(), { email, password: randomBytes(24).toString('hex') })
      .expect(401);
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('returns the same response for an unknown account', async () => {
    const state = await csrf();
    const wrong = await login(state, { email, password: randomBytes(24).toString('hex') }).expect(401);
    const unknown = await login(state, { email: 'unknown-' + email, password }).expect(401);
    expect(unknown.body).toEqual(wrong.body);
  });

  it('validates input on the server', async () => {
    await login(await csrf(), { email: 'invalid', password: {} }).expect(400);
  });

  it('returns a generic API error when the account lookup fails', async () => {
    const failingDb = {
      account: {
        async findUnique() {
          throw new Error('Internal database detail: Account lookup failed');
        },
      },
    };
    const client = request(createApp({ ...config, db: failingDb }));

    await login(await csrf(client), { email, password }, client)
      .expect(500, { error: 'A apărut o eroare. Încearcă din nou.' });
  });

  it('rejects attempts without the CSRF header', async () => {
    const state = await csrf();
    await api.post('/api/login').set('Origin', origin).set('Cookie', state.cookie)
      .send({ email, password }).expect(403);
  });

  it('rejects a forged cookie and matching unsigned header', async () => {
    const forged = randomBytes(32).toString('hex');
    await login({ token: forged, cookie: '__Host-p35-csrf=' + forged + '.' + forged })
      .expect(403);
  });

  it('rejects attempts from another origin', async () => {
    await login(await csrf()).set('Origin', 'https://other.example.test').expect(403);
  });

  it('bounds concurrent logins across IPs and releases every slot on failure', async () => {
    let calls = 0;
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const blocked = request(createApp({ ...config, trustProxy: 1, db: {
      account: { async findUnique() {
        calls++;
        await gate;
        throw new Error('test failure');
      } },
    } }));
    const state = await csrf(blocked);
    const attempt = i => login(state, { email, password }, blocked)
      .set('X-Forwarded-For', '192.0.2.' + i).then(r => r.status);
    const pending = [1, 2, 3, 4].map(attempt);
    try {
      await expect.poll(() => calls).toBe(4);
      const extra = attempt(5);
      await expect(Promise.race([extra, delay(1000, 'timeout')])).resolves.toBe(429);
      expect(calls).toBe(4);
    } finally {
      release();
      await Promise.all(pending);
    }
    await expect(Promise.all([6, 7, 8, 9].map(attempt))).resolves.toEqual([500, 500, 500, 500]);
  });

  it('allows consecutive successful logins beyond the IP quota', async () => {
    const state = await csrf();
    for (let attempt = 1; attempt <= 12; attempt++) {
      const result = await login(state);
      expect(result.status, `login ${attempt}`).toBe(200);
    }
  }, 15000);

  it('keeps earlier failures counted across a successful login', async () => {
    const state = await csrf();
    const wrong = { email, password: randomBytes(24).toString('hex') };
    for (let attempt = 0; attempt < 9; attempt++) {
      await login(state, wrong).expect(401);
    }
    await login(state).expect(200);
    await login(state, wrong).expect(401);
    await login(state, wrong).expect(429);
  }, 15000);

  it('rate limits repeated login attempts', async () => {
    const state = await csrf();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await login(state, {}).expect(400);
    }
    await login(state, {}).expect(429);
  });

  it('uses separate rate limits for clients behind the single Caddy hop', async () => {
    const proxied = request(createApp({ ...config, db, trustProxy: 1 }));
    const state = await csrf(proxied);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await login(state, {}, proxied).set('X-Forwarded-For', '192.0.2.1').expect(400);
    }
    await login(state, {}, proxied).set('X-Forwarded-For', '192.0.2.1').expect(429);
    await login(state, {}, proxied).set('X-Forwarded-For', '192.0.2.2').expect(400);
  });
});

describe('session roles', () => {
  async function signIn(credentials = { email, password }) {
    const state = await csrf();
    const response = await login(state, credentials).expect(200);
    const session = cookie(response, '__Host-p35-session=').split(';')[0];
    const headers = {
      Cookie: state.cookie + '; ' + session,
      Origin: origin,
      'X-CSRF-Token': state.token,
    };
    return {
      headers,
      read: () => api.get('/api/me/roles').set(headers),
      select: (role) => api.post('/api/me/active-role').set(headers).send({ role }),
    };
  }

  async function fixture(roles, passwordHash = undefined) {
    const address = randomBytes(8).toString('hex') + '@example.test';
    const account = await db.account.create({ data: {
      email: address, passwordHash: passwordHash ?? await hashPassword(password),
      ...(roles.length && { roles: { create: roles.map(role => ({ role })) } }),
    } });
    return { id: account.id, email: address, password };
  }

  it('requires authentication and denies role injection on a roleless account', async () => {
    await api.get('/api/me/roles').expect(401);
    const tab = await signIn({ email, password, role: 'MANAGER' });
    await tab.read().expect(200, { roles: [], activeRole: null });
    await tab.select('MANAGER').expect(403);
    await tab.select(['MEMBER']).expect(400);
  });

  it('enforces CSRF and invalidates the session on logout across tabs', async () => {
    const tab = await signIn();
    for (const route of ['/api/logout', '/api/me/active-role']) {
      await api.post(route).set('Cookie', tab.headers.Cookie).expect(403);
      await api.post(route).set(tab.headers).set('Origin', 'https://other.example.test').expect(403);
    }
    await api.post('/api/logout').set(tab.headers).expect(204);
    await tab.read().expect(401);
    await api.get('/api/me').set(tab.headers).expect(401);
  });

  it('denies access to expired sessions on every authenticated route', async () => {
    const user = await fixture(['MEMBER']);
    try {
      const tab = await signIn(user);
      await db.session.updateMany({ where: { accountId: user.id }, data: { expiresAt: new Date(0) } });
      await tab.read().expect(401);
      await tab.select('MEMBER').expect(401);
      await api.get('/api/me').set(tab.headers).expect(401);
      await api.post('/api/logout').set(tab.headers).expect(401);
    } finally {
      await db.account.delete({ where: { id: user.id } });
    }
  });

  it.each(['select', 'revoke'])('serializes competing role writes with %s first', async first => {
    const user = await fixture(['MEMBER', 'INSTRUCTOR']);
    const tokenHash = hashToken(randomBytes(32).toString('hex'));
    const context = { tokenHash, roles: ['MEMBER', 'INSTRUCTOR'] };
    const grant = { accountId: user.id, role: 'INSTRUCTOR' };
    const select = client => selectRole(client, context, grant.role);
    const revoke = client => client.accountRole.deleteMany({ where: grant });
    let second;
    try {
      await db.session.create({ data: {
        tokenHash, accountId: user.id, expiresAt: new Date(Date.now() + 60000),
      } });
      await db.$transaction(async tx => {
        const [{ pid }] = await tx.$queryRaw`SELECT pg_backend_pid() AS pid`;
        if (first === 'select') expect(await select(tx)).toBe(200);
        else await revoke(tx);
        let waitingPid;
        second = db.$transaction(async other => {
          const [backend] = await other.$queryRaw`SELECT pg_backend_pid() AS pid`;
          waitingPid = backend.pid;
          return first === 'select' ? revoke(other) : select(other);
        });
        // Inspect the two live backends directly, without a cached activity snapshot.
        await expect.poll(async () => {
          if (!waitingPid) return false;
          const [{ blocked }] = await tx.$queryRaw`
            SELECT ${pid}::int = ANY(pg_blocking_pids(${waitingPid}::int)) AS blocked`;
          return blocked;
        }, { timeout: 2500 }).toBe(true);
      });
      const result = await second;
      if (first === 'revoke') expect(result).toBe(403);
      else expect(result.count).toBe(1);
      await db.accountRole.create({ data: grant });
      const session = await db.session.findUniqueOrThrow({ where: { tokenHash } });
      expect(session.activeRole).toBeNull();
    } finally {
      await second;
      await db.account.delete({ where: { id: user.id } });
    }
  });

  it('does not restore access after a concurrent selection and revocation', async () => {
    const user = await fixture(['MEMBER', 'INSTRUCTOR']);
    const data = { accountId: user.id, role: 'INSTRUCTOR' };
    try {
      const tab = await signIn(user);
      const [selection] = await Promise.all([
        tab.select(data.role),
        db.accountRole.deleteMany({ where: data }),
      ]);
      expect([200, 403]).toContain(selection.status);
      await db.accountRole.create({ data });
      await tab.read().expect(200, { roles: ['MEMBER', 'INSTRUCTOR'], activeRole: null });
    } finally {
      await db.account.delete({ where: { id: user.id } });
    }
  });

  it('activates the only role and invalidates sessions permanently on disabling', async () => {
    const user = await fixture(['MEMBER']);
    const where = { id: user.id };
    try {
      const tab = await signIn(user);
      await tab.read().expect(200, { roles: ['MEMBER'], activeRole: 'MEMBER' });
      await db.account.update({ where, data: { enabled: false } });
      await tab.read().expect(401);
      await login(await csrf(), user).expect(401);
      await db.account.update({ where, data: { enabled: true } });
      await tab.read().expect(401);
    } finally {
      await db.account.delete({ where });
    }
  });

  it('shares switches between tabs, isolates sessions and revokes across both', async () => {
    const roles = ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER'];
    const user = await fixture(roles);
    const accountId = user.id;
    try {
      await expect(db.accountRole.create({ data: { accountId, role: 'MEMBER' } }))
        .rejects.toMatchObject({ code: 'P2002' });
      const first = await signIn(user);
      const otherTab = request(createApp({ ...config, db }));
      await first.read().expect(200, { roles, activeRole: null });
      await first.select('MANAGER').expect(200);
      const independent = await signIn(user);
      await independent.read().expect(200, { roles, activeRole: null });
      await otherTab.get('/api/me/roles').set(first.headers).expect(200, { roles, activeRole: 'MANAGER' });
      await otherTab.post('/api/me/active-role').set(first.headers).send({ role: 'MEMBER' }).expect(200);
      await first.read().expect(200, { roles, activeRole: 'MEMBER' });
      await independent.select('MEMBER').expect(200);
      await db.accountRole.deleteMany({ where: { accountId, role: 'MEMBER' } });
      for (const tab of [first, independent]) {
        await tab.read().expect(200, { roles: roles.slice(1), activeRole: null });
        await tab.select('MEMBER').expect(403);
      }
      await db.accountRole.create({ data: { accountId, role: 'MEMBER' } });
      await first.read().expect(200, { roles, activeRole: null });
    } finally {
      await db.account.delete({ where: { id: accountId } });
    }
  });

  it.each([false, true])('upgrades scrypt only after successful login (v2=%s)', async v2 => {
    const salt = randomBytes(16);
    const key = scryptSync(password, salt, 64, v2 ? { N: 16384, r: 8, p: 5 } : {});
    const original = (v2 ? 'scrypt-v2$' : '') + Buffer.concat([salt, key]).toString('hex');
    const user = await fixture([], original);
    const where = { id: user.id };
    const stored = async () => (await db.account.findUnique({ where })).passwordHash;
    try {
      await login(await csrf(), { ...user, password: password + 'x' }).expect(401);
      expect(await stored() === original).toBe(true);
      await Promise.all([signIn(user), signIn(user)]);
      expect((await stored()).startsWith('$argon2id$')).toBe(true);
      await signIn(user);
    } finally {
      await db.account.delete({ where });
    }
  });
});

describe('technical account commands', () => {
  const run = (script, address, role) => promisify(execFile)(process.execPath, [script], {
    env: { ...process.env, P35_ACCOUNT_EMAIL: address, P35_TEST_ROLE: role },
  });
  it('allows exactly one first manager under simultaneous creation', async () => {
    const addresses = [1, 2].map(() => randomBytes(8).toString('hex') + '@example.test');
    const where = { email: { in: addresses } };
    try {
      const results = await Promise.allSettled(addresses.map(address =>
        promisify(execFile)(process.execPath, ['scripts/create-account.js', '--first-manager'], {
          env: { ...process.env, P35_ACCOUNT_EMAIL: address,
            P35_ACCOUNT_PASSWORD: randomBytes(24).toString('hex') },
        })));
      expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
      const accounts = await db.account.findMany({ where, select: { roles: { select: { role: true } } } });
      expect(accounts).toEqual([{ roles: [{ role: 'MANAGER' }] }]);
    } finally {
      await db.account.deleteMany({ where });
    }
  }, 15000);

  it('assigns explicit test roles without replacing existing grants or credentials', async () => {
    const script = 'scripts/assign-test-role.js';
    const where = { email };
    const account = await db.account.findUniqueOrThrow({ where });
    try {
      await run(script, email, 'MEMBER');
      await run(script, email, 'INSTRUCTOR');
      await run(script, email, 'MEMBER');
      await expect(run(script, email, 'MANAGER')).rejects.toMatchObject({ code: 1 });
      await expect(run(script, email, 'UNKNOWN')).rejects.toMatchObject({ code: 1 });
      await expect(run(script, 'missing-' + email, 'MEMBER')).rejects.toMatchObject({ code: 1 });
      const current = await db.account.findUniqueOrThrow({ where, include: { roles: true } });
      expect(current.id).toBe(account.id);
      expect(current.passwordHash === account.passwordHash).toBe(true);
      expect(current.roles.map(r => r.role).sort()).toEqual(['INSTRUCTOR', 'MEMBER']);
      await db.account.update({ where, data: { enabled: false } });
      await expect(run(script, email, 'RECEPTIONIST')).rejects.toMatchObject({ code: 1 });
    } finally {
      await db.account.update({ where, data: { enabled: true, roles: { deleteMany: {} } } });
    }
  }, 20000);
});

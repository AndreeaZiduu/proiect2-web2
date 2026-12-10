import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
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
  const url = new URL(process.env.DATABASE_URL);
  if (url.pathname !== '/app_test') throw new Error('Tests require the dedicated app_test database');

  execFileSync(process.execPath, [
    fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url)),
    'migrate', 'deploy',
  ], { stdio: 'inherit' });
  db = connectDatabase(url.href);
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

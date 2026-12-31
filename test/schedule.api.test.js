import { randomBytes, randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { hashToken } from '../server/authorization.js';
import { seedCatalog } from '../scripts/seed-catalog.js';
import { migrateTestDatabase } from './migrate.js';

const schema = 'schedule_' + randomUUID().replaceAll('-', '');
const origin = 'http://localhost:3000';
const cookies = {};
let db, api, csrf, serviceId, instructorId;

beforeAll(async () => {
  const connectionString = migrateTestDatabase(schema);
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString,
    options: '-c timezone=UTC -c search_path=' + schema }, { schema }) });
  await db.$transaction(seedCatalog);
  serviceId = (await db.service.findFirstOrThrow({ where: { type: 'GROUP' } })).id;
  for (const role of ['MANAGER', 'INSTRUCTOR', 'MEMBER', 'RECEPTIONIST']) {
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    await db.account.create({ data: { id, email: id + '@example.test', passwordHash: 'disabled',
      roles: { create: [{ role }] }, sessions: { create: { activeRole: role, tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + 86400000) } } } });
    cookies[role] = '__Host-p35-session=' + token;
    if (role === 'INSTRUCTOR') instructorId = id;
  }
  const multiId = randomUUID(), multiToken = randomBytes(32).toString('hex');
  await db.account.create({ data: { id: multiId, email: multiId + '@example.test', passwordHash: 'disabled',
    roles: { create: [{ role: 'MANAGER' }, { role: 'RECEPTIONIST' }] },
    sessions: { create: { activeRole: 'RECEPTIONIST', tokenHash: hashToken(multiToken),
      expiresAt: new Date(Date.now() + 86400000) } } } });
  cookies.MULTI = '__Host-p35-session=' + multiToken;
  api = request(createApp({ db, origin, authSecret: randomBytes(32).toString('hex') }));
  csrf = await api.get('/api/csrf').expect(200);
}, 30000);

afterAll(async () => {
  if (!db) return;
  try {
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
  } finally {
    await db.$disconnect();
  }
});

function write(req, body, role = 'MANAGER') {
  return req.set('Cookie', cookies[role] + '; ' + csrf.headers['set-cookie'][0].split(';')[0])
    .set('Origin', origin).set('X-CSRF-Token', csrf.body.token).send(body);
}

it('returns schedule options only to an active manager and excludes disabled instructors', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala disponibilă' }).expect(201);
  const disabledId = randomUUID(), disabledToken = randomBytes(32).toString('hex');
  await db.account.create({ data: { id: disabledId, email: disabledId + '@example.test', passwordHash: 'disabled',
    enabled: false, roles: { create: [{ role: 'INSTRUCTOR' }] },
    sessions: { create: { activeRole: 'INSTRUCTOR', tokenHash: hashToken(disabledToken),
      expiresAt: new Date(Date.now() + 86400000) } } } });
  const path = '/api/schedule-options';
  const options = await api.get(path).set('Cookie', cookies.MANAGER).expect(200);
  expect(options.body).toEqual({ rooms: [{ id: room.body.id, name: room.body.name }],
    instructors: [{ id: instructorId, email: expect.stringMatching(/@example\.test$/) }] });
  for (const role of ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MULTI']) {
    await api.get(path).set('Cookie', cookies[role]).expect(403);
  }
  await api.get(path).expect(401);
});

it('materializes a weekly series in studio time across daylight saving without duplicating weeks', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala de grup' }).expect(201);
  const roomId = room.body.id;
  const input = { roomId, instructorId, serviceId, date: '2030-03-19', time: '18:00',
    durationMinutes: 50, capacity: 4, repeatThrough: '2030-04-02' };
  const path = '/api/classes';
  await write(api.post(path), input, 'INSTRUCTOR').expect(403);
  await write(api.post(path), { ...input, capacity: null }).expect(400);
  const created = await write(api.post(path), input).expect(201);
  expect(created.body.occurrences.map(row => row.startsAt)).toEqual([
    '2030-03-19T16:00:00.000Z', '2030-03-26T16:00:00.000Z', '2030-04-02T15:00:00.000Z',
  ]);
  await write(api.post(path), input).expect(409);
  expect(await db.classOccurrence.count({ where: { roomId } })).toBe(3);
  const listed = await api.get(path).query({ from: '2030-03-19', through: '2030-04-02' })
    .set('Cookie', cookies.MEMBER).expect(200);
  expect(listed.body.occurrences).toHaveLength(3);
});

it('preserves adjacent classes and serializes conflicting writes', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala de concurență' }).expect(201);
  const input = { roomId: room.body.id, instructorId, serviceId, date: '2030-04-09', time: '18:50',
    durationMinutes: 50, capacity: 4 };
  await write(api.post('/api/classes'), { ...input, time: '18:00' }).expect(201);
  const settled = await Promise.all([write(api.post('/api/classes'), input), write(api.post('/api/classes'), input)]);
  expect(settled.map(row => row.status).sort()).toEqual([201, 409]);
  expect(await db.classOccurrence.count({ where: { roomId: input.roomId } })).toBe(2);
});

it('records exceptions and applies series edits only to unmodified occurrences', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala de excepții' }).expect(201);
  const input = { roomId: room.body.id, instructorId, serviceId, date: '2031-02-05',
    time: '10:00', durationMinutes: 50, capacity: 4, repeatThrough: '2031-02-19' };
  const { body: series } = await write(api.post('/api/classes'), input).expect(201);
  const [first, second, third] = series.occurrences;
  await write(api.patch('/api/classes/' + second.id), { date: '2031-02-12', time: '11:00' }).expect(200);
  await write(api.patch('/api/class-series/' + series.seriesId), { capacity: 6 }).expect(200);
  await write(api.post('/api/classes/' + third.id + '/cancel'), {}).expect(200);
  const result = await db.classOccurrence.findMany({ where: { seriesId: series.seriesId }, orderBy: { startsAt: 'asc' } });
  expect(result).toMatchObject([
    { id: first.id, capacity: 6, cancelledAt: null },
    { id: second.id, capacity: 4, startsAt: new Date('2031-02-12T09:00:00Z') },
    { id: third.id, capacity: 6, cancelledAt: expect.any(Date) },
  ]);
});

it('rejects classes in a blocked interval and limits instructor reads to own classes', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala blocată' }).expect(201);
  const input = { roomId: room.body.id, instructorId, serviceId, date: '2032-04-04',
    time: '15:00', durationMinutes: 60, capacity: 5 };
  await write(api.post('/api/schedule-blocks'), { roomId: room.body.id, date: '2032-04-04',
    time: '15:30', durationMinutes: 60 }).expect(201);
  await write(api.post('/api/classes'), input).expect(409);
  await write(api.post('/api/classes'), { ...input, time: '14:30' }).expect(201);
  const listed = await api.get('/api/classes').query({ from: input.date, through: input.date })
    .set('Cookie', cookies.INSTRUCTOR).expect(200);
  expect(listed.body.occurrences).toHaveLength(1);
  expect(listed.body.occurrences[0].instructorId).toBe(instructorId);
});

it('projects only own service and room labels for the active instructor', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala agendei' }).expect(201);
  const service = await db.service.findUniqueOrThrow({ where: { id: serviceId } });
  const other = await db.account.create({ data: {
    email: randomUUID() + '@example.test', passwordHash: 'disabled', roles: { create: { role: 'INSTRUCTOR' } },
  } });
  const input = { roomId: room.body.id, instructorId, serviceId, date: '2032-05-04',
    time: '13:00', durationMinutes: 50, capacity: 4 };
  const { body: { occurrences: [own] } } = await write(api.post('/api/classes'), input).expect(201);
  const { body: { occurrences: [foreign] } } = await write(api.post('/api/classes'),
    { ...input, instructorId: other.id, time: '14:00' }).expect(201);
  const list = role => api.get('/api/classes').query({ from: input.date, through: input.date })
    .set('Cookie', cookies[role]).expect(200);
  expect((await list('INSTRUCTOR')).body.occurrences).toEqual([
    { ...own, serviceName: service.name, roomName: room.body.name },
  ]);
  expect((await list('MANAGER')).body.occurrences).toEqual([own, foreign]);
  expect((await list('RECEPTIONIST')).body.occurrences).toEqual([own, foreign].map(row =>
    ({ ...row, serviceName: service.name, roomName: room.body.name })));
  for (const row of (await list('MEMBER')).body.occurrences) {
    expect(row).not.toHaveProperty('serviceName');
    expect(row).not.toHaveProperty('roomName');
  }
});

it('looks up an active member by exact normalized email only for an active manager', async () => {
  const email = 'lookup-' + randomUUID() + '@example.test';
  const account = await db.account.create({ data: { email, passwordHash: 'disabled', roles: { create: [{ role: 'MEMBER' }] } } });
  const disabled = 'inactive-' + email;
  await db.account.create({ data: { email: disabled, enabled: false, passwordHash: 'disabled', roles: { create: [{ role: 'MEMBER' }] } } });
  const unrelated = await db.account.findUniqueOrThrow({ where: { id: instructorId } });
  const path = '/api/members/lookup';
  await api.post(path).send({ email }).expect(401);
  await api.post(path).set('Cookie', cookies.MANAGER).send({ email }).expect(403);
  for (const role of ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MULTI']) {
    await write(api.post(path), { email }, role).expect(403);
  }
  const found = await write(api.post(path), { email: '  ' + email.toUpperCase() + '  ' }).expect(200);
  expect(found.body).toEqual({ member: { id: account.id, email } });
  for (const value of [disabled, unrelated.email, email.replace('lookup-', '')]) {
    expect((await write(api.post(path), { email: value }).expect(200)).body).toEqual({ member: null });
  }
  await write(api.post(path), { email, name: 'Membru' }).expect(400);
  await write(api.post(path), { email: 'lookup' }).expect(400);
  await write(api.post(path + '?email=' + email), { email }).expect(400);
});

it('lists persisted room and instructor blocks intersecting the requested civil days for a manager only', async () => {
  const { body: room } = await write(api.post('/api/rooms'), { name: 'Sala de probă pentru blocaje' }).expect(201);
  const { body: roomBlock } = await write(api.post('/api/schedule-blocks'), {
    roomId: room.id, date: '2034-03-25', time: '23:45', durationMinutes: 45,
  }).expect(201);
  const { body: instructorBlock } = await write(api.post('/api/schedule-blocks'), {
    instructorId, date: '2034-03-26', time: '13:00', durationMinutes: 90,
  }).expect(201);
  await write(api.post('/api/schedule-blocks'), {
    roomId: room.id, date: '2034-03-27', time: '00:00', durationMinutes: 60,
  }).expect(201);
  const path = '/api/schedule-blocks';
  const query = { from: '2034-03-26', through: '2034-03-26' };
  const expected = { blocks: [roomBlock, instructorBlock].map(({ id, roomId, instructorId, startsAt, endsAt }) =>
    ({ id, roomId, instructorId, startsAt, endsAt })) };
  for (let reload = 0; reload < 2; reload++) {
    expect((await api.get(path).query(query).set('Cookie', cookies.MANAGER).expect(200)).body).toEqual(expected);
  }
  await api.get(path).query(query).expect(401);
  for (const role of ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MULTI']) {
    await api.get(path).query(query).set('Cookie', cookies[role]).expect(403);
  }
  for (const bad of [{ from: query.from }, { ...query, roomId: room.id }, { ...query, through: '2034-02-01' },
    { from: '2034-02-30', through: query.through }, { ...query, through: '2036-03-26' }]) {
    await api.get(path).query(bad).set('Cookie', cookies.MANAGER).expect(400);
  }
});

it('restricts exact eligible member lookup to the active receptionist', async () => {
  const email = 'reception-' + randomUUID() + '@example.test';
  const account = await db.account.create({ data: {
    email, passwordHash: 'disabled', roles: { create: [{ role: 'MEMBER' }] },
  } });
  const path = '/api/reception/members/lookup';
  await api.post(path).send({ email }).expect(401);
  for (const role of ['MEMBER', 'INSTRUCTOR', 'MANAGER']) {
    await write(api.post(path), { email }, role).expect(403);
  }
  const exact = await write(api.post(path), { email: ' ' + email.toUpperCase() + ' ' }, 'RECEPTIONIST').expect(200);
  expect(exact.body).toEqual({ member: { id: account.id, email } });
  expect(exact.headers['cache-control']).toBe('no-store');
  await write(api.post(path), { email, name: 'Membru' }, 'RECEPTIONIST').expect(400);
  await write(api.post(path), { email }, 'MULTI').expect(200);
  await write(api.post('/api/me/active-role'), { role: 'MANAGER' }, 'MULTI').expect(200);
  try {
    await write(api.post(path), { email }, 'MULTI').expect(403);
  } finally {
    await write(api.post('/api/me/active-role'), { role: 'RECEPTIONIST' }, 'MULTI').expect(200);
  }
  await db.account.update({ where: { id: account.id }, data: { enabled: false } });
  expect((await write(api.post(path), { email }, 'RECEPTIONIST').expect(200)).body).toEqual({ member: null });
});

it('provides reception with readable classes without granting administrative options', async () => {
  const room = await write(api.post('/api/rooms'), { name: 'Sala recepției' }).expect(201);
  const service = await db.service.findUniqueOrThrow({ where: { id: serviceId } });
  const input = { roomId: room.body.id, instructorId, serviceId, date: '2032-05-05',
    time: '13:00', durationMinutes: 50, capacity: 4 };
  const { body: { occurrences: [row] } } = await write(api.post('/api/classes'), input).expect(201);
  const listed = await api.get('/api/classes').set('Cookie', cookies.RECEPTIONIST)
    .query({ from: input.date, through: input.date }).expect(200);
  expect(listed.body.occurrences).toEqual([{ ...row, serviceName: service.name, roomName: room.body.name }]);
  await api.get('/api/schedule-options').set('Cookie', cookies.RECEPTIONIST).expect(403);
  await write(api.post('/api/classes'), input, 'RECEPTIONIST').expect(403);
});

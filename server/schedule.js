import { memberAvailability, reconcileWaitlistScheduleChange } from './waitlist.js';
import { lockSchedule } from './schedule-lock.js';
import { cancelStudioClass, validateBookingChanges } from './reservations.js';
import { lockOperator, permits } from './authorization.js';
import { isUuid } from './subscriptions.js';

const zone = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Bucharest', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dayMs = 86400000;
const minuteMs = 60000;

function invalid() {
  throw new Error('INVALID_REQUEST');
}

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) invalid();
  const date = new Date(value);
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) invalid();
  return date;
}

function clock(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) invalid();
  return value;
}

export function instant(date, time) {
  const civil = +dateValue(date) + (+time.slice(0, 2) * 60 + +time.slice(3)) * minuteMs;
  // Collect offsets around the requested civil time so a missing or repeated
  // local hour cannot silently move the class to a different instant.
  const offsets = new Set([-dayMs, 0, dayMs].map(delta => {
    const sample = civil + delta;
    const local = zone.format(new Date(sample)).replace(' ', 'T');
    return Date.parse(local + ':00Z') - sample;
  }));
  const matches = [...offsets].map(offset => new Date(civil - offset))
    .filter(candidate => zone.format(candidate) === date + ' ' + time);
  if (matches.length !== 1) throw new Error('INVALID_LOCAL_TIME');
  return matches[0];
}

function fields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(key => !allowed.includes(key))) invalid();
  return body;
}

function uuid(value) {
  if (!isUuid(value)) invalid();
  return value.toLowerCase();
}

function number(value, max) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > max) invalid();
  return value;
}

const occurrenceFields = ['roomId', 'instructorId', 'serviceId', 'date', 'time', 'durationMinutes', 'capacity'];

function occurrence(input, date) {
  const startsAt = instant(date, clock(input.time));
  const durationMinutes = number(input.durationMinutes, 1500);
  return { roomId: uuid(input.roomId), instructorId: uuid(input.instructorId),
    serviceId: uuid(input.serviceId), capacity: number(input.capacity, 2147483647),
    startsAt, endsAt: new Date(+startsAt + durationMinutes * minuteMs), durationMinutes };
}

const conflicts = (candidate, existing) => candidate.startsAt < existing.endsAt &&
  candidate.endsAt > existing.startsAt && (
    (candidate.roomId && candidate.roomId === existing.roomId) ||
    (candidate.instructorId && candidate.instructorId === existing.instructorId)
  );

async function validateSchedule(tx, candidates, ignored = []) {
  const ids = [...new Set(candidates.map(item => item.instructorId).filter(Boolean))].sort();
  for (const id of ids) {
    const [instructor] = await tx.$queryRaw`
      SELECT a.id FROM "Account" a JOIN "AccountRole" r ON r."accountId" = a.id
      WHERE a.id = ${id}::uuid AND a.enabled AND r.role = 'INSTRUCTOR' FOR SHARE OF a, r`;
    if (!instructor) throw new Error('INSTRUCTOR_UNAVAILABLE');
  }
  const rooms = [...new Set(candidates.map(item => item.roomId).filter(Boolean))];
  const services = [...new Set(candidates.map(item => item.serviceId).filter(Boolean))];
  if (await tx.room.count({ where: { id: { in: rooms } } }) !== rooms.length ||
      await tx.service.count({ where: { id: { in: services } } }) !== services.length) throw new Error('NOT_FOUND');

  for (const [index, item] of candidates.entries()) {
    if (item.startsAt <= new Date()) throw new Error('CLASS_STARTED');
    const resources = [];
    if (item.roomId) resources.push({ roomId: item.roomId });
    if (item.instructorId) resources.push({ instructorId: item.instructorId });
    const overlap = { startsAt: { lt: item.endsAt }, endsAt: { gt: item.startsAt }, OR: resources };
    if (candidates.slice(0, index).some(other => conflicts(item, other)) ||
        await tx.classOccurrence.findFirst({ where: { ...overlap, cancelledAt: null, id: { notIn: ignored } } }) ||
        await tx.scheduleBlock.findFirst({ where: overlap })) throw new Error('SCHEDULE_CONFLICT');
  }
}

function scheduleWrite(db, context, run) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    // All calendar writers take this lock before inspecting resource availability.
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    return run(tx);
  }, { isolationLevel: 'ReadCommitted' });
}

export function createRoom(db, context, input) {
  const { name } = fields(input, ['name']);
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) invalid();
  return scheduleWrite(db, context, tx => tx.room.create({ data: { name: name.trim() } }));
}

export function createClasses(db, context, input) {
  fields(input, [...occurrenceFields, 'repeatThrough']);
  const start = dateValue(input.date);
  const end = input.repeatThrough === undefined ? start : dateValue(input.repeatThrough);
  if (end < start || (+end - +start) / dayMs > 366) invalid();
  const candidates = [];
  for (let day = +start; day <= +end; day += 7 * dayMs) {
    const date = new Date(day).toISOString().slice(0, 10);
    candidates.push({ ...occurrence(input, date), seriesDate: input.repeatThrough ? new Date(date) : null });
  }
  return scheduleWrite(db, context, async tx => {
    await validateSchedule(tx, candidates);
    const series = input.repeatThrough ? await tx.classSeries.create({ data: {
      firstDate: start, repeatThrough: end, localTime: input.time,
    } }) : null;
    const occurrences = [];
    for (const row of candidates) {
      occurrences.push(await tx.classOccurrence.create({ data: { ...row, seriesId: series?.id } }));
    }
    return { seriesId: series?.id ?? null, occurrences };
  });
}

function updateCandidate(row, input) {
  const [date, time] = zone.format(row.startsAt).split(' ');
  return occurrence({ ...row, time, ...input }, input.date ?? date);
}

async function revise(tx, row, data, context) {
  const booked = await validateBookingChanges(tx, row, data);
  await reconcileWaitlistScheduleChange(tx, row, data, booked);
  const revision = await tx.classRevision.create({ data: { occurrenceId: row.id, operatorId: context.accountId,
    recordedAt: new Date(), before: JSON.parse(JSON.stringify(row)) } });
  if (booked && (['roomId', 'instructorId', 'durationMinutes', 'serviceId'].some(field => row[field] !== data[field]) ||
      +row.startsAt !== +data.startsAt)) {
    const reservations = await tx.reservation.findMany({ where: { occurrenceId: row.id, cancelledAt: null, paymentPending: false },
      select: { id: true } });
    const { startsAt, durationMinutes, roomId, instructorId } = data;
    await tx.bookingScheduleNotice.createMany({ data: reservations.map(reservation => ({
      reservationId: reservation.id, revisionId: revision.id, startsAt, durationMinutes, roomId, instructorId,
    })) });
  }
  return tx.classOccurrence.update({ where: { id: row.id }, data });
}

export function editClass(db, context, id, input) {
  fields(input, occurrenceFields);
  return scheduleWrite(db, context, async tx => {
    const row = await tx.classOccurrence.findUnique({ where: { id: uuid(id) } });
    if (!row) throw new Error('NOT_FOUND');
    if (row.cancelledAt || row.startsAt <= new Date()) throw new Error('CLASS_STARTED');
    const data = updateCandidate(row, input);
    await validateSchedule(tx, [data], [row.id]);
    return revise(tx, row, { ...data, exception: !!row.seriesId }, context);
  });
}

export function editSeries(db, context, id, input) {
  fields(input, occurrenceFields.filter(key => key !== 'date'));
  return scheduleWrite(db, context, async tx => {
    const series = await tx.classSeries.findUnique({ where: { id: uuid(id) }, include: { occurrences: {
      where: { exception: false, cancelledAt: null, startsAt: { gt: new Date() } },
      orderBy: { startsAt: 'asc' },
    } } });
    if (!series) throw new Error('NOT_FOUND');
    const rows = series.occurrences;
    const candidates = rows.map(row => updateCandidate(row, input));
    await validateSchedule(tx, candidates, rows.map(row => row.id));
    if (input.time !== undefined) await tx.classSeries.update({
      where: { id: series.id }, data: { localTime: clock(input.time) },
    });
    const occurrences = [];
    for (const [index, row] of rows.entries()) {
      occurrences.push(await revise(tx, row, candidates[index], context));
    }
    return { seriesId: series.id, occurrences };
  });
}

export function cancelClass(db, context, id, input) {
  fields(input, []);
  return cancelStudioClass(db, context, uuid(id));
}

export function createBlock(db, context, input) {
  fields(input, ['roomId', 'instructorId', 'date', 'time', 'durationMinutes']);
  if ((input.roomId == null) === (input.instructorId == null)) invalid();
  const startsAt = instant(input.date, clock(input.time));
  const data = { startsAt, endsAt: new Date(+startsAt + number(input.durationMinutes, 1500) * minuteMs),
    roomId: input.roomId == null ? null : uuid(input.roomId),
    instructorId: input.instructorId == null ? null : uuid(input.instructorId) };
  return scheduleWrite(db, context, async tx => {
    await validateSchedule(tx, [data]);
    return tx.scheduleBlock.create({ data });
  });
}

function civilBounds(input) {
  const { from, through } = fields(input, ['from', 'through']);
  const start = dateValue(from), end = dateValue(through);
  if (end < start || (+end - +start) / dayMs > 366) invalid();
  const next = new Date(+end + dayMs).toISOString().slice(0, 10);
  return [instant(from, '00:00'), instant(next, '00:00')];
}

export async function listClasses(db, context, input) {
  if (!permits(context, ['MEMBER', 'INSTRUCTOR', 'RECEPTIONIST', 'MANAGER'])) throw new Error('ACCESS_DENIED');
  const [start, end] = civilBounds(input);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const where = { startsAt: { gte: start, lt: end } };
    if (context.activeRole === 'INSTRUCTOR') where.instructorId = context.accountId;
    if (context.activeRole === 'MEMBER') where.cancelledAt = null;
    const orderBy = [{ startsAt: 'asc' }, { id: 'asc' }];
    if (['INSTRUCTOR', 'RECEPTIONIST'].includes(context.activeRole)) {
      const occurrences = await tx.classOccurrence.findMany({ where, orderBy,
        include: { service: { select: { name: true } }, room: { select: { name: true } } } });
      return { occurrences: occurrences.map(({ room, service, ...row }) =>
        ({ ...row, serviceName: service.name, roomName: room.name })) };
    }
    const occurrences = await tx.classOccurrence.findMany({ where, orderBy });
    return { occurrences: context.activeRole === 'MEMBER' ? await memberAvailability(tx, occurrences, new Date()) : occurrences };
  }, context.activeRole === 'MEMBER' ? { isolationLevel: 'RepeatableRead' } : undefined);
}

export async function listScheduleBlocks(db, context, input) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  const [start, end] = civilBounds(input);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const blocks = await tx.scheduleBlock.findMany({
      where: { startsAt: { lt: end }, endsAt: { gt: start } },
      select: { id: true, roomId: true, instructorId: true, startsAt: true, endsAt: true },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
    return { blocks };
  }, { isolationLevel: 'RepeatableRead' });
}

export async function listScheduleOptions(db, context) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const rooms = await tx.room.findMany({
      select: { id: true, name: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
    const instructors = await tx.account.findMany({
      where: { enabled: true, roles: { some: { role: 'INSTRUCTOR' } } },
      select: { id: true, email: true },
      orderBy: [{ email: 'asc' }, { id: 'asc' }],
    });
    return { rooms, instructors };
  }, { isolationLevel: 'RepeatableRead' });
}

export function scheduleRoutes(app, db, authenticated, csrf) {
  function handler(status, run) {
    return async (req, res) => {
      try {
        res.status(status).json(await run(res.locals.context, req));
      } catch (error) {
        const code = error.code === 'P2002' ? 'SCHEDULE_CONFLICT' : error.message;
        const statuses = { INVALID_REQUEST: 400, INVALID_LOCAL_TIME: 400, ACCESS_DENIED: 403,
          NOT_FOUND: 404, SCHEDULE_CONFLICT: 409, RESERVATION_CONFLICT: 409, CLASS_STARTED: 409, INSTRUCTOR_UNAVAILABLE: 422 };
        if (!Object.hasOwn(statuses, code)) throw error;
        res.status(statuses[code]).json({ code });
      }
    };
  }
  app.get('/api/schedule-options', authenticated,
    handler(200, context => listScheduleOptions(db, context)));
  app.get('/api/classes', authenticated, handler(200, (ctx, req) => listClasses(db, ctx, req.query)));
  app.post('/api/rooms', authenticated, csrf, handler(201, (ctx, req) => createRoom(db, ctx, req.body)));
  app.post('/api/classes', authenticated, csrf, handler(201, (ctx, req) => createClasses(db, ctx, req.body)));
  app.patch('/api/classes/:id', authenticated, csrf, handler(200, (ctx, req) => editClass(db, ctx, req.params.id, req.body)));
  app.patch('/api/class-series/:id', authenticated, csrf, handler(200, (ctx, req) => editSeries(db, ctx, req.params.id, req.body)));
  app.post('/api/classes/:id/cancel', authenticated, csrf, handler(200, (ctx, req) => cancelClass(db, ctx, req.params.id, req.body)));
  app.get('/api/schedule-blocks', authenticated, handler(200, (ctx, req) => listScheduleBlocks(db, ctx, req.query)));
  app.post('/api/schedule-blocks', authenticated, csrf, handler(201, (ctx, req) => createBlock(db, ctx, req.body)));
}

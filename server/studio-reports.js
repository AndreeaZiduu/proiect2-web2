import { lockOperator, permits } from './authorization.js';
import { bani, money } from './collections.js';
import { roundBani } from './conversion-pricing.js';
import { expiryReminders, expiringSubscriptions } from './expiry-reminders.js';
import { instant } from './schedule.js';
import { lockSchedule } from './schedule-lock.js';
import { iso, isUuid, studioDate } from './subscriptions.js';

const studioHour = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Bucharest', hour: '2-digit', hourCycle: 'h23',
});
const modes = ['PARTICIPANT', 'HOURLY'];
const missing = 'RATE_MISSING';

function fields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).some(key => !allowed.includes(key))) throw new Error('INVALID_REQUEST');
}

function monthBounds(month = studioDate(new Date()).slice(0, 7)) {
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      +month.slice(0, 4) < 2 || +month.slice(0, 4) >= 9999) throw new Error('INVALID_REQUEST');
  const date = new Date(month + '-01');
  const start = instant(iso(date), '00:00');
  date.setUTCMonth(date.getUTCMonth() + 1);
  const end = instant(iso(date), '00:00');
  date.setUTCMonth(date.getUTCMonth() - 2);
  return { month, start, end, previous: instant(iso(date), '00:00') };
}

function asOfTime(value, now) {
  if (value === undefined) return now;
  const time = new Date(value);
  if (!Number.isFinite(+time) || time.toISOString() !== value || time > now) throw new Error('INVALID_REQUEST');
  return time;
}

function checkRole(context, roles) {
  if (!permits(context, roles)) throw new Error('ACCESS_DENIED');
}

function read(db, context, roles, run) {
  checkRole(context, roles);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    return run(tx);
  }, { isolationLevel: 'RepeatableRead' });
}

function rateView(row) {
  const { id, instructorId, effectiveFrom, recordedAt, employment, mode, rate, lateCancellationMinutes,
    lateCancellationCompensation, demonstration } = row;
  return { id, instructorId, effectiveFrom: iso(effectiveFrom), recordedAt, employment, mode, rate: rate?.toFixed(2) ?? null,
    lateCancellationMinutes, lateCancellationCompensation: lateCancellationCompensation?.toFixed(2) ?? null, demonstration };
}

function parseRate(body) {
  fields(body, ['effectiveFrom', 'employment', 'mode', 'rate', 'lateCancellationMinutes', 'lateCancellationCompensation', 'demonstration']);
  const { effectiveFrom, employment = 'CLASS_BASED', mode = 'PARTICIPANT', rate = null, lateCancellationMinutes = 1440,
    lateCancellationCompensation = null, demonstration = false } = body;
  const date = new Date(effectiveFrom);
  const amount = value => typeof value === 'string' && /^(0|[1-9]\d{0,11})\.\d{2}$/.test(value);
  const validRates = employment === 'CLASS_BASED' ? amount(rate) && amount(lateCancellationCompensation)
    : employment === 'FULL_TIME' && rate === null && lateCancellationCompensation === null;
  if (!Number.isFinite(+date) || iso(date) !== effectiveFrom || effectiveFrom.startsWith('0000') || !modes.includes(mode) ||
      !validRates || !Number.isInteger(lateCancellationMinutes) ||
      lateCancellationMinutes < 1 || lateCancellationMinutes > 2147483647 || typeof demonstration !== 'boolean') {
    throw new Error('INVALID_REQUEST');
  }
  return { effectiveFrom, employment, mode, rate, lateCancellationMinutes, lateCancellationCompensation, demonstration };
}

function settings(db, context, id, change, key) {
  if (!isUuid(id)) throw new Error('INVALID_REQUEST');
  checkRole(context, ['MANAGER']);
  if (change === undefined) {
    return read(db, context, ['MANAGER'], async tx => ({
      rates: (await tx.instructorPayRate.findMany({ where: { instructorId: id },
        orderBy: [{ effectiveFrom: 'desc' }, { sequence: 'desc' }] })).map(rateView),
    }));
  }
  if (!isUuid(key)) throw new Error('INVALID_REQUEST');
  const input = parseRate(change);
  return db.$transaction(async tx => {
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const identity = { operatorId: context.accountId, operationKey: key.toLowerCase() };
    const previous = await tx.instructorPayRate.findUnique({ where: { operatorId_operationKey: identity } });
    if (previous) {
      const view = rateView(previous);
      if (view.instructorId !== id || Object.keys(input).some(key => input[key] !== view[key])) throw new Error('KEY_CONFLICT');
      return view;
    }
    const available = await tx.account.findFirst({ where: { id, enabled: true, roles: { some: { role: 'INSTRUCTOR' } } },
      select: { id: true } });
    if (!available) throw new Error('NOT_FOUND');
    return rateView(await tx.instructorPayRate.create({ data: { ...input, ...identity, instructorId: id,
      effectiveFrom: new Date(input.effectiveFrom), recordedAt: new Date() } }));
  }, { isolationLevel: 'ReadCommitted' });
}

async function monthlyClasses(tx, start, end, asOf, instructorId) {
  return tx.classOccurrence.findMany({
    where: { startsAt: { gte: start, lt: end }, instructorId },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    include: { attendanceClosure: true, reservations: {
      where: { paymentPending: false, createdAt: { lte: asOf }, OR: [{ cancelledAt: null }, { cancelledAt: { gt: asOf } }] },
      select: { memberId: true, attendanceEvents: { where: { recordedAt: { lte: asOf } },
        orderBy: { sequence: 'desc' }, take: 1, select: { status: true } } },
    } },
  });
}

function held(row, asOf) {
  return !cancelled(row, asOf) && !!row.attendanceClosure && row.attendanceClosure.closedAt <= asOf;
}

function cancelled(row, asOf) {
  return row.cancelledAt && row.cancelledAt <= asOf;
}

function present(row) {
  return row.reservations.filter(reservation => reservation.attendanceEvents[0]?.status === 'PRESENT');
}

function payLine(row, policy, asOf) {
  const wasCancelled = cancelled(row, asOf);
  const participants = wasCancelled ? 0 : present(row).length;
  const late = wasCancelled && row.startsAt - row.cancelledAt < (policy?.lateCancellationMinutes ?? 1440) * 60000;
  let amount = null;
  let kind = wasCancelled ? (late ? 'LATE_CANCELLATION' : 'CANCELLED') : 'HELD';
  if (policy?.employment === 'FULL_TIME') kind = 'FULL_TIME';
  else if ((wasCancelled && !late) || (!wasCancelled && !policy && participants === 0)) amount = 0n;
  else if (!policy) kind = missing;
  else if (wasCancelled) amount = bani(policy.lateCancellationCompensation);
  else if (policy.mode === 'HOURLY') amount = roundBani(bani(policy.rate) * BigInt(row.durationMinutes), 60n);
  else amount = bani(policy.rate) * BigInt(participants);
  return { occurrenceId: row.id, startsAt: row.startsAt, durationMinutes: row.durationMinutes, participants,
    kind, policyId: policy?.id ?? null, mode: policy?.mode ?? 'PARTICIPANT', demonstration: policy?.demonstration ?? null,
    amount: amount == null ? null : money(amount) };
}

async function payReport(tx, context, query, now) {
  fields(query, ['month', 'asOf', 'instructorId']);
  const { month, start, end } = monthBounds(query.month);
  const asOf = asOfTime(query.asOf, now);
  const instructorId = query.instructorId;
  if (instructorId !== undefined && !isUuid(instructorId)) throw new Error('INVALID_REQUEST');
  if (context.activeRole === 'INSTRUCTOR' && instructorId && instructorId !== context.accountId) throw new Error('ACCESS_DENIED');
  const rows = (await monthlyClasses(tx, start, end, asOf,
    context.activeRole === 'INSTRUCTOR' ? context.accountId : instructorId)).filter(row => held(row, asOf) || cancelled(row, asOf));
  const groups = Map.groupBy(rows, row => row.instructorId);
  const history = await tx.instructorPayRate.findMany({ where: {
    instructorId: { in: [...groups.keys()] }, recordedAt: { lte: asOf },
  }, orderBy: [{ effectiveFrom: 'desc' }, { sequence: 'desc' }] });
  const policies = Map.groupBy(history, row => row.instructorId);
  const instructors = [...groups].map(([id, classes]) => {
    const lines = classes.map(row => {
      const day = studioDate(row.startsAt);
      return payLine(row, policies.get(id)?.find(policy => iso(policy.effectiveFrom) <= day), asOf);
    });
    const payable = lines.filter(line => line.kind !== 'FULL_TIME');
    const total = !payable.length || payable.some(line => line.amount === null) ? null
      : money(payable.reduce((sum, line) => sum + BigInt(line.amount.replace('.', '')), 0n));
    return { instructorId: id, currency: 'RON', total, classes: lines };
  });
  return { month, asOf, instructors };
}

function ratio(numerator, denominator) {
  if (!denominator) return null;
  return roundBani(BigInt(numerator) * 10000n, BigInt(denominator)).toString().padStart(5, '0')
    .replace(/(\d{4})$/, '.$1');
}

async function occupancy(tx, query, now) {
  fields(query, ['month']);
  const { month, start, end } = monthBounds(query.month);
  const rows = (await monthlyClasses(tx, start, end, now)).filter(row => !cancelled(row, now));
  const classes = rows.map(row => {
    const reserved = row.reservations.length;
    const confirmedPresent = held(row, now) ? present(row).length : null;
    return { occurrenceId: row.id, startsAt: row.startsAt, capacity: row.capacity,
      localHour: studioHour.format(row.startsAt) + ':00', reserved, present: confirmedPresent,
      reservationOccupancy: ratio(reserved, row.capacity),
      actualOccupancy: confirmedPresent === null ? null : ratio(confirmedPresent, row.capacity) };
  });
  const hours = [...Map.groupBy(classes, row => row.localHour)].sort(([a], [b]) => a.localeCompare(b))
    .map(([localHour, rows]) => {
      const totals = rows.reduce((result, row) => ({
        reserved: result.reserved + row.reserved, reservedCapacity: result.reservedCapacity + row.capacity,
        present: result.present + (row.present ?? 0), actualCapacity: result.actualCapacity + (row.present == null ? 0 : row.capacity),
      }), { reserved: 0, reservedCapacity: 0, present: 0, actualCapacity: 0 });
      return { localHour, ...totals, reservationOccupancy: ratio(totals.reserved, totals.reservedCapacity),
        actualOccupancy: ratio(totals.present, totals.actualCapacity) };
    });
  return { month, classes, hours };
}

async function retention(tx, query, now) {
  fields(query, ['month']);
  const { month, start, end, previous } = monthBounds(query.month);
  const rows = (await monthlyClasses(tx, previous, end, now)).filter(row => held(row, now));
  const members = occurrences => new Set(occurrences.flatMap(row => present(row).map(reservation => reservation.memberId)));
  const past = members(rows.filter(row => row.startsAt < start));
  const current = members(rows.filter(row => row.startsAt >= start));
  const returning = past.intersection(current).size;
  return { month, previousMembers: past.size, currentMembers: current.size, retainedMembers: returning,
    retention: ratio(returning, past.size) };
}

export function studioReportRoutes(app, db, authenticated, csrf) {
  const route = run => async (request, response) => {
    try {
      response.json(await run(response.locals.context, request));
    } catch (error) {
      const code = error.code === 'P2002' ? 'KEY_CONFLICT' : error.message;
      const statuses = { INVALID_REQUEST: 400, INVALID_LOCAL_TIME: 400, ACCESS_DENIED: 403,
        NOT_FOUND: 404, KEY_CONFLICT: 409 };
      if (!Object.hasOwn(statuses, code)) throw error;
      response.status(statuses[code]).json({ code });
    }
  };
  app.get('/api/settings/instructor-pay/:id', authenticated,
    route((context, request) => settings(db, context, request.params.id)));
  app.put('/api/settings/instructor-pay/:id', authenticated, csrf,
    route((context, request) => settings(db, context, request.params.id, request.body ?? null, request.get('Idempotency-Key'))));
  app.get('/api/reports/instructor-pay', authenticated, route((context, { query }) =>
    read(db, context, ['MANAGER', 'INSTRUCTOR'], tx => payReport(tx, context, query, new Date()))));
  app.get('/api/reports/occupancy', authenticated, route((context, { query }) =>
    read(db, context, ['MANAGER'], tx => occupancy(tx, query, new Date()))));
  app.get('/api/reports/retention', authenticated, route((context, { query }) =>
    read(db, context, ['MANAGER'], tx => retention(tx, query, new Date()))));
  app.get('/api/reports/expiring-subscriptions', authenticated, route((context, { query }) =>
    read(db, context, ['MANAGER'], tx => {
      fields(query, ['days']);
      const days = query.days === undefined ? 30 : Number(query.days);
      if (!Number.isInteger(days) || days < 1 || days > 366 || (query.days !== undefined && String(days) !== query.days)) {
        throw new Error('INVALID_REQUEST');
      }
      return expiringSubscriptions(tx, days, new Date());
    })));
  app.get('/api/me/expiry-reminders', authenticated, route((context, { query }) =>
    read(db, context, ['MEMBER'], tx => {
      fields(query, []);
      return expiryReminders(tx, context.accountId, new Date());
    })));
}

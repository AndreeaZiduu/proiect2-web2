import { startRecurringJob } from './recurring-job.js';
import { advanceBookingBlocked } from './no-shows.js';
import { lockOperator, permits } from './authorization.js';
import { lockSettings } from './consumption-settings.js';
import { lockSchedule } from './schedule-lock.js';
import { singleSessionTerms } from './single-session.js';
import { selectEligibleSubscription } from './subscription-selection.js';
import { isUuid, lockMember, portfolio, studioDate } from './subscriptions.js';

const minute = 60000;
const active = ['WAITING', 'OFFERED'];
const txOptions = { isolationLevel: 'ReadCommitted' };

export function offerDeadline(policy, now, startsAt) {
  const remaining = +startsAt - +now;
  if (remaining <= 0) return null;
  const { longAboveMinutes, mediumFromMinutes, shortFromMinutes, offerMinutes } = policy;
  const bucket = remaining > longAboveMinutes * minute ? 0
    : remaining >= mediumFromMinutes * minute ? 1 : remaining >= shortFromMinutes * minute ? 2 : 3;
  return new Date(Math.min(+startsAt, +now + offerMinutes[bucket] * minute));
}

function visible(row) {
  return { id: row.id, occurrenceId: row.occurrenceId, status: row.status, signedUpAt: row.signedUpAt,
    offeredAt: row.offeredAt, expiresAt: row.expiresAt, closedAt: row.closedAt, reservationId: row.reservationId,
    selectedId: row.selectedId, singleSessionPlanId: row.singleSessionPlanId,
    ...(row.notices ? { notices: row.notices.map(({ kind, createdAt, classStartsAt, expiresAt }) =>
      ({ kind, createdAt, classStartsAt, expiresAt })) } : {}) };
}

export async function eligibleForOffer(tx, occurrence, entry, policy, strict = false) {
  const memberId = entry.memberId;
  if (!await tx.account.findFirst({ where: { id: memberId, enabled: true, roles: { some: { role: 'MEMBER' } } },
    select: { id: true } })) return false;
  if (await tx.reservation.findFirst({ where: { memberId, cancelledAt: null, paymentPending: false, occurrence: {
    startsAt: { lt: occurrence.endsAt }, endsAt: { gt: occurrence.startsAt },
  } }, select: { id: true } })) return false;
  if (entry.singleSessionPlanId) {
    try {
      await singleSessionTerms(tx, entry.singleSessionPlanId, occurrence);
      return true;
    } catch (error) {
      if (error.message !== 'INELIGIBLE') throw error;
      if (strict) return false;
    }
  }
  try {
    selectEligibleSubscription(await portfolio(tx, memberId, studioDate(occurrence.startsAt)),
      occurrence.serviceId, policy, strict ? entry.selectedId : null, occurrence.startsAt, occurrence.durationMinutes);
    return true;
  } catch (error) {
    if (error.message !== 'INELIGIBLE') throw error;
    return false;
  }
}

async function eligibleForNewOffer(tx, occurrence, entry, policy, now) {
  return !await advanceBookingBlocked(tx, entry.memberId, now) && await eligibleForOffer(tx, occurrence, entry, policy);
}

async function changeEntry(tx, entry, occurrence, now, status, extra = {}, emailPending = false) {
  const pending = active.includes(status);
  return tx.waitlistEntry.update({ where: { id: entry.id }, data: {
    status, closedAt: pending ? null : now, ...extra, notices: { create: {
      kind: status, createdAt: now, classStartsAt: occurrence.startsAt, expiresAt: extra.expiresAt ?? entry.expiresAt,
      emailPending,
    } },
  } });
}

async function activeEntries(tx, occurrenceId) {
  return tx.waitlistEntry.findMany({ where: { occurrenceId, status: { in: active } }, orderBy: { position: 'asc' } });
}

async function currentEntries(tx, occurrence, now, policy, entries) {
  const held = [], waiting = [];
  for (const entry of entries) {
    if (occurrence.cancelledAt) await changeEntry(tx, entry, occurrence, now, 'REVOKED');
    else if (occurrence.startsAt <= now || (entry.expiresAt && entry.expiresAt <= now)) {
      await changeEntry(tx, entry, occurrence, now, 'EXPIRED');
    } else if (entry.status === 'OFFERED') {
      if (await eligibleForOffer(tx, occurrence, entry, policy)) held.push(entry);
      else await changeEntry(tx, entry, occurrence, now, 'REVOKED');
    } else waiting.push(entry);
  }
  return { held, waiting };
}

export async function memberAvailability(tx, occurrences, now) {
  const ids = occurrences.filter(row => row.startsAt > now).map(row => row.id);
  if (!ids.length) return occurrences.map(row => ({ ...row, availableSeats: 0, bookingState: 'closed' }));
  const counts = await tx.reservation.groupBy({
    by: ['occurrenceId'], where: { occurrenceId: { in: ids }, cancelledAt: null, paymentPending: false },
    _count: true,
  });
  const entries = await tx.waitlistEntry.findMany({
    where: { occurrenceId: { in: ids }, status: { in: active } }, orderBy: { position: 'asc' },
  });
  const booked = new Map(counts.map(row => [row.occurrenceId, row._count]));
  const queues = Map.groupBy(entries, entry => entry.occurrenceId);
  const { policy } = await tx.consumptionSettings.findUniqueOrThrow({ where: { id: 1 } });
  const results = [];
  for (const row of occurrences) {
    if (row.startsAt <= now) {
      results.push({ ...row, availableSeats: 0, bookingState: 'closed' });
      continue;
    }
    const queue = queues.get(row.id) ?? [];
    let availableSeats = row.capacity - (booked.get(row.id) ?? 0);
    for (const offer of queue) {
      if (availableSeats <= 0) break;
      if (offer.status === 'OFFERED' && offer.expiresAt > now && await eligibleForOffer(tx, row, offer, policy)) {
        availableSeats -= 1;
      }
    }
    let bookingState = availableSeats <= 0 ? 'waitlist' : 'direct';
    if (bookingState === 'direct') {
      for (const entry of queue) {
        if (entry.status === 'WAITING' && await eligibleForNewOffer(tx, row, entry, policy, now)) {
          bookingState = 'waitlist';
          break;
        }
      }
    }
    results.push({ ...row, availableSeats: Math.max(0, availableSeats), bookingState });
  }
  return results;
}

async function countBookings(tx, occurrenceId) {
  return tx.reservation.count({ where: { occurrenceId, cancelledAt: null, paymentPending: false } });
}

// Call after acquiring the member, settings, and common schedule locks.
export async function verifyWaitlistPlace(tx, occurrence, memberId, offerId, now, policy) {
  const entries = await activeEntries(tx, occurrence.id);
  const { held, waiting } = await currentEntries(tx, occurrence, now, policy, entries);
  const booked = await countBookings(tx, occurrence.id);
  if (offerId) {
    const offer = held.find(e => e.id === offerId && e.memberId === memberId);
    if (!offer || booked + held.length > occurrence.capacity) throw new Error('OFFER_UNAVAILABLE');
    return offer;
  }
  if (booked + held.length >= occurrence.capacity) throw new Error('CLASS_FULL');
  for (const entry of waiting) {
    if (await eligibleForNewOffer(tx, occurrence, entry, policy, now)) throw new Error('WAITLIST_PRIORITY');
  }
  return null;
}

export async function completeOffer(tx, entry, occurrence, reservationId, now) {
  if (entry) await changeEntry(tx, entry, occurrence, now, 'CONFIRMED', { reservationId });
}

// Schedule edits hold the same lock as bookings and offers. A valid hold counts
// against the new capacity even when the member has not opened the notice yet.
export async function reconcileWaitlistScheduleChange(tx, previous, proposed, booked) {
  const now = new Date();
  const offers = await tx.waitlistEntry.findMany({ where: { occurrenceId: previous.id,
    status: 'OFFERED', expiresAt: { gt: now } } });
  if (booked + offers.length > proposed.capacity) throw new Error('RESERVATION_CONFLICT');
  if (!offers.length) return;
  const changesSlot = +previous.startsAt !== +proposed.startsAt ||
    previous.durationMinutes !== proposed.durationMinutes || previous.serviceId !== proposed.serviceId;
  const changed = changesSlot || previous.instructorId !== proposed.instructorId || previous.roomId !== proposed.roomId;
  if (!changed) return;
  // Calendar writers already hold the schedule lock. Read the policy without
  // taking a lock in reverse order. Confirmations recheck it under both locks.
  const { policy } = await tx.consumptionSettings.findUniqueOrThrow({ where: { id: 1 } });
  for (const offer of offers) {
    if (changesSlot && !await eligibleForOffer(tx, proposed, offer, policy)) throw new Error('RESERVATION_CONFLICT');
    const expiresAt = new Date(Math.min(+offer.expiresAt, +proposed.startsAt));
    await tx.waitlistEntry.update({ where: { id: offer.id }, data: { expiresAt, notices: { create: {
      kind: 'SCHEDULE_CHANGED', createdAt: now, classStartsAt: proposed.startsAt, expiresAt,
    } } } });
  }
}

async function promoteOccurrence(db, occurrenceId, clock, queueEmail) {
  return db.$transaction(async tx => {
    const candidates = await activeEntries(tx, occurrenceId);
    if (!candidates.length) return 0;
    const owners = new Set(candidates.map(entry => entry.memberId));
    for (const id of [...owners].sort()) await lockMember(tx, id);
    const { policy } = await lockSettings(tx);
    await lockSchedule(tx);
    const entries = await activeEntries(tx, occurrenceId);
    // A signup may have joined while this worker waited for its locks.
    // Retry on the next tick if the candidate set changed.
    if (entries.some(entry => !owners.has(entry.memberId))) return 0;
    const occurrence = await tx.classOccurrence.findUniqueOrThrow({ where: { id: occurrenceId } });
    const now = clock();
    const { held, waiting } = await currentEntries(tx, occurrence, now, policy, entries);
    let remaining = occurrence.capacity - await countBookings(tx, occurrenceId) - held.length;
    if (remaining <= 0 || !waiting.length) return 0;
    const settings = await tx.waitlistSettings.findUniqueOrThrow({ where: { id: 1 } });
    let count = 0;
    for (const entry of waiting) {
      if (remaining <= 0) break;
      if (!await eligibleForNewOffer(tx, occurrence, entry, policy, now)) continue;
      const offeredAt = clock();
      const expiresAt = offerDeadline(settings, offeredAt, occurrence.startsAt);
      if (!expiresAt) break;
      await changeEntry(tx, entry, occurrence, offeredAt, 'OFFERED', { offeredAt, expiresAt }, queueEmail);
      count++;
      remaining--;
    }
    return count;
  }, txOptions);
}

export async function runWaitlistJob(db, clock = () => new Date(), { queueEmail = false } = {}) {
  const occurrences = await db.waitlistEntry.findMany({
    where: { status: { in: active } }, distinct: ['occurrenceId'], select: { occurrenceId: true },
  });
  let promoted = 0;
  for (const { occurrenceId } of occurrences) promoted += await promoteOccurrence(db, occurrenceId, clock, queueEmail);
  return promoted;
}

export function startWaitlistJob(db, log = console, interval = 2000, options) {
  return startRecurringJob(() => runWaitlistJob(db, undefined, options),
    error => log.error('P35 waitlist job failed', error.code ?? error.name), interval);
}

function requireMemberRole(context) {
  if (!permits(context, ['MEMBER'])) throw new Error('ACCESS_DENIED');
}

function uuid(value) {
  if (!isUuid(value)) throw new Error('INVALID_REQUEST');
  return value.toLowerCase();
}

function fields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body) ||
      Object.keys(body).some(name => !allowed.includes(name))) throw new Error('INVALID_REQUEST');
  return body;
}

async function protectMember(tx, context, withPolicy) {
  await lockMember(tx, context.accountId);
  const settings = withPolicy ? await lockSettings(tx) : null;
  await lockSchedule(tx);
  if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
  return settings;
}

function signup(db, context, occurrenceId, body, signupKey) {
  requireMemberRole(context);
  fields(body, ['selectedId', 'singleSessionPlanId']);
  const selectedId = body.selectedId === undefined ? null : uuid(body.selectedId);
  const singleSessionPlanId = body.singleSessionPlanId === undefined ? null : uuid(body.singleSessionPlanId);
  if (selectedId && singleSessionPlanId) throw new Error('INVALID_REQUEST');
  const memberId = context.accountId;
  return db.$transaction(async tx => {
    const { policy } = await protectMember(tx, context, true);
    const previous = await tx.waitlistEntry.findUnique({ where: { memberId_signupKey: { memberId, signupKey } } });
    if (previous) {
      if (previous.occurrenceId !== occurrenceId || previous.selectedId !== selectedId ||
          previous.singleSessionPlanId !== singleSessionPlanId) throw new Error('KEY_CONFLICT');
      return visible(previous);
    }
    const occurrence = await tx.classOccurrence.findUnique({ where: { id: occurrenceId } });
    if (!occurrence) throw new Error('NOT_FOUND');
    const now = new Date();
    if (occurrence.cancelledAt || occurrence.startsAt <= now) throw new Error('CLASS_UNAVAILABLE');
    if (await advanceBookingBlocked(tx, memberId, now)) throw new Error('ADVANCE_BOOKING_RESTRICTED');
    const { held, waiting } = await currentEntries(tx, occurrence, now, policy, await activeEntries(tx, occurrenceId));
    if ([...held, ...waiting].some(entry => entry.memberId === memberId)) throw new Error('ALREADY_WAITLISTED');
    if (!await eligibleForOffer(tx, occurrence, { memberId, selectedId, singleSessionPlanId }, policy, true)) {
      throw new Error('INELIGIBLE');
    }
    if (await countBookings(tx, occurrenceId) + held.length < occurrence.capacity) {
      let priority = false;
      for (const row of waiting) {
        if (await eligibleForNewOffer(tx, occurrence, row, policy, now)) { priority = true; break; }
      }
      if (!priority) throw new Error('CLASS_HAS_SPACE');
    }
    return visible(await tx.waitlistEntry.create({ data: {
      occurrenceId, memberId, signupKey, selectedId, singleSessionPlanId, signedUpAt: now,
    } }));
  }, txOptions);
}

function withdraw(db, context, id, body, withdrawalKey) {
  requireMemberRole(context);
  fields(body, []);
  return db.$transaction(async tx => {
    await protectMember(tx, context, false);
    const memberId = context.accountId;
    const previous = await tx.waitlistEntry.findUnique({ where: { memberId_withdrawalKey: { memberId, withdrawalKey } } });
    if (previous) {
      if (previous.id !== id) throw new Error('KEY_CONFLICT');
      return visible(previous);
    }
    const entry = await tx.waitlistEntry.findFirst({ where: { id, memberId }, include: { occurrence: true } });
    if (!entry) throw new Error('NOT_FOUND');
    const now = new Date();
    if (!active.includes(entry.status) || entry.occurrence.startsAt <= now ||
        (entry.expiresAt && entry.expiresAt <= now) || entry.occurrence.cancelledAt) {
      throw new Error('OFFER_UNAVAILABLE');
    }
    return visible(await changeEntry(tx, entry, entry.occurrence, now, 'WITHDRAWN', { withdrawalKey }));
  }, txOptions);
}

function mine(db, context) {
  requireMemberRole(context);
  return db.$transaction(async tx => {
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const rows = await tx.waitlistEntry.findMany({ where: { memberId: context.accountId },
      orderBy: { position: 'desc' },
      include: { notices: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] } } });
    return { entries: rows.map(visible) };
  }, { isolationLevel: 'RepeatableRead' });
}

function settings(db, context, changes) {
  if (!permits(context, ['MANAGER'])) throw new Error('ACCESS_DENIED');
  if (changes !== null) {
    fields(changes, ['longAboveMinutes', 'mediumFromMinutes', 'shortFromMinutes', 'offerMinutes']);
    const { longAboveMinutes, mediumFromMinutes, shortFromMinutes, offerMinutes } = changes;
    const valid = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
    if (![longAboveMinutes, mediumFromMinutes, shortFromMinutes].every(valid) ||
        longAboveMinutes <= mediumFromMinutes || mediumFromMinutes <= shortFromMinutes ||
        !Array.isArray(offerMinutes) || offerMinutes.length !== 4 || !offerMinutes.every(valid)) {
      throw new Error('INVALID_REQUEST');
    }
  }
  return db.$transaction(async tx => {
    await lockSchedule(tx);
    if (!await lockOperator(tx, context)) throw new Error('ACCESS_DENIED');
    const where = { id: 1 };
    const select = { longAboveMinutes: true, mediumFromMinutes: true, shortFromMinutes: true, offerMinutes: true };
    return changes === null ? tx.waitlistSettings.findUniqueOrThrow({ where, select })
      : tx.waitlistSettings.update({ where, select, data: changes });
  }, txOptions);
}

export function waitlistRoutes(app, db, authenticated, csrf) {
  const route = (status, run) => async (request, response) => {
    try {
      response.status(status).json(await run(response.locals.context, request));
    } catch (error) {
      const code = error.code === 'P2002' ? 'KEY_CONFLICT' : error.message;
      const statuses = { INVALID_REQUEST: 400, ACCESS_DENIED: 403, NOT_FOUND: 404, INELIGIBLE: 422,
        ALREADY_WAITLISTED: 409, ADVANCE_BOOKING_RESTRICTED: 409, CLASS_HAS_SPACE: 409, CLASS_UNAVAILABLE: 409, KEY_CONFLICT: 409,
        OFFER_UNAVAILABLE: 409 };
      if (!Object.hasOwn(statuses, code)) throw error;
      response.status(statuses[code]).json({ code });
    }
  };
  app.get('/api/me/waitlist', authenticated, route(200, context => mine(db, context)));
  app.post('/api/classes/:id/waitlist', authenticated, csrf, route(201, (ctx, req) =>
    signup(db, ctx, uuid(req.params.id), req.body, uuid(req.get('Idempotency-Key')))));
  app.post('/api/waitlist/:id/withdraw', authenticated, csrf, route(200, (ctx, req) =>
    withdraw(db, ctx, uuid(req.params.id), req.body, uuid(req.get('Idempotency-Key')))));
  app.get('/api/settings/waitlist', authenticated, route(200, context => settings(db, context, null)));
  app.put('/api/settings/waitlist', authenticated, csrf, route(200, (ctx, req) =>
    settings(db, ctx, fields(req.body, ['longAboveMinutes', 'mediumFromMinutes', 'shortFromMinutes', 'offerMinutes']))));
}

import { studioDate } from './subscriptions.js';

export function inWindow(start, duration, window) {
  return !!window && duration > 0 && start >= window.start && start + duration <= window.endExclusive;
}

export function refundable(classStart, cancelledAt) {
  return classStart - cancelledAt >= 86400000;
}

const localTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Bucharest', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function validWindows(windows) {
  return Array.isArray(windows) && windows.length > 0 && windows.every(w =>
    Number.isInteger(w?.weekday) && w.weekday >= 1 && w.weekday <= 7 &&
    Number.isInteger(w.startMinute) && Number.isInteger(w.endMinute) &&
    w.startMinute >= 0 && w.startMinute < w.endMinute && w.endMinute <= 1440);
}

export function offPeakEligible(row, instant, durationMinutes, atScan = false) {
  const { offPeakWindows } = row;
  if (!validWindows(offPeakWindows) || !Number.isInteger(durationMinutes) || durationMinutes <= 0 ||
      durationMinutes > 1500 || !(instant instanceof Date) || !Number.isFinite(+instant)) return false;
  const date = studioDate(instant);
  const weekday = new Date(date).getUTCDay() || 7;
  // Check each occupied minute against one purchased window, including DST changes.
  const first = Math.floor(+instant / 60000);
  const end = atScan ? first + 1 : Math.ceil(+instant / 60000) + durationMinutes;
  return offPeakWindows.some(window => {
    if (window?.weekday !== weekday) return false;
    for (let minute = first; minute < end; minute++) {
      const current = new Date(minute * 60000);
      const [hour, min] = localTime.format(current).split(':').map(Number);
      if (studioDate(current) !== date || !inWindow(hour * 60 + min, 1, {
        start: window.startMinute, endExclusive: window.endMinute,
      })) return false;
    }
    return true;
  });
}

export function eligibleSubscriptions(rows, serviceId, policy, classStart, durationMinutes) {
  const preferred = row => (row.planType === 'UNLIMITED') === (policy === 'UNLIMITED_FIRST');
  const eligible = rows.filter(row => row.serviceId === serviceId && row.state === 'ACTIVE' && !row.replacedAt &&
    (row.planType === 'UNLIMITED' || (row.remaining > 0 && (row.planType === 'PACKAGE' ||
      (row.planType === 'OFF_PEAK' && offPeakEligible(row, classStart, durationMinutes))))));
  eligible.sort((a, b) => Number(preferred(b)) - Number(preferred(a)) ||
    a.effectiveExpiry.localeCompare(b.effectiveExpiry) ||
    (a.activatedAt ?? a.startDate) - (b.activatedAt ?? b.startDate) || a.id.localeCompare(b.id));
  return eligible;
}

export function selectEligibleSubscription(rows, serviceId, policy, selectedId = null, classStart, durationMinutes) {
  const eligible = eligibleSubscriptions(rows, serviceId, policy, classStart, durationMinutes);
  const result = selectedId === null ? eligible[0] : eligible.find(row => row.id === selectedId);
  if (!result) throw new Error('INELIGIBLE');
  return result;
}

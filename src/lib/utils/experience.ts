type Period = { startDate: string; endDate?: string };

/** Calculates elapsed employment years without double-counting overlapping records. */
export function calculateExperienceYears(periods: Period[], now = new Date()): number {
  const ranges = periods.flatMap((period) => {
    const start = new Date(period.startDate);
    const end = period.endDate ? new Date(period.endDate) : now;
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return [];
    return [{ start: start.getTime(), end: end.getTime() }];
  }).sort((a, b) => a.start - b.start);
  if (!ranges.length) return 0;
  let total = 0;
  let current = { ...ranges[0] };
  for (const next of ranges.slice(1)) {
    if (next.start <= current.end) current.end = Math.max(current.end, next.end);
    else { total += current.end - current.start; current = { ...next }; }
  }
  total += current.end - current.start;
  return Number((total / (365.2425 * 24 * 60 * 60 * 1000)).toFixed(1));
}

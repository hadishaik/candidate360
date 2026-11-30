export type PfHistoryRecord = {
  companyName?: unknown;
  startDate?: unknown;
  endDate?: unknown;
  pfDoj?: unknown;
  pfDoe?: unknown;
};

const rawDateText = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

const asDate = (value: unknown): string => {
  const text = rawDateText(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return "";
  const parsed = new Date(`${text}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === text
    ? text
    : "";
};

/**
 * PF service anomalies are data-quality warnings, not registration blockers.
 * Date strings are ISO date-only values, so lexicographic comparison is safe.
 */
export function getPfHistoryWarnings(records: PfHistoryRecord[]): string[] {
  const warnings: string[] = [];
  const services = records.map((record, index) => ({
    company:
      typeof record.companyName === "string" && record.companyName.trim()
        ? record.companyName.trim()
        : `Employer ${index + 1}`,
    employmentStart: asDate(record.startDate),
    employmentEnd: asDate(record.endDate),
    startRaw: rawDateText(record.pfDoj),
    endRaw: rawDateText(record.pfDoe),
    start: asDate(record.pfDoj),
    end: asDate(record.pfDoe),
  }));

  for (const item of services) {
    if (!item.startRaw && !item.endRaw) continue;
    if (item.startRaw && !item.start) {
      warnings.push(
        `${item.company}: PF joining date (\"${item.startRaw}\") is not a valid calendar date in YYYY-MM-DD format.`,
      );
    }
    if (item.endRaw && !item.end) {
      warnings.push(
        `${item.company}: PF exit date (\"${item.endRaw}\") is not a valid calendar date in YYYY-MM-DD format.`,
      );
    }
    if (item.end && !item.start) {
      warnings.push(
        `${item.company}: PF exit date is recorded without a PF joining date.`,
      );
    }
    if (item.start && item.end && item.end < item.start) {
      warnings.push(
        `${item.company}: PF exit date (${item.end}) is earlier than PF joining date (${item.start}).`,
      );
    }
    if (
      item.start &&
      item.employmentStart &&
      item.start < item.employmentStart
    ) {
      warnings.push(
        `${item.company}: PF joining date (${item.start}) is earlier than employment joining date (${item.employmentStart}).`,
      );
    }
    if (item.start && item.employmentEnd && item.start > item.employmentEnd) {
      warnings.push(
        `${item.company}: PF joining date (${item.start}) is later than employment exit date (${item.employmentEnd}).`,
      );
    }
    if (item.end && item.employmentStart && item.end < item.employmentStart) {
      warnings.push(
        `${item.company}: PF exit date (${item.end}) is earlier than employment joining date (${item.employmentStart}).`,
      );
    }
    if (item.end && item.employmentEnd && item.end > item.employmentEnd) {
      warnings.push(
        `${item.company}: PF exit date (${item.end}) is later than employment exit date (${item.employmentEnd}).`,
      );
    }
    if (item.end && !item.employmentEnd) {
      warnings.push(
        `${item.company}: PF exit date is recorded while the employment record has no exit date.`,
      );
    }
  }

  const validServices = services.filter(
    (item) => item.start && (!item.end || item.end >= item.start),
  );
  for (let left = 0; left < validServices.length; left += 1) {
    for (let right = left + 1; right < validServices.length; right += 1) {
      const a = validServices[left];
      const b = validServices[right];
      const aEnd = a.end || "9999-12-31";
      const bEnd = b.end || "9999-12-31";
      if (a.start <= bEnd && b.start <= aEnd) {
        warnings.push(
          `Overlapping PF service: ${a.company} (${a.start} – ${a.end || "Present"}) overlaps ${b.company} (${b.start} – ${b.end || "Present"}).`,
        );
      }
    }
  }

  return [...new Set(warnings)];
}

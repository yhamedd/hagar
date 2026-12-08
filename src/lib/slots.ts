import { format, parse, addMinutes, isBefore, isEqual } from "date-fns";

export interface TechnicianAvailability {
  slotType: string;
  availableDays: number[];
  startTime: string | null;
  endTime: string | null;
  slotInterval: number | null;
  fixedSlots: string[] | null;
  dayHours?: DayHours | null;
}

/** Hours for particular weekdays, keyed by day number (0 = Sunday). */
export type DayHours = Record<string, { start: string; end: string }>;

export function weekdayOf(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

/**
 * The technician's schedule on one calendar date, or null on a day off.
 * `opened` marks a date the salon opened for them outside their usual
 * weekdays. A weekday with its own hours replaces the usual start and end.
 */
export function scheduleForDate<T extends TechnicianAvailability>(tech: T, dateStr: string, opened = false): T | null {
  const day = weekdayOf(dateStr);
  if (!opened && !tech.availableDays.includes(day)) return null;
  const hours = tech.slotType === "range" ? tech.dayHours?.[day] : undefined;
  return hours ? { ...tech, startTime: hours.start, endTime: hours.end } : tech;
}

export function generateTimeSlots(tech: TechnicianAvailability): string[] {
  if (tech.slotType === "fixed" && tech.fixedSlots) {
    return tech.fixedSlots;
  }

  if (tech.slotType === "range" && tech.startTime && tech.endTime && tech.slotInterval) {
    const slots: string[] = [];
    const baseDate = new Date(2000, 0, 1);
    // Times arrive as "HH:mm:ss" from the database and "HH:mm" from per-day hours.
    const start = parse(tech.startTime.slice(0, 5), "HH:mm", baseDate);
    const end = parse(tech.endTime.slice(0, 5), "HH:mm", baseDate);
    let current = start;

    // The closing time itself is a valid last appointment (e.g. hours 13:00-19:00
    // means 19:00 is the last bookable start, not 18:00).
    while (isBefore(current, end) || isEqual(current, end)) {
      slots.push(format(current, "HH:mm"));
      current = addMinutes(current, tech.slotInterval);
    }

    return slots;
  }

  return [];
}

export function isDayAvailable(tech: TechnicianAvailability, dayOfWeek: number): boolean {
  return tech.availableDays.includes(dayOfWeek);
}

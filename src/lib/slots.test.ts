import { describe, expect, it } from "vitest";
import { generateTimeSlots, isDayAvailable, scheduleForDate } from "./slots";

describe("technician slots", () => {
  it("generates range slots including the closing time as the last appointment", () => {
    expect(generateTimeSlots({ slotType: "range", availableDays: [1], startTime: "13:00:00", endTime: "16:00:00", slotInterval: 60, fixedSlots: null }))
      .toEqual(["13:00", "14:00", "15:00", "16:00"]);
  });

  it("uses fixed slots and weekday availability", () => {
    const technician = { slotType: "fixed", availableDays: [2], startTime: null, endTime: null, slotInterval: null, fixedSlots: ["11:30", "13:00"] };
    expect(generateTimeSlots(technician)).toEqual(["11:30", "13:00"]);
    expect(isDayAvailable(technician, 2)).toBe(true);
    expect(isDayAvailable(technician, 3)).toBe(false);
  });
});

describe("scheduleForDate", () => {
  const tech = {
    slotType: "range", availableDays: [1, 5], startTime: "13:00", endTime: "15:00", slotInterval: 60, fixedSlots: null,
    dayHours: { "5": { start: "16:00", end: "18:00" } },
  };

  it("is null on a day off unless the date was opened", () => {
    expect(scheduleForDate(tech, "2026-12-09")).toBeNull(); // Wednesday
    expect(generateTimeSlots(scheduleForDate(tech, "2026-12-09", true)!)).toEqual(["13:00", "14:00", "15:00"]);
  });

  it("uses a weekday's own hours when it has them", () => {
    expect(generateTimeSlots(scheduleForDate(tech, "2026-12-07")!)).toEqual(["13:00", "14:00", "15:00"]); // Monday
    expect(generateTimeSlots(scheduleForDate(tech, "2026-12-11")!)).toEqual(["16:00", "17:00", "18:00"]); // Friday
  });
});

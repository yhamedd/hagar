import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { openDates, technicians } from "@/db/schema";

export function requestedDuration(searchParams: URLSearchParams): number {
  const value = Number(searchParams.get("duration") || 60);
  return Number.isInteger(value) && value >= 15 && value <= 360 ? value : 60;
}

/** Whether the salon opened this date for the technician outside their usual weekdays. */
export async function isDateOpened(executor: Pick<typeof db, "select">, technicianId: number, date: string): Promise<boolean> {
  const rows = await executor.select({ id: openDates.id }).from(openDates)
    .where(and(eq(openDates.technicianId, technicianId), eq(openDates.openDate, date))).limit(1);
  return rows.length > 0;
}

export async function findActiveTechnician(id: number) {
  const rows = await db.select().from(technicians)
    .where(and(eq(technicians.id, id), eq(technicians.active, true)))
    .limit(1);
  return rows[0] ?? null;
}

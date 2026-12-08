import { NextResponse } from "next/server";
import { db } from "@/db";
import { blockedDates, openDates, technicians } from "@/db/schema";
import { and, asc, eq, gte, isNull } from "drizzle-orm";
import { cairoNowParts } from "@/lib/cairoTime";
import { getSession } from "@/lib/auth";
import { parseId, isValidDate } from "@/lib/validate";
import { weekdayOf } from "@/lib/slots";

/** Upcoming dates opened for a technician outside their usual weekdays. */
export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const results = await db.select().from(openDates)
    .where(gte(openDates.openDate, cairoNowParts().date))
    .orderBy(asc(openDates.openDate), asc(openDates.technicianId));
  return NextResponse.json(results);
}

/**
 * Opens one date for a technician: lifts a block on it, and if it is not one
 * of their usual weekdays, records it as a special working day.
 */
export async function POST(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const technicianId = typeof body.technicianId === "number" ? body.technicianId : 0;
  const openDate = body.openDate;
  if (!technicianId) return NextResponse.json({ error: "Technician ID is required" }, { status: 400 });
  if (!isValidDate(openDate)) return NextResponse.json({ error: "Valid date (yyyy-MM-dd) is required" }, { status: 400 });
  if (openDate < cairoNowParts().date) return NextResponse.json({ error: "That date has already passed" }, { status: 400 });

  const rows = await db.select().from(technicians)
    .where(and(eq(technicians.id, technicianId), isNull(technicians.removedAt))).limit(1);
  const tech = rows[0];
  if (!tech) return NextResponse.json({ error: "Technician not found" }, { status: 404 });

  const unblocked = await db.delete(blockedDates)
    .where(and(eq(blockedDates.technicianId, technicianId), eq(blockedDates.blockedDate, openDate)))
    .returning({ id: blockedDates.id });

  const usualDay = tech.availableDays.includes(weekdayOf(openDate));
  if (!usualDay) {
    await db.insert(openDates).values({ technicianId, openDate }).onConflictDoNothing();
  }
  return NextResponse.json({ success: true, unblocked: unblocked.length > 0, extraDay: !usualDay });
}

export async function DELETE(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(new URL(request.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Valid ID is required" }, { status: 400 });

  await db.delete(openDates).where(eq(openDates.id, id));
  return NextResponse.json({ success: true });
}

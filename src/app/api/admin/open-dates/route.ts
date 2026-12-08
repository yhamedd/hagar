import { NextResponse } from "next/server";
import { db } from "@/db";
import { blockedDates, openDates, technicians } from "@/db/schema";
import { and, asc, eq, gte, inArray, isNull } from "drizzle-orm";
import { cairoNowParts } from "@/lib/cairoTime";
import { getSession } from "@/lib/auth";
import { parseId, readDateList } from "@/lib/validate";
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
 * Opens one date, or several (`openDates`), for a technician: lifts any block
 * on them, and records those that are not usual weekdays as special working days.
 */
export async function POST(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const technicianId = typeof body.technicianId === "number" ? body.technicianId : 0;
  const dates = readDateList(body.openDates, body.openDate);
  if (!technicianId) return NextResponse.json({ error: "Technician ID is required" }, { status: 400 });
  if (!dates) return NextResponse.json({ error: "Valid dates (yyyy-MM-dd) are required, at most 120 at a time" }, { status: 400 });
  if (dates[0] < cairoNowParts().date) return NextResponse.json({ error: "That date has already passed" }, { status: 400 });

  const rows = await db.select().from(technicians)
    .where(and(eq(technicians.id, technicianId), isNull(technicians.removedAt))).limit(1);
  const tech = rows[0];
  if (!tech) return NextResponse.json({ error: "Technician not found" }, { status: 404 });

  const unblocked = await db.delete(blockedDates)
    .where(and(eq(blockedDates.technicianId, technicianId), inArray(blockedDates.blockedDate, dates)))
    .returning({ id: blockedDates.id });

  const extraDays = dates.filter((date) => !tech.availableDays.includes(weekdayOf(date)));
  if (extraDays.length) {
    await db.insert(openDates).values(extraDays.map((openDate) => ({ technicianId, openDate }))).onConflictDoNothing();
  }
  return NextResponse.json({ success: true, unblocked: unblocked.length, extraDays: extraDays.length });
}

export async function DELETE(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const id = parseId(new URL(request.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Valid ID is required" }, { status: 400 });

  await db.delete(openDates).where(eq(openDates.id, id));
  return NextResponse.json({ success: true });
}

import { NextResponse } from "next/server";
import { db } from "@/db";
import { blockedDates, openDates, technicians } from "@/db/schema";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { cairoNowParts } from "@/lib/cairoTime";
import { getSession } from "@/lib/auth";
import { parseId, readDateList, sanitizeText } from "@/lib/validate";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const technicianId = parseId(searchParams.get("technicianId"));

  // Past closures no longer affect anything, so only today onward is listed.
  const upcoming = gte(blockedDates.blockedDate, cairoNowParts().date);
  const results = await db
    .select()
    .from(blockedDates)
    .where(technicianId ? and(upcoming, eq(blockedDates.technicianId, technicianId)) : upcoming)
    .orderBy(asc(blockedDates.blockedDate), asc(blockedDates.technicianId));

  return NextResponse.json(results);
}

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const technicianId = typeof body.technicianId === "number" ? body.technicianId : 0;
  // One date, or several at once (`blockedDates`) to close a run of days.
  const dates = readDateList(body.blockedDates, body.blockedDate);
  const reason = sanitizeText(body.reason, 255) || null;

  if (!technicianId) {
    return NextResponse.json({ error: "Technician ID is required" }, { status: 400 });
  }
  if (!dates) {
    return NextResponse.json({ error: "Valid dates (yyyy-MM-dd) are required, at most 120 at a time" }, { status: 400 });
  }

  // Verify technician exists
  const techExists = await db
    .select({ id: technicians.id })
    .from(technicians)
    .where(eq(technicians.id, technicianId))
    .limit(1);

  if (techExists.length === 0) {
    return NextResponse.json({ error: "Technician not found" }, { status: 404 });
  }

  // Closing wins: a date opened specially for this technician is no longer open.
  await db.delete(openDates).where(and(eq(openDates.technicianId, technicianId), inArray(openDates.openDate, dates)));

  const result = await db
    .insert(blockedDates)
    .values(dates.map((blockedDate) => ({ technicianId, blockedDate, reason })))
    .onConflictDoUpdate({
      target: [blockedDates.technicianId, blockedDates.blockedDate],
      set: { reason },
    })
    .returning();

  return NextResponse.json(Array.isArray(body.blockedDates) ? result : result[0]);
}

export async function DELETE(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const id = parseId(searchParams.get("id"));

  if (!id) {
    return NextResponse.json({ error: "Valid ID is required" }, { status: 400 });
  }

  await db.delete(blockedDates).where(eq(blockedDates.id, id));

  return NextResponse.json({ success: true });
}

import { NextResponse } from "next/server";
import { db } from "@/db";
import { blockedDates, bookings, openDates, technicianServices, technicians } from "@/db/schema";
import { and, eq, gte, inArray, isNull, ne, sql } from "drizzle-orm";
import { cairoNowParts } from "@/lib/cairoTime";
import { parseId } from "@/lib/validate";
import { getSession } from "@/lib/auth";
import { isValidCategory, isValidSlotType, isValidTime } from "@/lib/validate";

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const results = await db.select().from(technicians).where(isNull(technicians.removedAt)).orderBy(technicians.id);
  return NextResponse.json(results);
}

type TechnicianFields = Partial<typeof technicians.$inferInsert>;

/** Reads only the fields an admin may set, or returns the reason the input is invalid. */
function readFields(body: Record<string, unknown>): { error: string } | { fields: TechnicianFields } {
  const fields: TechnicianFields = {};

  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
    if (!name) return { error: "Name cannot be empty" };
    fields.name = name;
  }
  if (body.category !== undefined) {
    if (!isValidCategory(body.category)) return { error: "Invalid category" };
    fields.category = body.category;
  }
  if (body.slotType !== undefined) {
    if (!isValidSlotType(body.slotType)) return { error: "Invalid slot type" };
    fields.slotType = body.slotType;
  }
  if (Array.isArray(body.availableDays)) {
    const days = body.availableDays.filter((d: unknown): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6);
    fields.availableDays = [...new Set(days)].sort();
  }
  if (typeof body.startTime === "string" && body.startTime) {
    if (!isValidTime(body.startTime)) return { error: "Invalid start time" };
    fields.startTime = body.startTime.slice(0, 8);
  }
  if (typeof body.endTime === "string" && body.endTime) {
    if (!isValidTime(body.endTime)) return { error: "Invalid end time" };
    fields.endTime = body.endTime.slice(0, 8);
  }
  if (typeof body.slotInterval === "number" && Number.isFinite(body.slotInterval)) {
    fields.slotInterval = Math.max(5, Math.min(480, Math.round(body.slotInterval)));
  }
  if (Array.isArray(body.fixedSlots)) {
    const slots = body.fixedSlots
      .filter((s: unknown): s is string => typeof s === "string")
      .map((s) => s.trim().slice(0, 5))
      .filter(isValidTime);
    fields.fixedSlots = [...new Set(slots)].sort().slice(0, 50);
  }
  if (body.dayHours !== undefined) {
    const hours: Record<string, { start: string; end: string }> = {};
    if (body.dayHours && typeof body.dayHours === "object") {
      for (const [day, value] of Object.entries(body.dayHours as Record<string, unknown>)) {
        const { start, end } = (value || {}) as { start?: unknown; end?: unknown };
        if (!/^[0-6]$/.test(day) || !isValidTime(start) || !isValidTime(end)) return { error: "Invalid working hours" };
        if (start.slice(0, 5) >= end.slice(0, 5)) return { error: "Working hours must end after they start" };
        hours[day] = { start: start.slice(0, 5), end: end.slice(0, 5) };
      }
    }
    fields.dayHours = Object.keys(hours).length ? hours : null;
  }
  if (typeof body.active === "boolean") fields.active = body.active;

  return { fields };
}

/** A schedule that could never produce a bookable time is rejected up front. */
function scheduleProblem(t: { slotType?: string | null; startTime?: string | null; endTime?: string | null; fixedSlots?: string[] | null }): string | null {
  if (t.slotType === "fixed") return t.fixedSlots?.length ? null : "Add at least one appointment time";
  if (!t.startTime || !t.endTime) return "Working hours need a start and an end";
  return t.startTime.slice(0, 5) < t.endTime.slice(0, 5) ? null : "Working hours must end after they start";
}

async function nameTaken(name: string, exceptId = 0): Promise<boolean> {
  const rows = await db.select({ id: technicians.id }).from(technicians)
    .where(and(sql`lower(${technicians.name}) = ${name.toLowerCase()}`, isNull(technicians.removedAt), ne(technicians.id, exceptId))).limit(1);
  return rows.length > 0;
}

export async function POST(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const parsed = readFields(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { fields } = parsed;

  if (!fields.name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  if (!fields.category) return NextResponse.json({ error: "Choose lashes or nails" }, { status: 400 });
  if (!fields.availableDays?.length) return NextResponse.json({ error: "Choose at least one working day" }, { status: 400 });
  const slotType = fields.slotType || "range";
  const problem = scheduleProblem({ ...fields, slotType });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (await nameTaken(fields.name)) return NextResponse.json({ error: "A technician with this name already exists" }, { status: 409 });

  const created = await db.insert(technicians).values({
    ...fields,
    name: fields.name,
    category: fields.category,
    slotType,
    availableDays: fields.availableDays,
    active: fields.active ?? true,
  }).returning();
  return NextResponse.json(created[0], { status: 201 });
}

export async function PUT(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json();
  const { id } = body;

  if (!id || typeof id !== "number") {
    return NextResponse.json({ error: "Technician ID is required" }, { status: 400 });
  }

  const parsed = readFields(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const safeUpdates = parsed.fields;
  if (Object.keys(safeUpdates).length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const current = await db.select().from(technicians)
    .where(and(eq(technicians.id, id), isNull(technicians.removedAt))).limit(1);
  if (!current.length) return NextResponse.json({ error: "Technician not found" }, { status: 404 });

  // Only a change to the schedule itself is checked, so switching a technician
  // on or off never trips over an old record.
  const touchesSchedule = ["slotType", "startTime", "endTime", "fixedSlots"].some((key) => key in safeUpdates);
  const problem = touchesSchedule ? scheduleProblem({ ...current[0], ...safeUpdates }) : null;
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  if (safeUpdates.name && await nameTaken(safeUpdates.name, id)) {
    return NextResponse.json({ error: "A technician with this name already exists" }, { status: 409 });
  }

  const updated = await db.update(technicians).set(safeUpdates).where(eq(technicians.id, id)).returning();
  return NextResponse.json(updated[0]);
}

/**
 * Permanently removes a technician from the dashboard and the booking flow.
 * Refused while they still have upcoming appointments, which must be
 * reassigned or cancelled first. Past bookings are kept (client history and
 * revenue depend on them), so the row is retired rather than deleted.
 */
export async function DELETE(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = parseId(new URL(request.url).searchParams.get("id"));
  if (id === null) return NextResponse.json({ error: "Valid technician ID is required" }, { status: 400 });

  const today = cairoNowParts().date;
  try {
    const result = await db.transaction(async (tx) => {
      const rows = await tx.select({ id: technicians.id }).from(technicians)
        .where(and(eq(technicians.id, id), isNull(technicians.removedAt))).limit(1);
      if (!rows.length) return { status: 404, error: "Technician not found" };

      const upcoming = await tx.select({ count: sql<number>`count(*)::int` }).from(bookings)
        .where(and(eq(bookings.technicianId, id), gte(bookings.bookingDate, today), inArray(bookings.status, ["pending_deposit", "confirmed"])));
      const count = upcoming[0]?.count || 0;
      if (count > 0) {
        return { status: 409, error: `This technician still has ${count} upcoming booking${count === 1 ? "" : "s"}. Reassign or cancel ${count === 1 ? "it" : "them"} first.` };
      }

      await tx.delete(blockedDates).where(eq(blockedDates.technicianId, id));
      await tx.delete(openDates).where(eq(openDates.technicianId, id));
      await tx.delete(technicianServices).where(eq(technicianServices.technicianId, id));
      await tx.update(technicians).set({ active: false, removedAt: new Date() }).where(eq(technicians.id, id));
      return { status: 200 };
    });
    if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Technician removal error:", error);
    return NextResponse.json({ error: "Could not remove technician" }, { status: 500 });
  }
}

import { NextResponse } from "next/server";
import { and, asc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { bookings, services, technicianServices, technicians } from "@/db/schema";
import { getSession } from "@/lib/auth";
import { parseId, sanitizeText, isValidServiceCategory } from "@/lib/validate";

export async function GET() {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await db.select().from(services).orderBy(asc(services.sortOrder), asc(services.id)));
}

/** The price as clients see it, e.g. "1,200 EGP" or "1,500–2,000 EGP". */
function priceLabel(price: number, priceMax: number | null): string {
  const fmt = (n: number) => n.toLocaleString("en-US");
  return priceMax !== null && priceMax > price ? `${fmt(price)}–${fmt(priceMax)} EGP` : `${fmt(price)} EGP`;
}

const isWholeNumber = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

type ServiceFields = Partial<typeof services.$inferInsert>;

/** Reads the fields an admin may set, or returns why the input is invalid. */
function readFields(body: Record<string, unknown>): { error: string } | { fields: ServiceFields } {
  const fields: ServiceFields = {};
  if (body.name !== undefined) {
    const name = sanitizeText(body.name, 200);
    if (!name) return { error: "Name cannot be empty" };
    fields.name = name;
  }
  if (body.category !== undefined) {
    if (!isValidServiceCategory(body.category)) return { error: "Invalid category" };
    fields.category = body.category;
  }
  if (body.price !== undefined) {
    if (!isWholeNumber(body.price, 0, 1_000_000)) return { error: "Price must be a whole number" };
    fields.price = body.price;
  }
  if (body.priceMax !== undefined) {
    if (body.priceMax !== null && !isWholeNumber(body.priceMax, 0, 1_000_000)) return { error: "The upper price must be a whole number" };
    fields.priceMax = body.priceMax as number | null;
  }
  if (body.duration !== undefined) {
    if (!isWholeNumber(body.duration, 5, 480)) return { error: "Duration must be between 5 and 480 minutes" };
    fields.duration = body.duration;
  }
  if (isWholeNumber(body.sortOrder, 0, 100_000)) fields.sortOrder = body.sortOrder;
  if (typeof body.active === "boolean") fields.active = body.active;
  return { fields };
}

class ServiceError extends Error {}
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Reads the optional list of technicians who should offer the service. */
function readTechnicianIds(body: Record<string, unknown>): number[] | undefined {
  if (!Array.isArray(body.technicianIds)) return undefined;
  return [...new Set(body.technicianIds.filter((id: unknown): id is number => Number.isInteger(id)))];
}

/**
 * Makes exactly the given technicians offer a lashes or nails service. A
 * technician without a saved list offers everything in their category, so
 * excluding one of them means saving a list of every other service.
 */
async function setOfferedBy(tx: Tx, service: { id: number; category: string }, technicianIds: number[]) {
  if (service.category === "extras") return; // add-ons are offered by everyone
  const [techs, siblings, links] = await Promise.all([
    tx.select({ id: technicians.id, name: technicians.name }).from(technicians).where(and(eq(technicians.category, service.category), isNull(technicians.removedAt))),
    tx.select({ id: services.id }).from(services).where(and(eq(services.category, service.category), ne(services.id, service.id))),
    tx.select({ technicianId: technicianServices.technicianId, serviceId: technicianServices.serviceId }).from(technicianServices),
  ]);
  for (const tech of techs) {
    const list = links.filter((link) => link.technicianId === tech.id).map((link) => link.serviceId);
    const offers = list.length === 0 || list.includes(service.id);
    const wanted = technicianIds.includes(tech.id);
    if (wanted === offers) continue;
    if (wanted) {
      await tx.insert(technicianServices).values({ technicianId: tech.id, serviceId: service.id }).onConflictDoNothing();
    } else if (list.length === 0) {
      if (!siblings.length) throw new ServiceError(`${tech.name} would be left with no services`);
      await tx.insert(technicianServices).values(siblings.map((s) => ({ technicianId: tech.id, serviceId: s.id })));
    } else {
      if (list.length === 1) throw new ServiceError(`${tech.name} would be left with no services`);
      await tx.delete(technicianServices).where(and(eq(technicianServices.technicianId, tech.id), eq(technicianServices.serviceId, service.id)));
    }
  }
}

async function nameTaken(name: string, exceptId = 0): Promise<boolean> {
  const rows = await db.select({ id: services.id }).from(services)
    .where(and(sql`lower(${services.name}) = ${name.toLowerCase()}`, ne(services.id, exceptId))).limit(1);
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
  if (!fields.category) return NextResponse.json({ error: "Choose lashes, nails or extras" }, { status: 400 });
  if (fields.price === undefined || fields.price === null) return NextResponse.json({ error: "Price is required" }, { status: 400 });
  if (!fields.duration) return NextResponse.json({ error: "Duration is required" }, { status: 400 });
  const priceMax = fields.priceMax ?? null;
  if (priceMax !== null && priceMax <= fields.price) return NextResponse.json({ error: "The upper price must be higher than the price" }, { status: 400 });
  if (await nameTaken(fields.name)) return NextResponse.json({ error: "A service with this name already exists" }, { status: 409 });

  // New services go to the end of their category unless a position is given.
  const last = await db.select({ max: sql<number>`coalesce(max(${services.sortOrder}), 0)::int` }).from(services).where(eq(services.category, fields.category));
  const technicianIds = readTechnicianIds(body);
  const { name, category, price, duration } = fields;
  try {
    const created = await db.transaction(async (tx) => {
      const rows = await tx.insert(services).values({
        name, category, price, priceMax, duration,
        priceLabel: priceLabel(price, priceMax),
        active: fields.active ?? true,
        sortOrder: fields.sortOrder ?? (last[0]?.max || 0) + 10,
      }).returning();
      if (technicianIds) await setOfferedBy(tx, rows[0], technicianIds);
      return rows[0];
    });
    return NextResponse.json(created, { status: 201 });
  } catch (error) {
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

export async function PUT(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await request.json();
  const id = typeof body.id === "number" ? body.id : 0;
  if (!id) return NextResponse.json({ error: "Valid service ID is required" }, { status: 400 });
  const parsed = readFields(body);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { fields } = parsed;

  const currentRows = await db.select().from(services).where(eq(services.id, id)).limit(1);
  const current = currentRows[0];
  if (!current) return NextResponse.json({ error: "Service not found" }, { status: 404 });

  const updates: ServiceFields = { ...fields, updatedAt: new Date() };
  if (fields.price !== undefined || fields.priceMax !== undefined) {
    const price = fields.price ?? current.price;
    const priceMax = fields.priceMax !== undefined ? fields.priceMax : current.priceMax;
    if (price === null || price === undefined) return NextResponse.json({ error: "Price is required" }, { status: 400 });
    if (priceMax !== null && priceMax <= price) return NextResponse.json({ error: "The upper price must be higher than the price" }, { status: 400 });
    updates.priceLabel = priceLabel(price, priceMax);
  }
  const renamed = fields.name !== undefined && fields.name !== current.name;
  if (renamed && await nameTaken(fields.name!, id)) return NextResponse.json({ error: "A service with this name already exists" }, { status: 409 });

  const technicianIds = readTechnicianIds(body);
  const recategorised = fields.category !== undefined && fields.category !== current.category;
  try {
  const rows = await db.transaction(async (tx) => {
    const updated = await tx.update(services).set(updates).where(eq(services.id, id)).returning();
    // Lists from the old category no longer apply to the service.
    if (recategorised) await tx.delete(technicianServices).where(inArray(technicianServices.serviceId, [id]));
    if (technicianIds) await setOfferedBy(tx, updated[0], technicianIds);
    // Bookings keep the service's name as text; carry a rename over so they
    // still match the service when they are edited later.
    if (renamed) await tx.update(bookings).set({ service: fields.name! }).where(and(eq(bookings.serviceId, id), eq(bookings.service, current.name)));
    return updated;
  });
  return NextResponse.json(rows[0]);
  } catch (error) {
    if (error instanceof ServiceError) return NextResponse.json({ error: error.message }, { status: 400 });
    throw error;
  }
}

/** Deletes a service that was never booked; one with bookings can only be hidden. */
export async function DELETE(request: Request) {
  if (!(await getSession())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = parseId(new URL(request.url).searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Valid service ID is required" }, { status: 400 });

  const used = await db.select({ id: bookings.id }).from(bookings).where(eq(bookings.serviceId, id)).limit(1);
  if (used.length) return NextResponse.json({ error: "This service has bookings, so it can't be deleted. Hide it instead." }, { status: 409 });
  const deleted = await db.delete(services).where(eq(services.id, id)).returning({ id: services.id });
  if (!deleted.length) return NextResponse.json({ error: "Service not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}

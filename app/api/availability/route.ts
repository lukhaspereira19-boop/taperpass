import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AvailabilityError, getAvailableSlots } from "@/lib/availability/load";

export const dynamic = "force-dynamic";

const Query = z.object({
  barberId: z.string().uuid(),
  serviceId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

// GET /api/availability?barberId=&serviceId=&date=YYYY-MM-DD
export async function GET(req: NextRequest) {
  const parsed = Query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "INVALID_QUERY" }, { status: 400 });

  try {
    const slots = await getAvailableSlots(parsed.data);
    return NextResponse.json({ slots }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof AvailabilityError) return NextResponse.json({ error: e.code }, { status: 404 });
    console.error(e);
    return NextResponse.json({ error: "INTERNAL" }, { status: 500 });
  }
}

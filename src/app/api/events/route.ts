import { NextResponse } from 'next/server';
import { requireAdmin, requireDoorOrAdmin } from '@/lib/auth';
import { listEvents, toPublicEventView, upsertEvent, type UpsertEventInput } from '@/lib/db';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const allRequested = url.searchParams.get('all') === '1';
  const isStaff = await requireDoorOrAdmin();
  const includeAll = allRequested && isStaff;
  const events = await listEvents(includeAll);
  return NextResponse.json(isStaff ? events : events.map(toPublicEventView));
}

export async function POST(req: Request) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  try {
    const body = (await req.json()) as UpsertEventInput;
    if (!body.title?.trim() || !body.dateIso || !body.venueName?.trim()) {
      return NextResponse.json(
        { error: 'Título, fecha y lugar son obligatorios.' },
        { status: 400 }
      );
    }
    if (!Array.isArray(body.tiers) || body.tiers.length === 0) {
      return NextResponse.json(
        { error: 'Agrega al menos una tarifa o entrada.' },
        { status: 400 }
      );
    }
    const saved = await upsertEvent(body);
    return NextResponse.json(saved, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error guardando evento.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

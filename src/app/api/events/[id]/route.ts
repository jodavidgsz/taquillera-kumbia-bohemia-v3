import { NextResponse } from 'next/server';
import { requireAdmin, requireDoorOrAdmin } from '@/lib/auth';
import { deleteEvent, getEventById, toPublicEventView, upsertEvent, type UpsertEventInput } from '@/lib/db';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const event = await getEventById(id);
  if (!event) {
    return NextResponse.json({ error: 'Evento no encontrado.' }, { status: 404 });
  }
  const isStaff = await requireDoorOrAdmin();
  if (!isStaff && event.status !== 'PUBLISHED' && event.status !== 'PAUSED') {
    return NextResponse.json({ error: 'Evento no encontrado.' }, { status: 404 });
  }
  return NextResponse.json(isStaff ? event : toPublicEventView(event));
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const { id } = await context.params;
  try {
    const body = (await req.json()) as UpsertEventInput;
    const updated = await upsertEvent({ ...body, id });
    return NextResponse.json(updated);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Error actualizando evento.';
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'No autorizado.' }, { status: 401 });
  }
  const { id } = await context.params;
  await deleteEvent(id);
  return NextResponse.json({ ok: true });
}
